import "dotenv/config";
import { createRequire } from "node:module";
import { buildApp } from "./app.js";
import { loadConfig } from "./lib/config.js";
import { loggerOptions } from "./lib/logger.js";
import { createPrisma } from "./lib/prisma.js";
import { createRedis } from "./lib/redis.js";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

async function main(): Promise<void> {
  const config = loadConfig();
  const prisma = createPrisma(config.DATABASE_URL);
  const redis = createRedis(config.REDIS_URL);
  await redis.connect().catch(() => {
    // The health check reports Redis as down; the API still starts.
  });

  const app = await buildApp({
    logger: loggerOptions(config),
    corsOrigins: config.CORS_ORIGIN,
    version,
    healthChecks: {
      database: () => prisma.$queryRaw`SELECT 1`,
      redis: () => redis.ping(),
    },
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down");
    await app.close();
    await prisma.$disconnect();
    redis.disconnect();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: config.PORT, host: config.HOST });
}

main().catch((error: unknown) => {
  // The logger may not exist yet if configuration failed.
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
