import type { Metadata } from "next";
import { PartiesView } from "@/components/parties/parties-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Parties" };
export default function PartiesPage() {
  return <PartiesView />;
}
