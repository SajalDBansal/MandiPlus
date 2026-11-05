import type { Metadata } from "next";
import { DuesView } from "@/components/parties/dues-table";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Debtors" };
export default function DebtorsPage() {
  return <DuesView side="dr" />;
}
