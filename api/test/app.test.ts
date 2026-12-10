import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { AppError } from "../src/lib/errors.js";
import type { HealthCheck } from "../src/modules/health/routes.js";

const ok: HealthCheck = async () => "ok";
const down: HealthCheck = async () => {
  throw new Error("connection refused");
};

let app: FastifyInstance | undefined;

async function makeApp(checks: Record<string, HealthCheck> = { database: ok, redis: ok }) {
  app = await buildApp({
    corsOrigins: ["http://localhost:3000"],
    healthChecks: checks,
    version: "0.0.0-test",
  });
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("GET /health", () => {
  it("returns 200 when every dependency is reachable", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: "ok",
      version: "0.0.0-test",
      checks: { database: "ok", redis: "ok" },
    });
  });

  it("returns 503 and names the failing dependency", async () => {
    const res = await (
      await makeApp({ database: ok, redis: down })
    ).inject({
      method: "GET",
      url: "/health",
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: "degraded",
      checks: { database: "ok", redis: "error" },
    });
  });

  it("does not leak error details from a failing check", async () => {
    const res = await (await makeApp({ database: down })).inject({ method: "GET", url: "/health" });
    expect(res.body).not.toContain("connection refused");
  });
});

describe("GET /health/live", () => {
  it("returns 200 even when dependencies are down", async () => {
    const res = await (
      await makeApp({ database: down })
    ).inject({ method: "GET", url: "/health/live" });
    expect(res.statusCode).toBe(200);
  });
});

describe("request IDs", () => {
  it("generates a request ID and returns it in a header", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/health/live" });
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reuses a well-formed incoming request ID", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "GET",
      url: "/health/live",
      headers: { "x-request-id": "trace-abc12345" },
    });
    expect(res.headers["x-request-id"]).toBe("trace-abc12345");
  });

  it("replaces a malformed incoming request ID", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "GET",
      url: "/health/live",
      headers: { "x-request-id": "<script>alert(1)</script>" },
    });
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("errors", () => {
  it("returns a structured 404 for unknown routes", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe("not_found");
    expect(body.error.requestId).toBe(res.headers["x-request-id"]);
  });

  it("passes known errors through with their status and code", async () => {
    const instance = await makeApp();
    instance.get("/boom-known", { config: { access: "public" } }, async () => {
      throw new AppError(409, "slot_full", "This slot is fully booked.");
    });
    const res = await instance.inject({ method: "GET", url: "/boom-known" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({
      code: "slot_full",
      message: "This slot is fully booked.",
    });
  });

  it("hides the details of unexpected errors", async () => {
    const instance = await makeApp();
    instance.get("/boom", { config: { access: "public" } }, async () => {
      throw new Error("database password is hunter2");
    });
    const res = await instance.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe("internal_error");
    expect(res.body).not.toContain("hunter2");
  });
});

describe("security headers", () => {
  it("sets helmet headers and a strict content security policy", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/health/live" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
  });

  it("allows the configured web origin only", async () => {
    const instance = await makeApp();
    const allowed = await instance.inject({
      method: "GET",
      url: "/health/live",
      headers: { origin: "http://localhost:3000" },
    });
    const blocked = await instance.inject({
      method: "GET",
      url: "/health/live",
      headers: { origin: "https://evil.example" },
    });
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
