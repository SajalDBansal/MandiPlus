"use client";
import Link from "next/link";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useShallow } from "zustand/react/shallow";
import { Download, MessageCircle, Printer } from "lucide-react";
import { useAppStore } from "@/stores/app-store";
import { useDocumentActions } from "@/hooks/use-documents";
import { partyLedger, sliceLedger, summarizeParty } from "@/lib/calc";
import { isoDay } from "@/lib/format";
import { rangeDates, rangeFromQuery, rangeToQuery, type DayRange } from "@/lib/range";
import { DateRangePicker } from "@/components/common/date-range-picker";
import { REPORT_LABEL, reportKindFromSlug, reportSlug, tradeReportData } from "@/lib/reports";
import { TODAY } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { BillPaper, ReportPaper, StatementPaper } from "./papers";
import { cn } from "@/lib/utils";

export function DocumentView() {
  const { kind, ref } = useParams<{ kind: string; ref: string }>();
  const id = decodeURIComponent(ref);
  const docs = useDocumentActions();
  const { bills, parties, payments, firm, settings, updateSettings } = useAppStore(useShallow((s) => ({ bills: s.bills, parties: s.parties, payments: s.payments, firm: s.firm, settings: s.settings, updateSettings: s.updateSettings })));
  const bill = kind === "bill" ? bills.find((b) => b.no === id.toUpperCase()) : undefined;
  const party = kind === "statement" ? parties.find((p) => p.id === id) : parties.find((p) => p.id === bill?.partyId);
  const summary = party ? summarizeParty(party, bills, payments, TODAY) : null;

  // The period comes from the URL (?range=7d or ?from=&to=) so previews can be linked to.
  // Statements default to all time, reports to today.
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const isReport = kind === "report";
  const reportKind = reportKindFromSlug(id);
  const entries = kind === "statement" && party ? partyLedger(party, bills, payments) : [];
  const firstBill = bills.map((b) => isoDay(b.date)).sort()[0] ?? TODAY;
  const minDay = isReport ? firstBill : entries.length ? isoDay(entries[0].date) : party ? isoDay(party.since) : TODAY;
  const range = rangeFromQuery((k) => params.get(k), TODAY, minDay, isReport ? "today" : "all");
  /** Statement cut (none = full khata). Reports always use the range's dates. */
  const span = !isReport && range.preset === "all" ? undefined : range;
  const reportSpan = { from: range.from, to: range.to };
  const cut = sliceLedger(entries, span);
  const report = isReport ? tradeReportData(reportKind, bills, payments, parties, reportSpan) : null;
  const setRange = (r: DayRange) => router.replace(!isReport && r.preset === "all" ? pathname : `${pathname}?${rangeToQuery(r)}`, { scroll: false });
  const query = span ? `?${rangeToQuery(range)}` : "";
  const fileSpan = isReport ? reportSpan : span;
  const suffix = !fileSpan ? "" : fileSpan.from === fileSpan.to ? `_${fileSpan.from}` : `_${fileSpan.from}_to_${fileSpan.to}`;

  const latestBill = [...bills].filter((b) => b.status !== "cancelled").sort((a, b) => b.date.localeCompare(a.date))[0];
  const tabParty = party ?? parties.find((p) => p.id === latestBill?.partyId) ?? parties[0];
  const tabs = [
    { href: bill ? `/documents/bill/${bill.no}` : latestBill ? `/documents/bill/${latestBill.no}` : "/bills", label: bill ? `Bill ${bill.no}` : "Bill", on: kind === "bill" },
    { href: tabParty ? `/documents/statement/${tabParty.id}${kind === "statement" ? query : ""}` : "/parties", label: "Party statement", on: kind === "statement" },
    { href: `/documents/report/${reportSlug(reportKind)}${isReport ? query : ""}`, label: "Sales / purchase report", on: isReport },
  ];
  const fileName = kind === "bill" && bill ? `${bill.no}_${party?.name.replace(/\s+/g, "-")}.pdf` : kind === "statement" && party ? `Statement_${party.name.replace(/\s+/g, "-")}${suffix}.pdf` : `${reportKind === "sale" ? "Sales" : "Purchase"}-report${suffix}.pdf`;
  const missing = (kind === "bill" && (!bill || !party)) || (kind === "statement" && !party) || !["bill", "statement", "report"].includes(kind);

  const download = () => (kind === "bill" && bill ? docs.downloadBill(bill.no) : kind === "statement" && party ? docs.downloadStatement(party.id, span) : docs.downloadReport({ kind: reportKind, span: reportSpan }));
  const share = () => (kind === "bill" && bill ? docs.shareBill(bill.no) : kind === "statement" && party ? docs.shareStatement(party.id, (summary?.overdue ?? 0) > 0, span) : docs.shareReport({ kind: reportKind, span: reportSpan }));

  return (
    <>
      <PageHeader
        eyebrow={<><Link href="/reports" className="hover:underline">Reports</Link> / PDF</>}
        title="PDF preview"
        actions={
          <div role="tablist" aria-label="Document" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 rounded-full bg-card p-1">
            {tabs.map((t) => (
              <Link key={t.label} role="tab" aria-selected={t.on} href={t.href} className={cn("flex h-10 items-center rounded-full px-4 text-[13px] font-semibold", t.on ? "bg-ink text-ink-foreground" : "text-foreground/70 hover:text-foreground")}>{t.label}</Link>
            ))}
          </div>
        }
      />
      {missing ? (
        <div className="rounded-3xl bg-card p-8 text-sm text-muted-foreground">Document not found.</div>
      ) : (
        <section data-section className="flex flex-wrap items-start gap-5">
          <div className="flex min-w-0 flex-[2_1_640px] flex-col gap-3.5 rounded-[26px] bg-[#dcdcdc] p-4 sm:p-7 dark:bg-[#2a2a2a]">
            {((kind === "statement" && party) || isReport) && (
              <div className="mx-auto flex w-full max-w-[720px] flex-wrap items-center justify-between gap-2">
                {isReport ? (
                  <div role="tablist" aria-label="Report type" className="flex gap-0.5 rounded-full bg-card p-1">
                    {(["sale", "purchase"] as const).map((k) => (
                      <Link
                        key={k}
                        role="tab"
                        aria-selected={reportKind === k}
                        href={`/documents/report/${reportSlug(k)}?${rangeToQuery(range)}`}
                        replace
                        scroll={false}
                        className={cn("flex h-9 items-center rounded-full px-4 text-[13px] font-semibold", reportKind === k ? "bg-ink text-ink-foreground" : "text-foreground/70 hover:text-foreground")}
                      >
                        {REPORT_LABEL[k]}
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="text-[13px] text-foreground/80">
                    <span className="font-semibold text-foreground">Statement period</span> · {span ? rangeDates(range) : "all entries"}
                  </div>
                )}
                <DateRangePicker value={range} onChange={setRange} min={minDay} />
              </div>
            )}
            <div className="mx-auto flex w-full max-w-[720px] justify-between gap-3 text-[13px] text-foreground/80"><span className="truncate">{fileName}</span><span className="shrink-0">Page 1 · A4</span></div>
            {kind === "bill" && bill && party && summary && <BillPaper bill={bill} party={party} firm={firm} summary={summary} showBalance={settings.pdf.showBalance} />}
            {kind === "statement" && party && summary && (
              <StatementPaper
                party={party}
                firm={firm}
                entries={cut.rows}
                summary={summary}
                period={span}
                broughtForward={span && cut.hasBf ? cut.broughtForward : undefined}
                closing={span ? cut.closing : undefined}
              />
            )}
            {kind === "report" && report && <ReportPaper firm={firm} data={report} />}
          </div>
          <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 lg:sticky lg:top-6">
            <div className="flex flex-col gap-3 rounded-3xl bg-card p-5">
              <div className="flex items-center gap-3">
                <span aria-hidden className="flex h-13 w-11 items-center justify-center rounded-lg bg-accent text-[11px] font-bold text-accent-foreground">PDF</span>
                <div className="min-w-0"><div className="text-sm font-semibold break-all">{fileName}</div><div className="text-xs text-muted-foreground">A4 · created on download</div></div>
              </div>
              <Button variant="ink" size="lg" onClick={download}><Download />Download PDF</Button>
              <Button size="lg" onClick={share}><MessageCircle />{kind === "bill" ? `Send to ${party?.alias} on WhatsApp` : kind === "statement" ? "Send statement on WhatsApp" : `Send ${REPORT_LABEL[reportKind].toLowerCase()} on WhatsApp`}</Button>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={() => window.print()}><Printer />Print</Button>
                <Button variant="outline" asChild><Link href={kind === "bill" ? `/share?kind=bill&bill=${bill?.no}` : kind === "statement" ? `/share?kind=statement&party=${party?.id}` : `/share?kind=report&report=${reportSlug(reportKind)}&${rangeToQuery(range)}`}>Edit message</Link></Button>
              </div>
            </div>
            <div className="flex flex-col gap-3 rounded-3xl bg-card p-5">
              <h2 className="text-[15px] font-semibold">PDF options</h2>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="paper">Paper size</Label>
                <select id="paper" value={settings.pdf.paper} onChange={(e) => updateSettings({ pdf: { ...settings.pdf, paper: e.target.value as "a4" } })} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm">
                  <option value="a4">A4</option><option value="a5">A5 (half page)</option><option value="thermal">3-inch thermal receipt</option>
                </select>
              </div>
              <label className="flex items-center justify-between gap-3 text-[13px]">Show previous balance<Switch checked={settings.pdf.showBalance} onCheckedChange={(c) => updateSettings({ pdf: { ...settings.pdf, showBalance: c } })} /></label>
              <label className="flex items-center justify-between gap-3 text-[13px]">Add UPI QR for payment<Switch checked={settings.pdf.upiQr} onCheckedChange={(c) => updateSettings({ pdf: { ...settings.pdf, upiQr: c } })} /></label>
            </div>
            <div className="flex flex-col gap-2 rounded-3xl border border-hero-line bg-hero p-5 text-white">
              <div className="text-xs font-semibold tracking-[0.06em] text-[#f7a47c]">SAY IT INSTEAD</div>
              {(kind === "bill" ? ["Ramesh ko ye bill WhatsApp kar do", "Bill ka PDF download karo"] : kind === "statement" ? ["Ramesh ka khata PDF mein bhejo", "Overdue reminder ke saath bhejo"] : ["Is hafte ki sales report banao", "Pichle mahine ki kharid report bhejo"]).map((t) => (
                <div key={t} className="text-[13px] text-[#e6e6e6]">“{t}”</div>
              ))}
            </div>
          </aside>
        </section>
      )}
    </>
  );
}
