"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Download, FileText, MessageCircle } from "lucide-react";
import { useAppStore } from "@/stores/app-store";
import { useDocumentActions } from "@/hooks/use-documents";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fmtDateLong, fmtTime } from "@/lib/format";
import { BillForm } from "./bill-form";

export function BillDetailView() {
  const { no } = useParams<{ no: string }>();
  const billNo = decodeURIComponent(no).toUpperCase();
  const bill = useAppStore((s) => s.bills.find((b) => b.no === billNo));
  const party = useAppStore((s) => s.parties.find((p) => p.id === bill?.partyId));
  const docs = useDocumentActions();

  if (!bill)
    return (
      <div className="flex flex-col items-start gap-3 rounded-3xl bg-card p-8">
        <h1 className="text-2xl font-semibold">Bill {billNo} not found</h1>
        <p className="text-sm text-muted-foreground">Check the number, or open it from the bills register.</p>
        <Button variant="ink" asChild><Link href="/bills">Open bills register</Link></Button>
      </div>
    );

  return (
    <>
      <PageHeader
        eyebrow={<><Link href="/bills" className="hover:underline">Bills</Link> / {bill.no}</>}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {bill.status === "draft" ? "Draft" : "Edit"} {bill.kind === "sale" ? "sale bill" : "purchase"} {bill.no}
            <Badge variant={bill.status === "saved" ? "success" : bill.status === "draft" ? "brand" : "danger"} className="text-xs">{bill.status === "saved" ? "Saved" : bill.status === "draft" ? "Waiting for confirm" : "Cancelled"}</Badge>
            {bill.editedAt && <Badge variant="outline">Edited {fmtTime(bill.editedAt)}</Badge>}
          </span>
        }
        description={`${party?.name} · ${fmtDateLong(bill.date)} · ${bill.source === "voice" ? "made by voice" : "made manually"} — change anything below and save; every change is kept in the history.`}
        actions={
          <>
            <Button variant="outline" asChild><Link href={`/documents/bill/${bill.no}`}><FileText />Preview</Link></Button>
            <Button variant="outline" onClick={() => docs.downloadBill(bill.no)}><Download />PDF</Button>
            <Button onClick={() => docs.shareBill(bill.no)}><MessageCircle />WhatsApp</Button>
          </>
        }
      />
      <BillForm key={bill.no + (bill.editedAt ?? "")} bill={bill} />
    </>
  );
}
