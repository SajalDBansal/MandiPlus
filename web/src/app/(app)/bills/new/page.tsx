import type { Metadata } from "next";
import { Suspense } from "react";
import { NewBillView } from "@/components/bills/new-bill-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "New bill" };

export default function NewBillPage() {
  return (
    <Suspense>
      <NewBillView />
    </Suspense>
  );
}
