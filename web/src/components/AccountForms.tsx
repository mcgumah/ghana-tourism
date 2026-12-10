"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api-client";

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : "Something went wrong. Please try again.";

export function NameForm({ initialName }: { initialName: string | null }) {
  const [name, setName] = useState(initialName ?? "");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api("/me", { method: "PATCH", body: { name } });
      setStatus("Saved.");
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="inline-form">
      <label htmlFor="name">Your name</label>
      <input
        id="name"
        autoComplete="name"
        value={name}
        maxLength={100}
        onChange={(e) => {
          setName(e.target.value);
          setStatus(null);
        }}
      />
      <button type="submit" disabled={busy || name.trim() === ""}>
        Save
      </button>
      <p role="status" className="hint">
        {status}
      </p>
    </form>
  );
}

export type ConsentKind = "analytics" | "marketing";

export interface ConsentView {
  choices: Record<ConsentKind, boolean>;
  history: { kind: ConsentKind; granted: boolean; createdAt: string }[];
}

const consentText: Record<ConsentKind, { title: string; detail: string }> = {
  analytics: {
    title: "Analytics",
    detail:
      "Link your visits to your account so we can measure campaigns. Reports only ever show totals.",
  },
  marketing: {
    title: "Marketing messages",
    detail: "Send you news, offers and Democracy Cup updates by SMS.",
  },
};

export function ConsentForm({ initial }: { initial: ConsentView }) {
  const [view, setView] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<ConsentKind | null>(null);

  async function toggle(kind: ConsentKind, granted: boolean) {
    setBusy(kind);
    setError(null);
    try {
      setView(await api<ConsentView>("/me/consent", { method: "PUT", body: { [kind]: granted } }));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <fieldset className="consent">
        <legend>What you allow</legend>
        {(Object.keys(consentText) as ConsentKind[]).map((kind) => (
          <div key={kind} className="consent__item">
            <input
              type="checkbox"
              id={`consent-${kind}`}
              checked={view.choices[kind]}
              disabled={busy !== null}
              aria-describedby={`consent-${kind}-detail`}
              onChange={(e) => void toggle(kind, e.target.checked)}
            />
            <label htmlFor={`consent-${kind}`}>{consentText[kind].title}</label>
            <p className="hint" id={`consent-${kind}-detail`}>
              {consentText[kind].detail}
            </p>
          </div>
        ))}
      </fieldset>
      <p role="alert" className="form-error">
        {error}
      </p>
      {view.history.length > 0 && (
        <details>
          <summary>History of your choices</summary>
          <ul className="history">
            {view.history.map((entry) => (
              <li key={`${entry.kind}-${entry.createdAt}`}>
                {new Date(entry.createdAt).toLocaleString("en-GB")}:{" "}
                {entry.granted ? "allowed" : "withdrew"}{" "}
                {consentText[entry.kind].title.toLowerCase()}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="secondary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api("/auth/sign-out", { method: "POST" });
        } finally {
          router.replace("/");
          router.refresh();
        }
      }}
    >
      Sign out
    </button>
  );
}
