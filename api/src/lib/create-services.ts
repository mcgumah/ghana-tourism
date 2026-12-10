import type { Redis } from "ioredis";
import { OtpService } from "../modules/auth/otp.js";
import { SessionService } from "../modules/auth/sessions.js";
import type { Config } from "./config.js";
import type { Db } from "./prisma.js";
import type { Services } from "./services.js";
import { ArkeselSmsSender, FakeSmsSender, type SmsSender } from "./sms.js";
import { S3FileStore, type FileStore } from "./storage.js";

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

type StorageConfig = Pick<
  Config,
  | "STORAGE_ENDPOINT"
  | "STORAGE_REGION"
  | "STORAGE_ACCESS_KEY_ID"
  | "STORAGE_SECRET_ACCESS_KEY"
  | "STORAGE_BUCKET"
  | "STORAGE_FORCE_PATH_STYLE"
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

export function createFileStore(config: StorageConfig): S3FileStore {
  return new S3FileStore({
    endpoint: config.STORAGE_ENDPOINT,
    region: config.STORAGE_REGION,
    accessKeyId: config.STORAGE_ACCESS_KEY_ID,
    secretAccessKey: config.STORAGE_SECRET_ACCESS_KEY,
    bucket: config.STORAGE_BUCKET,
    forcePathStyle: config.STORAGE_FORCE_PATH_STYLE,
  });
}

export function createServices(
  config: ServiceConfig,
  db: Db,
  redis: Redis,
  deps: { files: FileStore; sms?: SmsSender },
): Services {
  return {
    db,
    redis,
    sms: deps.sms ?? createSmsSender(config),
    files: deps.files,
    sessions: new SessionService(db, config.SESSION_TTL_DAYS),
    otp: new OtpService(redis, config.OTP_SECRET),
    settings: {
      appName: APP_NAME,
      mfaEncryptionKey: config.MFA_ENCRYPTION_KEY,
      cookieSecure: config.COOKIE_SECURE,
    },
  };
}
