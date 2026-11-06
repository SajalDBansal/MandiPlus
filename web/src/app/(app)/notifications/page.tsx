import type { Metadata } from "next";
import { NotificationsView } from "@/components/screens/notifications-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Notifications" };
export default function NotificationsPage() {
  return <NotificationsView />;
}
