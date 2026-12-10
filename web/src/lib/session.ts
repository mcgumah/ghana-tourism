import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { canAccess, signInComplete, type Area, type Me } from "./roles";

/** GETs an API path on the server, as the signed-in visitor. Throws if the API refuses. */
export async function apiGet<T>(path: string): Promise<T> {
  const token = (await cookies()).get("gt_session")?.value;
  const res = await fetch(`${process.env.API_URL}${path}`, {
    headers: token ? { cookie: `gt_session=${token}` } : {},
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`API ${path} returned ${res.status}`);
  return (await res.json()) as T;
}

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; status: number; code: string | undefined };

/** Like apiGet, but returns the API's refusal (status and error code) instead of throwing. */
export async function apiGetResult<T>(path: string): Promise<ApiResult<T>> {
  const token = (await cookies()).get("gt_session")?.value;
  const res = await fetch(`${process.env.API_URL}${path}`, {
    headers: token ? { cookie: `gt_session=${token}` } : {},
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  const body = await res.json().catch(() => null);
  if (res.ok) return { ok: true, data: body as T };
  return { ok: false, status: res.status, code: body?.error?.code };
}

/** Who is signed in, asked of the API with the visitor's own session cookie. */
export async function getMe(): Promise<Me | null> {
  const apiUrl = process.env.API_URL;
  const token = (await cookies()).get("gt_session")?.value;
  if (!apiUrl || !token) return null;
  try {
    const res = await fetch(`${apiUrl}/auth/me`, {
      headers: { cookie: `gt_session=${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    return res.ok ? ((await res.json()) as Me) : null;
  } catch {
    return null;
  }
}

/**
 * For pages that need a signed-in user. Sends visitors to sign in, and users who still owe an
 * authenticator code to that step. Returns the user, and whether they may see this area.
 */
export async function requireUser(
  path: string,
  area?: Area,
): Promise<{ me: Me; allowed: boolean }> {
  const me = await getMe();
  if (!me) redirect(`/sign-in?next=${encodeURIComponent(path)}`);
  if (!signInComplete(me)) redirect(`/sign-in/mfa?next=${encodeURIComponent(path)}`);
  return { me, allowed: area ? canAccess(area, me.user.role) : true };
}
