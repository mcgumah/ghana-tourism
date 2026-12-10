import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/SiteHeader";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Admin console" };

export default async function AdminPage() {
  const { allowed } = await requireUser("/admin", "admin");
  if (!allowed) return <NoAccess />;

  return (
    <main className="page">
      <h1>Admin console</h1>
      <ul className="link-list">
        <li>
          <Link href="/admin/operators">Operator review</Link>
          <p className="hint">
            Check new businesses&apos; documents, and approve, reject or suspend them.
          </p>
        </li>
        <li>
          <Link href="/admin/users">Users and roles</Link>
          <p className="hint">Find users, change roles and reset authenticators.</p>
        </li>
      </ul>
      <p className="hint">Dataset approval, disputes and refunds arrive in later milestones.</p>
    </main>
  );
}
