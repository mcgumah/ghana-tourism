import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterOperatorForm } from "@/components/RegisterOperatorForm";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Register your business" };

export default async function RegisterOperatorPage() {
  const { me } = await requireUser("/operator/register");
  // Only visitors can register; everyone else has their own area.
  if (me.user.role !== "visitor") redirect("/operator");

  return (
    <main className="page page--narrow">
      <h1>Register your business</h1>
      <p className="lead">Use the details exactly as they appear on your licence.</p>
      <RegisterOperatorForm />
    </main>
  );
}
