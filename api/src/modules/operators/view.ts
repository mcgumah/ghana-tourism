import type { Operator, OperatorDocument } from "../../generated/prisma/client.js";
import { canList, formatDate, licenceValid, missingDocuments } from "./rules.js";

export function documentView(document: OperatorDocument) {
  return {
    id: document.id,
    kind: document.kind,
    fileName: document.fileName,
    contentType: document.contentType,
    sizeBytes: document.sizeBytes,
    uploadedAt: document.createdAt.toISOString(),
    reviewedAt: document.reviewedAt?.toISOString() ?? null,
  };
}

/** The newest upload of each kind: the ones under review. */
export function latestDocuments(documents: readonly OperatorDocument[]): OperatorDocument[] {
  const latest = new Map<string, OperatorDocument>();
  for (const document of documents) {
    const current = latest.get(document.kind);
    if (!current || document.createdAt > current.createdAt) latest.set(document.kind, document);
  }
  return [...latest.values()];
}

/** What an operator's staff and admins see about an operator. */
export function operatorView(
  operator: Operator,
  documents: readonly OperatorDocument[],
  now: Date = new Date(),
) {
  const current = latestDocuments(documents);
  return {
    id: operator.id,
    legalName: operator.legalName,
    type: operator.type,
    gtaLicenceNo: operator.gtaLicenceNo,
    licenceExpiry: formatDate(operator.licenceExpiry),
    region: operator.region,
    status: operator.status,
    reviewNote: operator.reviewNote,
    submittedAt: operator.submittedAt?.toISOString() ?? null,
    licenceValid: licenceValid(operator.licenceExpiry, now),
    canList: canList(operator, now),
    missingDocuments: missingDocuments(current),
    documents: current.map(documentView),
  };
}

/** The audit "before" and "after" of an operator's details. */
export function operatorAuditFields(operator: Operator) {
  return {
    legalName: operator.legalName,
    type: operator.type,
    gtaLicenceNo: operator.gtaLicenceNo,
    licenceExpiry: formatDate(operator.licenceExpiry),
    region: operator.region,
    status: operator.status,
  };
}
