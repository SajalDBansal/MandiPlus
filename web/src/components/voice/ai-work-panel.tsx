"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useShallow } from "zustand/react/shallow";
import { Check, Download, FileText, MessageCircle, PencilLine, Smartphone } from "lucide-react";
import { useAgentStore, type PanelTab } from "@/stores/agent-store";
import { useAppStore } from "@/stores/app-store";
import { useDocumentActions } from "@/hooks/use-documents";
import { useDayStats, useOutstanding } from "@/hooks/use-today";
import { TODAY } from "@/lib/clock";
import { billSubtotal, billTotal, chargeLabel, chargeLines, draftImpact, summarizeParty } from "@/lib/calc";
import { daysBetween, fmtDate, fmtTime, inr, num } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RouteLine } from "@/components/common/route-line";
import { TripStatusBadge } from "@/components/common/status-pill";
import { cn } from "@/lib/utils";
import { presetRange, rangeToQuery, type DayRange } from "@/lib/range";
import { DateRangePicker } from "@/components/common/date-range-picker";

const BASE_TABS: { id: PanelTab; label: string }[] = [
  { id: "bill", label: "Bill" },
  { id: "share", label: "Share" },
  { id: "outstanding", label: "Outstanding" },
  { id: "today", label: "Today" },
  { id: "activity", label: "Activity" },
];

export function AiWorkPanel({ className }: { className?: string }) {
  const { tab, task, setTab, status } = useAgentStore(useShallow((s) => ({ tab: s.tab, task: s.task, setTab: s.setTab, status: s.status })));
  const tabs = useMemo(() => {
    const t = [...BASE_TABS];
    if (tab === "update") t.splice(1, 0, { id: "update", label: "Update" });
    if (tab === "trucks") t.splice(4, 0, { id: "trucks", label: "Trucks" });
    return t;
  }, [tab]);

  return (
    <section aria-label="AI work panel" className={cn("@container flex min-w-0 flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">AI work panel</h2>
            <Badge variant="brand" className="text-[11px]">{status === "thinking" ? "WORKING" : "LIVE"}</Badge>
          </div>
          <p className="mt-1 truncate text-[13px] text-muted-foreground">{task ? `Now: ${task.title}` : "Say a command — Munim’s work shows up here."}</p>
        </div>
        <div role="tablist" aria-label="AI output" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-1 rounded-full bg-muted p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn("h-8 cursor-pointer rounded-full px-3.5 text-[13px] font-medium transition-colors", tab === t.id ? "bg-ink text-ink-foreground" : "text-foreground/70 hover:text-foreground")}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <PhoneRequestCard />

      {task && task.steps.length > 0 && (
        <ol aria-label="What the agent is doing" className="flex flex-wrap gap-x-1.5 gap-y-2 rounded-[18px] bg-muted p-3">
          {task.steps.map((s, i) => (
            <li key={i} className="flex min-w-[104px] flex-1 items-center gap-1.5 text-xs">
              <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full text-white", s.state === "done" ? "bg-success" : s.state === "active" ? "bg-primary" : "bg-input")}>
                {s.state === "done" ? <Check className="size-3" strokeWidth={3} /> : <span className="text-[10px] font-bold">{i + 1}</span>}
              </span>
              <span className={cn(s.state === "pending" && "text-muted-foreground")}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      <AnimatePresence mode="wait">
        <motion.div key={tab + (task?.id ?? "")} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
          {tab === "bill" && <BillView />}
          {tab === "update" && <UpdateView />}
          {tab === "share" && <ShareView />}
          {tab === "outstanding" && <OutstandingView />}
          {tab === "today" && <TodayView />}
          {tab === "trucks" && <TrucksView />}
          {tab === "activity" && <ActivityView />}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-[20px] border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{children}</div>;
}

function BillView() {
  const task = useAgentStore((s) => s.task);
  const submit = useAgentStore((s) => s.submit);
  const { confirm, cancel } = useAgentStore.getState();
  const { bills, parties, payments } = useAppStore(useShallow((s) => ({ bills: s.bills, parties: s.parties, payments: s.payments })));
  const docs = useDocumentActions();
  const bill = bills.find((b) => b.no === task?.billNo);
  const party = parties.find((p) => p.id === (bill?.partyId ?? task?.partyId));

  if (!party) return <Empty>No bill in progress. Say the party, maal, quintal and rate — e.g. “40 quintal gehun 2,450 pe udhaar”.</Empty>;
  const summary = summarizeParty(party, bills, payments, TODAY);

  if (!bill)
    return (
      <div className="flex flex-col gap-3">
        <PartyBalanceCard partyName={party.name} code={party.code} summary={summary} />
        <div className="flex flex-wrap items-center gap-2 rounded-[18px] bg-accent p-4 text-accent-foreground">
          <span className="flex-1 text-sm font-medium">Payment kaise hua?</span>
          {["Cash", "UPI", "Udhaar"].map((m) => (
            <Button key={m} size="sm" variant="ink" onClick={() => submit(m)}>
              {m}
            </Button>
          ))}
        </div>
      </div>
    );

  const isDraft = bill.status === "draft";
  const total = billTotal(bill);
  const impact = isDraft ? draftImpact(bill, summary) : null;
  const udhaarPart = bill.mode === "udhaar" ? total - (bill.paidNow ?? 0) : 0;
  const prev = isDraft ? summary.balance : summary.balance - (bill.kind === "sale" ? udhaarPart : -udhaarPart);
  const next = isDraft ? impact!.newBalance : summary.balance;
  const limit = party.creditLimit;
  const usedPrev = limit ? Math.min(100, Math.max(0, (prev / limit) * 100)) : 0;
  const usedNext = limit ? Math.min(100, Math.max(0, (next / limit) * 100)) : 0;

  return (
    <div className="flex flex-col gap-3.5">
      {bill.kind === "sale" && (
        <div className="flex flex-col gap-3 rounded-[20px] bg-muted p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-full bg-card text-xs font-semibold">{party.code.slice(0, 2)}</span>
              <div>
                <div className="text-xs text-muted-foreground">Party balance · checked by Munim</div>
                <Link href={`/parties/${party.id}`} className="text-[15px] font-semibold hover:underline">{party.name}</Link>
              </div>
            </div>
            {summary.overdue > 0 ? <Badge variant="danger">{inr(summary.overdue)} overdue</Badge> : <Badge variant="success">No overdue</Badge>}
          </div>
          <div className="grid grid-cols-2 gap-2.5 @md:grid-cols-4">
            <Mini label="Previous balance" value={inr(prev)} />
            <Mini label="This bill" value={udhaarPart ? `+ ${inr(udhaarPart)}` : `${inr(total)} paid`} />
            <Mini label={isDraft ? "New balance" : "Balance now"} value={inr(next)} accent />
            <Mini label="Credit limit" value={limit ? inr(limit) : "—"} />
          </div>
          {limit ? (
            <div>
              <div className="flex h-2 overflow-hidden rounded-full bg-border">
                <span className="bg-ink" style={{ width: `${usedPrev}%` }} />
                <span className="bg-primary" style={{ width: `${Math.max(0, usedNext - usedPrev)}%` }} />
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                <span>{Math.round(usedNext)}% of limit used{isDraft ? " after this bill" : ""}</span>
                <span>{inr(Math.max(0, limit - next))} left</span>
              </div>
            </div>
          ) : null}
          <ul className="flex flex-col gap-1.5 text-xs">
            {summary.open
              .filter((o) => o.ref !== bill.no)
              .slice(0, 3)
              .map((o) => {
                const late = daysBetween(o.due, TODAY);
                return (
                  <li key={o.ref + o.date} className="flex justify-between gap-2">
                    <span>{o.ref} · {inr(o.amount)} · {late > 0 ? "was due" : "due"} {fmtDate(o.due)}</span>
                    <span className={cn("font-semibold", late > 0 && "text-destructive")}>{late > 0 ? `${late} days overdue` : `in ${-late} days`}</span>
                  </li>
                );
              })}
            {bill.mode === "udhaar" && bill.dueDate && (
              <li className="flex justify-between gap-2">
                <span>{bill.no} (this bill) · {party.creditDays}-day terms</span>
                <span className="font-semibold">Due {fmtDate(bill.dueDate)} · {daysBetween(TODAY, bill.dueDate)} days</span>
              </li>
            )}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-[20px] border border-border p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground">{bill.kind === "sale" ? "Sale bill" : "Purchase"} · {isDraft ? "Draft" : bill.status === "cancelled" ? "Cancelled" : `Saved ${fmtTime(bill.date)}`}</div>
            <div className="text-[17px] font-semibold">{bill.no}{bill.kind === "purchase" ? ` · ${party.name}` : ""}</div>
          </div>
          <div role="group" aria-label="Payment account" className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-muted p-[3px]">
            {(["cash", "upi", "udhaar"] as const).map((m) => (
              <span
                key={m}
                aria-current={bill.mode === m ? "true" : undefined}
                className={cn(
                  "inline-flex h-7 items-center rounded-full px-3 text-xs leading-none whitespace-nowrap transition-colors",
                  bill.mode === m ? "bg-ink font-semibold text-ink-foreground shadow-sm" : "text-foreground/60"
                )}
              >
                {m === "upi" ? "UPI" : m[0].toUpperCase() + m.slice(1)}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5 text-[13px]">
          {bill.items.map((it) => (
            <div key={it.id} className="flex justify-between gap-2">
              <span>{it.commodity} {it.variety} · {+it.qty.toFixed(2)} qtl × ₹{num(it.rate)}</span>
              <span className="tabular-nums">{inr(it.qty * it.rate)}</span>
            </div>
          ))}
          {chargeLines(bill).map((c) => (
            <div key={c.id} className="flex justify-between gap-2 text-muted-foreground">
              <span>{chargeLabel(c)}</span>
              <span className="tabular-nums">{c.amount < 0 ? `− ${inr(-c.amount)}` : inr(c.amount)}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-border pt-3">
          <div>
            <div className="text-xs text-muted-foreground">Subtotal {inr(billSubtotal(bill))}</div>
            <div className="text-2xl font-bold tabular-nums">{inr(total)}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => docs.downloadBill(bill.no)}><Download />PDF</Button>
            <Button variant="outline" size="sm" onClick={() => docs.shareBill(bill.no)}><MessageCircle />WhatsApp</Button>
            <Button variant="outline" size="sm" asChild><Link href={`/bills/${bill.no}`}><PencilLine />Edit</Link></Button>
            {isDraft && (
              <>
                <Button variant="ghost" size="sm" onClick={cancel}>Cancel</Button>
                <Button size="sm" onClick={confirm}>Confirm &amp; save</Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Mini({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn("text-[15px] font-semibold tabular-nums", accent && "text-brand-text")}>{value}</div>
    </div>
  );
}

function PartyBalanceCard({ partyName, code, summary }: { partyName: string; code: string; summary: ReturnType<typeof summarizeParty> }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[20px] bg-muted p-4">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-full bg-card text-xs font-semibold">{code.slice(0, 2)}</span>
        <div>
          <div className="text-xs text-muted-foreground">Current balance</div>
          <div className="text-[15px] font-semibold">{partyName}</div>
        </div>
      </div>
      <div className="text-right">
        <div className="text-lg font-bold tabular-nums">{inr(Math.abs(summary.balance))}</div>
        {summary.overdue > 0 && <div className="text-xs font-semibold text-destructive">{inr(summary.overdue)} overdue</div>}
      </div>
    </div>
  );
}

function UpdateView() {
  const task = useAgentStore((s) => s.task);
  const parties = useAppStore((s) => s.parties);
  const u = task?.update;
  if (!u) return <Empty>No update in progress. Try “MB-1037 rate 5,650 kar do”.</Empty>;
  const party = parties.find((p) => p.id === task?.partyId);
  return (
    <div className="flex flex-col gap-3.5 rounded-[20px] border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-xs text-muted-foreground">Bill · {party?.name}</div>
          <div className="text-[17px] font-semibold">{u.billNo} — {u.changes.length} change{u.changes.length > 1 ? "s" : ""}</div>
        </div>
        <Badge variant="success">Applied · logged</Badge>
      </div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="pb-2 font-medium">Field</th>
            <th className="pb-2 font-medium">Before</th>
            <th className="pb-2 font-medium">After</th>
          </tr>
        </thead>
        <tbody>
          {u.changes.map((c) => (
            <tr key={c.field} className="border-t border-border">
              <td className="py-2.5">{c.field}</td>
              <td className="py-2.5 text-muted-foreground line-through">{c.from}</td>
              <td className="py-2.5 font-semibold text-brand-text">{c.to}</td>
            </tr>
          ))}
          <tr className="border-t border-border">
            <td className="py-2.5">Bill total</td>
            <td className="py-2.5 text-muted-foreground line-through">{inr(u.before)}</td>
            <td className="py-2.5 font-semibold text-brand-text">{inr(u.after)}</td>
          </tr>
        </tbody>
      </table>
      <Button variant="outline" size="sm" className="self-start" asChild>
        <Link href={`/bills/${u.billNo}`}>Open bill</Link>
      </Button>
    </div>
  );
}

function ShareView() {
  const task = useAgentStore((s) => s.task);
  const { bills, parties } = useAppStore(useShallow((s) => ({ bills: s.bills, parties: s.parties })));
  const docs = useDocumentActions();
  const share = task?.share;
  if (!share) return <Empty>Nothing to share yet. Try “Ramesh ko bill WhatsApp karo” or “Aaj ki sales report ka PDF banao”.</Empty>;
  const bill = bills.find((b) => b.no === share.billNo);
  const party = parties.find((p) => p.id === share.partyId);
  const span = task?.statementRange;
  const q = span ? rangeToQuery(span) : "";
  const reportKind = share.report ?? "sale";
  const reportSpan = span ?? { from: TODAY, to: TODAY };
  const reportQ = span ? q : "range=today";
  const sfx = (x: { from: string; to: string }) => (x.from === x.to ? `_${x.from}` : `_${x.from}_to_${x.to}`);
  const title = share.kind === "bill" ? `${bill?.no}_${party?.name.replace(/\s+/g, "-")}.pdf` : share.kind === "statement" ? `Statement_${party?.name.replace(/\s+/g, "-")}${span ? sfx(span) : ""}.pdf` : `${reportKind === "sale" ? "Sales" : "Purchase"}-report${sfx(reportSpan)}.pdf`;
  const previewHref = share.kind === "bill" ? `/documents/bill/${bill?.no}` : share.kind === "statement" ? `/documents/statement/${party?.id}${q ? `?${q}` : ""}` : `/documents/report/${reportKind === "sale" ? "sales" : "purchase"}?${reportQ}`;
  const shareHref = share.kind === "bill" ? `/share?kind=bill&bill=${bill?.no}` : share.kind === "statement" ? `/share?kind=statement&party=${party?.id}${q ? `&${q}` : ""}` : `/share?kind=report&report=${reportKind === "sale" ? "sales" : "purchase"}&${reportQ}`;
  return (
    <div className="flex flex-col gap-4 rounded-[20px] border border-border p-4">
      <div className="flex flex-wrap items-start gap-4">
        <Link href={previewHref} aria-label="Open PDF preview" className="flex h-32 w-24 shrink-0 flex-col gap-1.5 rounded-lg border border-border bg-white p-2.5">
          <span className="h-1.5 w-3/5 rounded-sm bg-primary" />
          <span className="h-1 rounded-sm bg-[#d8d8d8]" />
          <span className="h-1 w-4/5 rounded-sm bg-[#d8d8d8]" />
          <span className="mt-1 h-4 rounded-sm bg-[#efefef]" />
          <span className="h-1 rounded-sm bg-[#d8d8d8]" />
          <span className="mt-auto h-1 w-1/2 self-end rounded-sm bg-[#151515]" />
        </Link>
        <ol className="flex min-w-52 flex-1 flex-col gap-2.5 text-[13px]">
          <Step done title="PDF created" sub={title} />
          {share.kind !== "report" && <Step done title="Contact found" sub={`${party?.name} · ${party?.whatsapp ? `+91 ${party.whatsapp}` : "no number saved"}`} />}
          <Step title={share.kind === "report" ? "Ready to download or send" : "Open WhatsApp & tap Send"} sub="Nothing is sent without your tap" />
        </ol>
      </div>
      {share.kind === "statement" && party && <StatementRange partyId={party.id} />}
      {share.kind === "report" && <StatementRange label="Report period" hint="say “is hafte ki” or pick" fallback="today" />}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" asChild><Link href={previewHref}><FileText />Preview PDF</Link></Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => (share.kind === "bill" && bill ? docs.downloadBill(bill.no) : share.kind === "statement" && party ? docs.downloadStatement(party.id, span) : docs.downloadReport({ kind: reportKind, span: reportSpan }))}
        >
          <Download />Download
        </Button>
        <Button
          size="sm"
          onClick={() => (share.kind === "bill" && bill ? docs.shareBill(bill.no) : share.kind === "statement" && party ? docs.shareStatement(party.id, true, span) : docs.shareReport({ kind: reportKind, span: reportSpan }))}
        >
          <MessageCircle />Open WhatsApp
        </Button>
        <Button variant="ghost" size="sm" asChild><Link href={shareHref}>Edit message</Link></Button>
      </div>
    </div>
  );
}

function Step({ title, sub, done }: { title: string; sub: string; done?: boolean }) {
  return (
    <li className="flex gap-2.5">
      <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full text-white", done ? "bg-success" : "bg-primary")}>{done ? <Check className="size-3" strokeWidth={3} /> : <span className="size-1.5 rounded-full bg-white" />}</span>
      <span>
        <b className="font-semibold">{title}</b>
        <span className="block text-muted-foreground">{sub}</span>
      </span>
    </li>
  );
}

/**
 * Period for the agent's current task (said by voice, or picked here).
 * Statements fall back to the full khata, reports to today.
 */
function StatementRange({ partyId, label = "Statement period", hint = "say “is mahine ka” or pick", fallback = "all" }: { partyId?: string; label?: string; hint?: string; fallback?: "all" | "today" }) {
  const range = useAgentStore((s) => s.task?.statementRange);
  const setRange = useAgentStore((s) => s.setStatementRange);
  const minDay = useAppStore((s) => s.bills.filter((b) => !partyId || b.partyId === partyId).map((b) => b.date.slice(0, 10)).sort()[0] ?? TODAY);
  const value: DayRange = range ?? presetRange(fallback, TODAY, minDay);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-muted px-3 py-2">
      <span className="text-xs text-foreground/80">
        {label} <span className="text-muted-foreground">· {hint}</span>
      </span>
      <DateRangePicker value={value} onChange={(r) => setRange(fallback === "all" && r.preset === "all" ? undefined : r)} min={minDay} />
    </div>
  );
}

function OutstandingView() {
  const task = useAgentStore((s) => s.task);
  const out = useOutstanding();
  const docs = useDocumentActions();
  const s = out.all.find((x) => x.party.id === task?.partyId);
  if (!s) {
    return (
      <div className="grid grid-cols-1 gap-3 @md:grid-cols-3">
        <Box label="Receivable" value={inr(out.receivable)} sub={`${out.debtors.length} debtors`} />
        <Box label="Payable" value={inr(out.payable)} sub={`${out.creditors.length} creditors`} />
        <Box label="Net position" value={inr(out.net)} sub={`${inr(out.overdueReceivable)} overdue to collect`} />
      </div>
    );
  }
  const total = s.aging.b0 + s.aging.b16 + s.aging.b31 + s.aging.b60 || 1;
  return (
    <div className="flex flex-col gap-3.5 rounded-[20px] border border-border p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-xs text-muted-foreground">{s.side === "cr" ? "You owe" : "Outstanding"} · {s.party.name}</div>
          <div className="text-3xl font-bold tabular-nums">{inr(Math.abs(s.balance))}</div>
          {s.overdue > 0 ? <div className="mt-0.5 text-xs font-medium text-destructive">{inr(s.overdue)} overdue{s.party.creditLimit ? ` · limit ${inr(s.party.creditLimit)}` : ""}</div> : <div className="mt-0.5 text-xs text-muted-foreground">{s.nextDue ? `Next due ${fmtDate(s.nextDue.due)}` : "Nothing due"}</div>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild><Link href={`/parties/${s.party.id}`}>Open khata</Link></Button>
          {s.side === "dr" && <Button size="sm" onClick={() => docs.shareStatement(s.party.id, true, task?.statementRange)}><MessageCircle />WhatsApp reminder</Button>}
        </div>
      </div>
      {s.side === "dr" && <StatementRange partyId={s.party.id} />}
      {s.side === "dr" && (
        <>
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
            <span className="bg-ink" style={{ width: `${(s.aging.b0 / total) * 100}%` }} />
            <span className="bg-primary" style={{ width: `${(s.aging.b16 / total) * 100}%` }} />
            <span className="bg-udhaar" style={{ width: `${((s.aging.b31 + s.aging.b60) / total) * 100}%` }} />
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <Mini label="0–15 days" value={inr(s.aging.b0)} />
            <Mini label="16–30 days" value={inr(s.aging.b16)} />
            <Mini label="30+ days" value={inr(s.aging.b31 + s.aging.b60)} />
          </div>
        </>
      )}
    </div>
  );
}

function Box({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl bg-muted p-3.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{sub}</div>
    </div>
  );
}

function TodayView() {
  const d = useDayStats();
  const docs = useDocumentActions();
  return (
    <div className="grid grid-cols-2 gap-3.5 rounded-[20px] border border-border p-4">
      <Box label={`Today’s sales · ${d.salesCount} bills`} value={inr(d.salesTotal)} sub={`${num(d.salesQty)} qtl sold`} />
      <Box label={`Today’s purchase · ${d.purchaseCount}`} value={inr(d.purchaseTotal)} sub={`${num(d.purchaseQty)} qtl arrived`} />
      <div className="col-span-2 flex flex-col gap-2 text-[13px]">
        {[["Cash", d.cash], ["UPI", d.upi], ["Udhaar", d.udhaar]].map(([l, v]) => (
          <div key={l as string} className="flex justify-between"><span>{l}</span><span className="font-semibold tabular-nums">{inr(v as number)}</span></div>
        ))}
      </div>
      <div className="col-span-2 flex flex-wrap gap-2">
        <Button variant="ink" size="sm" onClick={() => docs.downloadReport()}><Download />Sales report PDF</Button>
        <Button variant="outline" size="sm" onClick={() => docs.shareReport()}><MessageCircle />Send to my WhatsApp</Button>
      </div>
    </div>
  );
}

function TrucksView() {
  const trips = useAppStore((s) => s.trips);
  return (
    <div className="flex flex-col gap-2.5">
      {trips.slice(0, 4).map((t) => (
        <div key={t.id} className="flex flex-col gap-2 rounded-2xl bg-muted p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold tracking-wide">{t.vehicleNo}</span>
            <TripStatusBadge status={t.status} />
          </div>
          <RouteLine from={t.from} to={t.to} progress={t.progress} delivered={t.status === "delivered"} compact />
          <Progress value={t.progress} className="sr-only" />
        </div>
      ))}
      <Button variant="link" size="sm" className="self-start px-0" asChild><Link href="/transport">All trips →</Link></Button>
    </div>
  );
}

function ActivityView() {
  const activity = useAppStore((s) => s.activity);
  return (
    <div className="flex flex-col gap-2.5">
      <ul className="flex flex-col rounded-[20px] border border-border">
        {activity.slice(0, 6).map((a) => (
          <li key={a.id} className="flex items-center gap-3 border-b border-border px-4 py-3 text-[13px] last:border-0">
            <span className="w-12 shrink-0 text-xs text-muted-foreground">{fmtTime(a.at)}</span>
            <span className="min-w-0 flex-1 truncate">{a.title}</span>
            <Badge variant={a.source === "voice" ? "brand" : "default"} className="text-[11px]">{a.source === "voice" ? "Voice" : "Manual"}</Badge>
          </li>
        ))}
      </ul>
      <Button variant="link" size="sm" className="self-start px-0" asChild><Link href="/activity">Open full activity log →</Link></Button>
    </div>
  );
}

/**
 * "Mobile number needed" form: shown when udhaar is asked for a party without a number
 * (server error party_phone_required / agent event request_phone). Type it here or just say it.
 */
function PhoneRequestCard() {
  const req = useAgentStore((s) => s.phoneRequest);
  if (!req) return null;
  return <PhoneRequestForm key={req.partyId} />;
}

function PhoneRequestForm() {
  const { req, submit, dismiss } = useAgentStore(useShallow((s) => ({ req: s.phoneRequest!, submit: s.submitPhone, dismiss: s.dismissPhone })));
  const [value, setValue] = useState("");
  const digits = value.replace(/\D/g, "");
  return (
    <motion.form
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      onSubmit={(e) => {
        e.preventDefault();
        submit(value);
      }}
      aria-label={req.title}
      className="flex flex-col gap-3 rounded-[20px] border-2 border-primary bg-accent/60 p-4"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Smartphone className="size-[18px]" aria-hidden />
        </span>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold">{req.title}</div>
          <p className="text-[13px] text-foreground/80">{req.message}</p>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="agent-phone" className="text-xs">Mobile number</Label>
        <div className="flex gap-2">
          <span className="flex h-11 items-center rounded-xl border border-input bg-card px-3 text-sm text-muted-foreground">+91</span>
          <Input
            id="agent-phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            autoFocus
            placeholder="98765 43210"
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^\d\s]/g, "").slice(0, 12))}
            aria-invalid={!!req.error}
            aria-describedby={req.error ? "agent-phone-error" : "agent-phone-hint"}
            className="h-11 min-w-0 flex-1 bg-card text-[15px] tracking-wide"
          />
        </div>
        {req.error ? (
          <p id="agent-phone-error" role="alert" className="text-xs font-medium text-destructive">{req.error}</p>
        ) : (
          <p id="agent-phone-hint" className="text-xs text-muted-foreground">Or just say the number — “98765 43210”.</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={digits.length < 10}>Save number &amp; continue</Button>
        <Button type="button" size="sm" variant="ghost" onClick={dismiss}>Cancel udhaar bill</Button>
      </div>
    </motion.form>
  );
}
