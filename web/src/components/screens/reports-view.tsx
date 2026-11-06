"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Download, MessageCircle, Mic } from "lucide-react";
import { useAppStore } from "@/stores/app-store";
import { useAgentStore } from "@/stores/agent-store";
import { useDocumentActions } from "@/hooks/use-documents";
import { useOutstanding } from "@/hooks/use-today";
import { dayStats, stockValue, tripStats } from "@/lib/calc";
import { fmtDate, inr, isoDay, num } from "@/lib/format";
import { presetRange, rangeDates, rangeLabel, rangeToQuery, type DayRange } from "@/lib/range";
import { DateRangePicker } from "@/components/common/date-range-picker";
import { statementSpan } from "@/components/common/statement-period-bar";
import { TODAY } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export function ReportsView() {
  const docs = useDocumentActions();
  const out = useOutstanding();
  const { stock, trips, settings, updateSettings, activity, bills, payments } = useAppStore(useShallow((s) => ({ stock: s.stock, trips: s.trips, settings: s.settings, updateSettings: s.updateSettings, activity: s.activity, bills: s.bills, payments: s.payments })));
  // One period for the page: statements and the cash / UPI / udhaar books follow it.
  const minDay = useAppStore((s) => s.bills.map((b) => isoDay(b.date)).sort()[0] ?? TODAY);
  const parties = useAppStore((s) => s.parties);
  const recentPdfs = useMemo(() => {
    const out: [string, string, string][] = [];
    const recent = bills.filter((b) => b.status !== "cancelled").sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2);
    for (const b of recent) {
      const p = parties.find((x) => x.id === b.partyId);
      out.push([`${b.no}_${(p?.name ?? "party").replace(/\s+/g, "-")}.pdf`, `${b.kind === "sale" ? "Sale bill" : "Purchase"} · ${fmtDate(b.date)}`, `/documents/bill/${b.no}`]);
    }
    if (bills.length) out.push([`Sales-report_${TODAY}.pdf`, "Daily sales · today", "/documents/report/sales"]);
    const p = recent[0] && parties.find((x) => x.id === recent[0].partyId);
    if (p) out.push([`Statement_${p.name.replace(/\s+/g, "-")}.pdf`, "Statement · khata", `/documents/statement/${p.id}`]);
    return out;
  }, [bills, parties]);
  const [range, setRange] = useState<DayRange>(() => presetRange("today", TODAY, minDay));
  const span = statementSpan(range);
  /** The books need explicit dates, so "All time" becomes first entry → today. */
  const bookSpan = { from: range.from, to: range.to };
  /** Sales / purchase totals for the chosen period. */
  const rd = dayStats(bills, payments, bookSpan);
  const rq = rangeToQuery(range);
  const isToday = range.from === TODAY && range.to === TODAY;
  const period = rangeLabel(range, TODAY);
  const t = tripStats(trips);
  const topDebtor = out.debtors[0]?.party;

  // `ranged`: follows the period picker. Others are today-only reports for now.
  const reports: { tag: string; t: string; d: string; k: string; brand?: boolean; ranged?: boolean; view: string; pdf: () => void; share: () => void }[] = [
    { tag: "SAL", t: "Sales report", d: "Bills, accounts, commodities, buyers", k: `${period} ${inr(rd.salesTotal)} · ${rd.salesCount} bills`, brand: true, ranged: true, view: `/documents/report/sales?${rq}`, pdf: () => docs.downloadReport({ kind: "sale", span: bookSpan }), share: () => docs.shareReport({ kind: "sale", span: bookSpan }) },
    { tag: "PUR", t: "Purchase report", d: "Kisan-wise arrivals and rates", k: `${period} ${inr(rd.purchaseTotal)} · ${num(rd.purchaseQty)} qtl`, brand: true, ranged: true, view: `/documents/report/purchase?${rq}`, pdf: () => docs.downloadReport({ kind: "purchase", span: bookSpan }), share: () => docs.shareReport({ kind: "purchase", span: bookSpan }) },
    { tag: "DAY", t: "Day book", d: "Every entry in time order", k: `${activity.length} entries in the log`, view: "/activity", pdf: () => docs.downloadReport(), share: () => docs.shareReport() },
    { tag: "DR", t: "Debtors outstanding", d: "Ageing, overdue, due dates", k: `${inr(out.receivable)} · ${out.debtors.length} parties`, view: "/debtors", ranged: true, pdf: () => topDebtor && docs.downloadStatement(topDebtor.id, span), share: () => topDebtor && docs.shareStatement(topDebtor.id, true, span) },
    { tag: "CR", t: "Creditors outstanding", d: "What you owe and when", k: `${inr(out.payable)} · ${out.creditors.length} parties`, view: "/creditors", ranged: true, pdf: () => out.creditors[0] && docs.downloadStatement(out.creditors[0].party.id, span), share: () => out.creditors[0] && docs.shareStatement(out.creditors[0].party.id, false, span) },
    { tag: "KH", t: "Party statement", d: "Khata for one party", k: "Choose a party when you open it", ranged: true, view: `/documents/statement/${topDebtor?.id ?? "p-rt"}${span ? `?${rangeToQuery(range)}` : ""}`, pdf: () => topDebtor && docs.downloadStatement(topDebtor.id, span), share: () => topDebtor && docs.shareStatement(topDebtor.id, false, span) },
    { tag: "CSH", t: "Cash book", d: "Opening, in, out, closing", k: `${period} · cash ledger`, ranged: true, view: "/ledgers", pdf: () => docs.downloadBookFor("cash", bookSpan), share: () => docs.shareBookFor("cash", bookSpan) },
    { tag: "UPI", t: "UPI book", d: "All UPI receipts and payments", k: `${period} · UPI ledger`, ranged: true, view: "/ledgers", pdf: () => docs.downloadBookFor("upi", bookSpan), share: () => docs.shareBookFor("upi", bookSpan) },
    { tag: "UDH", t: "Udhaar book", d: "Credit given and taken", k: `Net ${inr(out.net)} now`, ranged: true, view: "/ledgers", pdf: () => docs.downloadBookFor("udhaar", bookSpan), share: () => docs.shareBookFor("udhaar", bookSpan) },
    { tag: "STK", t: "Stock report", d: "Godown stock and value", k: `${num(stock.reduce((a, s) => a + s.stockQty, 0))} qtl · ${inr(stockValue(stock))}`, view: "/stock", pdf: () => docs.downloadReport(), share: () => docs.shareReport() },
    { tag: "TRK", t: "Freight & transport", d: "Trips, freight paid and due", k: `${t.total} trips · ${inr(t.freight)}`, view: "/transport", pdf: () => docs.downloadReport(), share: () => docs.shareReport() },
    { tag: "P&L", t: "Margin & aadhat", d: "Gross margin and commission", k: `${period} ${inr(rd.margin)} · aadhat ${inr(rd.aadhat)}`, brand: true, ranged: true, view: `/documents/report/sales?${rq}`, pdf: () => docs.downloadReport({ kind: "sale", span: bookSpan }), share: () => docs.shareReport({ kind: "sale", span: bookSpan }) },
  ];

  const auto = [
    ["daily", "Daily sales report", "Every day at 8:00 PM · to your WhatsApp"],
    ["weekly", "Debtors outstanding", "Every Monday at 9:00 AM · to your WhatsApp"],
    ["monthly", "Margin & aadhat", "1st of every month · to your WhatsApp"],
  ] as const;

  return (
    <>
      <PageHeader
        eyebrow="View, download as PDF or send on WhatsApp"
        title="Reports"
        actions={
          <Button variant="ink" onClick={() => useAgentStore.getState().submit("Aaj ki sales report ka PDF banao")}>
            <Mic />“Aaj ki sales report ka PDF banao”
          </Button>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-card px-4 py-2.5">
        <div className="text-[13px] text-foreground/80">
          <span className="font-semibold text-foreground">Period</span> · {rangeDates(range)}
          <span className="hidden text-muted-foreground sm:inline"> · sales, purchase, statements and the books follow this</span>
        </div>
        <DateRangePicker value={range} onChange={setRange} min={minDay} />
      </div>
      <section data-section aria-label="Reports" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {reports.map((r) => (
          <article key={r.t} className="flex flex-col gap-2.5 rounded-[22px] bg-card p-[18px]">
            <div className="flex items-center gap-3">
              <span aria-hidden className={cn("flex size-10 items-center justify-center rounded-xl text-xs font-bold", r.brand ? "bg-accent text-accent-foreground" : "bg-muted")}>{r.tag}</span>
              <div className="min-w-0"><h2 className="text-[15px] font-semibold">{r.t}</h2><div className="text-xs text-muted-foreground">{r.d}</div></div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-foreground/80">
              {r.k}
              {!r.ranged && !isToday && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Today only</span>}
            </div>
            <div className="mt-auto flex gap-1.5">
              <Button variant="outline" size="sm" className="flex-1" asChild><Link href={r.view}>View</Link></Button>
              <Button variant="ink" size="sm" className="flex-1" onClick={r.pdf} aria-label={`Download ${r.t} as PDF`}><Download />PDF</Button>
              <Button size="sm" className="flex-1" onClick={r.share} aria-label={`Send ${r.t} on WhatsApp`}><MessageCircle />WhatsApp</Button>
            </div>
          </article>
        ))}
      </section>
      <section data-section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-2.5 rounded-[26px] bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Automatic reports</h2>
          <p className="text-[13px] text-muted-foreground">Munim creates the PDF and opens it ready to send on your WhatsApp at the set time.</p>
          {auto.map(([k, l, s]) => (
            <div key={k} className="flex items-center gap-4 border-t border-border py-3">
              <div className="min-w-0 flex-1"><div className="text-sm font-medium">{l}</div><div className="text-xs text-muted-foreground">{s}</div></div>
              <Switch aria-label={l} checked={settings.autoReports[k]} onCheckedChange={(c) => updateSettings({ autoReports: { ...settings.autoReports, [k]: c } })} />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2.5 rounded-[26px] bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Recent PDFs</h2>
          {recentPdfs.length === 0 && <p className="border-t border-border pt-3 text-[13px] text-muted-foreground">Bills and statements you create show up here.</p>}
          {recentPdfs.map(([n, m, h]) => (
            <div key={n} className="flex items-center gap-3 border-t border-border py-2.5">
              <span aria-hidden className="flex h-10 w-8 items-center justify-center rounded-md bg-accent text-[10px] font-bold text-accent-foreground">PDF</span>
              <div className="min-w-0 flex-1"><div className="text-[13px] font-semibold break-all">{n}</div><div className="text-xs text-muted-foreground">{m}</div></div>
              <Link href={h} className="text-[13px] text-brand-text hover:underline">Open</Link>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
