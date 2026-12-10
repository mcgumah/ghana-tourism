import type { Metadata } from "next";
import Link from "next/link";
import { OperatorDashboard } from "@/components/OperatorDashboard";
import { OperatorListings } from "@/components/OperatorListings";
import { NoAccess } from "@/components/SiteHeader";
import type { ListingBlock, Operator, OwnListing } from "@/lib/operators";
import { apiGet, apiGetResult, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Operator tools" };

export default async function OperatorPage() {
  const { me } = await requireUser("/operator");
  const role = me.user.role;

  if (role === "visitor") {
    return (
      <main className="page">
        <h1>Run a tourism business?</h1>
        <p className="lead">
          Licensed hotels, guest houses, tour operators, guides and attractions can take bookings
          here directly.
        </p>
        <p>
          You need a current Ghana Tourism Authority licence, your business registration certificate
          and the ID of the person signing.
        </p>
        <p>
          <Link href="/operator/register" className="button-link">
            Register your business
          </Link>
        </p>
      </main>
    );
  }
  if (role === "admin") {
    return (
      <main className="page">
        <h1>Operator tools</h1>
        <p>
          Admins do not belong to a business. Review operators in the{" "}
          <Link href="/admin/operators">operator review queue</Link>.
        </p>
      </main>
    );
  }
  if (role !== "operator_staff") return <NoAccess />;

  const profile = await apiGetResult<{ operator: Operator }>("/operator/profile");
  if (!profile.ok) {
    return (
      <main className="page">
        <h1>Operator tools</h1>
        <p>
          {profile.code === "no_operator"
            ? "Your account is not linked to a business yet. Ask an admin to link it."
            : "We could not load your business. Please try again."}
        </p>
      </main>
    );
  }
  const operator = profile.data.operator;
  const { listings, block } = await apiGet<{ listings: OwnListing[]; block: ListingBlock | null }>(
    "/operator/listings",
  );

  return (
    <main className="page">
      <h1>{operator.legalName}</h1>
      <OperatorDashboard initial={operator} />
      <OperatorListings initialListings={listings} block={block} defaultRegion={operator.region} />
    </main>
  );
}
