import type { Metadata } from "next";
import { LedgersView } from "@/components/screens/ledgers-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Account ledgers" };
export default function LedgersPage() {
  return <LedgersView />;
}
