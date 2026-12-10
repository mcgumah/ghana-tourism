import { writeAudit } from "../../lib/audit.js";
import type { Db } from "../../lib/prisma.js";

/**
 * Makes the user with this phone number an admin, creating the account if needed.
 * Used by `npm run admin:create` for the first admin. Audited as a system action.
 * Returns the user ID.
 */
export async function makeAdmin(db: Db, phone: string): Promise<string> {
  return db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { phone } });
    if (existing?.role === "admin") return existing.id;
    const user = existing
      ? await tx.user.update({ where: { id: existing.id }, data: { role: "admin" } })
      : await tx.user.create({ data: { phone, role: "admin" } });
    await writeAudit(tx, {
      actorId: null, // the system, via the admin:create script
      action: "user.role_changed",
      entity: "User",
      entityId: user.id,
      before: { role: existing?.role ?? null },
      after: { role: "admin" },
    });
    return user.id;
  });
}
