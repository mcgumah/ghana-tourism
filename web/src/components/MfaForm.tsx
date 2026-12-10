"use client";

import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api-client";
import { safeNext } from "@/lib/roles";

interface Setup {
  otpauthUri: string;
  secret: string;
}

/**
 * Authenticator step of sign-in. "setup": first time, scan a QR code and confirm a code.
 * "verify": enter the current code from the app.
 */
export function MfaForm({ mode, next }: { mode: "setup" | "verify"; next?: string }) {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== "setup") return;
    let cancelled = false;
    api<Setup>("/auth/mfa/setup", { method: "POST" })
      .then(async (result) => {
        // Drawn in the browser, so the secret is never sent to a QR-code service.
        const image = await QRCode.toDataURL(result.otpauthUri, { margin: 1, width: 220 });
        if (!cancelled) {
          setSetup(result);
          setQr(image);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : "Could not start setup.");
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(mode === "setup" ? "/auth/mfa/confirm" : "/auth/mfa/verify", {
        method: "POST",
        body: { code },
      });
      router.replace(safeNext(next));
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form-card">
      {mode === "setup" && (
        <div className="mfa-setup">
          <ol>
            <li>
              Open an authenticator app, such as Google Authenticator or Microsoft Authenticator.
            </li>
            <li>Scan this QR code, or type the key below into the app.</li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          {qr && setup ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL; nothing to optimise */}
              <img
                src={qr}
                width={220}
                height={220}
                alt="QR code to add this account to your authenticator app"
              />
              <p className="hint">
                Key: <code className="secret">{setup.secret}</code>
              </p>
            </>
          ) : (
            !error && <p className="hint">Preparing your QR code…</p>
          )}
        </div>
      )}
      <form onSubmit={submit} noValidate>
        <label htmlFor="totp">Authenticator code</label>
        <input
          id="totp"
          name="totp"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          autoFocus={mode === "verify"}
          required
        />
        <button type="submit" disabled={busy || code.length !== 6 || (mode === "setup" && !setup)}>
          {busy ? "Checking…" : mode === "setup" ? "Turn on and continue" : "Continue"}
        </button>
      </form>
      {mode === "verify" && (
        <p className="hint">Lost your authenticator? Ask another admin to reset it.</p>
      )}
      <p role="alert" className="form-error">
        {error}
      </p>
    </div>
  );
}
