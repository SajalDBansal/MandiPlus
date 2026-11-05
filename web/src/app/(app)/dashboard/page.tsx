import type { Metadata } from "next";
import { DashboardView } from "@/components/dashboard/dashboard-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return <DashboardView />;
}
