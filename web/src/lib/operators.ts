/** Operator onboarding types and wording, matching the API's operator routes. */

export type OperatorStatus =
  "draft" | "pending" | "info_requested" | "rejected" | "verified" | "suspended";

export type OperatorType = "hotel" | "tour_operator" | "guide" | "attraction";
export type DocumentKind = "licence" | "registration_certificate" | "signatory_id";
export type Decision = "approve" | "reject" | "request_info" | "suspend" | "reinstate";
export type ListingKind = "room" | "tour" | "ticket";

export interface OperatorDocument {
  id: string;
  kind: DocumentKind;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  reviewedAt: string | null;
}

export interface Operator {
  id: string;
  legalName: string;
  type: OperatorType;
  gtaLicenceNo: string;
  licenceExpiry: string;
  region: string;
  status: OperatorStatus;
  reviewNote: string | null;
  submittedAt: string | null;
  licenceValid: boolean;
  canList: boolean;
  missingDocuments: DocumentKind[];
  documents: OperatorDocument[];
}

export interface OwnListing {
  id: string;
  kind: ListingKind;
  title: string;
  description: string;
  region: string;
  location: string;
  status: "draft" | "published" | "hidden";
  visible: boolean;
  updatedAt: string;
}

export interface ListingBlock {
  code: string;
  message: string;
}

/** Ghana's 16 regions, as the API accepts them. */
export const REGIONS = [
  "Ahafo",
  "Ashanti",
  "Bono",
  "Bono East",
  "Central",
  "Eastern",
  "Greater Accra",
  "North East",
  "Northern",
  "Oti",
  "Savannah",
  "Upper East",
  "Upper West",
  "Volta",
  "Western",
  "Western North",
] as const;

export const operatorTypeLabels: Record<OperatorType, string> = {
  hotel: "Hotel or guest house",
  tour_operator: "Tour operator",
  guide: "Tour guide",
  attraction: "Attraction",
};

export const documentLabels: Record<DocumentKind, { title: string; hint: string }> = {
  licence: {
    title: "Ghana Tourism Authority licence",
    hint: "The current licence, showing the number and expiry date.",
  },
  registration_certificate: {
    title: "Business registration certificate",
    hint: "From the Office of the Registrar of Companies.",
  },
  signatory_id: {
    title: "ID of the person signing",
    hint: "Ghana Card or passport of the owner or a director.",
  },
};

export const DOCUMENT_KINDS = Object.keys(documentLabels) as DocumentKind[];

export const statusLabels: Record<OperatorStatus, string> = {
  draft: "Not sent for review",
  pending: "Waiting for review",
  info_requested: "More information needed",
  rejected: "Not approved",
  verified: "Verified",
  suspended: "Suspended",
};

/** What the status means for the operator, in their words. */
export const statusExplanations: Record<OperatorStatus, string> = {
  draft: "Fill in your details and upload all three documents, then send them for review.",
  pending: "An admin is checking your documents. We will text you when they decide.",
  info_requested: "An admin needs something changed. Fix it, then send your business again.",
  rejected: "Your business was not approved. Contact us if you think this is wrong.",
  verified: "You can publish listings while your licence is valid.",
  suspended: "Your listings are hidden while your account is suspended.",
};

export const decisionLabels: Record<Decision, string> = {
  approve: "Approve",
  request_info: "Ask for more information",
  reject: "Reject",
  suspend: "Suspend",
  reinstate: "Reinstate",
};

/** The decisions an admin can make from each status. Mirrors the API, which has the final say. */
export const decisionsFor: Record<OperatorStatus, Decision[]> = {
  draft: [],
  pending: ["approve", "request_info", "reject"],
  info_requested: [],
  rejected: [],
  verified: ["suspend"],
  suspended: ["reinstate"],
};

export const listingKindLabels: Record<ListingKind, string> = {
  room: "Room",
  tour: "Tour",
  ticket: "Attraction ticket",
};

/** Largest document the API accepts. Checked in the browser too, to fail fast on slow networks. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export const ACCEPTED_DOCUMENTS = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

/** Whether the operator may change their details and documents now. */
export function editable(status: OperatorStatus): boolean {
  return status === "draft" || status === "info_requested" || status === "verified";
}

/** "1.2 MB", "340 KB". */
export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** "31 March 2027" from "2027-03-31" or an ISO timestamp. Always in Ghana time (UTC). */
export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value.length === 10 ? `${value}T00:00:00Z` : value));
}
