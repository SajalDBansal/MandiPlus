import type { Metadata } from "next";
import { BillDetailView } from "@/components/bills/bill-detail-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Bill" };

export default function BillPage() {
  return <BillDetailView />;
}
