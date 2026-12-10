import type { Metadata } from "next";
import Link from "next/link";
import { ConsentForm, NameForm, SignOutButton, type ConsentView } from "@/components/AccountForms";
import { roleLabels } from "@/lib/roles";
import { apiGet, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const { me } = await requireUser("/account");
  const consent = await apiGet<ConsentView>("/me/consent");

  return (
    <main className="page">
      <h1>Your account</h1>
      <dl className="facts">
        <dt>Phone</dt>
        <dd>{me.user.phone}</dd>
        <dt>Role</dt>
        <dd>{roleLabels[me.user.role]}</dd>
        {me.mfa === "verified" && (
          <>
            <dt>Authenticator</dt>
            <dd>On</dd>
          </>
        )}
      </dl>

      <section aria-labelledby="profile">
        <h2 id="profile">Profile</h2>
        <NameForm initialName={me.user.name} />
      </section>

      <section aria-labelledby="privacy">
        <h2 id="privacy">Privacy choices</h2>
        <p className="hint">You can change these at any time. We keep a record of each change.</p>
        <ConsentForm initial={consent} />
      </section>

      {me.user.role === "visitor" && (
        <section aria-labelledby="business">
          <h2 id="business">Run a tourism business?</h2>
          <p>
            Licensed operators can take bookings here.{" "}
            <Link href="/operator">Register your business</Link>.
          </p>
        </section>
      )}

      <SignOutButton />
    </main>
  );
}
