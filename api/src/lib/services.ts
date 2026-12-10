import type { Redis } from "ioredis";
import type { OtpService } from "../modules/auth/otp.js";
import type { SessionService } from "../modules/auth/sessions.js";
import type { Db } from "./prisma.js";
import type { SmsSender } from "./sms.js";

/** Everything the account, admin and other data routes need. Built once in buildApp. */
export interface Services {
  db: Db;
  redis: Redis;
  sms: SmsSender;
  sessions: SessionService;
  otp: OtpService;
  settings: {
    appName: string;
    mfaEncryptionKey: string;
    cookieSecure: boolean;
  };
}
