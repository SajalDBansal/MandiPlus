import type { Metadata } from "next";
import { StockView } from "@/components/screens/stock-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Stock" };
export default function StockPage() {
  return <StockView />;
}
