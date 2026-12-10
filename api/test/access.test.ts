import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { Role, Session, User } from "../src/generated/prisma/client.js";
import { evaluateAccess, installAccessControl } from "../src/lib/access.js";
import type { ResolvedSession } from "../src/modules/auth/sessions.js";

function signedIn(role: Role, mfaVerified = false): ResolvedSession {
  return {
    user: { id: "u1", role, mfaEnabled: true } as User,
    session: { id: "s1", mfaVerified } as Session,
  };
}

describe("evaluateAccess", () => {
  it("lets anyone use public routes", () => {
    expect(evaluateAccess("public", null)).toBeNull();
  });

  it("refuses signed-out users everywhere else with 401", () => {
    for (const access of ["session", "signed_in", { roles: ["visitor"] }] as const) {
      expect(evaluateAccess(access, null)).toMatchObject({ status: 401, code: "unauthenticated" });
    }
  });

  it("lets an admin who has not passed the authenticator check finish sign-in only", () => {
    const pending = signedIn("admin", false);
    expect(evaluateAccess("session", pending)).toBeNull();
    expect(evaluateAccess("signed_in", pending)).toMatchObject({ code: "mfa_required" });
    expect(evaluateAccess({ roles: ["admin"] }, pending)).toMatchObject({
      status: 403,
      code: "mfa_required",
    });
  });

  it("treats agency_editor like admin for the authenticator check", () => {
    expect(evaluateAccess("signed_in", signedIn("agency_editor", false))).toMatchObject({
      code: "mfa_required",
    });
    expect(evaluateAccess("signed_in", signedIn("agency_editor", true))).toBeNull();
  });

  it("does not ask other roles for an authenticator", () => {
    expect(evaluateAccess("signed_in", signedIn("visitor", false))).toBeNull();
    expect(evaluateAccess({ roles: ["operator_staff"] }, signedIn("operator_staff"))).toBeNull();
  });

  it("refuses roles not on the list with 403", () => {
    expect(evaluateAccess({ roles: ["admin"] }, signedIn("visitor"))).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    expect(evaluateAccess({ roles: ["admin"] }, signedIn("admin", true))).toBeNull();
  });
});

describe("deny by default", () => {
  it("refuses to start when a route has no access rule", async () => {
    const app = Fastify();
    installAccessControl(app, { allowedOrigins: [] });
    // Fails at registration, so the server can never start with an unprotected route.
    expect(() => app.get("/forgotten", async () => "oops")).toThrow(
      /GET \/forgotten has no access rule/,
    );
    await app.close();
  });

  it("records every route's rule", async () => {
    const app = await buildApp({ corsOrigins: [], healthChecks: {}, version: "test" });
    expect(app.accessRules).toContainEqual({ method: "GET", url: "/health", access: "public" });
    await app.close();
  });
});

describe("cross-site requests", () => {
  async function appWithPost() {
    const app = await buildApp({
      corsOrigins: ["http://localhost:3000"],
      healthChecks: {},
      version: "test",
    });
    app.post("/echo", { config: { access: "public" } }, async () => ({ ok: true }));
    return app;
  }

  it("refuses state-changing requests from other sites", async () => {
    const app = await appWithPost();
    const res = await app.inject({
      method: "POST",
      url: "/echo",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      payload: "{}",
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("origin_not_allowed");
    await app.close();
  });

  it("accepts them from the web app", async () => {
    const app = await appWithPost();
    const res = await app.inject({
      method: "POST",
      url: "/echo",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      payload: "{}",
    });
    expect(res.statusCode).toBe(200);
    await app.close();
  });

  it("refuses plain-text bodies, which browsers send cross-site without a preflight", async () => {
    const app = await appWithPost();
    const res = await app.inject({
      method: "POST",
      url: "/echo",
      headers: { "content-type": "text/plain" },
      payload: "{}",
    });
    expect(res.statusCode).toBe(415);
    await app.close();
  });
});
