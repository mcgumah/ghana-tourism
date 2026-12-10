import { z } from "zod";
import type {
  OperatorDecision,
  OperatorDocumentKind,
  OperatorStatus,
  Prisma,
} from "../../generated/prisma/client.js";
import { GHANA_REGIONS } from "../../lib/regions.js";

export const REQUIRED_DOCUMENTS: readonly OperatorDocumentKind[] = [
  "licence",
  "registration_certificate",
  "signatory_id",
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight UTC at the start of today. Ghana keeps UTC all year, so this is midnight in Accra. */
export function startOfTodayUtc(now: Date = new Date()): Date {
  return new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
}

/** A licence is valid up to and including its expiry date. */
export function licenceValid(licenceExpiry: Date, now: Date = new Date()): boolean {
  return licenceExpiry.getTime() >= startOfTodayUtc(now).getTime();
}

/**
 * The one rule for who may publish listings: verified by an admin, with a licence that has not
 * expired. Checked when a listing is published and whenever public listings are read, so
 * listings disappear the day a licence expires, with no job to run.
 */
export function canList(
  operator: { status: OperatorStatus; licenceExpiry: Date },
  now: Date = new Date(),
): boolean {
  return operator.status === "verified" && licenceValid(operator.licenceExpiry, now);
}

/** The same rule as a database filter, for queries over listings. */
export function listableOperatorWhere(now: Date = new Date()): Prisma.OperatorWhereInput {
  return { status: "verified", licenceExpiry: { gte: startOfTodayUtc(now) } };
}

/** Kinds of required document with no upload yet. */
export function missingDocuments(
  documents: readonly { kind: OperatorDocumentKind }[],
): OperatorDocumentKind[] {
  const present = new Set(documents.map((document) => document.kind));
  return REQUIRED_DOCUMENTS.filter((kind) => !present.has(kind));
}

/** Statuses in which the operator may change their details and documents. */
export const EDITABLE_STATUSES: readonly OperatorStatus[] = ["draft", "info_requested", "verified"];

/** Statuses from which the operator may send their application for review. */
export const SUBMITTABLE_STATUSES: readonly OperatorStatus[] = ["draft", "info_requested"];

/** What each admin decision does. A decision from any other status is refused. */
export const DECISIONS: Record<
  OperatorDecision,
  { from: readonly OperatorStatus[]; to: OperatorStatus; reasonRequired: boolean }
> = {
  approve: { from: ["pending"], to: "verified", reasonRequired: false },
  reject: { from: ["pending"], to: "rejected", reasonRequired: true },
  request_info: { from: ["pending"], to: "info_requested", reasonRequired: true },
  suspend: { from: ["verified"], to: "suspended", reasonRequired: true },
  reinstate: { from: ["suspended"], to: "verified", reasonRequired: true },
};

// ---- Input ----

/** "YYYY-MM-DD", a real calendar date, as midnight UTC. */
export const DateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD.")
  .transform((value, ctx) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      ctx.addIssue({ code: "custom", message: "This date does not exist." });
      return z.NEVER;
    }
    return date;
  });

/** Ghana Tourism Authority licence numbers vary in format; keep it to safe characters. */
export const LicenceNumber = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s+/g, " ").toUpperCase())
  .pipe(
    z
      .string()
      .regex(
        /^[A-Z0-9][A-Z0-9 /.-]{2,39}$/,
        "Use 3 to 40 letters, numbers, spaces, slashes, dots or dashes.",
      ),
  );

export const OperatorDetails = z.object({
  legalName: z.string().trim().min(2).max(200),
  type: z.enum(["hotel", "tour_operator", "guide", "attraction"]),
  gtaLicenceNo: LicenceNumber,
  licenceExpiry: DateOnly,
  region: z.enum(GHANA_REGIONS),
});

export type OperatorDetailsInput = z.infer<typeof OperatorDetails>;

/** Refuses an expiry date already in the past, or implausibly far ahead. */
export function checkExpiry(licenceExpiry: Date, now: Date = new Date()): string | null {
  if (!licenceValid(licenceExpiry, now)) return "This licence has already expired.";
  if (licenceExpiry.getTime() > startOfTodayUtc(now).getTime() + 10 * 366 * DAY_MS) {
    return "Check the expiry date: it is more than 10 years away.";
  }
  return null;
}

/** "2027-03-31" for a date-only value. */
export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
