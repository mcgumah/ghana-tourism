import type { Metadata } from "next";
import { AreaPlaceholder } from "@/components/AreaPlaceholder";

export const metadata: Metadata = { title: "Insights" };

export default function InsightsPage() {
  return <AreaPlaceholder area="insights" comingIn="milestone M7 (campaign analytics)" />;
}
