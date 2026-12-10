"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api-client";
import { decisionLabels, type Decision } from "@/lib/operators";

/** An admin's decision on an operator. Every decision but approval needs a reason. */
export function OperatorDecisionForm({
  operatorId,
  decisions,
  readyToApprove,
}: {
  operatorId: string;
  decisions: Decision[];
  readyToApprove: boolean;
}) {
  const router = useRouter();
  const [decision, setDecision] = useState<Decision | "">("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (decisions.length === 0) {
    return <p>There is nothing to decide while the operator is in this state.</p>;
  }

  const needsReason = decision !== "" && decision !== "approve";
  const blocked = decision === "approve" && !readyToApprove;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!decision) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/operators/${operatorId}/decision`, {
        method: "POST",
        body: { decision, ...(reason.trim() ? { reason: reason.trim() } : {}) },
      });
      setDecision("");
      setReason("");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="inline-form">
      <fieldset className="consent">
        <legend>What do you decide?</legend>
        {decisions.map((option) => (
          <div key={option} className="consent__item">
            <input
              type="radio"
              id={`decision-${option}`}
              name="decision"
              value={option}
              checked={decision === option}
              onChange={() => setDecision(option)}
            />
            <label htmlFor={`decision-${option}`}>{decisionLabels[option]}</label>
          </div>
        ))}
      </fieldset>

      {blocked && (
        <p className="notice notice--warn">
          This operator cannot be approved yet: a document is missing or the licence has expired.
        </p>
      )}

      <label htmlFor="reason">
        {needsReason ? "Reason (the operator will see this)" : "Note (optional)"}
      </label>
      <textarea
        id="reason"
        rows={3}
        maxLength={1000}
        required={needsReason}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <button type="submit" disabled={busy || decision === "" || blocked}>
        {decision ? decisionLabels[decision] : "Choose a decision"}
      </button>
      <p role="alert" className="form-error">
        {error}
      </p>
    </form>
  );
}
