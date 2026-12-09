import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { errorHandler, notFoundHandler } from "./lib/errors.js";
import { genRequestId, REQUEST_ID_HEADER } from "./lib/request-id.js";
import { healthRoutes, type HealthCheck } from "./modules/health/routes.js";

export interface AppOptions {
  logger?: FastifyServerOptions["logger"];
  corsOrigins: string[];
  healthChecks: Record<string, HealthCheck>;
  version: string;
}

/**
 * Builds the API without starting it. Dependencies are passed in,
 * so tests can build the app with fakes and use app.inject().
 */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    genReqId: genRequestId,
    requestIdLogLabel: "requestId",
    bodyLimit: 1024 * 1024,
    trustProxy: true,
  });

  app.addHook("onRequest", async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  await app.register(cors, {
    origin: options.corsOrigins,
    credentials: true,
  });

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  await app.register(healthRoutes, { checks: options.healthChecks, version: options.version });

  return app;
}
