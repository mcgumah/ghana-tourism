import type { Redis } from "ioredis";
import { OtpService } from "../modules/auth/otp.js";
import { SessionService } from "../modules/auth/sessions.js";
import type { Config } from "./config.js";
import type { Db } from "./prisma.js";
import type { Services } from "./services.js";
import { ArkeselSmsSender, FakeSmsSender, type SmsSender } from "./sms.js";

export const APP_NAME = "Ghana Tourism Platform";

type ServiceConfig = Pick<
  Config,
  | "NODE_ENV"
  | "OTP_SECRET"
  | "MFA_ENCRYPTION_KEY"
  | "SESSION_TTL_DAYS"
  | "COOKIE_SECURE"
  | "SMS_PROVIDER"
  | "ARKESEL_API_KEY"
  | "ARKESEL_SENDER_ID"
  | "ARKESEL_SANDBOX"
>;

export function createSmsSender(config: ServiceConfig): SmsSender {
  if (config.SMS_PROVIDER === "arkesel") {
    // loadConfig guarantees both are set when the provider is Arkesel.
    return new ArkeselSmsSender({
      apiKey: config.ARKESEL_API_KEY!,
      senderId: config.ARKESEL_SENDER_ID!,
      sandbox: config.ARKESEL_SANDBOX,
    });
  }
  return new FakeSmsSender();
}

export function createServices(
  config: ServiceConfig,
  db: Db,
  redis: Redis,
  sms: SmsSender = createSmsSender(config),
): Services {
  return {
    db,
    redis,
    sms,
    sessions: new SessionService(db, config.SESSION_TTL_DAYS),
    otp: new OtpService(redis, config.OTP_SECRET),
    settings: {
      appName: APP_NAME,
      mfaEncryptionKey: config.MFA_ENCRYPTION_KEY,
      cookieSecure: config.COOKIE_SECURE,
    },
  };
}
