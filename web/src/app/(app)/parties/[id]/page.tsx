import type { Metadata } from "next";
import { KhataView } from "@/components/parties/khata-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Party khata" };
export default function KhataPage() {
  return <KhataView />;
}
