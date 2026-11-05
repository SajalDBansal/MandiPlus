import type { Metadata } from "next";
import { Suspense } from "react";
import { BillsRegister } from "@/components/bills/bills-register";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Bills register" };

export default function BillsPage() {
  return (
    <Suspense>
      <BillsRegister />
    </Suspense>
  );
}
