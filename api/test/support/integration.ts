import { randomBytes, randomInt } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { generate } from "otplib";
import { buildApp } from "../../src/app.js";
import type { Role } from "../../src/generated/prisma/client.js";
import { createServices } from "../../src/lib/create-services.js";
import { encrypt } from "../../src/lib/crypto.js";
import { loggerOptions } from "../../src/lib/logger.js";
import { createPrisma, type Db } from "../../src/lib/prisma.js";
import { createRedis } from "../../src/lib/redis.js";
import type { Services } from "../../src/lib/services.js";
import { FakeSmsSender } from "../../src/lib/sms.js";
import { newTotpSecret } from "../../src/modules/auth/totp.js";

/** Integration tests run against real Postgres and Redis when INTEGRATION=1 (CI sets this). */
export const integration = process.env.INTEGRATION === "1";

export const WEB_ORIGIN = "http://localhost:3000";

export interface TestContext {
  app: FastifyInstance;
  db: Db;
  services: Services;
  sms: FakeSmsSender;
  /** Every log line the app wrote, as JSON strings. */
  logs: string[];
  /** Users created by this test file, deleted in close(). */
  userIds: Set<string>;
  close(): Promise<void>;
}

export async function startTestApp(options: { sms?: Services["sms"] } = {}): Promise<TestContext> {
  const db = createPrisma(process.env.DATABASE_URL ?? "");
  const redis = createRedis(process.env.REDIS_URL ?? "");
  await redis.connect();
  const sms = new FakeSmsSender(200);
  const services = createServices(
    {
      NODE_ENV: "test",
      OTP_SECRET: randomBytes(32).toString("base64"),
      MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      SESSION_TTL_DAYS: 7,
      COOKIE_SECURE: true,
      SMS_PROVIDER: "fake",
      ARKESEL_SANDBOX: true,
    },
    db,
    redis,
    options.sms ?? sms,
  );

  const logs: string[] = [];
  const app = await buildApp({
    // The real logger settings (including redaction), at the most detailed level.
    logger: {
      ...(loggerOptions({ LOG_LEVEL: "trace", NODE_ENV: "test" }) as object),
      stream: { write: (line: string) => logs.push(line) },
    },
    corsOrigins: [WEB_ORIGIN],
    healthChecks: {},
    version: "test",
    services,
  });

  const userIds = new Set<string>();
  return {
    app,
    db,
    services,
    sms,
    logs,
    userIds,
    async close() {
      await app.close();
      const ids = [...userIds];
      // Failed sign-ins for numbers with no account are logged against a reference to the number.
      const phoneRefs = [...generatedPhones].map((phone) => services.otp.phoneRef(phone));
      // Test data only. Real audit entries are never deleted.
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { actorId: { in: ids } },
            { entityId: { in: ids } },
            { entity: "Phone", entityId: { in: phoneRefs } },
          ],
        },
      });
      await db.user.deleteMany({ where: { id: { in: ids } } });
      await db.$disconnect();
      redis.disconnect();
    },
  };
}

const generatedPhones = new Set<string>();

/** A valid, unused-looking Ghana mobile number. */
export function randomPhone(): string {
  const phone = `+23329${randomInt(0, 10_000_000).toString().padStart(7, "0")}`;
  generatedPhones.add(phone);
  return phone;
}

/** A random client address, so per-address rate limits do not leak between tests. */
export function randomIp(): string {
  return `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`;
}

export async function createUser(
  ctx: TestContext,
  role: Role = "visitor",
  extra: { mfaSecret?: string } = {},
): Promise<{ id: string; phone: string }> {
  const phone = randomPhone();
  const user = await ctx.db.user.create({
    data: {
      phone,
      role,
      ...(extra.mfaSecret
        ? {
            mfaEnabled: true,
            mfaSecretEnc: encrypt(ctx.services.settings.mfaEncryptionKey, extra.mfaSecret),
          }
        : {}),
    },
  });
  ctx.userIds.add(user.id);
  return { id: user.id, phone };
}

/** A session cookie for a user, made directly (skips the SMS step). */
export async function sessionCookie(
  ctx: TestContext,
  userId: string,
  options: { mfaVerified?: boolean } = {},
): Promise<string> {
  const token = await ctx.services.sessions.create(userId, options);
  return `gt_session=${token}`;
}

/** Signs in through the real phone and code flow. */
export async function signInWithCode(
  ctx: TestContext,
  phone: string,
  ip = randomIp(),
): Promise<{ res: LightMyRequestResponse; cookie: string; code: string }> {
  const requested = await ctx.app.inject({
    method: "POST",
    url: "/auth/otp/request",
    remoteAddress: ip,
    payload: { phone },
  });
  if (requested.statusCode !== 202) {
    throw new Error(`Code request failed: ${requested.statusCode} ${requested.body}`);
  }
  const code = latestCode(ctx, phone);
  const res = await ctx.app.inject({
    method: "POST",
    url: "/auth/otp/verify",
    remoteAddress: ip,
    payload: { phone, code },
  });
  const user = await ctx.db.user.findUnique({ where: { phone } });
  if (user) ctx.userIds.add(user.id);
  return { res, cookie: cookieFrom(res), code };
}

export function latestCode(ctx: TestContext, phone: string): string {
  const message = ctx.sms.lastTo(phone)?.message;
  const code = message?.match(/\b\d{6}\b/)?.[0];
  if (!code) throw new Error(`No code was sent to ${phone}`);
  return code;
}

/** The "name=value" part of the session cookie set by a response, or "" if none. */
export function cookieFrom(res: LightMyRequestResponse): string {
  const cookie = res.cookies.find((c) => c.name === "gt_session");
  return cookie ? `${cookie.name}=${cookie.value}` : "";
}

/**
 * An authenticator code one step ahead. Still inside the accepted drift window,
 * and never equal to a code used a moment earlier in the same test.
 */
export async function nextTotp(secret: string, stepsAhead = 1): Promise<string> {
  return generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 * stepsAhead });
}

export { newTotpSecret };
