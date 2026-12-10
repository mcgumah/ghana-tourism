import { describe, expect, it } from "vitest";
import { normalizePhone, PhoneSchema } from "../src/lib/phone.js";

describe("normalizePhone", () => {
  it.each([
    ["0241234567", "+233241234567"],
    ["024 123 4567", "+233241234567"],
    ["024-123-4567", "+233241234567"],
    ["233241234567", "+233241234567"],
    ["+233 24 123 4567", "+233241234567"],
    ["00233241234567", "+233241234567"],
    ["+447700900123", "+447700900123"],
    ["+1 (415) 555-0100", "+14155550100"],
  ])("normalises %s to %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each([
    ["", "empty"],
    ["12345", "too short"],
    ["024123456", "Ghana number missing a digit"],
    ["+2330241234567", "Ghana number with the trunk 0 kept"],
    ["+233141234567", "Ghana number starting with 1"],
    ["+0123456789", "country code starting with 0"],
    ["phone", "letters"],
    ["+2332412345678", "Ghana number too long"],
  ])("rejects %s (%s)", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe("PhoneSchema", () => {
  it("outputs E.164", () => {
    expect(PhoneSchema.parse("0201234567")).toBe("+233201234567");
  });

  it("explains invalid numbers in plain words", () => {
    const result = PhoneSchema.safeParse("123");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/valid phone number/);
  });
});
