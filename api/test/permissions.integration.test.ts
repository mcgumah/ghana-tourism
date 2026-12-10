import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "../src/generated/prisma/client.js";
import {
  createUser,
  integration,
  sessionCookie,
  startTestApp,
  type TestContext,
} from "./support/integration.js";

/**
 * The permission matrix. Every route in the API must appear here with the people allowed to use
 * it, written out by hand rather than computed from the code under test. The test sends a request
 * to every route as every persona and checks it is allowed or refused exactly as listed.
 * A new route without an entry here fails the build.
 */
type Persona =
  | "anonymous"
  | "visitor"
  | "operator_staff"
  | "insights_viewer"
  | "agency_editor"
  | "admin"
  // Signed in with a phone code but not yet past the authenticator check:
  | "agency_editor_pending"
  | "admin_pending";

const PERSONAS: Persona[] = [
  "anonymous",
  "visitor",
  "operator_staff",
  "insights_viewer",
  "agency_editor",
  "admin",
  "agency_editor_pending",
  "admin_pending",
];

const EVERYONE = PERSONAS;
const ANY_SESSION = PERSONAS.filter((p) => p !== "anonymous");
const SIGNED_IN: Persona[] = [
  "visitor",
  "operator_staff",
  "insights_viewer",
  "agency_editor",
  "admin",
];

const MATRIX: Record<string, Persona[]> = {
  "GET /health": EVERYONE,
  "GET /health/live": EVERYONE,

  "POST /auth/otp/request": EVERYONE,
  "POST /auth/otp/verify": EVERYONE,
  "GET /auth/me": ANY_SESSION,
  "POST /auth/sign-out": ANY_SESSION,
  "POST /auth/mfa/setup": ANY_SESSION,
  "POST /auth/mfa/confirm": ANY_SESSION,
  "POST /auth/mfa/verify": ANY_SESSION,

  "PATCH /me": SIGNED_IN,
  "GET /me/consent": SIGNED_IN,
  "PUT /me/consent": SIGNED_IN,

  "GET /operator/overview": ["operator_staff", "admin"],
  "GET /data-editor/overview": ["agency_editor", "admin"],
  "GET /insights/overview": ["insights_viewer", "admin"],

  "GET /admin/overview": ["admin"],
  "GET /admin/users": ["admin"],
  "PATCH /admin/users/:id/role": ["admin"],
  "POST /admin/users/:id/mfa/reset": ["admin"],

  // Operator onboarding (M2). Any signed-in user may try to register; the handler then
  // refuses everyone but visitors with a 409, which is not an access denial.
  "POST /operator/register": SIGNED_IN,
  "GET /operator/profile": ["operator_staff"],
  "PATCH /operator/profile": ["operator_staff"],
  "POST /operator/documents/:kind": ["operator_staff"],
  "GET /operator/documents/:id/file": ["operator_staff"],
  "POST /operator/submit": ["operator_staff"],
  "GET /operator/listings": ["operator_staff"],
  "POST /operator/listings": ["operator_staff"],
  "POST /operator/listings/:id/publish": ["operator_staff"],
  "POST /operator/listings/:id/unpublish": ["operator_staff"],

  "GET /admin/operators": ["admin"],
  "GET /admin/operators/:id": ["admin"],
  "GET /admin/operators/:id/documents/:documentId/file": ["admin"],
  "POST /admin/operators/:id/decision": ["admin"],

  "GET /listings": EVERYONE,
  "GET /listings/:id": EVERYONE,
};

const DENIAL_CODES = new Set(["unauthenticated", "forbidden", "mfa_required"]);

describe.skipIf(!integration)("permission matrix", () => {
  let ctx: TestContext;
  const users = new Map<Persona, string>();

  beforeAll(async () => {
    ctx = await startTestApp();
    for (const persona of PERSONAS) {
      if (persona === "anonymous") continue;
      const role = persona.replace(/_pending$/, "") as Role;
      users.set(persona, (await createUser(ctx, role)).id);
    }
  });
  afterAll(async () => {
    await ctx.close();
  });

  async function cookieFor(persona: Persona): Promise<string | undefined> {
    if (persona === "anonymous") return undefined;
    // A fresh session per request, since some routes (sign-out) end the session.
    return sessionCookie(ctx, users.get(persona)!, {
      mfaVerified: !persona.endsWith("_pending"),
    });
  }

  it("lists every route in the API", () => {
    const routes = ctx.app.accessRules
      .filter((rule) => rule.method !== "HEAD")
      .map((rule) => `${rule.method} ${rule.url}`);
    expect(routes.sort()).toEqual(Object.keys(MATRIX).sort());
  });

  for (const [route, allowed] of Object.entries(MATRIX)) {
    const [method, path] = route.split(" ") as [string, string];

    it(`${route}`, async () => {
      const url = path.replace(/:\w+/g, () => randomUUID());
      for (const persona of PERSONAS) {
        const cookie = await cookieFor(persona);
        const res = await ctx.app.inject({
          method: method as "GET",
          url,
          headers: cookie ? { cookie } : {},
          ...(method === "GET" ? {} : { payload: {} }),
        });
        const code: string | undefined = res.body ? res.json()?.error?.code : undefined;
        const refused = DENIAL_CODES.has(code ?? "");

        const label = `${persona} → ${route} (${res.statusCode} ${code ?? ""})`;
        if (allowed.includes(persona)) {
          expect(refused, `${label} should be allowed`).toBe(false);
        } else {
          expect(refused, `${label} should be refused`).toBe(true);
          expect(res.statusCode, label).toBe(persona === "anonymous" ? 401 : 403);
        }
      }
    });
  }
});
