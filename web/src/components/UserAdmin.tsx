"use client";

import { useState, type FormEvent } from "react";
import { api, ApiError } from "@/lib/api-client";
import { roleLabels, type Me, type Role } from "@/lib/roles";

export type AdminUser = Me["user"];

const ROLES = Object.keys(roleLabels) as Role[];

/** Admin console: find users and change their roles. The API audits every change. */
export function UserAdmin({
  currentUserId,
  initialUsers,
}: {
  currentUserId: string;
  initialUsers: AdminUser[];
}) {
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<AdminUser[]>(initialUsers);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load(q: string) {
    setLoading(true);
    try {
      const params = q ? `?q=${encodeURIComponent(q)}` : "";
      const result = await api<{ users: AdminUser[] }>(`/admin/users${params}`);
      setUsers(result.users);
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : "Could not load users.");
    } finally {
      setLoading(false);
    }
  }

  async function changeRole(user: AdminUser, role: Role) {
    const name = user.name ?? user.phone ?? "this user";
    if (!window.confirm(`Change ${name} from ${roleLabels[user.role]} to ${roleLabels[role]}?`)) {
      return;
    }
    try {
      const result = await api<{ user: AdminUser }>(`/admin/users/${user.id}/role`, {
        method: "PATCH",
        body: { role },
      });
      setUsers((list) => list.map((u) => (u.id === user.id ? result.user : u)));
      setMessage(`${name} is now ${roleLabels[role]}.`);
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : "Could not change the role.");
    }
  }

  async function resetMfa(user: AdminUser) {
    const name = user.name ?? user.phone ?? "this user";
    if (!window.confirm(`Reset ${name}'s authenticator? They will be signed out everywhere.`)) {
      return;
    }
    try {
      const result = await api<{ user: AdminUser }>(`/admin/users/${user.id}/mfa/reset`, {
        method: "POST",
      });
      setUsers((list) => list.map((u) => (u.id === user.id ? result.user : u)));
      setMessage(`${name}'s authenticator was reset.`);
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : "Could not reset the authenticator.");
    }
  }

  function search(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    void load(query.trim());
  }

  return (
    <div>
      <form onSubmit={search} className="inline-form" role="search">
        <label htmlFor="q">Find by name or phone number</label>
        <input id="q" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="submit">Search</button>
      </form>
      <p role="status" className="hint">
        {message}
      </p>
      {loading ? (
        <p className="hint">Loading…</p>
      ) : users.length === 0 ? (
        <p>No users found.</p>
      ) : (
        <div className="table-wrap">
          <table className="users">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Phone</th>
                <th scope="col">Role</th>
                <th scope="col">Authenticator</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td>{user.name ?? "—"}</td>
                  <td>{user.phone ?? "—"}</td>
                  <td>
                    {user.id === currentUserId ? (
                      <>{roleLabels[user.role]} (you)</>
                    ) : (
                      <select
                        aria-label={`Role for ${user.name ?? user.phone ?? "user"}`}
                        value={user.role}
                        onChange={(e) => void changeRole(user, e.target.value as Role)}
                      >
                        {ROLES.map((role) => (
                          <option key={role} value={role}>
                            {roleLabels[role]}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>
                    {user.mfaEnabled ? "On" : "Off"}
                    {user.mfaEnabled && user.id !== currentUserId && (
                      <>
                        {" "}
                        <button type="button" className="link" onClick={() => void resetMfa(user)}>
                          Reset
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
