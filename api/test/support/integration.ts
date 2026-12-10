import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { generate } from "otplib";
import { buildApp } from "../../src/app.js";
import type { OperatorStatus, Role } from "../../src/generated/prisma/client.js";
import { createFileStore, createServices } from "../../src/lib/create-services.js";
import { encrypt } from "../../src/lib/crypto.js";
import { loggerOptions } from "../../src/lib/logger.js";
import { createPrisma, type Db } from "../../src/lib/prisma.js";
import { createRedis } from "../../src/lib/redis.js";
import type { Services } from "../../src/lib/services.js";
import { FakeSmsSender } from "../../src/lib/sms.js";
import { newTotpSecret } from "../../src/modules/auth/totp.js";

/** Integration tests run against real Postgres, Redis and storage when INTEGRATION=1 (CI sets this). */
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
  /** Operators created by this test file, deleted in close() with their files and listings. */
  operatorIds: Set<string>;
  close(): Promise<void>;
}

export async function startTestApp(options: { sms?: Services["sms"] } = {}): Promise<TestContext> {
  const db = createPrisma(process.env.DATABASE_URL ?? "");
  const redis = createRedis(process.env.REDIS_URL ?? "");
  await redis.connect();
  const sms = new FakeSmsSender(200);
  const files = createFileStore({
    STORAGE_ENDPOINT: process.env.STORAGE_ENDPOINT,
    STORAGE_REGION: process.env.STORAGE_REGION ?? "us-east-1",
    STORAGE_ACCESS_KEY_ID: process.env.STORAGE_ACCESS_KEY_ID ?? "",
    STORAGE_SECRET_ACCESS_KEY: process.env.STORAGE_SECRET_ACCESS_KEY ?? "",
    STORAGE_BUCKET: process.env.STORAGE_BUCKET ?? "tourism-private",
    STORAGE_FORCE_PATH_STYLE: true,
  });
  await files.ensureBucket();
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
    { files, sms: options.sms ?? sms },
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
  const operatorIds = new Set<string>();
  return {
    app,
    db,
    services,
    sms,
    logs,
    userIds,
    operatorIds,
    async close() {
      await app.close();
      const ids = [...userIds];
      // Operators registered through the API by this file's users, plus those made directly.
      const staffOperators = await db.user.findMany({
        where: { id: { in: ids }, operatorId: { not: null } },
        select: { operatorId: true },
      });
      for (const { operatorId } of staffOperators) operatorIds.add(operatorId!);
      const opIds = [...operatorIds];
      const documents = await db.operatorDocument.findMany({
        where: { operatorId: { in: opIds } },
        select: { fileKey: true },
      });
      for (const { fileKey } of documents) await files.delete(fileKey);
      const listingIds = (
        await db.listing.findMany({ where: { operatorId: { in: opIds } }, select: { id: true } })
      ).map((listing) => listing.id);
      // Failed sign-ins for numbers with no account are logged against a reference to the number.
      const phoneRefs = [...generatedPhones].map((phone) => services.otp.phoneRef(phone));
      // Test data only. Real audit entries are never deleted.
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { actorId: { in: ids } },
            { entityId: { in: [...ids, ...opIds, ...listingIds] } },
            { entity: "Phone", entityId: { in: phoneRefs } },
          ],
        },
      });
      await db.listing.deleteMany({ where: { id: { in: listingIds } } });
      await db.operator.deleteMany({ where: { id: { in: opIds } } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
      files.destroy();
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

/** An operator made directly in the database, optionally with staff and all three documents. */
export async function createOperator(
  ctx: TestContext,
  options: {
    status?: OperatorStatus;
    licenceExpiry?: Date;
    staffUserId?: string;
    withDocuments?: boolean;
  } = {},
): Promise<{ id: string }> {
  const operator = await ctx.db.operator.create({
    data: {
      legalName: `Test Operator ${randomUUID().slice(0, 8)}`,
      type: "hotel",
      gtaLicenceNo: `TEST-${randomUUID().slice(0, 12).toUpperCase()}`,
      licenceExpiry: options.licenceExpiry ?? daysFromToday(365),
      region: "Volta",
      status: options.status ?? "draft",
    },
  });
  ctx.operatorIds.add(operator.id);
  if (options.staffUserId) {
    await ctx.db.user.update({
      where: { id: options.staffUserId },
      data: { role: "operator_staff", operatorId: operator.id },
    });
  }
  if (options.withDocuments) {
    for (const kind of ["licence", "registration_certificate", "signatory_id"] as const) {
      const fileKey = `operators/${operator.id}/documents/${randomUUID()}`;
      await ctx.services.files.put(fileKey, SAMPLE_PDF, "application/pdf");
      await ctx.db.operatorDocument.create({
        data: {
          operatorId: operator.id,
          kind,
          fileKey,
          fileName: `${kind}.pdf`,
          contentType: "application/pdf",
          sizeBytes: SAMPLE_PDF.length,
          sha256: "0".repeat(64),
        },
      });
    }
  }
  return { id: operator.id };
}

/** Midnight UTC, this many days from today (negative for the past). */
export function daysFromToday(days: number): Date {
  const day = 24 * 60 * 60 * 1000;
  return new Date(Math.floor(Date.now() / day) * day + days * day);
}

export const SAMPLE_PDF = Buffer.from("%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
export const SAMPLE_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

/** A multipart/form-data body with one file, for app.inject(). */
export function multipartFile(
  data: Buffer,
  fileName: string,
  contentType = "application/octet-stream",
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = `----test${randomUUID().replace(/-/g, "")}`;
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, data, tail]),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}
