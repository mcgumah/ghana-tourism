import type { Metadata } from "next";
import { AreaPlaceholder } from "@/components/AreaPlaceholder";

export const metadata: Metadata = { title: "Data editing" };

export default function DataEditorPage() {
  return <AreaPlaceholder area="dataEditor" comingIn="milestone M6 (tourism data portal)" />;
}
