import { generate } from "otplib";
import { describe, expect, it } from "vitest";
import { checkTotp, newTotpSecret, roleRequiresMfa, totpUri } from "../src/modules/auth/totp.js";

const now = () => Math.floor(Date.now() / 1000);

describe("authenticator codes", () => {
  it("accepts the current code and returns its time step", async () => {
    const secret = newTotpSecret();
    const code = await generate({ secret });
    expect(await checkTotp(secret, code, null)).toBe(Math.floor(now() / 30));
  });

  it("rejects a wrong code", async () => {
    const secret = newTotpSecret();
    const code = await generate({ secret });
    const wrong = code === "000000" ? "111111" : "000000";
    expect(await checkTotp(secret, wrong, null)).toBeNull();
  });

  it("rejects a code from another secret", async () => {
    const code = await generate({ secret: newTotpSecret() });
    expect(await checkTotp(newTotpSecret(), code, null)).toBeNull();
  });

  it("refuses to accept the same code twice", async () => {
    const secret = newTotpSecret();
    const code = await generate({ secret });
    const step = await checkTotp(secret, code, null);
    expect(step).not.toBeNull();
    expect(await checkTotp(secret, code, step)).toBeNull();
  });

  it("allows one step of clock drift but not more", async () => {
    const secret = newTotpSecret();
    expect(
      await checkTotp(secret, await generate({ secret, epoch: now() - 30 }), null),
    ).not.toBeNull();
    expect(
      await checkTotp(secret, await generate({ secret, epoch: now() - 120 }), null),
    ).toBeNull();
  });

  it("builds an otpauth URI for the QR code", () => {
    const uri = totpUri("JBSWY3DPEHPK3PXP", "Ghana Tourism Platform", "+233241234567");
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain("secret=JBSWY3DPEHPK3PXP");
  });
});

describe("roleRequiresMfa", () => {
  it("is required for admin and agency_editor only", () => {
    expect(roleRequiresMfa("admin")).toBe(true);
    expect(roleRequiresMfa("agency_editor")).toBe(true);
    expect(roleRequiresMfa("visitor")).toBe(false);
    expect(roleRequiresMfa("operator_staff")).toBe(false);
    expect(roleRequiresMfa("insights_viewer")).toBe(false);
  });
});
