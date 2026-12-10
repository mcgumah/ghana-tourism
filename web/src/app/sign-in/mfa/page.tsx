import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MfaForm } from "@/components/MfaForm";
import { safeNext, signInComplete } from "@/lib/roles";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Confirm it's you" };

export default async function MfaPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const me = await getMe();
  if (!me) redirect("/sign-in");
  if (signInComplete(me)) redirect(safeNext(next));

  const setup = me.mfa === "setup_required";
  return (
    <main className="page page--narrow">
      <h1>{setup ? "Set up your authenticator" : "Confirm it's you"}</h1>
      <p className="lead">
        {setup
          ? "Your role can change important data, so it needs a code from an authenticator app as well as your phone. You only set this up once."
          : "Enter the code from your authenticator app."}
      </p>
      <MfaForm mode={setup ? "setup" : "verify"} next={next} />
    </main>
  );
}
