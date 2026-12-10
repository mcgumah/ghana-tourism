import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/SignInForm";
import { safeNext, signInComplete } from "@/lib/roles";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const me = await getMe();
  if (me && signInComplete(me)) redirect(safeNext(next));
  if (me) redirect(`/sign-in/mfa?next=${encodeURIComponent(safeNext(next))}`);

  return (
    <main className="page page--narrow">
      <h1>Sign in</h1>
      <p className="lead">New here? Signing in with your phone creates your account.</p>
      <SignInForm next={next} />
    </main>
  );
}
