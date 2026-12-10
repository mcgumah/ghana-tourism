import type { Redis } from "ioredis";
import type { OtpService } from "../modules/auth/otp.js";
import type { SessionService } from "../modules/auth/sessions.js";
import type { Db } from "./prisma.js";
import type { SmsSender } from "./sms.js";
import type { FileStore } from "./storage.js";

/** Everything the account, admin and other data routes need. Built once in buildApp. */
export interface Services {
  db: Db;
  redis: Redis;
  sms: SmsSender;
  /** Private files: operator documents. */
  files: FileStore;
  sessions: SessionService;
  otp: OtpService;
  settings: {
    appName: string;
    mfaEncryptionKey: string;
    cookieSecure: boolean;
  };
}
