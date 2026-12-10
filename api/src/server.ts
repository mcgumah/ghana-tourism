import "dotenv/config";
import { createRequire } from "node:module";
import { buildApp } from "./app.js";
import { loadConfig } from "./lib/config.js";
import { createFileStore, createServices } from "./lib/create-services.js";
import { FakeSmsSender } from "./lib/sms.js";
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

  const files = createFileStore(config);
  if (config.NODE_ENV !== "production") {
    // Local and demo storage starts empty. Production buckets are created by hand.
    await files.ensureBucket().catch(() => {
      // The health check reports storage as down; the API still starts.
    });
  }

  const services = createServices(config, prisma, redis, { files });
  const devOutbox =
    config.NODE_ENV === "development" && services.sms instanceof FakeSmsSender
      ? services.sms
      : undefined;

  const app = await buildApp({
    logger: loggerOptions(config),
    corsOrigins: config.CORS_ORIGIN,
    version,
    healthChecks: {
      database: () => prisma.$queryRaw`SELECT 1`,
      redis: () => redis.ping(),
      storage: () => files.check(),
    },
    services,
    devOutbox,
  });
  if (devOutbox) {
    app.log.info(
      `SMS is not sent in development. Read codes at http://localhost:${config.PORT}/dev/outbox`,
    );
  }

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down");
    await app.close();
    await prisma.$disconnect();
    redis.disconnect();
    files.destroy();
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
