"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { api, ApiError, apiUpload } from "@/lib/api-client";
import {
  ACCEPTED_DOCUMENTS,
  DOCUMENT_KINDS,
  documentLabels,
  editable,
  formatDate,
  formatSize,
  MAX_DOCUMENT_BYTES,
  operatorTypeLabels,
  REGIONS,
  statusExplanations,
  statusLabels,
  type DocumentKind,
  type Operator,
  type OperatorStatus,
  type OperatorType,
} from "@/lib/operators";

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : "Something went wrong. Please try again.";

const tone: Record<OperatorStatus, "ok" | "warn" | "bad" | "info"> = {
  draft: "info",
  pending: "info",
  info_requested: "warn",
  rejected: "bad",
  verified: "ok",
  suspended: "bad",
};

const REVIEW_AGAIN =
  "Your business is verified. Changing it sends it back for review, and your listings are " +
  "hidden until an admin approves it again. Continue?";

const TYPES = Object.keys(operatorTypeLabels) as OperatorType[];

/** The operator's own page: where they stand, their details, documents and review. */
export function OperatorDashboard({ initial }: { initial: Operator }) {
  const router = useRouter();
  const [operator, setOperatorState] = useState(initial);
  const canEdit = editable(operator.status);

  /** Keeps the listings panel (rendered on the server) in step with the new status. */
  function setOperator(next: Operator) {
    setOperatorState(next);
    router.refresh();
  }

  async function reload() {
    const result = await api<{ operator: Operator }>("/operator/profile");
    setOperator(result.operator);
  }

  return (
    <>
      <section
        className={`notice notice--${tone[operator.status]}`}
        aria-labelledby="status-heading"
      >
        <h2 id="status-heading">{statusLabels[operator.status]}</h2>
        <p>{statusExplanations[operator.status]}</p>
        {operator.reviewNote && (
          <blockquote>
            <p className="hint">Message from the reviewer:</p>
            <p>{operator.reviewNote}</p>
          </blockquote>
        )}
        {operator.status === "verified" && !operator.licenceValid && (
          <p>
            <strong>Your licence has expired.</strong> Your listings are hidden. Upload your new
            licence and update the expiry date to send your business for review again.
          </p>
        )}
      </section>

      <section aria-labelledby="details-heading">
        <h2 id="details-heading">Business details</h2>
        {canEdit ? (
          <DetailsForm operator={operator} onSaved={setOperator} />
        ) : (
          <dl className="facts">
            <dt>Name</dt>
            <dd>{operator.legalName}</dd>
            <dt>Type</dt>
            <dd>{operatorTypeLabels[operator.type]}</dd>
            <dt>Licence number</dt>
            <dd>{operator.gtaLicenceNo}</dd>
            <dt>Licence expires</dt>
            <dd>{formatDate(operator.licenceExpiry)}</dd>
            <dt>Region</dt>
            <dd>{operator.region}</dd>
          </dl>
        )}
      </section>

      <section aria-labelledby="documents-heading">
        <h2 id="documents-heading">Documents</h2>
        <p className="hint">
          PDF, JPEG or PNG, up to 10 MB each. Only you and our admins see them.
        </p>
        <ul className="doc-list">
          {DOCUMENT_KINDS.map((kind) => (
            <DocumentRow
              key={kind}
              kind={kind}
              operator={operator}
              canEdit={canEdit}
              onUploaded={reload}
            />
          ))}
        </ul>
      </section>

      {(operator.status === "draft" || operator.status === "info_requested") && (
        <SubmitForReview operator={operator} onSubmitted={setOperator} />
      )}
    </>
  );
}

function DetailsForm({
  operator,
  onSaved,
}: {
  operator: Operator;
  onSaved: (operator: Operator) => void;
}) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operator.status === "verified" && !window.confirm(REVIEW_AGAIN)) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setStatus(null);
    try {
      const result = await api<{ operator: Operator }>("/operator/profile", {
        method: "PATCH",
        body: {
          legalName: form.get("legalName"),
          type: form.get("type"),
          gtaLicenceNo: form.get("gtaLicenceNo"),
          licenceExpiry: form.get("licenceExpiry"),
          region: form.get("region"),
        },
      });
      onSaved(result.operator);
      setStatus("Saved.");
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="inline-form" key={operator.status}>
      <label htmlFor="legalName">Registered business name</label>
      <input
        id="legalName"
        name="legalName"
        required
        minLength={2}
        maxLength={200}
        defaultValue={operator.legalName}
      />
      <label htmlFor="type">Type of business</label>
      <select id="type" name="type" defaultValue={operator.type}>
        {TYPES.map((type) => (
          <option key={type} value={type}>
            {operatorTypeLabels[type]}
          </option>
        ))}
      </select>
      <label htmlFor="gtaLicenceNo">Licence number</label>
      <input
        id="gtaLicenceNo"
        name="gtaLicenceNo"
        required
        minLength={3}
        maxLength={40}
        defaultValue={operator.gtaLicenceNo}
      />
      <label htmlFor="licenceExpiry">Licence expiry date</label>
      <input
        id="licenceExpiry"
        name="licenceExpiry"
        type="date"
        required
        defaultValue={operator.licenceExpiry}
      />
      <label htmlFor="region">Region</label>
      <select id="region" name="region" defaultValue={operator.region}>
        {REGIONS.map((region) => (
          <option key={region} value={region}>
            {region}
          </option>
        ))}
      </select>
      <button type="submit" disabled={busy}>
        Save details
      </button>
      <p role="status" className="hint">
        {status}
      </p>
    </form>
  );
}

function DocumentRow({
  kind,
  operator,
  canEdit,
  onUploaded,
}: {
  kind: DocumentKind;
  operator: Operator;
  canEdit: boolean;
  onUploaded: () => Promise<void>;
}) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = operator.documents.find((document) => document.kind === kind);
  const inputId = `upload-${kind}`;

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > MAX_DOCUMENT_BYTES) {
      setStatus(`This file is ${formatSize(file.size)}. Files can be at most 10 MB.`);
      return;
    }
    if (operator.status === "verified" && !window.confirm(REVIEW_AGAIN)) return;
    setBusy(true);
    setStatus("Uploading…");
    try {
      await apiUpload(`/operator/documents/${kind}`, file);
      await onUploaded();
      setStatus("Uploaded.");
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="doc-list__item">
      <div>
        <p className="doc-list__title">{documentLabels[kind].title}</p>
        <p className="hint">{documentLabels[kind].hint}</p>
        {current ? (
          <p>
            <a
              href={`/api/operator/documents/${current.id}/file`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {current.fileName}
            </a>{" "}
            <span className="hint">
              {formatSize(current.sizeBytes)}, uploaded {formatDate(current.uploadedAt)}
            </span>
          </p>
        ) : (
          <p className="doc-list__missing">Not uploaded yet</p>
        )}
        <p role="status" className="hint">
          {status}
        </p>
      </div>
      {canEdit && (
        <div>
          {/* The input comes first so its focus ring can be drawn on the label after it. */}
          <input
            id={inputId}
            type="file"
            accept={ACCEPTED_DOCUMENTS}
            className="visually-hidden file-input"
            disabled={busy}
            onChange={(e) => void choose(e)}
          />
          <label htmlFor={inputId} className={`file-button${busy ? " file-button--busy" : ""}`}>
            {current ? "Replace" : "Upload"}
            <span className="visually-hidden"> {documentLabels[kind].title}</span>
          </label>
        </div>
      )}
    </li>
  );
}

function SubmitForReview({
  operator,
  onSubmitted,
}: {
  operator: Operator;
  onSubmitted: (operator: Operator) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const missing = operator.missingDocuments;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ operator: Operator }>("/operator/submit", { method: "POST" });
      onSubmitted(result.operator);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="submit-heading">
      <h2 id="submit-heading">Send for review</h2>
      {missing.length > 0 ? (
        <p>
          Still needed: {missing.map((kind) => documentLabels[kind].title.toLowerCase()).join(", ")}
          .
        </p>
      ) : (
        <p>Everything is ready. We will text you when an admin has reviewed your business.</p>
      )}
      <button type="button" onClick={() => void submit()} disabled={busy || missing.length > 0}>
        Send for review
      </button>
      <p role="alert" className="form-error">
        {error}
      </p>
    </section>
  );
}
