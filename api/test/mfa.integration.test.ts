import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createUser,
  integration,
  newTotpSecret,
  nextTotp,
  sessionCookie,
  signInWithCode,
  startTestApp,
  type TestContext,
} from "./support/integration.js";

describe.skipIf(!integration)("authenticator app for admins and agency editors", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const get = (url: string, cookie: string) =>
    ctx.app.inject({ method: "GET", url, headers: { cookie } });
  const post = (url: string, cookie: string, payload: object = {}) =>
    ctx.app.inject({ method: "POST", url, headers: { cookie }, payload });

  it("an admin cannot use the admin console with only a phone code", async () => {
    const admin = await createUser(ctx, "admin");
    const { res, cookie } = await signInWithCode(ctx, admin.phone);
    expect(res.json().mfa).toBe("setup_required");

    for (const url of ["/admin/overview", "/admin/users"]) {
      const denied = await get(url, cookie);
      expect(denied.statusCode).toBe(403);
      expect(denied.json().error.code).toBe("mfa_required");
    }
    // Finishing sign-in is still possible.
    expect((await get("/auth/me", cookie)).json().mfa).toBe("setup_required");
  });

  it("sets up an authenticator, storing the secret encrypted, then unlocks the session", async () => {
    const admin = await createUser(ctx, "admin");
    const { cookie } = await signInWithCode(ctx, admin.phone);

    const setup = await post("/auth/mfa/setup", cookie);
    expect(setup.statusCode).toBe(200);
    const { secret, otpauthUri } = setup.json();
    expect(otpauthUri).toMatch(/^otpauth:\/\/totp\//);

    const stored = await ctx.db.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(stored.mfaSecretEnc).toBeTruthy();
    expect(stored.mfaSecretEnc).not.toContain(secret);
    expect(stored.mfaEnabled).toBe(false);

    const confirm = await post("/auth/mfa/confirm", cookie, { code: await nextTotp(secret) });
    expect(confirm.statusCode).toBe(200);
    expect(confirm.json().mfa).toBe("verified");

    expect((await get("/admin/overview", cookie)).statusCode).toBe(200);
    expect(
      await ctx.db.auditLog.findFirst({
        where: { entityId: admin.id, action: "auth.mfa_enabled" },
      }),
    ).not.toBeNull();
  });

  it("asks for a code at every sign-in once set up, and accepts each code once", async () => {
    const secret = newTotpSecret();
    const admin = await createUser(ctx, "admin", { mfaSecret: secret });
    const { res, cookie } = await signInWithCode(ctx, admin.phone);
    expect(res.json().mfa).toBe("required");

    const wrong = await post("/auth/mfa/verify", cookie, { code: "000000" });
    expect(wrong.statusCode).toBe(401);
    expect(
      await ctx.db.auditLog.findFirst({ where: { entityId: admin.id, action: "auth.mfa_failed" } }),
    ).not.toBeNull();

    const code = await nextTotp(secret);
    expect((await post("/auth/mfa/verify", cookie, { code })).statusCode).toBe(200);
    expect((await get("/admin/users", cookie)).statusCode).toBe(200);

    // The same code on a second session is refused: it has been used.
    const second = await sessionCookie(ctx, admin.id);
    const replay = await post("/auth/mfa/verify", second, { code });
    expect(replay.statusCode).toBe(401);
  });

  it("does not let an unverified session replace an existing authenticator", async () => {
    const admin = await createUser(ctx, "admin", { mfaSecret: newTotpSecret() });
    const cookie = await sessionCookie(ctx, admin.id);
    const res = await post("/auth/mfa/setup", cookie);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("mfa_already_enabled");
  });

  it("applies to agency editors too", async () => {
    const editor = await createUser(ctx, "agency_editor");
    const { res, cookie } = await signInWithCode(ctx, editor.phone);
    expect(res.json().mfa).toBe("setup_required");
    expect((await get("/data-editor/overview", cookie)).json().error.code).toBe("mfa_required");
  });

  it("is not offered to roles that do not need it", async () => {
    const visitor = await createUser(ctx, "visitor");
    const cookie = await sessionCookie(ctx, visitor.id);
    const res = await post("/auth/mfa/setup", cookie);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("mfa_not_required");
  });

  it("limits wrong codes", async () => {
    const admin = await createUser(ctx, "admin", { mfaSecret: newTotpSecret() });
    const cookie = await sessionCookie(ctx, admin.id);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await post("/auth/mfa/verify", cookie, { code: "000000" })).statusCode);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it("another admin can reset a lost authenticator, which signs the user out everywhere", async () => {
    const resetter = await createUser(ctx, "admin");
    const resetterCookie = await sessionCookie(ctx, resetter.id, { mfaVerified: true });
    const target = await createUser(ctx, "admin", { mfaSecret: newTotpSecret() });
    const targetCookie = await sessionCookie(ctx, target.id, { mfaVerified: true });

    const res = await post(`/admin/users/${target.id}/mfa/reset`, resetterCookie);
    expect(res.statusCode).toBe(200);
    expect(res.json().user.mfaEnabled).toBe(false);

    const stored = await ctx.db.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(stored.mfaSecretEnc).toBeNull();
    expect((await get("/auth/me", targetCookie)).statusCode).toBe(401);

    const audit = await ctx.db.auditLog.findFirst({
      where: { entityId: target.id, action: "user.mfa_reset" },
    });
    expect(audit).toMatchObject({ actorId: resetter.id });

    const self = await post(`/admin/users/${resetter.id}/mfa/reset`, resetterCookie);
    expect(self.statusCode).toBe(400);
  });
});
