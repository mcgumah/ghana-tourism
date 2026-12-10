import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OperatorDecisionForm } from "@/components/OperatorDecisionForm";
import { NoAccess } from "@/components/SiteHeader";
import {
  decisionLabels,
  decisionsFor,
  documentLabels,
  formatDate,
  formatSize,
  operatorTypeLabels,
  statusLabels,
  type Decision,
  type Operator,
  type OperatorDocument,
  type OperatorStatus,
} from "@/lib/operators";
import { apiGetResult, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Review operator" };

interface Detail {
  operator: Operator;
  documentHistory: (OperatorDocument & { current: boolean })[];
  staff: { id: string; name: string | null; phone: string | null }[];
  reviews: {
    id: string;
    decision: Decision;
    fromStatus: OperatorStatus;
    toStatus: OperatorStatus;
    reason: string | null;
    reviewer: { id: string; name: string | null } | null;
    createdAt: string;
  }[];
}

export default async function AdminOperatorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { allowed } = await requireUser(`/admin/operators/${id}`, "admin");
  if (!allowed) return <NoAccess />;

  const result = await apiGetResult<Detail>(`/admin/operators/${encodeURIComponent(id)}`);
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) notFound();
    throw new Error(`Could not load operator (${result.status})`);
  }
  const { operator, documentHistory, staff, reviews } = result.data;
  const fileUrl = (documentId: string) =>
    `/api/admin/operators/${operator.id}/documents/${documentId}/file`;
  const current = documentHistory.filter((document) => document.current);
  const older = documentHistory.filter((document) => !document.current);

  return (
    <main className="page page--wide">
      <p>
        <Link href={`/admin/operators?status=${operator.status}`}>← Operator review</Link>
      </p>
      <h1>{operator.legalName}</h1>
      <p className="lead">{statusLabels[operator.status]}</p>

      <dl className="facts">
        <dt>Type</dt>
        <dd>{operatorTypeLabels[operator.type]}</dd>
        <dt>Licence number</dt>
        <dd>{operator.gtaLicenceNo}</dd>
        <dt>Licence expires</dt>
        <dd>
          {formatDate(operator.licenceExpiry)}
          {!operator.licenceValid && <strong className="text-bad"> (expired)</strong>}
        </dd>
        <dt>Region</dt>
        <dd>{operator.region}</dd>
        <dt>Sent for review</dt>
        <dd>{operator.submittedAt ? formatDate(operator.submittedAt) : "Not yet"}</dd>
        <dt>Staff</dt>
        <dd>
          {staff.map((member) => [member.name, member.phone].filter(Boolean).join(", ")).join("; ")}
        </dd>
      </dl>

      <section aria-labelledby="documents-heading">
        <h2 id="documents-heading">Documents</h2>
        <p className="hint">
          Opening a document is recorded in the audit log. PDFs download; images open in a new tab.
        </p>
        {operator.missingDocuments.length > 0 && (
          <p className="notice notice--warn">
            Missing:{" "}
            {operator.missingDocuments.map((kind) => documentLabels[kind].title).join(", ")}
          </p>
        )}
        <ul className="doc-list">
          {current.map((document) => (
            <li key={document.id} className="doc-list__item">
              <div>
                <p className="doc-list__title">{documentLabels[document.kind].title}</p>
                <p>
                  <a href={fileUrl(document.id)} target="_blank" rel="noopener noreferrer">
                    {document.fileName}
                  </a>{" "}
                  <span className="hint">
                    {formatSize(document.sizeBytes)}, uploaded {formatDate(document.uploadedAt)}
                    {document.reviewedAt ? `, reviewed ${formatDate(document.reviewedAt)}` : ""}
                  </span>
                </p>
              </div>
            </li>
          ))}
        </ul>
        {older.length > 0 && (
          <details>
            <summary>Earlier uploads ({older.length})</summary>
            <ul>
              {older.map((document) => (
                <li key={document.id}>
                  {documentLabels[document.kind].title}:{" "}
                  <a href={fileUrl(document.id)} target="_blank" rel="noopener noreferrer">
                    {document.fileName}
                  </a>{" "}
                  <span className="hint">{formatDate(document.uploadedAt)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section aria-labelledby="decision-heading">
        <h2 id="decision-heading">Decision</h2>
        <OperatorDecisionForm
          operatorId={operator.id}
          decisions={decisionsFor[operator.status]}
          readyToApprove={operator.missingDocuments.length === 0 && operator.licenceValid}
        />
      </section>

      <section aria-labelledby="history-heading">
        <h2 id="history-heading">History</h2>
        {reviews.length === 0 ? (
          <p>No decisions yet.</p>
        ) : (
          <ol className="review-history">
            {reviews.map((review) => (
              <li key={review.id}>
                <p>
                  <strong>{decisionLabels[review.decision]}</strong> by{" "}
                  {review.reviewer?.name ?? "an admin"} on {formatDate(review.createdAt)}
                </p>
                {review.reason && <p>{review.reason}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
