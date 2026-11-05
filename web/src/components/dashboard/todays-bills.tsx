"use client";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { ArrowRight, Plus } from "lucide-react";
import { useAppStore } from "@/stores/app-store";
import { billQty, billTotal } from "@/lib/calc";
import { fmtDate, fmtTime, inr, num } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ModeDot } from "@/components/common/status-pill";
import { cn } from "@/lib/utils";

type Kind = "sale" | "purchase";

const TABS: { id: Kind; label: string; title: string; party: string; add: string; addHref: string }[] = [
  { id: "sale", label: "Sales", title: "Today’s sales", party: "Buyer", add: "Sale bill", addHref: "/bills/new" },
  { id: "purchase", label: "Purchase", title: "Today’s purchase", party: "Kisan / party", add: "Purchase entry", addHref: "/bills/new?kind=purchase" },
];

/** How many rows the dashboard shows; the rest are a click away in the register. */
const LIMIT = 6;

/** Today's bills on the dashboard, switchable between sales and purchase. */
export function TodaysBills() {
  const [kind, setKind] = useState<Kind>("sale");
  const uid = useId();
  const { bills, parties } = useAppStore(useShallow((s) => ({ bills: s.bills, parties: s.parties })));

  const byKind = useMemo(() => {
    const today = bills.filter((b) => b.status !== "cancelled" && b.date.startsWith(TODAY));
    const pick = (k: Kind) => today.filter((b) => b.kind === k).sort((a, b) => b.date.localeCompare(a.date));
    return { sale: pick("sale"), purchase: pick("purchase") };
  }, [bills]);

  const tab = TABS.find((t) => t.id === kind)!;
  const all = byKind[kind];
  const saved = all.filter((b) => b.status === "saved");
  const rows = all.slice(0, LIMIT);
  const total = saved.reduce((a, b) => a + billTotal(b), 0);
  const qty = saved.reduce((a, b) => a + billQty(b), 0);
  const drafts = all.length - saved.length;
  const partyName = (id: string) => parties.find((p) => p.id === id)?.name ?? "—";
  const panelId = `${uid}-panel`;

  return (
    <section data-section id="purchase" aria-label="Today’s bills" className="flex min-w-0 flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{tab.title}</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {saved.length} {kind === "sale" ? "bills" : "entries"} · {num(qty)} qtl · {inr(total)}
            {drafts > 0 && <span className="text-brand-text"> · {drafts} draft{drafts > 1 ? "s" : ""}</span>}
          </p>
        </div>
        <div role="tablist" aria-label="Bill type" className="flex gap-0.5 rounded-full bg-muted p-[3px]">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${uid}-${t.id}`}
              aria-selected={kind === t.id}
              aria-controls={panelId}
              onClick={() => setKind(t.id)}
              className={cn("flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[13px] transition-colors", kind === t.id ? "bg-card font-semibold shadow-sm" : "text-foreground/70 hover:text-foreground")}
            >
              {t.label}
              <span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", kind === t.id ? "bg-muted" : "bg-card/70")}>{byKind[t.id].length}</span>
            </button>
          ))}
        </div>
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={`${uid}-${kind}`} className="flex min-w-0 flex-col gap-3">
        {/* Phones: one row per bill */}
        <ul className="-mx-1 flex flex-col divide-y divide-border md:hidden">
          {rows.map((b) => (
            <li key={b.id}>
              <Link href={`/bills/${b.no}`} className="flex items-start justify-between gap-3 rounded-xl px-1 py-3 transition-colors hover:bg-muted/60">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{partyName(b.partyId)}</div>
                  <div className="truncate text-xs text-muted-foreground">{b.no} · {fmtDate(b.date)} - {fmtTime(b.date)}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="font-semibold tabular-nums">{inr(billTotal(b))}</span>
                  {b.status === "draft" ? <Badge variant="brand" className="text-[11px]">Draft</Badge> : <ModeDot mode={b.mode} />}
                </div>
              </Link>
            </li>
          ))}
        </ul>

        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-36">Date - time</TableHead>
                <TableHead>{kind === "sale" ? "Bill no." : "Entry no."}</TableHead>
                <TableHead>{tab.party}</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="pl-6">Account</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{fmtDate(b.date)} - {fmtTime(b.date)}</TableCell>
                  <TableCell><Link href={`/bills/${b.no}`} className="font-medium hover:underline">{b.no}</Link></TableCell>
                  <TableCell className="font-medium">{partyName(b.partyId)}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{inr(billTotal(b))}</TableCell>
                  <TableCell className="pl-6">{b.status === "draft" ? <Badge variant="brand" className="text-[11px]">Draft</Badge> : <ModeDot mode={b.mode} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {!rows.length && <p className="py-8 text-center text-sm text-muted-foreground">No {kind === "sale" ? "sale bills" : "purchase entries"} yet today.</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3.5">
        <span className="text-[13px] text-muted-foreground">
          {all.length > LIMIT ? `Latest ${LIMIT} of ${all.length} · ${all.length - LIMIT} more in the register` : `${all.length} today`}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild><Link href={`/bills?type=${kind}`}>View all {kind === "sale" ? "sales" : "purchases"}<ArrowRight /></Link></Button>
          <Button variant="ink" size="sm" asChild><Link href={tab.addHref}><Plus />{tab.add}</Link></Button>
        </div>
      </div>
    </section>
  );
}
