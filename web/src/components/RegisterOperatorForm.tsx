"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api-client";
import { operatorTypeLabels, REGIONS, type OperatorType } from "@/lib/operators";

const TYPES = Object.keys(operatorTypeLabels) as OperatorType[];

/** Registers the signed-in visitor's business. They become its first staff member. */
export function RegisterOperatorForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api("/operator/register", {
        method: "POST",
        body: {
          legalName: form.get("legalName"),
          type: form.get("type"),
          gtaLicenceNo: form.get("gtaLicenceNo"),
          licenceExpiry: form.get("licenceExpiry"),
          region: form.get("region"),
        },
      });
      router.push("/operator");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="form-card">
      <label htmlFor="legalName">Registered business name</label>
      <input id="legalName" name="legalName" required minLength={2} maxLength={200} />

      <label htmlFor="type">Type of business</label>
      <select id="type" name="type" required defaultValue="">
        <option value="" disabled>
          Choose one
        </option>
        {TYPES.map((type) => (
          <option key={type} value={type}>
            {operatorTypeLabels[type]}
          </option>
        ))}
      </select>

      <label htmlFor="gtaLicenceNo">Ghana Tourism Authority licence number</label>
      <input
        id="gtaLicenceNo"
        name="gtaLicenceNo"
        required
        minLength={3}
        maxLength={40}
        autoCapitalize="characters"
      />

      <label htmlFor="licenceExpiry">Licence expiry date</label>
      <input id="licenceExpiry" name="licenceExpiry" type="date" required min={today} />

      <label htmlFor="region">Region</label>
      <select id="region" name="region" required defaultValue="">
        <option value="" disabled>
          Choose a region
        </option>
        {REGIONS.map((region) => (
          <option key={region} value={region}>
            {region}
          </option>
        ))}
      </select>

      <p className="hint">
        Next you will upload your licence, business registration certificate and the ID of the
        person signing. An admin checks them before you can publish listings.
      </p>
      <div className="form-actions">
        <button type="submit" disabled={busy}>
          {busy ? "Registering…" : "Register business"}
        </button>
      </div>
      <p role="alert" className="form-error">
        {error}
      </p>
    </form>
  );
}
