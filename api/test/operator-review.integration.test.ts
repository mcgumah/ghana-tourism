import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createOperator,
  createUser,
  daysFromToday,
  integration,
  multipartFile,
  SAMPLE_PDF,
  sessionCookie,
  startTestApp,
  type TestContext,
} from "./support/integration.js";

describe.skipIf(!integration)("operator review and who may list", () => {
  let ctx: TestContext;
  let adminId: string;

  beforeAll(async () => {
    ctx = await startTestApp();
    adminId = (await createUser(ctx, "admin")).id;
  });
  afterAll(async () => {
    await ctx.close();
  });

  const adminCookie = () => sessionCookie(ctx, adminId, { mfaVerified: true });

  async function decide(operatorId: string, decision: string, reason?: string) {
    return ctx.app.inject({
      method: "POST",
      url: `/admin/operators/${operatorId}/decision`,
      headers: { cookie: await adminCookie() },
      payload: { decision, ...(reason === undefined ? {} : { reason }) },
    });
  }

  /** A staff member and their business, in the given status with all documents. */
  async function operatorWithStaff(
    status: "draft" | "pending" | "verified" | "suspended" = "pending",
    licenceExpiry?: Date,
  ) {
    const staff = await createUser(ctx, "visitor");
    const operator = await createOperator(ctx, {
      status,
      licenceExpiry,
      staffUserId: staff.id,
      withDocuments: true,
    });
    return { staff, operator, cookie: await sessionCookie(ctx, staff.id) };
  }

  async function publicListingIds(query = ""): Promise<string[]> {
    const res = await ctx.app.inject({ method: "GET", url: `/listings${query}` });
    expect(res.statusCode).toBe(200);
    return res.json().listings.map((listing: { id: string }) => listing.id);
  }

  async function newListing(cookie: string, region = "Volta") {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/operator/listings",
      headers: { cookie },
      payload: {
        kind: "room",
        title: "Lagoon view room",
        description: "A double room facing the Keta lagoon, breakfast included.",
        region,
        location: "Keta",
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().listing.id as string;
  }

  const publish = (cookie: string, id: string) =>
    ctx.app.inject({
      method: "POST",
      url: `/operator/listings/${id}/publish`,
      headers: { cookie },
    });

  describe("the review queue", () => {
    it("lists operators by status, oldest submission first, with counts", async () => {
      const older = await createOperator(ctx, { status: "pending" });
      const newer = await createOperator(ctx, { status: "pending" });
      await ctx.db.operator.update({
        where: { id: older.id },
        data: { submittedAt: new Date("2000-01-01") },
      });
      await ctx.db.operator.update({
        where: { id: newer.id },
        data: { submittedAt: new Date("2000-01-02") },
      });

      const res = await ctx.app.inject({
        method: "GET",
        url: "/admin/operators?status=pending",
        headers: { cookie: await adminCookie() },
      });
      expect(res.statusCode).toBe(200);
      const ids = res.json().operators.map((operator: { id: string }) => operator.id);
      expect(ids.indexOf(older.id)).toBeLessThan(ids.indexOf(newer.id));
      expect(ids.indexOf(older.id)).toBe(0);
      expect(res.json().counts.pending).toBeGreaterThanOrEqual(2);
    });

    it("shows an operator's documents, staff and decision history", async () => {
      const { operator, staff } = await operatorWithStaff("pending");
      await decide(operator.id, "request_info", "The licence scan is blurred.");

      const res = await ctx.app.inject({
        method: "GET",
        url: `/admin/operators/${operator.id}`,
        headers: { cookie: await adminCookie() },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.operator.status).toBe("info_requested");
      expect(body.documentHistory).toHaveLength(3);
      expect(body.staff.map((s: { id: string }) => s.id)).toEqual([staff.id]);
      expect(body.reviews).toEqual([
        expect.objectContaining({
          decision: "request_info",
          fromStatus: "pending",
          toStatus: "info_requested",
          reason: "The licence scan is blurred.",
          reviewer: { id: adminId, name: null },
        }),
      ]);
    });

    it("records every time an admin opens a document", async () => {
      const { operator } = await operatorWithStaff("pending");
      const document = await ctx.db.operatorDocument.findFirstOrThrow({
        where: { operatorId: operator.id, kind: "signatory_id" },
      });
      const res = await ctx.app.inject({
        method: "GET",
        url: `/admin/operators/${operator.id}/documents/${document.id}/file`,
        headers: { cookie: await adminCookie() },
      });
      expect(res.statusCode).toBe(200);
      expect(res.rawPayload.equals(SAMPLE_PDF)).toBe(true);

      const audit = await ctx.db.auditLog.findMany({
        where: { entityId: operator.id, action: "operator.document_viewed" },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        actorId: adminId,
        after: { documentId: document.id, kind: "signatory_id" },
      });

      // A document ID under the wrong operator is not found.
      const other = await createOperator(ctx);
      const wrong = await ctx.app.inject({
        method: "GET",
        url: `/admin/operators/${other.id}/documents/${document.id}/file`,
        headers: { cookie: await adminCookie() },
      });
      expect(wrong.statusCode).toBe(404);
    });
  });

  describe("decisions", () => {
    it("asks for more information, then approves after the operator resubmits", async () => {
      const { operator, cookie, staff } = await operatorWithStaff("pending");

      const noReason = await decide(operator.id, "request_info", "  ");
      expect(noReason.statusCode).toBe(400);
      expect(noReason.json().error.code).toBe("reason_required");

      const asked = await decide(operator.id, "request_info", "Upload a clearer licence.");
      expect(asked.statusCode).toBe(200);
      expect(asked.json().operator.status).toBe("info_requested");

      // The operator sees the reason; the text message does not carry it.
      const profile = await ctx.app.inject({
        method: "GET",
        url: "/operator/profile",
        headers: { cookie },
      });
      expect(profile.json().operator.reviewNote).toBe("Upload a clearer licence.");
      const text = ctx.sms.lastTo(staff.phone)?.message ?? "";
      expect(text).toMatch(/need more information/);
      expect(text).not.toMatch(/clearer/);

      const { payload, headers } = multipartFile(SAMPLE_PDF, "clearer-licence.pdf");
      const uploaded = await ctx.app.inject({
        method: "POST",
        url: "/operator/documents/licence",
        headers: { cookie, ...headers },
        payload,
      });
      expect(uploaded.statusCode).toBe(201);
      const resubmitted = await ctx.app.inject({
        method: "POST",
        url: "/operator/submit",
        headers: { cookie },
      });
      expect(resubmitted.json().operator.status).toBe("pending");

      const approved = await decide(operator.id, "approve");
      expect(approved.statusCode).toBe(200);
      expect(approved.json().operator).toMatchObject({
        status: "verified",
        canList: true,
        reviewNote: null,
      });
      expect(ctx.sms.lastTo(staff.phone)?.message).toMatch(/verified/);

      const unreviewed = await ctx.db.operatorDocument.count({
        where: { operatorId: operator.id, reviewedAt: null },
      });
      expect(unreviewed).toBe(0);

      const actions = (
        await ctx.db.auditLog.findMany({
          where: { entityId: operator.id, actorId: adminId },
          orderBy: { createdAt: "asc" },
        })
      ).map((entry) => entry.action);
      expect(actions).toEqual(["operator.request_info", "operator.approve"]);
      expect(await ctx.db.operatorReview.count({ where: { operatorId: operator.id } })).toBe(2);
    });

    it("refuses decisions that do not fit the operator's status", async () => {
      const draft = await createOperator(ctx, { status: "draft", withDocuments: true });
      expect((await decide(draft.id, "approve")).statusCode).toBe(409);

      const verified = await createOperator(ctx, { status: "verified", withDocuments: true });
      const again = await decide(verified.id, "approve");
      expect(again.statusCode).toBe(409);
      expect(again.json().error.code).toBe("invalid_transition");
      expect((await decide(verified.id, "reinstate", "No reason to")).statusCode).toBe(409);
    });

    it("refuses approval while documents are missing or the licence has expired", async () => {
      const noDocuments = await createOperator(ctx, { status: "pending" });
      const missing = await decide(noDocuments.id, "approve");
      expect(missing.statusCode).toBe(409);
      expect(missing.json().error.code).toBe("documents_missing");

      const expired = await createOperator(ctx, {
        status: "pending",
        withDocuments: true,
        licenceExpiry: daysFromToday(-1),
      });
      const res = await decide(expired.id, "approve");
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("licence_expired");
    });

    it("lets only one of two admins deciding at once succeed", async () => {
      const { id } = await createOperator(ctx, { status: "pending", withDocuments: true });
      const results = await Promise.all([
        decide(id, "approve"),
        decide(id, "reject", "Duplicate application."),
      ]);
      expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect(await ctx.db.operatorReview.count({ where: { operatorId: id } })).toBe(1);
    });

    it("makes a rejection final for the operator", async () => {
      const { operator, cookie } = await operatorWithStaff("pending");
      const rejected = await decide(operator.id, "reject", "The licence is not genuine.");
      expect(rejected.json().operator.status).toBe("rejected");

      const edit = await ctx.app.inject({
        method: "PATCH",
        url: "/operator/profile",
        headers: { cookie },
        payload: { legalName: "Another Try Ltd" },
      });
      expect(edit.statusCode).toBe(409);
      const submit = await ctx.app.inject({
        method: "POST",
        url: "/operator/submit",
        headers: { cookie },
      });
      expect(submit.statusCode).toBe(409);
    });

    it("rejects unknown decisions and operators", async () => {
      const { id } = await createOperator(ctx, { status: "pending" });
      expect((await decide(id, "delete")).statusCode).toBe(400);
      expect((await decide("00000000-0000-4000-8000-000000000000", "approve")).statusCode).toBe(
        404,
      );
    });
  });

  describe("who may list", () => {
    it("does not let an unverified operator publish", async () => {
      const { cookie } = await operatorWithStaff("pending");
      const id = await newListing(cookie);
      const res = await publish(cookie, id);
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("operator_not_verified");
      expect(await publicListingIds()).not.toContain(id);
    });

    it("lets a verified operator publish, and visitors see it", async () => {
      const { cookie } = await operatorWithStaff("verified");
      const id = await newListing(cookie, "Volta");
      const res = await publish(cookie, id);
      expect(res.statusCode).toBe(200);
      expect(res.json().listing).toMatchObject({ status: "published", visible: true });

      expect(await publicListingIds()).toContain(id);
      expect(await publicListingIds("?region=Volta&kind=room")).toContain(id);
      expect(await publicListingIds("?region=Ashanti")).not.toContain(id);
      const one = await ctx.app.inject({ method: "GET", url: `/listings/${id}` });
      expect(one.statusCode).toBe(200);
      expect(one.json().listing.operatorName).toMatch(/^Test Operator/);

      const unpublished = await ctx.app.inject({
        method: "POST",
        url: `/operator/listings/${id}/unpublish`,
        headers: { cookie },
      });
      expect(unpublished.json().listing.status).toBe("draft");
      expect(await publicListingIds()).not.toContain(id);
    });

    it("hides listings the day the licence expires, with nothing to run", async () => {
      const { cookie, operator } = await operatorWithStaff("verified");
      const id = await newListing(cookie);
      expect((await publish(cookie, id)).statusCode).toBe(200);
      expect(await publicListingIds()).toContain(id);

      // The licence ran out yesterday.
      await ctx.db.operator.update({
        where: { id: operator.id },
        data: { licenceExpiry: daysFromToday(-1) },
      });
      expect(await publicListingIds()).not.toContain(id);
      expect((await ctx.app.inject({ method: "GET", url: `/listings/${id}` })).statusCode).toBe(
        404,
      );

      const own = await ctx.app.inject({
        method: "GET",
        url: "/operator/listings",
        headers: { cookie },
      });
      expect(own.json().block.code).toBe("licence_expired");
      expect(own.json().listings[0]).toMatchObject({ status: "published", visible: false });

      const second = await newListing(cookie);
      const res = await publish(cookie, second);
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe("licence_expired");
    });

    it("keeps a licence valid through its last day", async () => {
      const { cookie } = await operatorWithStaff("verified", daysFromToday(0));
      const id = await newListing(cookie);
      expect((await publish(cookie, id)).statusCode).toBe(200);
      expect(await publicListingIds()).toContain(id);
    });

    it("hides a suspended operator's listings and shows them again on reinstatement", async () => {
      const { cookie, operator } = await operatorWithStaff("verified");
      const id = await newListing(cookie);
      await publish(cookie, id);

      expect((await decide(operator.id, "suspend", "Complaints under review.")).statusCode).toBe(
        200,
      );
      expect(await publicListingIds()).not.toContain(id);

      expect((await decide(operator.id, "reinstate", "Complaints resolved.")).statusCode).toBe(200);
      expect(await publicListingIds()).toContain(id);
    });

    it("sends a verified operator back to review when they change their details", async () => {
      const { cookie, operator } = await operatorWithStaff("verified");
      const id = await newListing(cookie);
      await publish(cookie, id);

      const res = await ctx.app.inject({
        method: "PATCH",
        url: "/operator/profile",
        headers: { cookie },
        payload: { licenceExpiry: daysFromToday(700).toISOString().slice(0, 10) },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().operator).toMatchObject({ status: "draft", canList: false });
      expect(await publicListingIds()).not.toContain(id);

      const audit = await ctx.db.auditLog.findFirstOrThrow({
        where: { entityId: operator.id, action: "operator.updated" },
      });
      expect(audit.before).toMatchObject({ status: "verified" });
      expect(audit.after).toMatchObject({ status: "draft" });
    });

    it("never lets staff touch another operator's listings", async () => {
      const first = await operatorWithStaff("verified");
      const second = await operatorWithStaff("verified");
      const id = await newListing(first.cookie);
      expect((await publish(second.cookie, id)).statusCode).toBe(404);
    });
  });
});
