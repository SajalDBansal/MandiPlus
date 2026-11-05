"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useShallow } from "zustand/react/shallow";
import { Download, Eye, FilePlus2, MessageCircle, Wallet } from "lucide-react";
import { useAppStore } from "@/stores/app-store";
import { useDocumentActions } from "@/hooks/use-documents";
import { partyLedger, sliceLedger, summarizeParty } from "@/lib/calc";
import { daysBetween, fmtDate, fmtDateLong, inr, initials, isoDay } from "@/lib/format";
import { isSingleDay, presetRange, rangeToQuery, type DayRange } from "@/lib/range";
import { DateRangePicker } from "@/components/common/date-range-picker";
import { TODAY } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PaymentDialog } from "./payment-dialog";
import { cn } from "@/lib/utils";

const LABEL = { buyer: "Buyer", kisan: "Kisan", supplier: "Supplier", transporter: "Transporter", labour: "Labour" } as const;

export function KhataView() {
  const { id } = useParams<{ id: string }>();
  const docs = useDocumentActions();
  const { party, bills, payments } = useAppStore(useShallow((s) => ({ party: s.parties.find((p) => p.id === id), bills: s.bills, payments: s.payments })));
  const [pay, setPay] = useState(false);
  const entries = useMemo(() => (party ? partyLedger(party, bills, payments) : []), [party, bills, payments]);
  const summary = useMemo(() => (party ? summarizeParty(party, bills, payments, TODAY) : null), [party, bills, payments]);
  const drafts = bills.filter((b) => b.partyId === id && b.status === "draft");

  // Date range for the ledger. Defaults to all time (from the first entry).
  const minDay = useMemo(() => (entries.length ? isoDay(entries[0].date) : party ? isoDay(party.since) : TODAY), [entries, party]);
  const [picked, setPicked] = useState<DayRange | null>(null);
  const range = picked ?? presetRange("all", TODAY, minDay);
  const view = useMemo(() => sliceLedger(entries, range), [entries, range]);
  /** What the statement PDF / WhatsApp should cover: nothing to cut for "All time". */
  const exportSpan = range.preset === "all" ? undefined : range;

  if (!party || !summary)
    return (
      <div className="flex flex-col items-start gap-3 rounded-3xl bg-card p-8">
        <h1 className="text-2xl font-semibold">Party not found</h1>
        <Button variant="ink" asChild><Link href="/parties">All parties</Link></Button>
      </div>
    );

  const drcr = (n: number) => `${inr(Math.abs(n))} ${n >= 0 ? "Dr" : "Cr"}`;
  /** Open (unpaid) part of an entry, for the Due column. */
  const dueOf = (e: (typeof entries)[number]) => {
    const open = summary.open.find((o) => (o.ref === e.voucher || (o.ref === "Opening" && e.voucher === "—")) && o.date === e.date);
    return { open, late: open ? daysBetween(open.due, TODAY) : 0 };
  };
  const dueCell = (e: (typeof entries)[number]) => {
    const { open, late } = dueOf(e);
    if (open) return <span className={cn("text-xs font-semibold", late > 0 ? "text-destructive" : "")}>{late > 0 ? `${inr(open.amount)} overdue ${late} d` : `Due ${fmtDate(open.due)}`}</span>;
    return e.due ? <Badge variant="success">Paid</Badge> : null;
  };
  const periodText = range.preset === "all" ? "All entries" : isSingleDay(range) ? fmtDateLong(range.from) : `${fmtDate(range.from)} – ${fmtDateLong(range.to)}`;
  const total = summary.aging.b0 + summary.aging.b16 + summary.aging.b31 + summary.aging.b60 || 1;
  const isDebtor = summary.side !== "cr";

  return (
    <>
      <PageHeader
        eyebrow={<><Link href={isDebtor ? "/debtors" : "/creditors"} className="hover:underline">{isDebtor ? "Debtors" : "Creditors"}</Link> / Khata</>}
        title={party.name}
        actions={
          <>
            <Button variant="outline" asChild><Link href={`/documents/statement/${party.id}${exportSpan ? `?${rangeToQuery(range)}` : ""}`}><Eye />Preview</Link></Button>
            <Button variant="outline" onClick={() => docs.downloadStatement(party.id, exportSpan)}><Download />Statement PDF</Button>
            <Button variant="outline" onClick={() => docs.shareStatement(party.id, summary.overdue > 0, exportSpan)}><MessageCircle />Send on WhatsApp</Button>
            <Button asChild><Link href={`/bills/new${party.type === "buyer" ? "" : "?kind=purchase"}`}><FilePlus2 />New bill</Link></Button>
          </>
        }
      />
      <section data-section className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="flex flex-col gap-3 rounded-3xl bg-card p-5">
          <div className="flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-full bg-muted font-bold">{initials(party.name)}</span>
            <div>
              <div className="text-base font-semibold">{party.name}</div>
              <div className="text-[13px] text-muted-foreground">{LABEL[party.type]} · {party.address ?? party.city} · {party.code}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-[13px]">
            <Info label="Phone" value={party.phone ? `+91 ${party.phone}` : "—"} />
            <Info label="Party since" value={fmtDateLong(party.since)} />
            <Info label="Credit terms" value={`${party.creditDays} days`} />
            <Info label={party.creditLimit ? "Credit limit" : "Voice name"} value={party.creditLimit ? inr(party.creditLimit) : `“${party.alias}”`} />
          </div>
        </div>
        <div className="flex flex-col gap-2.5 rounded-3xl border border-hero-line bg-hero p-5 text-white">
          <div className="text-[13px] text-[#bdbdbd]">{isDebtor ? "Balance to receive" : "Balance to pay"}</div>
          <div className="text-[34px] font-bold tracking-tight tabular-nums">{inr(Math.abs(summary.balance))}</div>
          <div className="flex flex-wrap gap-2">
            {summary.overdue > 0 && <span className="rounded-xl bg-[#3a1714] px-2.5 py-1.5 text-xs font-semibold text-[#f7a09a]">{inr(summary.overdue)} overdue</span>}
            {summary.nextDue && <span className="rounded-xl bg-[#2a2a2a] px-2.5 py-1.5 text-xs font-semibold text-[#e6e6e6]">Next due {fmtDate(summary.nextDue.due)} · {inr(summary.nextDue.amount)}</span>}
            {drafts.map((d) => <Link key={d.id} href={`/bills/${d.no}`} className="rounded-xl bg-[#3a1e12] px-2.5 py-1.5 text-xs font-semibold text-[#f7a47c]">Draft {d.no} waiting</Link>)}
          </div>
          {party.creditLimit ? (
            <>
              <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-[#2e2e2e]"><span className="bg-[#f26a2e]" style={{ width: `${summary.limitUsed}%` }} /></div>
              <div className="text-xs text-[#bdbdbd]">{summary.limitUsed}% of credit limit used</div>
            </>
          ) : null}
          <Button variant="secondary" className="mt-auto self-start" onClick={() => setPay(true)}><Wallet />{isDebtor ? "Record payment" : "Pay"}</Button>
        </div>
        <div className="flex flex-col gap-2.5 rounded-3xl bg-card p-5">
          <div className="text-sm font-semibold">Ageing</div>
          {[
            ["0–15 days", summary.aging.b0, "bg-ink"],
            ["16–30 days", summary.aging.b16, "bg-primary"],
            ["31–60 days", summary.aging.b31, "bg-[#9a320a]"],
            ["60+ days", summary.aging.b60, "bg-destructive"],
          ].map(([l, v, c]) => (
            <div key={l as string} className="flex items-center gap-2.5 text-[13px]">
              <span className="w-20 shrink-0">{l}</span>
              <span className="flex h-2 flex-1 overflow-hidden rounded-full bg-border"><span className={c as string} style={{ width: `${((v as number) / total) * 100}%` }} /></span>
              <b className="w-24 text-right tabular-nums">{inr(v as number)}</b>
            </div>
          ))}
          <div className="mt-1 text-xs text-muted-foreground">{summary.open.length} open {summary.open.length === 1 ? "entry" : "entries"} · oldest first payments are adjusted against the oldest dues</div>
        </div>
      </section>

      <section data-section className="flex flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">Ledger</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {periodText} · {view.rows.length} {view.rows.length === 1 ? "entry" : "entries"}
            </p>
          </div>
          <DateRangePicker value={range} onChange={setPicked} min={minDay} />
        </div>

        {/* Phones: one row per entry */}
        <ul className="-mx-1 flex flex-col divide-y divide-border md:hidden">
          {view.hasBf && (
            <li className="flex items-center justify-between gap-3 px-1 py-3 text-sm">
              <span><span className="font-medium">Balance brought forward</span> <span className="text-xs text-muted-foreground">· {fmtDate(range.from)}</span></span>
              <span className="font-bold tabular-nums">{drcr(view.broughtForward)}</span>
            </li>
          )}
          {view.rows.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-3 px-1 py-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold">
                  {e.ref ? <Link href={`/bills/${e.ref}`} className="hover:underline">{e.voucher}</Link> : e.voucher}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">{fmtDate(e.date)}</span>
                </div>
                <div className="truncate text-[13px]">{e.particulars}</div>
                {e.sub && <div className="truncate text-xs text-muted-foreground">{e.sub}</div>}
                <div className="mt-1 empty:hidden">{dueCell(e)}</div>
              </div>
              <div className="shrink-0 text-right">
                {e.dr ? <div className="font-semibold tabular-nums">{inr(e.dr)} <span className="text-xs font-normal text-muted-foreground">Dr</span></div> : null}
                {e.cr ? <div className="font-semibold text-success tabular-nums">{inr(e.cr)} <span className="text-xs font-normal">Cr</span></div> : null}
                <div className="text-xs text-muted-foreground tabular-nums">Bal {drcr(e.balance)}</div>
              </div>
            </li>
          ))}
          {!view.rows.length && <li className="py-8 text-center text-sm text-muted-foreground">No entries in this period.</li>}
        </ul>
        <dl className="grid grid-cols-3 gap-2 rounded-2xl bg-muted p-3 text-center text-xs md:hidden">
          <div><dt className="text-muted-foreground">Debit</dt><dd className="font-semibold tabular-nums">{inr(view.dr)}</dd></div>
          <div><dt className="text-muted-foreground">Credit</dt><dd className="font-semibold text-success tabular-nums">{inr(view.cr)}</dd></div>
          <div><dt className="text-muted-foreground">Closing</dt><dd className="font-bold tabular-nums">{drcr(view.closing)}</dd></div>
        </dl>

        <div className="hidden md:block">
          <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Date</TableHead>
                <TableHead>Voucher</TableHead>
                <TableHead>Particulars</TableHead>
                <TableHead className="text-right">Debit (Dr)</TableHead>
                <TableHead className="text-right">Credit (Cr)</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Due</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.hasBf && (
                <TableRow className="bg-muted/40">
                  <TableCell className="text-foreground/80">{fmtDate(range.from)}</TableCell>
                  <TableCell>—</TableCell>
                  <TableCell className="font-medium">Balance brought forward</TableCell>
                  <TableCell />
                  <TableCell />
                  <TableCell className="text-right font-bold tabular-nums">{drcr(view.broughtForward)}</TableCell>
                  <TableCell />
                </TableRow>
              )}
              {view.rows.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="text-foreground/80">{fmtDate(e.date)}</TableCell>
                  <TableCell className="font-semibold">{e.ref ? <Link href={`/bills/${e.ref}`} className="hover:underline">{e.voucher}</Link> : e.voucher}</TableCell>
                  <TableCell>{e.particulars}{e.sub && <div className="text-xs text-muted-foreground">{e.sub}</div>}</TableCell>
                  <TableCell className="text-right tabular-nums">{e.dr ? inr(e.dr) : ""}</TableCell>
                  <TableCell className="text-right text-success tabular-nums">{e.cr ? inr(e.cr) : ""}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{drcr(e.balance)}</TableCell>
                  <TableCell>{dueCell(e)}</TableCell>
                </TableRow>
              ))}
              {!view.rows.length && (
                <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">No entries in this period.</TableCell></TableRow>
              )}
            </TableBody>
            <TableFooter>
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={3}>Closing balance{range.preset === "all" ? "" : ` on ${fmtDate(range.to)}`}</TableCell>
                <TableCell className="text-right tabular-nums">{inr(view.dr)}</TableCell>
                <TableCell className="text-right text-success tabular-nums">{inr(view.cr)}</TableCell>
                <TableCell className="text-right tabular-nums">{drcr(view.closing)}</TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </section>
      <PaymentDialog summary={pay ? summary : null} direction={isDebtor ? "in" : "out"} onOpenChange={(o) => setPay(o)} />
    </>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      {value}
    </div>
  );
}
