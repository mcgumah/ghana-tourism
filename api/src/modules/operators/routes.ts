import multipart from "@fastify/multipart";
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import {
  OperatorDocumentKind,
  Prisma,
  type Operator,
  type User,
} from "../../generated/prisma/client.js";
import { requireAuth } from "../../lib/access.js";
import { writeAudit } from "../../lib/audit.js";
import { AppError } from "../../lib/errors.js";
import type { Services } from "../../lib/services.js";
import type { FileStore } from "../../lib/storage.js";
import { publicUser } from "../auth/routes.js";
import {
  cleanFileName,
  contentDisposition,
  detectDocumentType,
  MAX_DOCUMENT_BYTES,
} from "./files.js";
import {
  checkExpiry,
  EDITABLE_STATUSES,
  licenceValid,
  missingDocuments,
  OperatorDetails,
  SUBMITTABLE_STATUSES,
} from "./rules.js";
import { documentView, latestDocuments, operatorAuditFields, operatorView } from "./view.js";

const staffOnly = { access: { roles: ["operator_staff"] } } as const;

const KindParams = z.object({ kind: z.enum(OperatorDocumentKind) });
const DocumentParams = z.object({ id: z.uuid() });

/** A licence number already belongs to another operator. */
function isLicenceTaken(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    JSON.stringify(error.meta ?? {}).includes("gtaLicenceNo")
  );
}

const LICENCE_TAKEN = new AppError(
  409,
  "licence_in_use",
  "Another business is already registered with this licence number.",
);

/** The operator the signed-in staff member belongs to. */
export async function requireOwnOperator(
  db: Pick<Services["db"], "operator">,
  user: User,
): Promise<Operator> {
  const operator = user.operatorId
    ? await db.operator.findUnique({ where: { id: user.operatorId } })
    : null;
  if (!operator) {
    throw new AppError(
      404,
      "no_operator",
      "Your account is not linked to a business. Ask an admin for help.",
    );
  }
  return operator;
}

function requireEditable(operator: Operator): void {
  if (!EDITABLE_STATUSES.includes(operator.status)) {
    throw new AppError(
      409,
      "operator_locked",
      operator.status === "pending"
        ? "Your application is being reviewed. You can make changes after the review."
        : "This business can no longer be changed. Contact support.",
    );
  }
}

/**
 * After a change, a verified operator goes back to draft: changed details or documents must be
 * reviewed again before they can list. Other editable statuses stay as they are.
 */
function statusAfterChange(operator: Operator): Operator["status"] {
  return operator.status === "verified" ? "draft" : operator.status;
}

/** Streams a stored document to the caller with safe headers. */
export async function sendDocument(
  reply: FastifyReply,
  files: FileStore,
  document: { fileKey: string; fileName: string; contentType: string; sizeBytes: number },
): Promise<FastifyReply> {
  const stored = await files.get(document.fileKey);
  if (!stored) throw new AppError(404, "file_missing", "This file could not be found.");
  return reply
    .header("content-type", document.contentType)
    .header("content-length", document.sizeBytes)
    .header("content-disposition", contentDisposition(document.fileName, document.contentType))
    .header("cache-control", "private, no-store")
    .header("content-security-policy", "default-src 'none'; img-src 'self'; sandbox")
    .send(stored.body);
}

export async function operatorRoutes(app: FastifyInstance, services: Services): Promise<void> {
  const { db, files } = services;

  await app.register(multipart, {
    // One byte over the limit, so an oversized file is always seen as too long below. The plugin's
    // own "too large" error is not enough: when the limit falls on the last chunk it can hand
    // back the file cut short at the limit, with no error.
    limits: { fileSize: MAX_DOCUMENT_BYTES + 1, files: 1, fields: 0, parts: 1 },
  });

  // Any signed-in visitor can register a business. They become its first staff member.
  app.post("/operator/register", { config: { access: "signed_in" } }, async (request, reply) => {
    const { user } = requireAuth(request);
    if (user.role !== "visitor" || user.operatorId) {
      throw new AppError(
        409,
        "cannot_register",
        user.role === "operator_staff"
          ? "Your account already belongs to a business."
          : "Staff accounts cannot register a business. Use a separate account.",
      );
    }
    const details = OperatorDetails.parse(request.body);
    const expiryProblem = checkExpiry(details.licenceExpiry);
    if (expiryProblem) {
      throw new AppError(400, "licence_expiry_invalid", expiryProblem);
    }

    try {
      const operator = await db.$transaction(async (tx) => {
        const created = await tx.operator.create({ data: { ...details, status: "draft" } });
        // Only if they are still a visitor with no business: two quick submits cannot both win.
        const promoted = await tx.user.updateMany({
          where: { id: user.id, role: "visitor", operatorId: null },
          data: { role: "operator_staff", operatorId: created.id },
        });
        if (promoted.count !== 1) {
          throw new AppError(409, "cannot_register", "Your account already belongs to a business.");
        }
        await writeAudit(tx, {
          actorId: user.id,
          action: "operator.registered",
          entity: "Operator",
          entityId: created.id,
          after: operatorAuditFields(created),
        });
        await writeAudit(tx, {
          actorId: user.id,
          action: "user.role_changed",
          entity: "User",
          entityId: user.id,
          before: { role: user.role },
          after: { role: "operator_staff", operatorId: created.id },
        });
        return created;
      });
      const me = await db.user.findUniqueOrThrow({ where: { id: user.id } });
      return reply.status(201).send({ operator: operatorView(operator, []), user: publicUser(me) });
    } catch (error) {
      if (isLicenceTaken(error)) throw LICENCE_TAKEN;
      throw error;
    }
  });

  app.get("/operator/profile", { config: staffOnly }, async (request) => {
    const operator = await requireOwnOperator(db, requireAuth(request).user);
    const documents = await db.operatorDocument.findMany({ where: { operatorId: operator.id } });
    return { operator: operatorView(operator, documents) };
  });

  app.patch("/operator/profile", { config: staffOnly }, async (request) => {
    const { user } = requireAuth(request);
    const changes = OperatorDetails.partial().parse(request.body);
    if (changes.licenceExpiry) {
      const expiryProblem = checkExpiry(changes.licenceExpiry);
      if (expiryProblem) throw new AppError(400, "licence_expiry_invalid", expiryProblem);
    }

    try {
      const updated = await db.$transaction(async (tx) => {
        const operator = await requireOwnOperator(tx, user);
        requireEditable(operator);
        const result = await tx.operator.update({
          where: { id: operator.id },
          data: { ...changes, status: statusAfterChange(operator) },
        });
        await writeAudit(tx, {
          actorId: user.id,
          action: "operator.updated",
          entity: "Operator",
          entityId: operator.id,
          before: operatorAuditFields(operator),
          after: operatorAuditFields(result),
        });
        return result;
      });
      const documents = await db.operatorDocument.findMany({ where: { operatorId: updated.id } });
      return { operator: operatorView(updated, documents) };
    } catch (error) {
      if (isLicenceTaken(error)) throw LICENCE_TAKEN;
      throw error;
    }
  });

  app.post("/operator/documents/:kind", { config: staffOnly }, async (request, reply) => {
    const { user } = requireAuth(request);
    const { kind } = KindParams.parse(request.params);
    const operator = await requireOwnOperator(db, user);
    requireEditable(operator);

    if (!request.isMultipart()) {
      throw new AppError(415, "multipart_required", "Upload the file as multipart/form-data.");
    }
    const part = await request.file();
    if (!part) throw new AppError(400, "file_required", "Choose a file to upload.");
    const tooLarge = new AppError(413, "file_too_large", "Files can be at most 10 MB.");
    let data: Buffer;
    try {
      data = await part.toBuffer();
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "FST_REQ_FILE_TOO_LARGE") {
        throw tooLarge;
      }
      throw error;
    }
    if (part.file.truncated || data.length > MAX_DOCUMENT_BYTES) throw tooLarge;
    if (data.length === 0) throw new AppError(400, "file_empty", "This file is empty.");
    const type = detectDocumentType(data);
    if (!type) {
      throw new AppError(415, "file_type_not_allowed", "Upload a PDF, JPEG or PNG file.");
    }

    const documentId = randomUUID();
    const fileKey = `operators/${operator.id}/documents/${documentId}`;
    await files.put(fileKey, data, type.contentType);

    try {
      const document = await db.$transaction(async (tx) => {
        // Re-check inside the transaction: an admin may have started a review meanwhile.
        const current = await tx.operator.findUniqueOrThrow({ where: { id: operator.id } });
        requireEditable(current);
        const created = await tx.operatorDocument.create({
          data: {
            id: documentId,
            operatorId: operator.id,
            kind,
            fileKey,
            fileName: cleanFileName(part.filename, type.extension),
            contentType: type.contentType,
            sizeBytes: data.length,
            sha256: createHash("sha256").update(data).digest("hex"),
            uploadedById: user.id,
          },
        });
        const nextStatus = statusAfterChange(current);
        if (nextStatus !== current.status) {
          await tx.operator.update({ where: { id: operator.id }, data: { status: nextStatus } });
        }
        await writeAudit(tx, {
          actorId: user.id,
          action: "operator.document_uploaded",
          entity: "Operator",
          entityId: operator.id,
          before: { status: current.status },
          after: { documentId, kind, sizeBytes: data.length, status: nextStatus },
        });
        return created;
      });
      return reply.status(201).send({ document: documentView(document) });
    } catch (error) {
      // Nothing points at the file any more.
      await files.delete(fileKey).catch(() => undefined);
      throw error;
    }
  });

  app.get("/operator/documents/:id/file", { config: staffOnly }, async (request, reply) => {
    const operator = await requireOwnOperator(db, requireAuth(request).user);
    const { id } = DocumentParams.parse(request.params);
    const document = await db.operatorDocument.findFirst({
      where: { id, operatorId: operator.id },
    });
    if (!document) throw new AppError(404, "document_not_found", "No document with that ID.");
    return sendDocument(reply, files, document);
  });

  app.post("/operator/submit", { config: staffOnly }, async (request) => {
    const { user } = requireAuth(request);
    const operator = await requireOwnOperator(db, user);
    if (!SUBMITTABLE_STATUSES.includes(operator.status)) {
      throw new AppError(
        409,
        "cannot_submit",
        operator.status === "pending"
          ? "Your application is already waiting for review."
          : "This business cannot be sent for review now.",
      );
    }
    const documents = await db.operatorDocument.findMany({ where: { operatorId: operator.id } });
    const missing = missingDocuments(latestDocuments(documents));
    if (missing.length > 0) {
      throw new AppError(409, "documents_missing", "Upload every required document first.", {
        missing,
      });
    }
    if (!licenceValid(operator.licenceExpiry)) {
      throw new AppError(409, "licence_expired", "Update your licence and its expiry date first.");
    }

    const updated = await db.$transaction(async (tx) => {
      const moved = await tx.operator.updateMany({
        where: { id: operator.id, status: { in: [...SUBMITTABLE_STATUSES] } },
        data: { status: "pending", submittedAt: new Date() },
      });
      if (moved.count !== 1) {
        throw new AppError(409, "cannot_submit", "This business cannot be sent for review now.");
      }
      await writeAudit(tx, {
        actorId: user.id,
        action: "operator.submitted",
        entity: "Operator",
        entityId: operator.id,
        before: { status: operator.status },
        after: { status: "pending" },
      });
      return tx.operator.findUniqueOrThrow({ where: { id: operator.id } });
    });
    return { operator: operatorView(updated, documents) };
  });
}
