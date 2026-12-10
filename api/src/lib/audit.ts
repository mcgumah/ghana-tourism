import type { Prisma } from "../generated/prisma/client.js";
import type { Db } from "./prisma.js";

/** Either the client or a transaction client, so audit entries can join a transaction. */
type DbOrTx = Db | Prisma.TransactionClient;

export interface AuditEntry {
  /** The user who acted; null for the system (scripts, jobs). */
  actorId: string | null;
  /** Dotted verb, e.g. "auth.sign_in", "user.role_changed". */
  action: string;
  entity: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}

/**
 * Writes one audit log entry. Required for every admin and money action.
 * Never put phone numbers, codes, tokens or secrets in before/after.
 */
export async function writeAudit(db: DbOrTx, entry: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      before: entry.before,
      after: entry.after,
    },
  });
}
