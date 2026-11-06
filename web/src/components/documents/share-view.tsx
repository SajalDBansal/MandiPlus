"use client";
import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useShallow } from "zustand/react/shallow";
import { Check, Copy, Download, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { useAppStore } from "@/stores/app-store";
import { useDocumentActions } from "@/hooks/use-documents";
import { summarizeParty } from "@/lib/calc";
import { reportKindFromSlug, reportSlug, tradeReportData } from "@/lib/reports";
import { billMessage, reminderMessage, reportMessage, statementMessage, waLink, withPeriod } from "@/lib/share";
import { rangeDates, rangeFromQuery, rangeToQuery, type DayRange } from "@/lib/range";
import { DateRangePicker } from "@/components/common/date-range-picker";
import { initials, isoDay } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Kind = "bill" | "reminder" | "statement" | "report";

export function ShareView() {
  const params = useSearchParams();
  const router = useRouter();
  const docs = useDocumentActions();
  const { bills, parties, payments, firm, logActivity } = useAppStore(useShallow((s) => ({ bills: s.bills, parties: s.parties, payments: s.payments, firm: s.firm, logActivity: s.logActivity })));
  const kind = (params.get("kind") as Kind) || "bill";
  const latestBill = [...bills].filter((b) => b.status !== "cancelled").sort((a, b) => b.date.localeCompare(a.date))[0];
  const bill = bills.find((b) => b.no === (params.get("bill") ?? latestBill?.no));
  const party = parties.find((p) => p.id === (params.get("party") ?? bill?.partyId)) ?? parties[0];
  const summary = party ? summarizeParty(party, bills, payments, TODAY) : undefined;

  // Period for statements / reminders (default: full khata) and reports (default: today),
  // kept in the URL like the PDF preview.
  const pathname = usePathname();
  const isStatement = kind === "statement" || kind === "reminder";
  const isReport = kind === "report";
  const reportKind = reportKindFromSlug(params.get("report") ?? "sales");
  const minDay = isReport
    ? (bills.map((b) => isoDay(b.date)).sort()[0] ?? TODAY)
    : party
      ? [isoDay(party.since), ...bills.filter((b) => b.partyId === party.id).map((b) => isoDay(b.date))].sort()[0]
      : TODAY;
  const range = rangeFromQuery((k) => params.get(k), TODAY, minDay, isReport ? "today" : "all");
  const span = isStatement && range.preset !== "all" ? range : undefined;
  const reportSpan = { from: range.from, to: range.to };
  const rangeQuery = span ? `?${rangeToQuery(range)}` : "";
  const setRange = (r: DayRange) => {
    const q = new URLSearchParams(params.toString());
    ["range", "from", "to"].forEach((k) => q.delete(k));
    if (isReport || r.preset !== "all") new URLSearchParams(rangeToQuery(r)).forEach((v, k) => q.set(k, v));
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };
  const setReportKind = (k: "sale" | "purchase") => {
    const q = new URLSearchParams(params.toString());
    q.set("report", reportSlug(k));
    setMsg(null);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };
  const reportFile = `${reportKind === "sale" ? "Sales" : "Purchase"}-report${reportSpan.from === reportSpan.to ? `_${reportSpan.from}` : `_${reportSpan.from}_to_${reportSpan.to}`}.pdf`;

  const defaultMsg = (() => {
    if (kind === "report") return reportMessage(tradeReportData(reportKind, bills, payments, parties, reportSpan));
    if (!party || !summary) return "";
    if (kind === "bill" && bill) return billMessage(bill, party, summary, firm);
    if (kind === "reminder") return withPeriod(reminderMessage(party, summary, firm), span);
    return withPeriod(statementMessage(party, summary, firm), span);
  })();
  const [msg, setMsg] = useState<string | null>(null);
  const text = msg ?? defaultMsg;
  const [phase, setPhase] = useState<"ready" | "opened" | "sent">("ready");

  const setKind = (k: Kind) => {
    setMsg(null);
    setPhase("ready");
    const q = new URLSearchParams({ kind: k });
    if (k === "bill" && bill) q.set("bill", bill.no);
    if (k !== "bill" && k !== "report" && party) q.set("party", party.id);
    // Keep the chosen period when switching between statement and reminder.
    if ((k === "statement" || k === "reminder") && span) new URLSearchParams(rangeToQuery(range)).forEach((v, key) => q.set(key, v));
    router.replace(`/share?${q.toString()}`);
  };

  const to = kind === "report" ? { name: `${firm.name} (me)`, phone: "", ini: "ME" } : { name: party?.name ?? "", phone: party?.whatsapp ?? "", ini: initials(party?.name ?? "") };
  const file = kind === "report" ? reportFile : kind === "bill" ? `${bill?.no}_${party?.name.replace(/\s+/g, "-")}.pdf` : `Statement_${party?.name.replace(/\s+/g, "-")}${!span ? "" : span.from === span.to ? `_${span.from}` : `_${span.from}_to_${span.to}`}.pdf`;

  const open = async () => {
    if (kind === "bill" && bill) await docs.shareBill(bill.no);
    else if (kind === "report") await docs.shareReport({ kind: reportKind, span: reportSpan });
    else if (party) await docs.shareStatement(party.id, kind === "reminder", span);
    setPhase("opened");
  };
  const openWithEdited = () => {
    window.open(waLink(to.phone, text), "_blank", "noopener,noreferrer");
    setPhase("opened");
  };

  const stepsList = [
    ["PDF created", "From the saved data, in your bill format"],
    ["Contact matched", kind === "report" ? "Your own number" : "Number from the party’s profile"],
    ["WhatsApp opens", "Chat opens with the PDF and message filled in"],
    ["You tap Send", "Nothing is sent without your tap"],
  ];
  const cur = phase === "ready" ? 2 : phase === "opened" ? 3 : 4;

  return (
    <>
      <PageHeader
        eyebrow={<><Link href="/bills" className="hover:underline">Bills</Link> / Share</>}
        title="Send on WhatsApp"
        actions={
          <div role="tablist" aria-label="What to send" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 rounded-full bg-card p-1">
            {([["bill", "Bill"], ["reminder", "Payment reminder"], ["statement", "Statement"], ["report", "Daily report"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={cn("h-10 cursor-pointer rounded-full px-4 text-[13px] font-semibold", kind === k ? "bg-ink text-ink-foreground" : "text-foreground/70")}>{l}</button>
            ))}
          </div>
        }
      />
      <section data-section className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[1.3_1_480px] flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6">
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-foreground/80">To</span>
            <div className="flex items-center gap-3 rounded-2xl border border-input p-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-muted text-xs font-bold">{to.ini}</span>
              <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{to.name}</div><div className="text-xs text-muted-foreground">{to.phone ? `+91 ${to.phone} · WhatsApp` : "Opens WhatsApp — pick the chat"}</div></div>
              {kind !== "report" && <Button variant="outline" size="sm" asChild><Link href="/parties">Change</Link></Button>}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-foreground/80">Attachment</span>
            <div className="flex items-center gap-3 rounded-2xl bg-muted p-3">
              <span aria-hidden className="flex h-11 w-9 items-center justify-center rounded-md bg-accent text-[10px] font-bold text-accent-foreground">PDF</span>
              <div className="min-w-0 flex-1 text-sm font-semibold break-all">{file}</div>
              <Link href={kind === "report" ? `/documents/report/${reportSlug(reportKind)}?${rangeToQuery(range)}` : kind === "bill" ? `/documents/bill/${bill?.no}` : `/documents/statement/${party?.id}${rangeQuery}`} className="text-[13px] text-brand-text hover:underline">Preview</Link>
            </div>
            {isReport && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border px-3 py-2">
                <div role="tablist" aria-label="Report type" className="flex gap-0.5 rounded-full bg-muted p-[3px]">
                  {(["sale", "purchase"] as const).map((k) => (
                    <button key={k} type="button" role="tab" aria-selected={reportKind === k} onClick={() => setReportKind(k)} className={cn("h-8 cursor-pointer rounded-full px-3.5 text-[13px]", reportKind === k ? "bg-card font-semibold shadow-sm" : "text-foreground/70")}>
                      {k === "sale" ? "Sales" : "Purchase"}
                    </button>
                  ))}
                </div>
                <DateRangePicker value={range} onChange={setRange} min={minDay} />
              </div>
            )}
            {isStatement && party && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border px-3 py-2">
                <span className="text-[13px] text-foreground/80">
                  Statement covers <b className="text-foreground">{span ? rangeDates(span) : "the full khata"}</b>
                </span>
                <DateRangePicker value={range} onChange={setRange} min={minDay} />
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="msg">Message</Label>
            <Textarea id="msg" rows={7} value={text} onChange={(e) => setMsg(e.target.value)} />
            {msg !== null && <button type="button" onClick={() => setMsg(null)} className="cursor-pointer self-start text-xs text-brand-text hover:underline">Reset to suggested message</button>}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Button size="lg" className="flex-1 basis-56" onClick={msg === null ? open : openWithEdited}><MessageCircle />Open WhatsApp</Button>
            <Button variant="outline" size="lg" onClick={() => { void navigator.clipboard?.writeText(text); toast.success("Message copied"); }}><Copy />Copy</Button>
            <Button variant="outline" size="lg" onClick={() => (kind === "bill" && bill ? docs.downloadBill(bill.no) : kind === "report" ? docs.downloadReport({ kind: reportKind, span: reportSpan }) : party && docs.downloadStatement(party.id, span))}><Download />PDF</Button>
          </div>
          <p className="text-xs text-muted-foreground">On a phone, WhatsApp opens with the PDF attached through the share sheet. On a computer, WhatsApp opens with the message — attach the downloaded PDF before sending.</p>
        </div>
        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-[26px] bg-card p-5 sm:p-6">
            <h2 className="text-base font-semibold">What happens</h2>
            <ol className="flex flex-col gap-2.5">
              {stepsList.map(([t, s], i) => (
                <li key={t} className="flex items-start gap-3">
                  <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white", i < cur ? "bg-success" : i === cur ? "bg-primary" : "bg-input text-foreground/70")}>{i < cur ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}</span>
                  <div><div className="text-sm font-semibold">{t}</div><div className="text-xs text-muted-foreground">{s}</div></div>
                </li>
              ))}
            </ol>
            {phase === "opened" && (
              <div className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-accent p-3 text-accent-foreground">
                <span className="flex-1 text-[13px] font-medium">WhatsApp is open — tap Send there.</span>
                <Button size="sm" onClick={() => { setPhase("sent"); logActivity({ source: "manual", kind: "share", who: "Sajal", title: `Sent ${kind === "report" ? "sales report" : kind} on WhatsApp`, detail: `To ${to.name}`, status: "done" }); }}>I’ve sent it</Button>
              </div>
            )}
            {phase === "sent" && <Badge variant="success" className="self-start px-3 py-2 text-[13px]">Marked as sent · logged in Activity</Badge>}
          </div>
          <div className="flex flex-col gap-3 rounded-[26px] bg-card p-5 sm:p-6">
            <h2 className="text-base font-semibold">What {kind === "report" ? "you" : party?.alias} receive{kind === "report" ? "" : "s"}</h2>
            <div className="flex flex-col items-end rounded-2xl bg-muted p-4">
              <div className="flex max-w-[300px] flex-col gap-2 rounded-[16px_16px_4px_16px] border border-border bg-card p-2">
                <div className="flex items-center gap-2.5 rounded-lg bg-muted p-2.5">
                  <span aria-hidden className="flex h-8 w-7 items-center justify-center rounded bg-primary text-[9px] font-bold text-white">PDF</span>
                  <span className="text-xs font-semibold break-all">{file}</span>
                </div>
                <div className="px-1 text-[13px] leading-relaxed whitespace-pre-line">{text}</div>
              </div>
            </div>
          </div>
        </aside>
      </section>
    </>
  );
}
