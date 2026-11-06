import type { Metadata } from "next";
import { ReportsView } from "@/components/screens/reports-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Reports" };
export default function ReportsPage() {
  return <ReportsView />;
}
