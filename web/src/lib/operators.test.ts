import { describe, expect, it } from "vitest";
import {
  DOCUMENT_KINDS,
  decisionsFor,
  editable,
  formatDate,
  formatSize,
  REGIONS,
  statusLabels,
  type OperatorStatus,
} from "./operators";

const STATUSES = Object.keys(statusLabels) as OperatorStatus[];

describe("operator wording and rules", () => {
  it("lets operators edit only while drafting, fixing or verified", () => {
    expect(STATUSES.filter(editable)).toEqual(["draft", "info_requested", "verified"]);
  });

  it("offers admins only the decisions the API allows", () => {
    expect(decisionsFor.pending).toEqual(["approve", "request_info", "reject"]);
    expect(decisionsFor.verified).toEqual(["suspend"]);
    expect(decisionsFor.suspended).toEqual(["reinstate"]);
    for (const status of ["draft", "info_requested", "rejected"] as const) {
      expect(decisionsFor[status]).toEqual([]);
    }
  });

  it("asks for the three required documents and knows all 16 regions", () => {
    expect(DOCUMENT_KINDS).toEqual(["licence", "registration_certificate", "signatory_id"]);
    expect(REGIONS).toHaveLength(16);
  });

  it("formats sizes and dates for people", () => {
    expect(formatSize(340 * 1024)).toBe("340 KB");
    expect(formatSize(200)).toBe("1 KB");
    expect(formatSize(1.25 * 1024 * 1024)).toBe("1.3 MB");
    expect(formatDate("2027-03-31")).toBe("31 March 2027");
    expect(formatDate("2027-03-31T23:30:00.000Z")).toBe("31 March 2027");
  });
});
