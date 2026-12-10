import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Session, User } from "../../generated/prisma/client.js";
import { requireAuth } from "../../lib/access.js";
import { writeAudit } from "../../lib/audit.js";
import { decrypt, encrypt } from "../../lib/crypto.js";
import { AppError } from "../../lib/errors.js";
import { PhoneSchema } from "../../lib/phone.js";
import { countHit } from "../../lib/rate-limit.js";
import type { Services } from "../../lib/services.js";
import { SmsDeliveryError } from "../../lib/sms.js";
import { OTP_TTL_SECONDS } from "./otp.js";
import { SESSION_COOKIE } from "./sessions.js";
import { checkTotp, newTotpSecret, roleRequiresMfa, totpUri } from "./totp.js";

const OtpRequestBody = z.object({ phone: PhoneSchema });
const OtpVerifyBody = z.object({
  phone: PhoneSchema,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
});
const TotpBody = z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") });

const MFA_MAX_ATTEMPTS = 5;
const MFA_WINDOW_SECONDS = 15 * 60;

/**
 * Where the user is in signing in:
 * - not_required: their role needs no authenticator.
 * - setup_required / required: they must set up, or enter a code from, their authenticator
 *   before the session can be used for anything else.
 * - verified: authenticator check passed for this session.
 */
export type MfaStatus = "not_required" | "setup_required" | "required" | "verified";

export function mfaStatus(user: User, session: Session): MfaStatus {
  if (!roleRequiresMfa(user.role)) return "not_required";
  if (session.mfaVerified) return "verified";
  return user.mfaEnabled ? "required" : "setup_required";
}

/** The account as the API shows it. Never includes secrets. */
export function publicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    role: user.role,
    mfaEnabled: user.mfaEnabled,
  };
}

export async function authRoutes(app: FastifyInstance, services: Services): Promise<void> {
  const { db, otp, sessions, sms, redis, settings } = services;

  function setSessionCookie(reply: FastifyReply, token: string): void {
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: settings.cookieSecure,
      sameSite: "lax",
      path: "/",
      maxAge: sessions.ttlSeconds,
    });
  }

  async function limitMfaAttempts(userId: string): Promise<void> {
    const count = await countHit(redis, `mfa:attempts:${userId}`, MFA_WINDOW_SECONDS);
    if (count > MFA_MAX_ATTEMPTS) {
      throw new AppError(429, "rate_limited", "Too many attempts. Try again in 15 minutes.");
    }
  }

  // ---- Phone and one-time code ----

  app.post(
    "/auth/otp/request",
    { config: { access: "public" } },
    async (request: FastifyRequest, reply) => {
      const { phone } = OtpRequestBody.parse(request.body);
      const code = await otp.issue(phone, request.ip);
      try {
        await sms.send(
          phone,
          `${code} is your ${settings.appName} sign-in code. It expires in 5 minutes. Never share it.`,
        );
      } catch (error) {
        request.log.error(
          { smsStatus: error instanceof SmsDeliveryError ? error.status : "unknown" },
          "Could not send sign-in code",
        );
        throw new AppError(502, "sms_failed", "We could not send the code. Try again shortly.");
      }
      // Same answer whether or not an account exists, so numbers cannot be probed.
      return reply.status(202).send({ status: "sent", expiresInSeconds: OTP_TTL_SECONDS });
    },
  );

  app.post("/auth/otp/verify", { config: { access: "public" } }, async (request, reply) => {
    const { phone, code } = OtpVerifyBody.parse(request.body);

    if (!(await otp.verify(phone, code, request.ip))) {
      const existing = await db.user.findUnique({ where: { phone }, select: { id: true } });
      await writeAudit(db, {
        actorId: existing?.id ?? null,
        action: "auth.sign_in_failed",
        // Keyed hash, so the log can link failures for one number without storing the number.
        entity: existing ? "User" : "Phone",
        entityId: existing?.id ?? otp.phoneRef(phone),
        after: { reason: "invalid_code" },
      });
      throw new AppError(401, "invalid_code", "That code is wrong or has expired.");
    }

    let user = await db.user.findUnique({ where: { phone } });
    if (!user) {
      user = await db.user.create({ data: { phone } });
      await writeAudit(db, {
        actorId: user.id,
        action: "auth.sign_up",
        entity: "User",
        entityId: user.id,
        after: { role: user.role },
      });
    }

    const token = await sessions.create(user.id);
    const resolved = await sessions.resolve(token);
    if (!resolved) throw new Error("Session vanished after creation");
    const mfa = mfaStatus(user, resolved.session);

    await writeAudit(db, {
      actorId: user.id,
      action: "auth.sign_in",
      entity: "User",
      entityId: user.id,
      after: { method: "phone_otp", mfa },
    });

    setSessionCookie(reply, token);
    return { user: publicUser(user), mfa };
  });

  // ---- Session ----

  app.get("/auth/me", { config: { access: "session" } }, async (request) => {
    const { user, session } = requireAuth(request);
    return { user: publicUser(user), mfa: mfaStatus(user, session) };
  });

  app.post("/auth/sign-out", { config: { access: "session" } }, async (request, reply) => {
    const { user, session } = requireAuth(request);
    await sessions.revoke(session.id);
    await writeAudit(db, {
      actorId: user.id,
      action: "auth.sign_out",
      entity: "User",
      entityId: user.id,
    });
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.status(204).send();
  });

  // ---- Authenticator app (admin and agency_editor) ----

  app.post("/auth/mfa/setup", { config: { access: "session" } }, async (request) => {
    const { user } = requireAuth(request);
    if (!roleRequiresMfa(user.role)) {
      throw new AppError(409, "mfa_not_required", "Your account does not use an authenticator.");
    }
    // Once set up, the authenticator can only be replaced by an admin reset. Otherwise a
    // session that has not passed the check could swap in a new authenticator and skip it.
    if (user.mfaEnabled) {
      throw new AppError(409, "mfa_already_enabled", "Your authenticator is already set up.");
    }

    const secret = newTotpSecret();
    await db.user.update({
      where: { id: user.id },
      data: { mfaSecretEnc: encrypt(settings.mfaEncryptionKey, secret), mfaLastTimeStep: null },
    });
    return {
      otpauthUri: totpUri(secret, settings.appName, user.phone ?? user.id),
      // Shown once, for typing into the app when the QR code cannot be scanned.
      secret,
    };
  });

  app.post("/auth/mfa/confirm", { config: { access: "session" } }, async (request) => {
    const { user, session } = requireAuth(request);
    const { code } = TotpBody.parse(request.body);
    if (user.mfaEnabled || !user.mfaSecretEnc) {
      throw new AppError(409, "mfa_setup_not_started", "Start authenticator setup first.");
    }
    await limitMfaAttempts(user.id);

    const step = await checkTotp(decrypt(settings.mfaEncryptionKey, user.mfaSecretEnc), code, null);
    if (step === null) {
      await writeAudit(db, {
        actorId: user.id,
        action: "auth.mfa_failed",
        entity: "User",
        entityId: user.id,
        after: { stage: "setup" },
      });
      throw new AppError(401, "invalid_code", "That code is wrong. Check your app and try again.");
    }

    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { mfaEnabled: true, mfaLastTimeStep: step },
      });
      await tx.session.update({ where: { id: session.id }, data: { mfaVerified: true } });
      await writeAudit(tx, {
        actorId: user.id,
        action: "auth.mfa_enabled",
        entity: "User",
        entityId: user.id,
        before: { mfaEnabled: false },
        after: { mfaEnabled: true },
      });
    });
    return { mfa: "verified" satisfies MfaStatus };
  });

  app.post("/auth/mfa/verify", { config: { access: "session" } }, async (request) => {
    const { user, session } = requireAuth(request);
    const { code } = TotpBody.parse(request.body);
    if (!user.mfaEnabled || !user.mfaSecretEnc) {
      throw new AppError(409, "mfa_not_set_up", "Set up your authenticator first.");
    }
    await limitMfaAttempts(user.id);

    const secret = decrypt(settings.mfaEncryptionKey, user.mfaSecretEnc);
    const step = await checkTotp(secret, code, user.mfaLastTimeStep);
    // Record the step only if no other request used it first, so a code works once.
    const accepted =
      step !== null &&
      (
        await db.user.updateMany({
          where: {
            id: user.id,
            OR: [{ mfaLastTimeStep: null }, { mfaLastTimeStep: { lt: step } }],
          },
          data: { mfaLastTimeStep: step },
        })
      ).count === 1;

    if (!accepted) {
      await writeAudit(db, {
        actorId: user.id,
        action: "auth.mfa_failed",
        entity: "User",
        entityId: user.id,
        after: { stage: "sign_in" },
      });
      throw new AppError(401, "invalid_code", "That code is wrong. Check your app and try again.");
    }

    await sessions.markMfaVerified(session.id);
    await writeAudit(db, {
      actorId: user.id,
      action: "auth.mfa_verified",
      entity: "User",
      entityId: user.id,
    });
    return { mfa: "verified" satisfies MfaStatus };
  });
}
