import { describe, expect, it } from "vitest";
import { canAccess, safeNext, signInComplete, type Me } from "./roles";

describe("canAccess", () => {
  it("gives each role its own area, and admins every area", () => {
    expect(canAccess("operator", "operator_staff")).toBe(true);
    expect(canAccess("insights", "insights_viewer")).toBe(true);
    expect(canAccess("dataEditor", "agency_editor")).toBe(true);
    for (const area of ["operator", "insights", "dataEditor", "admin"] as const) {
      expect(canAccess(area, "admin")).toBe(true);
      expect(canAccess(area, "visitor")).toBe(false);
    }
  });

  it("keeps roles out of each other's areas", () => {
    expect(canAccess("operator", "insights_viewer")).toBe(false);
    expect(canAccess("insights", "operator_staff")).toBe(false);
    expect(canAccess("admin", "agency_editor")).toBe(false);
  });
});

describe("signInComplete", () => {
  const me = (mfa: Me["mfa"]) => ({ mfa }) as Me;
  it("is complete when no authenticator is needed or it has been checked", () => {
    expect(signInComplete(me("not_required"))).toBe(true);
    expect(signInComplete(me("verified"))).toBe(true);
    expect(signInComplete(me("required"))).toBe(false);
    expect(signInComplete(me("setup_required"))).toBe(false);
  });
});

describe("safeNext", () => {
  it("keeps paths on this site", () => {
    expect(safeNext("/admin/users")).toBe("/admin/users");
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", ""])(
    "refuses %s, which could send the user to another site",
    (value) => {
      expect(safeNext(value)).toBe("/account");
    },
  );
});
