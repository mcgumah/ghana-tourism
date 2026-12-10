import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeAdmin } from "../src/modules/admin/make-admin.js";
import {
  createUser,
  integration,
  randomPhone,
  sessionCookie,
  startTestApp,
  type TestContext,
} from "./support/integration.js";

describe.skipIf(!integration)("consent", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const put = (cookie: string, payload: object) =>
    ctx.app.inject({ method: "PUT", url: "/me/consent", headers: { cookie }, payload });

  it("starts with no consent", async () => {
    const user = await createUser(ctx);
    const res = await ctx.app.inject({
      method: "GET",
      url: "/me/consent",
      headers: { cookie: await sessionCookie(ctx, user.id) },
    });
    expect(res.json()).toEqual({ choices: { analytics: false, marketing: false }, history: [] });
  });

  it("records each change as history and in the audit log", async () => {
    const user = await createUser(ctx);
    const cookie = await sessionCookie(ctx, user.id);

    const granted = await put(cookie, { analytics: true, marketing: true });
    expect(granted.json().choices).toEqual({ analytics: true, marketing: true });

    const withdrawn = await put(cookie, { marketing: false });
    expect(withdrawn.json().choices).toEqual({ analytics: true, marketing: false });

    const records = await ctx.db.consentRecord.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
    });
    expect(records.map((r) => [r.kind, r.granted])).toEqual(
      expect.arrayContaining([
        ["analytics", true],
        ["marketing", true],
        ["marketing", false],
      ]),
    );
    expect(records).toHaveLength(3);
    expect(withdrawn.json().history[0]).toMatchObject({ kind: "marketing", granted: false });

    const audits = await ctx.db.auditLog.findMany({
      where: { entityId: user.id, action: "consent.changed" },
      orderBy: { createdAt: "asc" },
    });
    expect(audits).toHaveLength(2);
    expect(audits[1]).toMatchObject({
      actorId: user.id,
      before: { analytics: true, marketing: true },
      after: { analytics: true, marketing: false },
    });
  });

  it("writes nothing when nothing changes", async () => {
    const user = await createUser(ctx);
    const cookie = await sessionCookie(ctx, user.id);
    await put(cookie, { analytics: false });
    expect(await ctx.db.consentRecord.count({ where: { userId: user.id } })).toBe(0);
  });

  it("needs at least one choice", async () => {
    const user = await createUser(ctx);
    const res = await put(await sessionCookie(ctx, user.id), {});
    expect(res.statusCode).toBe(400);
  });
});

describe.skipIf(!integration)("roles", () => {
  let ctx: TestContext;
  let adminCookie: string;
  let adminId: string;
  beforeAll(async () => {
    ctx = await startTestApp();
    adminId = (await createUser(ctx, "admin")).id;
    adminCookie = await sessionCookie(ctx, adminId, { mfaVerified: true });
  });
  afterAll(async () => {
    await ctx.close();
  });

  const setRole = (id: string, role: string, cookie = adminCookie) =>
    ctx.app.inject({
      method: "PATCH",
      url: `/admin/users/${id}/role`,
      headers: { cookie },
      payload: { role },
    });

  it("an admin changes a role; it takes effect at once and is audited", async () => {
    const user = await createUser(ctx, "visitor");
    const cookie = await sessionCookie(ctx, user.id);
    const area = () =>
      ctx.app.inject({ method: "GET", url: "/operator/overview", headers: { cookie } });

    expect((await area()).statusCode).toBe(403);
    const res = await setRole(user.id, "operator_staff");
    expect(res.statusCode).toBe(200);
    expect(res.json().user.role).toBe("operator_staff");
    expect((await area()).statusCode).toBe(200);

    const audit = await ctx.db.auditLog.findFirst({
      where: { entityId: user.id, action: "user.role_changed" },
    });
    expect(audit).toMatchObject({
      actorId: adminId,
      before: { role: "visitor" },
      after: { role: "operator_staff" },
    });
  });

  it("someone promoted to admin must pass the authenticator check first", async () => {
    const user = await createUser(ctx, "visitor");
    const cookie = await sessionCookie(ctx, user.id);
    await setRole(user.id, "admin");
    const res = await ctx.app.inject({
      method: "GET",
      url: "/admin/overview",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("mfa_required");
  });

  it("an admin cannot change their own role", async () => {
    const res = await setRole(adminId, "visitor");
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("cannot_change_own_role");
  });

  it("reports unknown users and roles", async () => {
    expect((await setRole("00000000-0000-4000-8000-000000000000", "admin")).statusCode).toBe(404);
    const user = await createUser(ctx);
    expect((await setRole(user.id, "superuser")).statusCode).toBe(400);
  });

  it("finds users by part of their number", async () => {
    const user = await createUser(ctx);
    const res = await ctx.app.inject({
      method: "GET",
      url: `/admin/users?q=${user.phone.slice(-7)}`,
      headers: { cookie: adminCookie },
    });
    expect(res.json().users.map((u: { id: string }) => u.id)).toContain(user.id);
  });

  it("the admin:create script makes the first admin and audits it as a system action", async () => {
    const phone = randomPhone();
    const id = await makeAdmin(ctx.db, phone);
    ctx.userIds.add(id);
    expect((await ctx.db.user.findUniqueOrThrow({ where: { id } })).role).toBe("admin");
    const audit = await ctx.db.auditLog.findFirst({
      where: { entityId: id, action: "user.role_changed" },
    });
    expect(audit).toMatchObject({ actorId: null, after: { role: "admin" } });
    // Running it again changes nothing.
    expect(await makeAdmin(ctx.db, phone)).toBe(id);
    expect(await ctx.db.auditLog.count({ where: { entityId: id } })).toBe(1);
  });
});
