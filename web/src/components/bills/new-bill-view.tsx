"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/common/page-header";
import { BillForm } from "./bill-form";

export function NewBillView() {
  const params = useSearchParams();
  const kind = params.get("kind") === "purchase" ? "purchase" : "sale";
  return (
    <>
      <PageHeader eyebrow={<><Link href="/bills" className="hover:underline">Bills</Link> / New</>} title={kind === "sale" ? "New sale bill" : "New purchase entry"} />
      <BillForm key={kind} initialKind={kind} />
    </>
  );
}
