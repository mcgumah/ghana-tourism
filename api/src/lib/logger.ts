import type { FastifyServerOptions } from "fastify";
import type { Config } from "./config.js";

/** Structured JSON logs in production; readable logs in development. Secrets are redacted. */
export function loggerOptions(
  config: Pick<Config, "LOG_LEVEL" | "NODE_ENV">,
): FastifyServerOptions["logger"] {
  return {
    level: config.LOG_LEVEL,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        'res.headers["set-cookie"]',
        "*.password",
        "*.otp",
        "*.code",
        "*.token",
        "*.secret",
        "*.pin",
        "*.cardNumber",
      ],
      censor: "[redacted]",
    },
    ...(config.NODE_ENV === "development"
      ? { transport: { target: "pino-pretty", options: { translateTime: "SYS:HH:MM:ss" } } }
      : {}),
  };
}
