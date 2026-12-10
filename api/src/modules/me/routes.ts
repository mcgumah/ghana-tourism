import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ConsentKind } from "../../generated/prisma/client.js";
import { requireAuth } from "../../lib/access.js";
import { writeAudit } from "../../lib/audit.js";
import type { Db } from "../../lib/prisma.js";
import type { Services } from "../../lib/services.js";
import { publicUser } from "../auth/routes.js";

const KINDS: readonly ConsentKind[] = ["analytics", "marketing"];

const ProfileBody = z.object({ name: z.string().trim().min(1).max(100) });
const ConsentBody = z
  .object({ analytics: z.boolean().optional(), marketing: z.boolean().optional() })
  .refine((body) => body.analytics !== undefined || body.marketing !== undefined, {
    message: "Give at least one consent choice",
  });

export type ConsentChoices = Record<ConsentKind, boolean>;

/** Current choices: the latest record per kind. No record means no consent. */
export async function currentConsent(db: Db, userId: string): Promise<ConsentChoices> {
  const latest = await Promise.all(
    KINDS.map((kind) =>
      db.consentRecord.findFirst({
        where: { userId, kind },
        orderBy: { createdAt: "desc" },
        select: { granted: true },
      }),
    ),
  );
  return { analytics: latest[0]?.granted ?? false, marketing: latest[1]?.granted ?? false };
}

async function consentView(db: Db, userId: string) {
  const [choices, history] = await Promise.all([
    currentConsent(db, userId),
    db.consentRecord.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { kind: true, granted: true, createdAt: true },
    }),
  ]);
  return { choices, history };
}

export async function meRoutes(app: FastifyInstance, { db }: Services): Promise<void> {
  app.patch("/me", { config: { access: "signed_in" } }, async (request) => {
    const { user } = requireAuth(request);
    const { name } = ProfileBody.parse(request.body);
    const updated = await db.user.update({ where: { id: user.id }, data: { name } });
    return { user: publicUser(updated) };
  });

  app.get("/me/consent", { config: { access: "signed_in" } }, async (request) => {
    const { user } = requireAuth(request);
    return consentView(db, user.id);
  });

  app.put("/me/consent", { config: { access: "signed_in" } }, async (request) => {
    const { user } = requireAuth(request);
    const body = ConsentBody.parse(request.body);
    const before = await currentConsent(db, user.id);
    const changed = KINDS.filter((kind) => body[kind] !== undefined && body[kind] !== before[kind]);

    if (changed.length > 0) {
      const after = { ...before };
      for (const kind of changed) after[kind] = body[kind]!;
      await db.$transaction(async (tx) => {
        // Append only: earlier choices are kept as the consent history.
        await tx.consentRecord.createMany({
          data: changed.map((kind) => ({ userId: user.id, kind, granted: after[kind] })),
        });
        await writeAudit(tx, {
          actorId: user.id,
          action: "consent.changed",
          entity: "User",
          entityId: user.id,
          before,
          after,
        });
      });
    }
    return consentView(db, user.id);
  });
}
