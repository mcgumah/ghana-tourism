"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api-client";
import { safeNext, signInComplete, type Me } from "@/lib/roles";

type Step = "phone" | "code";

export function SignInForm({ next }: { next?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function requestCode(event?: FormEvent) {
    event?.preventDefault();
    void run(async () => {
      await api("/auth/otp/request", { method: "POST", body: { phone } });
      setCode("");
      setStep("code");
    });
  }

  function verifyCode(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const me = await api<Me>("/auth/otp/verify", { method: "POST", body: { phone, code } });
      const destination = safeNext(next);
      router.replace(
        signInComplete(me) ? destination : `/sign-in/mfa?next=${encodeURIComponent(destination)}`,
      );
      router.refresh();
    });
  }

  return (
    <div className="form-card">
      {step === "phone" ? (
        <form onSubmit={requestCode} noValidate>
          <label htmlFor="phone">Phone number</label>
          <p className="hint" id="phone-hint">
            We will text you a 6-digit code. Ghana numbers can start with 0.
          </p>
          <input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="024 123 4567"
            aria-describedby="phone-hint"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          <button type="submit" disabled={busy || phone.trim() === ""}>
            {busy ? "Sending…" : "Send code"}
          </button>
        </form>
      ) : (
        <form onSubmit={verifyCode} noValidate>
          <label htmlFor="code">Code</label>
          <p className="hint" id="code-hint">
            Enter the 6-digit code sent to {phone}. It expires in 5 minutes.
          </p>
          <input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            aria-describedby="code-hint"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            autoFocus
            required
          />
          <button type="submit" disabled={busy || code.length !== 6}>
            {busy ? "Checking…" : "Sign in"}
          </button>
          <p className="form-actions">
            <button type="button" className="link" onClick={() => requestCode()} disabled={busy}>
              Send a new code
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                setStep("phone");
                setError(null);
              }}
              disabled={busy}
            >
              Use a different number
            </button>
          </p>
        </form>
      )}
      <p role="alert" className="form-error">
        {error}
      </p>
    </div>
  );
}
