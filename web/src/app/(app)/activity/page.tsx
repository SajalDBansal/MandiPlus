import type { Metadata } from "next";
import { ActivityView } from "@/components/screens/activity-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Activity log" };
export default function ActivityPage() {
  return <ActivityView />;
}
