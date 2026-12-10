import { z } from "zod";

const E164 = /^\+[1-9]\d{7,14}$/;
const GHANA = /^\+233[2-9]\d{8}$/;

/**
 * Normalises a phone number to E.164 (+233241234567).
 * Accepts Ghana local format (0241234567), 233… and 00… prefixes, and international numbers.
 * Returns null when the input is not a plausible phone number.
 */
export function normalizePhone(input: string): string | null {
  let value = input.trim().replace(/[\s\-().]/g, "");
  if (value.startsWith("00")) value = `+${value.slice(2)}`;
  else if (/^0\d{9}$/.test(value)) value = `+233${value.slice(1)}`;
  else if (/^233\d{9}$/.test(value)) value = `+${value}`;

  if (!E164.test(value)) return null;
  if (value.startsWith("+233") && !GHANA.test(value)) return null;
  return value;
}

/** Zod schema that accepts a phone number in any supported format and outputs E.164. */
export const PhoneSchema = z
  .string()
  .max(24)
  .transform((value, ctx) => {
    const phone = normalizePhone(value);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "Enter a valid phone number, e.g. 024 123 4567" });
      return z.NEVER;
    }
    return phone;
  });
