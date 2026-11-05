"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { MessageCircle, Search, Sparkles, Wallet } from "lucide-react";
import { useOutstanding } from "@/hooks/use-today";
import { useDocumentActions } from "@/hooks/use-documents";
import { dueStatus, type PartySummary } from "@/lib/calc";
import { daysBetween, fmtDate, inr, isoDay } from "@/lib/format";
import { presetRange, type DayRange } from "@/lib/range";
import { StatementPeriodBar, statementSpan } from "@/components/common/statement-period-bar";
import { TODAY } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { StatTile } from "@/components/common/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PaymentDialog } from "./payment-dialog";
import { useAppStore } from "@/stores/app-store";
import { cn } from "@/lib/utils";

const TYPE_LABEL = { buyer: "Buyer", kisan: "Kisan", supplier: "Supplier", transporter: "Transporter", labour: "Labour" } as const;

export function DuesView({ side }: { side: "dr" | "cr" }) {
  const out = useOutstanding();
  const docs = useDocumentActions();
  const firm = useAppStore((s) => s.firm);
  const list = side === "dr" ? out.debtors : out.creditors;
  const [filter, setFilter] = useState<"all" | "over" | "week" | "later">("all");
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"due" | "balance" | "name">("due");
  const [payFor, setPayFor] = useState<PartySummary | null>(null);

  // Period covered by the statement attached to WhatsApp reminders (All time = full khata).
  const minDay = useAppStore((s) => s.bills.map((b) => isoDay(b.date)).sort()[0] ?? TODAY);
  const [reminderRange, setReminderRange] = useState<DayRange>(() => presetRange("all", TODAY, minDay));
  const reminderSpan = statementSpan(reminderRange);

  const classify = (s: PartySummary) => dueStatus(s, TODAY).key;
  const groups = useMemo(() => {
    const g = { over: 0, week: 0, later: 0, overN: 0, weekN: 0, laterN: 0 };
    for (const s of list) {
      const k = classify(s);
      const amt = Math.abs(s.balance);
      if (k === "over") { g.over += s.overdue; g.overN++; }
      else if (k === "week") { g.week += amt; g.weekN++; }
      else { g.later += amt; g.laterN++; }
    }
    return g;
     
  }, [list]);

  const rows = useMemo(() => {
    const r = list
      .filter((s) => filter === "all" || classify(s) === filter || (filter === "later" && classify(s) === "none"))
      .filter((s) => type === "all" || s.party.type === type)
      .filter((s) => !q || `${s.party.name} ${s.party.city} ${s.party.alias}`.toLowerCase().includes(q.toLowerCase()));
    const dueKey = (s: PartySummary) => (s.overdue > 0 ? -s.overdueDays : s.nextDue ? daysBetween(TODAY, s.nextDue.due) : 999);
    return r.sort((a, b) => (sort === "balance" ? Math.abs(b.balance) - Math.abs(a.balance) : sort === "name" ? a.party.name.localeCompare(b.party.name) : dueKey(a) - dueKey(b)));
     
  }, [list, filter, type, q, sort]);

  const total = side === "dr" ? out.receivable : out.payable;
  const overdueParties = list.filter((s) => s.overdue > 0);
  const cashUpi = useAppStore((s) => s.firm.cashOpening + s.firm.upiOpening);

  return (
    <>
      <PageHeader
        eyebrow={side === "dr" ? "Parties · money to receive" : "Parties · money to pay"}
        title={side === "dr" ? "All debtors" : "All creditors"}
        actions={<Button variant="outline" asChild><Link href="/parties/new">+ Add party</Link></Button>}
      />
      <section data-section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <StatTile tone={side === "dr" ? "ink" : "brand"} label={side === "dr" ? "Total receivable" : "Total payable"} value={inr(total)} sub={`${list.length} ${side === "dr" ? "debtors" : "creditors"}`} />
        <StatTile label={<span className="text-destructive">Overdue</span>} value={inr(groups.over)} sub={`${groups.overN} parties`} />
        <StatTile label={<span className="text-brand-text">Due within 7 days</span>} value={inr(groups.week)} sub={`${groups.weekN} parties`} />
        <StatTile label="Due later" value={inr(groups.later)} sub={`${groups.laterN} parties`} />
      </section>

      {side === "dr" && overdueParties.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-[20px] bg-accent px-4 py-3.5 text-accent-foreground">
          <Sparkles className="size-[18px]" />
          <span className="min-w-60 flex-1 text-sm">
            Munim suggests: send WhatsApp reminders to the {overdueParties.length} overdue {overdueParties.length === 1 ? "party" : "parties"} ({inr(groups.over)}).
            {overdueParties.filter((s) => s.limitUsed >= 90).map((s) => ` ${s.party.name} is at ${s.limitUsed}% of their credit limit.`)}
          </span>
          <Button size="sm" onClick={() => docs.shareStatement(overdueParties[0].party.id, true, reminderSpan)}>Remind {overdueParties[0].party.alias} first</Button>
        </div>
      )}
      {side === "cr" && (
        <div className="flex flex-wrap items-center gap-3 rounded-[20px] bg-accent px-4 py-3.5 text-accent-foreground">
          <Sparkles className="size-[18px]" />
          <span className="min-w-60 flex-1 text-sm">
            Munim: {inr(groups.week + groups.over)} is due within a week or overdue. Today’s opening cash + UPI was {inr(cashUpi)} ({firm.name}).
          </span>
          <Button size="sm" asChild><Link href="/debtors">See who owes you</Link></Button>
        </div>
      )}

      <section data-section className="flex flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6">
        {side === "dr" && <StatementPeriodBar label="Reminder statements cover" value={reminderRange} onChange={setReminderRange} min={minDay} />}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Filter by due status" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 rounded-full bg-muted p-[3px]">
            {([["all", `All ${list.length}`], ["over", "Overdue"], ["week", "Due this week"], ["later", "Later"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={cn("h-9 cursor-pointer rounded-full px-4 text-[13px]", filter === k ? "bg-card font-semibold shadow-sm" : "text-foreground/70")}>{l}</button>
            ))}
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {side === "cr" && (
              <select aria-label="Creditor type" value={type} onChange={(e) => setType(e.target.value)} className="h-10 cursor-pointer rounded-full border border-input bg-card px-3 text-[13px]">
                <option value="all">All types</option>
                {Object.entries(TYPE_LABEL).filter(([k]) => k !== "buyer").map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            )}
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full border border-input px-3 text-muted-foreground sm:flex-none">
              <Search className="size-4 shrink-0" />
              <span className="sr-only">Search</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Party or city" className="w-full min-w-0 bg-transparent text-[13px] text-foreground outline-none sm:w-36" />
            </label>
            <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-10 cursor-pointer rounded-full border border-input bg-card px-3 text-[13px]">
              <option value="due">Sort: due date</option>
              <option value="balance">Sort: balance</option>
              <option value="name">Sort: name</option>
            </select>
          </div>
        </div>
        {/* Phones: one card per party */}
        <ul className="-mx-1 flex flex-col divide-y divide-border md:hidden">
          {rows.map((s) => {
            const st = dueStatus(s, TODAY);
            const due = s.open[0];
            return (
              <li key={s.party.id} className="flex flex-col gap-2.5 px-1 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/parties/${s.party.id}`} className="block truncate font-semibold hover:underline">{s.party.name}</Link>
                    <div className="truncate text-xs text-muted-foreground">
                      {s.party.city}
                      {side === "cr" && ` · ${TYPE_LABEL[s.party.type]}`} · {s.party.creditDays} d terms
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-bold tabular-nums">{inr(Math.abs(s.balance))}</div>
                    <div className="text-xs text-muted-foreground">{due ? `Due ${fmtDate(due.due)}` : "—"}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={st.key === "over" ? "danger" : st.key === "week" ? "brand" : "default"} className="max-w-[60%] truncate">
                    {st.key === "over" && side === "dr" && s.overdue < s.balance ? `${inr(s.overdue)} overdue ${s.overdueDays} d` : st.label}
                  </Badge>
                  <div className="flex shrink-0 items-center gap-3">
                    <Link href={`/parties/${s.party.id}`} className="text-xs font-medium text-brand-text hover:underline">Khata</Link>
                    {side === "dr" ? (
                      <Button size="sm" variant="outline" onClick={() => docs.shareStatement(s.party.id, true, reminderSpan)}><MessageCircle />Remind</Button>
                    ) : (
                      <Button size="sm" variant="ink" onClick={() => setPayFor(s)}><Wallet />Pay</Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {!rows.length && <li className="py-10 text-center text-sm text-muted-foreground">Nobody here.</li>}
        </ul>
        <div className="hidden md:block">
        <Table className="min-w-[960px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Party</TableHead>
              {side === "cr" && <TableHead>Type</TableHead>}
              <TableHead>Last entry</TableHead>
              <TableHead>Terms</TableHead>
              <TableHead>Next / oldest due</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">{side === "dr" ? "To receive" : "To pay"}</TableHead>
              {side === "dr" && <TableHead className="w-36">Credit limit used</TableHead>}
              <TableHead><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((s) => {
              const st = dueStatus(s, TODAY);
              const due = s.open[0];
              return (
                <TableRow key={s.party.id}>
                  <TableCell>
                    <Link href={`/parties/${s.party.id}`} className="font-semibold hover:underline">{s.party.name}</Link>
                    <div className="text-xs text-muted-foreground">{s.party.city}</div>
                  </TableCell>
                  {side === "cr" && <TableCell><Badge>{TYPE_LABEL[s.party.type]}</Badge></TableCell>}
                  <TableCell className="text-foreground/80">{s.lastRef ?? "—"}{s.lastActivity ? ` · ${fmtDate(s.lastActivity)}` : ""}</TableCell>
                  <TableCell className="text-foreground/80">{s.party.creditDays} d</TableCell>
                  <TableCell>{due ? fmtDate(due.due) : "—"}</TableCell>
                  <TableCell>
                    <Badge variant={st.key === "over" ? "danger" : st.key === "week" ? "brand" : "default"}>
                      {st.key === "over" && side === "dr" && s.overdue < s.balance ? `${inr(s.overdue)} overdue ${s.overdueDays} d` : st.label}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{inr(Math.abs(s.balance))}</TableCell>
                  {side === "dr" && (
                    <TableCell>
                      {s.party.creditLimit ? (
                        <div className="flex items-center gap-2">
                          <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-border"><span className={s.limitUsed >= 85 ? "bg-primary" : "bg-ink"} style={{ width: `${s.limitUsed}%` }} /></span>
                          <span className="w-9 text-xs text-muted-foreground">{s.limitUsed}%</span>
                        </div>
                      ) : "—"}
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap">
                    {side === "dr" ? (
                      <Button size="sm" variant="outline" onClick={() => docs.shareStatement(s.party.id, true, reminderSpan)}><MessageCircle />Reminder</Button>
                    ) : (
                      <Button size="sm" variant="ink" onClick={() => setPayFor(s)}><Wallet />Pay</Button>
                    )}
                    <Link href={`/parties/${s.party.id}`} className="ml-3 text-xs text-brand-text hover:underline">Khata</Link>
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length && <TableRow><TableCell colSpan={9} className="py-10 text-center text-muted-foreground">Nobody here.</TableCell></TableRow>}
          </TableBody>
        </Table>
        </div>
        <div className="text-[13px] text-muted-foreground">{rows.length} of {list.length} {side === "dr" ? "debtors · balances count saved bills only (drafts are excluded)" : "creditors"}</div>
      </section>
      <PaymentDialog summary={payFor} direction={side === "dr" ? "in" : "out"} onOpenChange={(o) => !o && setPayFor(null)} />
    </>
  );
}
