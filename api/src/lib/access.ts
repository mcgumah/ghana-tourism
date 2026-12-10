import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Role } from "../generated/prisma/client.js";
import {
  SESSION_COOKIE,
  type ResolvedSession,
  type SessionService,
} from "../modules/auth/sessions.js";
import { roleRequiresMfa } from "../modules/auth/totp.js";
import { AppError } from "./errors.js";

/**
 * Who may call a route. Every route must declare one in `config.access`, or the API
 * refuses to start. There is no default: access is denied unless a rule allows it.
 *
 * - "public": anyone, signed in or not.
 * - "session": any signed-in user, even one who has not yet passed the authenticator check.
 *   Only for the routes that complete sign-in: who am I, authenticator setup and check, sign out.
 * - "signed_in": any signed-in user who has completed sign-in.
 * - { roles }: signed-in users with one of these roles who have completed sign-in.
 */
export type Access = "public" | "session" | "signed_in" | { roles: readonly Role[] };

declare module "fastify" {
  interface FastifyContextConfig {
    access?: Access;
  }
  interface FastifyRequest {
    auth: ResolvedSession | null;
  }
  interface FastifyInstance {
    /** Every route and its access rule, for the permission tests. */
    accessRules: RouteRule[];
  }
}

export interface RouteRule {
  method: string;
  url: string;
  access: Access;
}

export type Denial = { status: 401 | 403; code: string; message: string };

/** Decides whether a request with this sign-in state may use a route. Null means allowed. */
export function evaluateAccess(access: Access, auth: ResolvedSession | null): Denial | null {
  if (access === "public") return null;
  if (!auth) {
    return { status: 401, code: "unauthenticated", message: "Sign in to continue." };
  }
  if (access === "session") return null;

  if (roleRequiresMfa(auth.user.role) && !auth.session.mfaVerified) {
    return {
      status: 403,
      code: "mfa_required",
      message: "Confirm your sign-in with your authenticator app.",
    };
  }
  if (access === "signed_in") return null;

  if (!access.roles.includes(auth.user.role)) {
    return { status: 403, code: "forbidden", message: "You do not have access to this." };
  }
  return null;
}

/** The signed-in user. Use in handlers of routes that are not "public". */
export function requireAuth(request: FastifyRequest): ResolvedSession {
  if (!request.auth) throw new AppError(401, "unauthenticated", "Sign in to continue.");
  return request.auth;
}

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface AccessControlOptions {
  sessions?: SessionService;
  /** Browser origins allowed to send state-changing requests. */
  allowedOrigins: string[];
}

/**
 * Installs deny-by-default access control on the root instance. Must run before any route
 * is registered and after @fastify/cookie.
 */
export function installAccessControl(app: FastifyInstance, options: AccessControlOptions): void {
  const rules: RouteRule[] = [];
  app.decorate("accessRules", rules);
  app.decorateRequest("auth", null);

  app.addHook("onRoute", (route) => {
    const access = route.config?.access;
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    if (!access) {
      throw new Error(
        `Route ${methods.join(",")} ${route.url} has no access rule. Add config.access.`,
      );
    }
    for (const method of methods) rules.push({ method, url: route.url, access });
  });

  app.addHook("onRequest", async (request) => {
    // Cross-site request forgery: a browser always sends Origin on these requests,
    // so refuse any that come from a site we do not serve.
    const origin = request.headers.origin;
    if (STATE_CHANGING.has(request.method) && origin && !options.allowedOrigins.includes(origin)) {
      throw new AppError(403, "origin_not_allowed", "Requests from this site are not allowed.");
    }

    const token = request.cookies[SESSION_COOKIE];
    if (token && options.sessions) {
      request.auth = await options.sessions.resolve(token);
    }

    // Unknown URLs have no rule; the not-found handler answers them.
    const access = request.routeOptions.config?.access;
    if (!access) return;
    const denial = evaluateAccess(access, request.auth);
    if (denial) throw new AppError(denial.status, denial.code, denial.message);
  });
}
