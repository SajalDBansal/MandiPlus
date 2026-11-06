import type { Metadata } from "next";
import { SettingsView } from "@/components/screens/settings-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Settings" };
export default function SettingsPage() {
  return <SettingsView />;
}
