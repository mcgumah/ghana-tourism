import { z } from "zod";

const base64Key32 = z.string().refine((value) => Buffer.from(value, "base64").length === 32, {
  message: "must be 32 random bytes, base64-encoded (openssl rand -base64 32)",
});

/** An optional setting. "KEY=" (empty) in a .env file counts as not set. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const ConfigSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    HOST: z.string().min(1).default("0.0.0.0"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    CORS_ORIGIN: z
      .string()
      .min(1)
      .transform((value) =>
        value
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),

    // ---- Accounts and sessions (M1) ----
    // Key for hashing one-time codes before they are stored. Codes themselves are never stored.
    OTP_SECRET: z.string().min(32, "must be at least 32 characters (openssl rand -base64 32)"),
    // Key for encrypting authenticator secrets at rest.
    MFA_ENCRYPTION_KEY: base64Key32,
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    // Secure cookies need HTTPS; browsers treat http://localhost as secure too.
    COOKIE_SECURE: z.stringbool().default(true),

    // ---- SMS ----
    // "fake" keeps messages in memory (tests and local development); never allowed in production.
    SMS_PROVIDER: z.enum(["fake", "arkesel"]).default("fake"),
    ARKESEL_API_KEY: optional(z.string().min(1)),
    ARKESEL_SENDER_ID: optional(z.string().min(1).max(11)),
    // Sandbox mode: Arkesel accepts the request but delivers nothing and charges nothing.
    ARKESEL_SANDBOX: z.stringbool().default(true),

    // ---- Private file storage (M2) ----
    // Any S3-compatible store. Locally and on the demo VPS: SeaweedFS from docker-compose.yml.
    STORAGE_ENDPOINT: optional(z.url({ protocol: /^https?$/ })),
    STORAGE_REGION: z.string().min(1).default("us-east-1"),
    STORAGE_ACCESS_KEY_ID: z.string().min(1),
    STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
    STORAGE_BUCKET: z.string().min(3).max(63).default("tourism-private"),
    // SeaweedFS and most self-hosted stores need path-style URLs.
    STORAGE_FORCE_PATH_STYLE: z.stringbool().default(true),
  })
  .superRefine((config, ctx) => {
    if (config.NODE_ENV === "production" && config.SMS_PROVIDER === "fake") {
      ctx.addIssue({
        code: "custom",
        path: ["SMS_PROVIDER"],
        message: "the fake SMS sender cannot be used in production",
      });
    }
    if (config.SMS_PROVIDER === "arkesel") {
      for (const key of ["ARKESEL_API_KEY", "ARKESEL_SENDER_ID"] as const) {
        if (!config[key]) {
          ctx.addIssue({ code: "custom", path: [key], message: "is required for Arkesel" });
        }
      }
    }
  });

export type Config = z.infer<typeof ConfigSchema>;

/**
 * Reads and validates configuration from environment variables.
 * Throws with a readable list of problems, so a misconfigured server never starts.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid configuration: ${problems}`);
  }
  return parsed.data;
}
