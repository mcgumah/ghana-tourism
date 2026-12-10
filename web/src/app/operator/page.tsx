import type { Metadata } from "next";
import { AreaPlaceholder } from "@/components/AreaPlaceholder";

export const metadata: Metadata = { title: "Operator tools" };

export default function OperatorPage() {
  return (
    <AreaPlaceholder
      area="operator"
      comingIn="milestones M2 to M5 (onboarding, listings, bookings, payouts)"
    />
  );
}
