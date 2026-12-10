import { describe, expect, it } from "vitest";
import { decisionMessage } from "../src/modules/operators/notify.js";
import {
  canList,
  checkExpiry,
  DateOnly,
  DECISIONS,
  EDITABLE_STATUSES,
  LicenceNumber,
  licenceValid,
  listableOperatorWhere,
  missingDocuments,
  OperatorDetails,
  startOfTodayUtc,
} from "../src/modules/operators/rules.js";
import { latestDocuments } from "../src/modules/operators/view.js";
import type { OperatorDocument } from "../src/generated/prisma/client.js";

const NOW = new Date("2027-03-15T14:30:00Z");
const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe("licence validity", () => {
  it("counts the expiry date itself as valid", () => {
    expect(licenceValid(date("2027-03-15"), NOW)).toBe(true);
    expect(licenceValid(date("2027-03-15"), new Date("2027-03-15T23:59:59Z"))).toBe(true);
  });

  it("is expired from the day after", () => {
    expect(licenceValid(date("2027-03-14"), NOW)).toBe(false);
    expect(licenceValid(date("2027-03-15"), new Date("2027-03-16T00:00:00Z"))).toBe(false);
  });

  it("starts today at midnight UTC", () => {
    expect(startOfTodayUtc(NOW).toISOString()).toBe("2027-03-15T00:00:00.000Z");
  });
});

describe("canList", () => {
  const valid = date("2028-01-01");

  it("allows only verified operators with a valid licence", () => {
    expect(canList({ status: "verified", licenceExpiry: valid }, NOW)).toBe(true);
    expect(canList({ status: "verified", licenceExpiry: date("2027-03-14") }, NOW)).toBe(false);
    for (const status of ["draft", "pending", "info_requested", "rejected", "suspended"] as const) {
      expect(canList({ status, licenceExpiry: valid }, NOW), status).toBe(false);
    }
  });

  it("matches the database filter", () => {
    expect(listableOperatorWhere(NOW)).toEqual({
      status: "verified",
      licenceExpiry: { gte: date("2027-03-15") },
    });
  });
});

describe("decisions", () => {
  it("approves, rejects or asks for more only while pending", () => {
    for (const decision of ["approve", "reject", "request_info"] as const) {
      expect(DECISIONS[decision].from).toEqual(["pending"]);
    }
    expect(DECISIONS.approve.to).toBe("verified");
    expect(DECISIONS.reject.to).toBe("rejected");
    expect(DECISIONS.request_info.to).toBe("info_requested");
  });

  it("suspends verified operators and reinstates suspended ones", () => {
    expect(DECISIONS.suspend).toMatchObject({ from: ["verified"], to: "suspended" });
    expect(DECISIONS.reinstate).toMatchObject({ from: ["suspended"], to: "verified" });
  });

  it("needs a reason for everything except approval", () => {
    const needReason = Object.entries(DECISIONS)
      .filter(([, rule]) => rule.reasonRequired)
      .map(([decision]) => decision);
    expect(needReason.sort()).toEqual(["reinstate", "reject", "request_info", "suspend"]);
  });

  it("never lets an operator edit while pending, rejected or suspended", () => {
    expect(EDITABLE_STATUSES).not.toContain("pending");
    expect(EDITABLE_STATUSES).not.toContain("rejected");
    expect(EDITABLE_STATUSES).not.toContain("suspended");
  });

  it("texts the decision without the reason", () => {
    const message = decisionMessage("Ghana Tourism Platform", "reject");
    expect(message).toBe(
      "Ghana Tourism Platform: your operator application was not approved. Sign in to see the details.",
    );
  });
});

describe("documents", () => {
  const doc = (kind: OperatorDocument["kind"], createdAt: string, id: string = kind) =>
    ({ id, kind, createdAt: new Date(createdAt) }) as OperatorDocument;

  it("lists the required documents still missing", () => {
    expect(missingDocuments([])).toEqual(["licence", "registration_certificate", "signatory_id"]);
    expect(missingDocuments([doc("licence", "2027-01-01")])).toEqual([
      "registration_certificate",
      "signatory_id",
    ]);
  });

  it("keeps only the newest upload of each kind", () => {
    const latest = latestDocuments([
      doc("licence", "2027-01-01", "old"),
      doc("licence", "2027-02-01", "new"),
      doc("signatory_id", "2027-01-15", "id"),
    ]);
    expect(latest.map((d) => d.id).sort()).toEqual(["id", "new"]);
  });
});

describe("input", () => {
  it("accepts real dates only", () => {
    expect(DateOnly.parse("2027-02-28").toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(DateOnly.safeParse("2027-02-30").success).toBe(false);
    expect(DateOnly.safeParse("28/02/2027").success).toBe(false);
  });

  it("tidies licence numbers and refuses odd characters", () => {
    expect(LicenceNumber.parse("  gta/acc/ 2027-001 ")).toBe("GTA/ACC/ 2027-001");
    expect(LicenceNumber.safeParse("ab").success).toBe(false);
    expect(LicenceNumber.safeParse("GTA<script>").success).toBe(false);
  });

  it("accepts only Ghana's regions", () => {
    const base = {
      legalName: "Volta Lodge Ltd",
      type: "hotel",
      gtaLicenceNo: "GTA-001",
      licenceExpiry: "2028-01-01",
    };
    expect(OperatorDetails.safeParse({ ...base, region: "Volta" }).success).toBe(true);
    expect(OperatorDetails.safeParse({ ...base, region: "Lagos" }).success).toBe(false);
  });

  it("refuses an expired or far-off expiry date", () => {
    expect(checkExpiry(date("2027-03-15"), NOW)).toBeNull();
    expect(checkExpiry(date("2027-03-14"), NOW)).toMatch(/expired/);
    expect(checkExpiry(date("2040-01-01"), NOW)).toMatch(/10 years/);
  });
});
