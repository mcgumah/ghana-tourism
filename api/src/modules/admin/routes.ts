import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Role } from "../../generated/prisma/client.js";
import { requireAuth } from "../../lib/access.js";
import { writeAudit } from "../../lib/audit.js";
import { AppError } from "../../lib/errors.js";
import type { Services } from "../../lib/services.js";
import { publicUser } from "../auth/routes.js";

const admin = { access: { roles: ["admin"] } } as const;

const UserParams = z.object({ id: z.uuid() });
const ListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(Role).optional(),
  cursor: z.uuid().optional(),
});
const RoleBody = z.object({ role: z.enum(Role) });

const PAGE_SIZE = 50;

export async function adminRoutes(app: FastifyInstance, { db, sessions }: Services): Promise<void> {
  app.get("/admin/overview", { config: admin }, async (request) => {
    const { user } = requireAuth(request);
    return { area: "admin", role: user.role };
  });

  app.get("/admin/users", { config: admin }, async (request) => {
    const { q, role, cursor } = ListQuery.parse(request.query);
    const users = await db.user.findMany({
      where: {
        ...(role ? { role } : {}),
        ...(q
          ? {
              OR: [
                { phone: { contains: q.replace(/[\s-]/g, "") } },
                { name: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = users.slice(0, PAGE_SIZE);
    return {
      users: page.map(publicUser),
      nextCursor: users.length > PAGE_SIZE ? page[page.length - 1]?.id : null,
    };
  });

  app.patch("/admin/users/:id/role", { config: admin }, async (request) => {
    const actor = requireAuth(request).user;
    const { id } = UserParams.parse(request.params);
    const { role } = RoleBody.parse(request.body);
    if (id === actor.id) {
      // Stops an admin locking themselves (and possibly everyone) out of the admin console.
      throw new AppError(400, "cannot_change_own_role", "Ask another admin to change your role.");
    }

    const updated = await db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id } });
      if (!target) throw new AppError(404, "user_not_found", "No user with that ID.");
      if (target.role === role) return target;
      const result = await tx.user.update({ where: { id }, data: { role } });
      await writeAudit(tx, {
        actorId: actor.id,
        action: "user.role_changed",
        entity: "User",
        entityId: id,
        before: { role: target.role },
        after: { role },
      });
      return result;
    });
    return { user: publicUser(updated) };
  });

  app.post("/admin/users/:id/mfa/reset", { config: admin }, async (request) => {
    const actor = requireAuth(request).user;
    const { id } = UserParams.parse(request.params);
    if (id === actor.id) {
      throw new AppError(400, "cannot_reset_own_mfa", "Ask another admin to reset it.");
    }

    const updated = await db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id } });
      if (!target) throw new AppError(404, "user_not_found", "No user with that ID.");
      const result = await tx.user.update({
        where: { id },
        data: { mfaEnabled: false, mfaSecretEnc: null, mfaLastTimeStep: null },
      });
      await writeAudit(tx, {
        actorId: actor.id,
        action: "user.mfa_reset",
        entity: "User",
        entityId: id,
        before: { mfaEnabled: target.mfaEnabled },
        after: { mfaEnabled: false },
      });
      return result;
    });
    // Sign them out everywhere; they set up a new authenticator at their next sign-in.
    await sessions.revokeAllForUser(id);
    return { user: publicUser(updated) };
  });
}
