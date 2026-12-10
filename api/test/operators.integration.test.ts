import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createOperator,
  createUser,
  daysFromToday,
  integration,
  multipartFile,
  SAMPLE_PDF,
  SAMPLE_PNG,
  sessionCookie,
  startTestApp,
  type TestContext,
} from "./support/integration.js";

function details(overrides: Record<string, unknown> = {}) {
  return {
    legalName: "Keta Lagoon Lodge Ltd",
    type: "hotel",
    gtaLicenceNo: `GTA/VR/${Math.random().toString(36).slice(2, 10)}`,
    licenceExpiry: daysFromToday(200).toISOString().slice(0, 10),
    region: "Volta",
    ...overrides,
  };
}

describe.skipIf(!integration)("operator registration and documents", () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await startTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  /** A visitor who has registered a business, with their cookie. */
  async function registered(overrides: Record<string, unknown> = {}) {
    const user = await createUser(ctx, "visitor");
    const cookie = await sessionCookie(ctx, user.id);
    const res = await ctx.app.inject({
      method: "POST",
      url: "/operator/register",
      headers: { cookie },
      payload: details(overrides),
    });
    expect(res.statusCode, res.body).toBe(201);
    return { user, cookie, operator: res.json().operator };
  }

  async function upload(cookie: string, kind: string, data: Buffer, name: string, type?: string) {
    const { payload, headers } = multipartFile(data, name, type);
    return ctx.app.inject({
      method: "POST",
      url: `/operator/documents/${kind}`,
      headers: { cookie, ...headers },
      payload,
    });
  }

  describe("registering", () => {
    it("turns a visitor into the first staff member of a draft business", async () => {
      const { user, cookie, operator } = await registered({ gtaLicenceNo: " gta/vr/ lower1 " });
      expect(operator).toMatchObject({
        status: "draft",
        gtaLicenceNo: "GTA/VR/ LOWER1",
        region: "Volta",
        canList: false,
        licenceValid: true,
        missingDocuments: ["licence", "registration_certificate", "signatory_id"],
      });

      const me = await ctx.app.inject({ method: "GET", url: "/auth/me", headers: { cookie } });
      expect(me.json().user.role).toBe("operator_staff");

      const audit = await ctx.db.auditLog.findMany({ where: { actorId: user.id } });
      expect(audit.map((entry) => entry.action).sort()).toEqual([
        "operator.registered",
        "user.role_changed",
      ]);
    });

    it("lets an account register only one business", async () => {
      const { cookie } = await registered();
      const again = await ctx.app.inject({
        method: "POST",
        url: "/operator/register",
        headers: { cookie },
        payload: details(),
      });
      expect(again.statusCode).toBe(409);
      expect(again.json().error.code).toBe("cannot_register");
    });

    it("does not let staff accounts register a business", async () => {
      const admin = await createUser(ctx, "admin");
      const res = await ctx.app.inject({
        method: "POST",
        url: "/operator/register",
        headers: { cookie: await sessionCookie(ctx, admin.id, { mfaVerified: true }) },
        payload: details(),
      });
      expect(res.statusCode).toBe(409);
      const stillAdmin = await ctx.db.user.findUniqueOrThrow({ where: { id: admin.id } });
      expect(stillAdmin.role).toBe("admin");
    });

    it("refuses a licence number that is already registered", async () => {
      const { operator } = await registered();
      const other = await createUser(ctx, "visitor");
      const res = await ctx.app.inject({
        method: "POST",
        url: "/operator/register",
        headers: { cookie: await sessionCookie(ctx, other.id) },
        payload: details({ gtaLicenceNo: operator.gtaLicenceNo.toLowerCase() }),
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("licence_in_use");
      const user = await ctx.db.user.findUniqueOrThrow({ where: { id: other.id } });
      expect(user.role).toBe("visitor");
    });

    it("refuses an expired licence, an unknown region and missing fields", async () => {
      const user = await createUser(ctx, "visitor");
      const cookie = await sessionCookie(ctx, user.id);
      const send = (payload: object) =>
        ctx.app.inject({ method: "POST", url: "/operator/register", headers: { cookie }, payload });

      const expired = await send(
        details({ licenceExpiry: daysFromToday(-1).toISOString().slice(0, 10) }),
      );
      expect(expired.statusCode).toBe(400);
      expect(expired.json().error.code).toBe("licence_expiry_invalid");
      expect((await send(details({ region: "Lagos" }))).statusCode).toBe(400);
      expect((await send({ legalName: "Only a name" })).statusCode).toBe(400);
    });
  });

  describe("documents", () => {
    it("stores a PDF under a random key and gives it back unchanged", async () => {
      const { cookie, operator } = await registered();
      const res = await upload(cookie, "licence", SAMPLE_PDF, "../My Licence.pdf", "image/png");
      expect(res.statusCode, res.body).toBe(201);
      const document = res.json().document;
      expect(document).toMatchObject({
        kind: "licence",
        fileName: "My Licence.pdf",
        // Detected from the bytes, not the type the browser claimed.
        contentType: "application/pdf",
        sizeBytes: SAMPLE_PDF.length,
      });

      const row = await ctx.db.operatorDocument.findUniqueOrThrow({ where: { id: document.id } });
      expect(row.fileKey).toBe(`operators/${operator.id}/documents/${document.id}`);
      expect(row.sha256).toBe(createHash("sha256").update(SAMPLE_PDF).digest("hex"));

      const file = await ctx.app.inject({
        method: "GET",
        url: `/operator/documents/${document.id}/file`,
        headers: { cookie },
      });
      expect(file.statusCode).toBe(200);
      expect(file.rawPayload.equals(SAMPLE_PDF)).toBe(true);
      expect(file.headers["content-type"]).toBe("application/pdf");
      expect(file.headers["content-disposition"]).toMatch(/^attachment; filename="My Licence.pdf"/);
      expect(file.headers["cache-control"]).toBe("private, no-store");
      expect(file.headers["x-content-type-options"]).toBe("nosniff");
    });

    it("shows images in the browser", async () => {
      const { cookie } = await registered();
      const res = await upload(cookie, "signatory_id", SAMPLE_PNG, "id.png");
      expect(res.statusCode).toBe(201);
      const file = await ctx.app.inject({
        method: "GET",
        url: `/operator/documents/${res.json().document.id}/file`,
        headers: { cookie },
      });
      expect(file.headers["content-type"]).toBe("image/png");
      expect(file.headers["content-disposition"]).toMatch(/^inline;/);
    });

    it("refuses files that are not PDF, JPEG or PNG, whatever they are called", async () => {
      const { cookie, operator } = await registered();
      const html = Buffer.from("<html><script>alert(1)</script></html>");
      const res = await upload(cookie, "licence", html, "licence.pdf", "application/pdf");
      expect(res.statusCode).toBe(415);
      expect(res.json().error.code).toBe("file_type_not_allowed");
      expect(await ctx.db.operatorDocument.count({ where: { operatorId: operator.id } })).toBe(0);
    });

    it("refuses files over 10 MB, empty files and requests that are not uploads", async () => {
      const { cookie } = await registered();
      const big = Buffer.concat([SAMPLE_PDF, Buffer.alloc(10 * 1024 * 1024)]);
      const tooBig = await upload(cookie, "licence", big, "big.pdf");
      expect(tooBig.statusCode).toBe(413);
      expect(tooBig.json().error.code).toBe("file_too_large");

      const empty = await upload(cookie, "licence", Buffer.alloc(0), "empty.pdf");
      expect(empty.statusCode).toBe(400);

      const json = await ctx.app.inject({
        method: "POST",
        url: "/operator/documents/licence",
        headers: { cookie },
        payload: { file: "not a file" },
      });
      expect(json.statusCode).toBe(415);

      const badKind = await upload(cookie, "passport", SAMPLE_PDF, "p.pdf");
      expect(badKind.statusCode).toBe(400);
    });

    it("holds the 10 MB limit exactly over a real network connection", async () => {
      // Exactly 10 MB is allowed; one byte more is not. Through the web app's proxy, a file 26
      // bytes over the limit once came through cut short to 10 MB, because the upload plugin can
      // miss its own limit. That needs the proxy to reproduce; this checks the edges over a socket.
      const { cookie, operator } = await registered();
      const address = await ctx.app.listen({ port: 0, host: "127.0.0.1" });
      const limit = 10 * 1024 * 1024;
      const pdfOfSize = (size: number) =>
        Buffer.concat([SAMPLE_PDF, Buffer.alloc(size - SAMPLE_PDF.length, 32)]);
      const send = async (data: Buffer) => {
        const form = new FormData();
        form.append("file", new Blob([data], { type: "application/pdf" }), "licence.pdf");
        const res = await fetch(`${address}/operator/documents/licence`, {
          method: "POST",
          headers: { cookie },
          body: form,
        });
        return {
          status: res.status,
          body: (await res.json()) as {
            document: { sizeBytes: number };
            error: { code: string };
          },
        };
      };

      const exact = await send(pdfOfSize(limit));
      expect(exact.status).toBe(201);
      expect(exact.body.document.sizeBytes).toBe(limit);
      for (const size of [limit + 1, limit + 26, limit + 64 * 1024]) {
        const res = await send(pdfOfSize(size));
        expect(res.status, `${size} bytes`).toBe(413);
        expect(res.body.error.code).toBe("file_too_large");
      }
      expect(await ctx.db.operatorDocument.count({ where: { operatorId: operator.id } })).toBe(1);
    });

    it("never shows one operator's documents to another", async () => {
      const first = await registered();
      const second = await registered();
      const res = await upload(first.cookie, "licence", SAMPLE_PDF, "licence.pdf");
      const file = await ctx.app.inject({
        method: "GET",
        url: `/operator/documents/${res.json().document.id}/file`,
        headers: { cookie: second.cookie },
      });
      expect(file.statusCode).toBe(404);
    });

    it("keeps old uploads and shows the newest", async () => {
      const { cookie, operator } = await registered();
      await upload(cookie, "licence", SAMPLE_PDF, "old.pdf");
      await upload(cookie, "licence", SAMPLE_PDF, "new.pdf");
      const profile = await ctx.app.inject({
        method: "GET",
        url: "/operator/profile",
        headers: { cookie },
      });
      const licences = profile
        .json()
        .operator.documents.filter((d: { kind: string }) => d.kind === "licence");
      expect(licences.map((d: { fileName: string }) => d.fileName)).toEqual(["new.pdf"]);
      expect(await ctx.db.operatorDocument.count({ where: { operatorId: operator.id } })).toBe(2);
    });
  });

  describe("sending for review", () => {
    it("needs every document first", async () => {
      const { cookie } = await registered();
      await upload(cookie, "licence", SAMPLE_PDF, "licence.pdf");
      const res = await ctx.app.inject({
        method: "POST",
        url: "/operator/submit",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatchObject({
        code: "documents_missing",
        details: { missing: ["registration_certificate", "signatory_id"] },
      });
    });

    it("locks the business while it is being reviewed", async () => {
      const { cookie } = await registered();
      for (const kind of ["licence", "registration_certificate", "signatory_id"]) {
        expect((await upload(cookie, kind, SAMPLE_PDF, `${kind}.pdf`)).statusCode).toBe(201);
      }
      const submitted = await ctx.app.inject({
        method: "POST",
        url: "/operator/submit",
        headers: { cookie },
      });
      expect(submitted.statusCode).toBe(200);
      expect(submitted.json().operator.status).toBe("pending");
      expect(submitted.json().operator.submittedAt).not.toBeNull();

      const edit = await ctx.app.inject({
        method: "PATCH",
        url: "/operator/profile",
        headers: { cookie },
        payload: { legalName: "Changed While Pending Ltd" },
      });
      expect(edit.statusCode).toBe(409);
      expect(edit.json().error.code).toBe("operator_locked");
      expect((await upload(cookie, "licence", SAMPLE_PDF, "late.pdf")).statusCode).toBe(409);

      const twice = await ctx.app.inject({
        method: "POST",
        url: "/operator/submit",
        headers: { cookie },
      });
      expect(twice.statusCode).toBe(409);
    });

    it("refuses a business whose licence has expired since registering", async () => {
      const user = await createUser(ctx, "visitor");
      await createOperator(ctx, {
        staffUserId: user.id,
        withDocuments: true,
        licenceExpiry: daysFromToday(-3),
      });
      const res = await ctx.app.inject({
        method: "POST",
        url: "/operator/submit",
        headers: { cookie: await sessionCookie(ctx, user.id) },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("licence_expired");
    });

    it("tells staff with no business to ask an admin", async () => {
      const staff = await createUser(ctx, "operator_staff");
      const res = await ctx.app.inject({
        method: "GET",
        url: "/operator/profile",
        headers: { cookie: await sessionCookie(ctx, staff.id) },
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe("no_operator");
    });
  });
});
