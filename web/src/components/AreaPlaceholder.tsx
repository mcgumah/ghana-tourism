import { NoAccess } from "@/components/SiteHeader";
import { areas, type Area } from "@/lib/roles";
import { requireUser } from "@/lib/session";

/** A role's area, before the milestone that fills it. Checks access like the real page will. */
export async function AreaPlaceholder({ area, comingIn }: { area: Area; comingIn: string }) {
  const { allowed } = await requireUser(areas[area].path, area);
  if (!allowed) return <NoAccess />;

  return (
    <main className="page">
      <h1>{areas[area].label}</h1>
      <p>This area is ready for your role. Its tools arrive in {comingIn}.</p>
    </main>
  );
}
