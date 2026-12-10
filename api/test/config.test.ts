import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/lib/config.js";

const valid = {
  DATABASE_URL: "postgresql://tourism:tourism@localhost:5432/tourism",
  REDIS_URL: "redis://localhost:6379",
  CORS_ORIGIN: "http://localhost:3000, https://demo.example.com",
  OTP_SECRET: "a".repeat(32),
  MFA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  STORAGE_ACCESS_KEY_ID: "tourism",
  STORAGE_SECRET_ACCESS_KEY: "tourism-dev-only",
};

describe("loadConfig", () => {
  it("applies defaults and splits CORS origins", () => {
    const config = loadConfig(valid);
    expect(config.PORT).toBe(4000);
    expect(config.NODE_ENV).toBe("development");
    expect(config.CORS_ORIGIN).toEqual(["http://localhost:3000", "https://demo.example.com"]);
    expect(config.SMS_PROVIDER).toBe("fake");
    expect(config.ARKESEL_SANDBOX).toBe(true);
    expect(config.COOKIE_SECURE).toBe(true);
  });

  it("coerces the port from a string", () => {
    expect(loadConfig({ ...valid, PORT: "8080" }).PORT).toBe(8080);
  });

  it("rejects a database URL that is not Postgres", () => {
    expect(() => loadConfig({ ...valid, DATABASE_URL: "mysql://x@localhost/db" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("lists every missing variable", () => {
    expect(() => loadConfig({})).toThrow(
      /DATABASE_URL.*REDIS_URL.*CORS_ORIGIN.*OTP_SECRET.*MFA_ENCRYPTION_KEY.*STORAGE_ACCESS_KEY_ID.*STORAGE_SECRET_ACCESS_KEY/,
    );
  });

  it("requires a 32-byte encryption key", () => {
    expect(() =>
      loadConfig({ ...valid, MFA_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }),
    ).toThrow(/MFA_ENCRYPTION_KEY/);
  });

  it("refuses the fake SMS sender in production", () => {
    expect(() => loadConfig({ ...valid, NODE_ENV: "production" })).toThrow(/SMS_PROVIDER/);
  });

  it("requires Arkesel's key and sender ID when Arkesel is chosen", () => {
    expect(() => loadConfig({ ...valid, SMS_PROVIDER: "arkesel" })).toThrow(
      /ARKESEL_API_KEY.*ARKESEL_SENDER_ID/,
    );
    const config = loadConfig({
      ...valid,
      SMS_PROVIDER: "arkesel",
      ARKESEL_API_KEY: "test-key",
      ARKESEL_SENDER_ID: "GhTourism",
      ARKESEL_SANDBOX: "false",
    });
    expect(config.ARKESEL_SANDBOX).toBe(false);
  });

  it("treats empty values, as in .env.example, as not set", () => {
    const config = loadConfig({ ...valid, ARKESEL_API_KEY: "", ARKESEL_SENDER_ID: "" });
    expect(config.ARKESEL_API_KEY).toBeUndefined();
    expect(() =>
      loadConfig({ ...valid, SMS_PROVIDER: "arkesel", ARKESEL_API_KEY: "", ARKESEL_SENDER_ID: "" }),
    ).toThrow(/ARKESEL_API_KEY: is required/);
  });

  it("rejects a sender ID longer than 11 characters", () => {
    expect(() =>
      loadConfig({
        ...valid,
        SMS_PROVIDER: "arkesel",
        ARKESEL_API_KEY: "test-key",
        ARKESEL_SENDER_ID: "GhanaTourismPlatform",
      }),
    ).toThrow(/ARKESEL_SENDER_ID/);
  });
});
