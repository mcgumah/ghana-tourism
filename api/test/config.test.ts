import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/lib/config.js";

const valid = {
  DATABASE_URL: "postgresql://tourism:tourism@localhost:5432/tourism",
  REDIS_URL: "redis://localhost:6379",
  CORS_ORIGIN: "http://localhost:3000, https://demo.example.com",
};

describe("loadConfig", () => {
  it("applies defaults and splits CORS origins", () => {
    const config = loadConfig(valid);
    expect(config.PORT).toBe(4000);
    expect(config.NODE_ENV).toBe("development");
    expect(config.CORS_ORIGIN).toEqual(["http://localhost:3000", "https://demo.example.com"]);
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
    expect(() => loadConfig({})).toThrow(/DATABASE_URL.*REDIS_URL.*CORS_ORIGIN/);
  });
});
