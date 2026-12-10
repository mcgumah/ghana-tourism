import type { Metadata } from "next";
import { NoAccess } from "@/components/SiteHeader";
import { UserAdmin, type AdminUser } from "@/components/UserAdmin";
import { apiGet, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Users and roles" };

export default async function AdminUsersPage() {
  const { me, allowed } = await requireUser("/admin/users", "admin");
  if (!allowed) return <NoAccess />;
  const { users } = await apiGet<{ users: AdminUser[] }>("/admin/users");

  return (
    <main className="page page--wide">
      <h1>Users and roles</h1>
      <p className="hint">Every change is recorded in the audit log with your name.</p>
      <UserAdmin currentUserId={me.user.id} initialUsers={users} />
    </main>
  );
}
