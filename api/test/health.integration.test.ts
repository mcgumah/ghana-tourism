import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createPrisma } from "../src/lib/prisma.js";
import { createRedis } from "../src/lib/redis.js";

// Runs against real Postgres and Redis when INTEGRATION=1 (CI sets this).
const enabled = process.env.INTEGRATION === "1";

describe.skipIf(!enabled)("health against real services", () => {
  const prisma = createPrisma(process.env.DATABASE_URL ?? "");
  const redis = createRedis(process.env.REDIS_URL ?? "");

  afterAll(async () => {
    await prisma.$disconnect();
    redis.disconnect();
  });

  it("reports the database and Redis as reachable", async () => {
    await redis.connect();
    const app = await buildApp({
      corsOrigins: [],
      version: "test",
      healthChecks: {
        database: () => prisma.$queryRaw`SELECT 1`,
        redis: () => redis.ping(),
      },
    });
    const res = await app.inject({ method: "GET", url: "/health" });
    await app.close();
    expect(res.statusCode).toBe(200);
    expect(res.json().checks).toEqual({ database: "ok", redis: "ok" });
  });

  it("has the seeded dataset catalogue", async () => {
    const count = await prisma.dataset.count();
    expect(count).toBeGreaterThanOrEqual(3);
  });
});
