import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sha256 } from "../src/lib/crypto.js";
import { OTP_MAX_ATTEMPTS, OTP_TTL_SECONDS } from "../src/modules/auth/otp.js";
import {
  createUser,
  integration,
  latestCode,
  randomIp,
  randomPhone,
  signInWithCode,
  startTestApp,
  type TestContext,
} from "./support/integration.js";

describe.skipIf(!integration)("sign-in with a phone and one-time code", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it("signs up a new visitor and sets a secure session cookie", async () => {
    const phone = randomPhone();
    const { res, cookie } = await signInWithCode(ctx, phone);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      user: { phone, role: "visitor", mfaEnabled: false },
      mfa: "not_required",
    });

    const setCookie = res.cookies.find((c) => c.name === "gt_session");
    expect(setCookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
    expect(setCookie?.maxAge).toBe(7 * 24 * 60 * 60);

    const me = await ctx.app.inject({ method: "GET", url: "/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.phone).toBe(phone);
  });

  it("accepts the number in local format", async () => {
    const phone = randomPhone();
    const local = `0${phone.slice(4)}`;
    const ip = randomIp();
    await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/request",
      remoteAddress: ip,
      payload: { phone: local },
    });
    const res = await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      remoteAddress: ip,
      payload: { phone: local, code: latestCode(ctx, phone) },
    });
    expect(res.statusCode).toBe(200);
    ctx.userIds.add(res.json().user.id);
    expect(res.json().user.phone).toBe(phone);
  });

  it("signs an existing user back in without creating a second account", async () => {
    const user = await createUser(ctx, "operator_staff");
    const { res } = await signInWithCode(ctx, user.phone);
    expect(res.json().user).toMatchObject({ id: user.id, role: "operator_staff" });
    expect(await ctx.db.user.count({ where: { phone: user.phone } })).toBe(1);
  });

  it("answers the same for known and unknown numbers", async () => {
    const known = await createUser(ctx);
    const answers = await Promise.all(
      [known.phone, randomPhone()].map((phone) =>
        ctx.app.inject({
          method: "POST",
          url: "/auth/otp/request",
          remoteAddress: randomIp(),
          payload: { phone },
        }),
      ),
    );
    expect(answers[0]!.statusCode).toBe(202);
    expect(answers[0]!.body).toBe(answers[1]!.body);
  });

  it("audits sign-up and sign-in", async () => {
    const { res } = await signInWithCode(ctx, randomPhone());
    const userId = res.json().user.id;
    const actions = await ctx.db.auditLog.findMany({
      where: { entityId: userId },
      orderBy: { createdAt: "asc" },
    });
    expect(actions.map((a) => a.action)).toEqual(["auth.sign_up", "auth.sign_in"]);
    expect(actions[1]).toMatchObject({ actorId: userId, entity: "User" });
  });

  it("refuses a wrong code and audits the failure", async () => {
    const user = await createUser(ctx);
    const ip = randomIp();
    await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/request",
      remoteAddress: ip,
      payload: { phone: user.phone },
    });
    const right = latestCode(ctx, user.phone);
    const wrong = right === "000000" ? "000001" : "000000";
    const res = await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      remoteAddress: ip,
      payload: { phone: user.phone, code: wrong },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("invalid_code");
    expect(res.cookies).toHaveLength(0);
    const failure = await ctx.db.auditLog.findFirst({
      where: { entityId: user.id, action: "auth.sign_in_failed" },
    });
    expect(failure).not.toBeNull();
  });

  it("lets each code be used only once", async () => {
    const phone = randomPhone();
    const ip = randomIp();
    const { code } = await signInWithCode(ctx, phone, ip);
    const again = await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      remoteAddress: ip,
      payload: { phone, code },
    });
    expect(again.statusCode).toBe(401);
  });

  it(`destroys the code after ${OTP_MAX_ATTEMPTS} wrong tries`, async () => {
    const phone = randomPhone();
    const ip = randomIp();
    await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/request",
      remoteAddress: ip,
      payload: { phone },
    });
    const right = latestCode(ctx, phone);
    const wrong = right === "999999" ? "999998" : "999999";
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/auth/otp/verify",
        remoteAddress: ip,
        payload: { phone, code: wrong },
      });
      expect(res.statusCode).toBe(401);
    }
    const locked = await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      remoteAddress: ip,
      payload: { phone, code: right },
    });
    expect(locked.statusCode).toBe(429);
    expect(await ctx.db.user.count({ where: { phone } })).toBe(0);
  });

  it("limits code requests per number", async () => {
    const phone = randomPhone();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/auth/otp/request",
        remoteAddress: randomIp(),
        payload: { phone },
      });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([202, 202, 202, 429]);
  });

  it("limits code requests per address", async () => {
    const ip = randomIp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/auth/otp/request",
        remoteAddress: ip,
        payload: { phone: randomPhone() },
      });
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 10).every((s) => s === 202)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("keeps neither the code nor the number in Redis, and expires the code", async () => {
    const phone = randomPhone();
    await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/request",
      remoteAddress: randomIp(),
      payload: { phone },
    });
    const code = latestCode(ctx, phone);
    const redis = ctx.services.redis;
    const keys = await redis.keys("otp:*");
    const codeKeys = keys.filter((k) => k.startsWith("otp:code:"));
    for (const key of keys) {
      expect(key).not.toContain(phone);
      expect(key).not.toContain(phone.slice(1));
    }
    for (const key of codeKeys) {
      expect(await redis.get(key)).not.toContain(code);
    }
    const ttls = await Promise.all(codeKeys.map((key) => redis.ttl(key)));
    expect(Math.max(...ttls)).toBeLessThanOrEqual(OTP_TTL_SECONDS);
    expect(Math.min(...ttls)).toBeGreaterThan(0);
  });

  it("stores only a hash of the session token", async () => {
    const { cookie } = await signInWithCode(ctx, randomPhone());
    const token = cookie.split("=")[1]!;
    expect(await ctx.db.session.findFirst({ where: { tokenHash: token } })).toBeNull();
    expect(await ctx.db.session.findFirst({ where: { tokenHash: sha256(token) } })).not.toBeNull();
  });

  it("signs out: deletes the session, clears the cookie and audits it", async () => {
    const { res, cookie } = await signInWithCode(ctx, randomPhone());
    const out = await ctx.app.inject({
      method: "POST",
      url: "/auth/sign-out",
      headers: { cookie },
    });
    expect(out.statusCode).toBe(204);
    expect(out.cookies.find((c) => c.name === "gt_session")?.value).toBe("");

    const me = await ctx.app.inject({ method: "GET", url: "/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(401);
    const audit = await ctx.db.auditLog.findFirst({
      where: { entityId: res.json().user.id, action: "auth.sign_out" },
    });
    expect(audit).not.toBeNull();
  });

  it("refuses an expired session", async () => {
    const user = await createUser(ctx);
    const token = await ctx.services.sessions.create(user.id);
    await ctx.db.session.updateMany({
      where: { tokenHash: sha256(token) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const me = await ctx.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { cookie: `gt_session=${token}` },
    });
    expect(me.statusCode).toBe(401);
    expect(await ctx.db.session.count({ where: { tokenHash: sha256(token) } })).toBe(0);
  });

  it("validates input", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/verify",
      payload: { phone: "not a phone", code: "12" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("validation_failed");
  });

  it("never writes codes or session tokens to the logs", async () => {
    const { code, cookie } = await signInWithCode(ctx, randomPhone());
    const token = cookie.split("=")[1]!;
    await ctx.app.inject({ method: "GET", url: "/auth/me", headers: { cookie } });
    const all = ctx.logs.join("\n");
    expect(ctx.logs.length).toBeGreaterThan(0);
    expect(all).not.toContain(token);
    expect(all).not.toMatch(new RegExp(`\\b${code}\\b`));
  });
});

describe.skipIf(!integration)("when the SMS provider fails", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestApp({
      sms: {
        send: async () => {
          throw new Error("provider down; message was: 123456 is your code");
        },
      },
    });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it("says the code could not be sent, without leaking the message", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/auth/otp/request",
      remoteAddress: randomIp(),
      payload: { phone: randomPhone() },
    });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe("sms_failed");
    expect(ctx.logs.join("\n")).not.toContain("123456");
  });
});
