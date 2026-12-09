import { StatusBadge } from "@/components/StatusBadge";
import { getApiStatus } from "@/lib/api-status";
import { site } from "@/lib/site";

// Always check the API live; never serve a cached status.
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const status = await getApiStatus(process.env.API_URL);

  return (
    <main className="home">
      <p className="home__eyebrow">Pilot in development</p>
      <h1>{site.name}</h1>
      <p className="home__lead">{site.description}</p>
      <StatusBadge status={status} />
    </main>
  );
}
