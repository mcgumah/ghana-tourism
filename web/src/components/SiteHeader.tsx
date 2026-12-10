import Link from "next/link";
import { areas, canAccess, signInComplete, type Area } from "@/lib/roles";
import { getMe } from "@/lib/session";
import { site } from "@/lib/site";

export async function SiteHeader() {
  const me = await getMe();
  const complete = me !== null && signInComplete(me);
  const myAreas = complete
    ? (Object.keys(areas) as Area[]).filter((area) => canAccess(area, me.user.role))
    : [];

  return (
    <header className="site-header">
      <Link href="/" className="site-header__brand">
        {site.shortName}
      </Link>
      <nav aria-label="Main">
        <ul>
          {myAreas.map((area) => (
            <li key={area}>
              <Link href={areas[area].path}>{areas[area].label}</Link>
            </li>
          ))}
          <li>
            {complete ? <Link href="/account">Account</Link> : <Link href="/sign-in">Sign in</Link>}
          </li>
        </ul>
      </nav>
    </header>
  );
}

export function NoAccess() {
  return (
    <main className="page">
      <h1>No access</h1>
      <p>Your account does not have access to this page. If you need it, ask an admin.</p>
      <p>
        <Link href="/account">Go to your account</Link>
      </p>
    </main>
  );
}
