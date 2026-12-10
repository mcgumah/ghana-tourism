import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { OperatorDecision, OperatorStatus } from "../../generated/prisma/client.js";
import { requireAuth } from "../../lib/access.js";
import { writeAudit } from "../../lib/audit.js";
import { AppError } from "../../lib/errors.js";
import type { Services } from "../../lib/services.js";
import { notifyStaff } from "./notify.js";
import { DECISIONS, formatDate, licenceValid, missingDocuments } from "./rules.js";
import { sendDocument } from "./routes.js";
import { documentView, latestDocuments, operatorView } from "./view.js";

const admin = { access: { roles: ["admin"] } } as const;

const OperatorParams = z.object({ id: z.uuid() });
const DocumentParams = z.object({ id: z.uuid(), documentId: z.uuid() });
const ListQuery = z.object({
  status: z.enum(OperatorStatus).optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.uuid().optional(),
});
const DecisionBody = z.object({
  decision: z.enum(OperatorDecision),
  reason: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((value) => (value ? value : undefined)),
});

const PAGE_SIZE = 50;

export async function adminOperatorRoutes(app: FastifyInstance, services: Services): Promise<void> {
  const { db, files } = services;

  // The review queue. Oldest first, so nobody waits at the back.
  app.get("/admin/operators", { config: admin }, async (request) => {
    const { status, q, cursor } = ListQuery.parse(request.query);
    const where = {
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { legalName: { contains: q, mode: "insensitive" as const } },
              { gtaLicenceNo: { contains: q.toUpperCase() } },
            ],
          }
        : {}),
    };
    const [operators, counts] = await Promise.all([
      db.operator.findMany({
        where,
        orderBy: [
          { submittedAt: { sort: "asc", nulls: "last" } },
          { createdAt: "asc" },
          { id: "asc" },
        ],
        take: PAGE_SIZE + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }),
      db.operator.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    const page = operators.slice(0, PAGE_SIZE);
    return {
      operators: page.map((operator) => ({
        id: operator.id,
        legalName: operator.legalName,
        type: operator.type,
        region: operator.region,
        gtaLicenceNo: operator.gtaLicenceNo,
        licenceExpiry: formatDate(operator.licenceExpiry),
        licenceValid: licenceValid(operator.licenceExpiry),
        status: operator.status,
        submittedAt: operator.submittedAt?.toISOString() ?? null,
      })),
      // Admin workload, not visitor data: small numbers are fine here.
      counts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])),
      nextCursor: operators.length > PAGE_SIZE ? page[page.length - 1]?.id : null,
    };
  });

  app.get("/admin/operators/:id", { config: admin }, async (request) => {
    const { id } = OperatorParams.parse(request.params);
    const operator = await db.operator.findUnique({
      where: { id },
      include: {
        documents: { orderBy: { createdAt: "desc" } },
        staff: { select: { id: true, name: true, phone: true } },
        reviews: {
          orderBy: { createdAt: "desc" },
          include: { reviewer: { select: { id: true, name: true } } },
        },
      },
    });
    if (!operator) throw new AppError(404, "operator_not_found", "No operator with that ID.");
    const current = new Set(latestDocuments(operator.documents).map((document) => document.id));
    return {
      operator: operatorView(operator, operator.documents),
      // Every upload, newest first. Older ones are kept as history.
      documentHistory: operator.documents.map((document) => ({
        ...documentView(document),
        current: current.has(document.id),
      })),
      staff: operator.staff,
      reviews: operator.reviews.map((review) => ({
        id: review.id,
        decision: review.decision,
        fromStatus: review.fromStatus,
        toStatus: review.toStatus,
        reason: review.reason,
        reviewer: review.reviewer,
        createdAt: review.createdAt.toISOString(),
      })),
    };
  });

  app.get(
    "/admin/operators/:id/documents/:documentId/file",
    { config: admin },
    async (request, reply) => {
      const actor = requireAuth(request).user;
      const { id, documentId } = DocumentParams.parse(request.params);
      const document = await db.operatorDocument.findFirst({
        where: { id: documentId, operatorId: id },
      });
      if (!document) throw new AppError(404, "document_not_found", "No document with that ID.");
      // Documents include a person's ID card: record every time one is opened.
      await writeAudit(db, {
        actorId: actor.id,
        action: "operator.document_viewed",
        entity: "Operator",
        entityId: id,
        after: { documentId, kind: document.kind },
      });
      return sendDocument(reply, files, document);
    },
  );

  app.post("/admin/operators/:id/decision", { config: admin }, async (request) => {
    const actor = requireAuth(request).user;
    const { id } = OperatorParams.parse(request.params);
    const { decision, reason } = DecisionBody.parse(request.body);
    const rule = DECISIONS[decision];
    if (rule.reasonRequired && !reason) {
      throw new AppError(400, "reason_required", "Give a reason. The operator will see it.");
    }

    const updated = await db.$transaction(async (tx) => {
      const operator = await tx.operator.findUnique({
        where: { id },
        include: { documents: true },
      });
      if (!operator) throw new AppError(404, "operator_not_found", "No operator with that ID.");
      if (!rule.from.includes(operator.status)) {
        throw new AppError(
          409,
          "invalid_transition",
          `An operator that is ${operator.status.replace("_", " ")} cannot be given this decision.`,
        );
      }
      if (rule.to === "verified") {
        const missing = missingDocuments(latestDocuments(operator.documents));
        if (missing.length > 0) {
          throw new AppError(409, "documents_missing", "Required documents are missing.", {
            missing,
          });
        }
        if (!licenceValid(operator.licenceExpiry)) {
          throw new AppError(409, "licence_expired", "The licence has expired.");
        }
      }

      // Only from the status just read: a second admin deciding at the same moment gets a 409.
      const moved = await tx.operator.updateMany({
        where: { id, status: operator.status },
        data: { status: rule.to, reviewNote: reason ?? null },
      });
      if (moved.count !== 1) {
        throw new AppError(409, "invalid_transition", "Someone else has just reviewed this.");
      }
      if (decision === "approve" || decision === "reject" || decision === "request_info") {
        await tx.operatorDocument.updateMany({
          where: { operatorId: id, reviewedAt: null },
          data: { reviewedById: actor.id, reviewedAt: new Date() },
        });
      }
      await tx.operatorReview.create({
        data: {
          operatorId: id,
          decision,
          fromStatus: operator.status,
          toStatus: rule.to,
          reason: reason ?? null,
          reviewerId: actor.id,
        },
      });
      await writeAudit(tx, {
        actorId: actor.id,
        action: `operator.${decision}`,
        entity: "Operator",
        entityId: id,
        before: { status: operator.status },
        after: { status: rule.to, ...(reason ? { reason } : {}) },
      });
      return tx.operator.findUniqueOrThrow({ where: { id }, include: { documents: true } });
    });

    await notifyStaff(
      { db, sms: services.sms, appName: services.settings.appName, log: request.log },
      id,
      decision,
    );
    return { operator: operatorView(updated, updated.documents) };
  });
}
