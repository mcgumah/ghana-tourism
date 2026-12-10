import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { installAccessControl } from "./lib/access.js";
import { errorHandler, notFoundHandler } from "./lib/errors.js";
import { genRequestId, REQUEST_ID_HEADER } from "./lib/request-id.js";
import type { Services } from "./lib/services.js";
import type { FakeSmsSender } from "./lib/sms.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { areaRoutes } from "./modules/areas/routes.js";
import { authRoutes } from "./modules/auth/routes.js";
import { devRoutes } from "./modules/dev/routes.js";
import { healthRoutes, type HealthCheck } from "./modules/health/routes.js";
import { listingRoutes } from "./modules/listings/routes.js";
import { meRoutes } from "./modules/me/routes.js";
import { adminOperatorRoutes } from "./modules/operators/admin-routes.js";
import { operatorRoutes } from "./modules/operators/routes.js";

export interface AppOptions {
  logger?: FastifyServerOptions["logger"];
  corsOrigins: string[];
  healthChecks: Record<string, HealthCheck>;
  version: string;
  /** Database, Redis, SMS and storage. Without them only the health routes are served (unit tests). */
  services?: Services;
  /** Serve the development outbox for this fake sender. Development only. */
  devOutbox?: FakeSmsSender;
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

  // JSON only. Plain-text bodies can be sent cross-site without a CORS preflight.
  app.removeContentTypeParser("text/plain");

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
  await app.register(cookie);

  // Deny by default: from here on, every route must declare who may call it.
  installAccessControl(app, {
    sessions: options.services?.sessions,
    allowedOrigins: options.corsOrigins,
  });

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  await app.register(healthRoutes, { checks: options.healthChecks, version: options.version });

  const services = options.services;
  if (services) {
    await app.register(async (scope) => authRoutes(scope, services));
    await app.register(async (scope) => meRoutes(scope, services));
    await app.register(async (scope) => adminRoutes(scope, services));
    await app.register(async (scope) => operatorRoutes(scope, services));
    await app.register(async (scope) => adminOperatorRoutes(scope, services));
    await app.register(async (scope) => listingRoutes(scope, services));
    await app.register(areaRoutes);
  }
  const outbox = options.devOutbox;
  if (outbox) {
    await app.register(async (scope) => devRoutes(scope, outbox));
  }

  return app;
}
