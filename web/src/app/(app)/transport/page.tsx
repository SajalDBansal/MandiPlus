import type { Metadata } from "next";
import { TransportView } from "@/components/screens/transport-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Transportation" };
export default function TransportPage() {
  return <TransportView />;
}
