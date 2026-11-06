"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import { Download, MessageCircle } from "lucide-react";
import { useAppStore } from "@/stores/app-store";
import { useDocumentActions } from "@/hooks/use-documents";
import { useOutstanding } from "@/hooks/use-today";
import { accountBook, bookOpeningOn, udhaarBook } from "@/lib/calc";
import { isSingleDay, presetRange, rangeDates, rangeLabel, type DayRange } from "@/lib/range";
import { DateRangePicker } from "@/components/common/date-range-picker";
import type { AccountBookData } from "@/lib/pdf/documents";
import { fmtDate, inr, isoDay } from "@/lib/format";
import { TODAY, nowOnBusinessDay } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

type Acc = "cash" | "upi" | "udhaar";

export function LedgersView() {
  const docs = useDocumentActions();
  const { bills, payments, parties, firm, addPayment, logActivity } = useAppStore(useShallow((s) => ({ bills: s.bills, payments: s.payments, parties: s.parties, firm: s.firm, addPayment: s.addPayment, logActivity: s.logActivity })));
  const out = useOutstanding();
  const [acc, setAcc] = useState<Acc>("cash");
  const [range, setRange] = useState<DayRange>(() => presetRange("today", TODAY));
  /** Earliest day with any entry — the floor for "All time" and the pickers. */
  const minDay = useMemo(() => [...bills.map((b) => b.date), ...payments.map((p) => p.date)].map(isoDay).sort()[0] ?? TODAY, [bills, payments]);
  const cashOpening = useMemo(() => bookOpeningOn("cash", firm.cashOpening, bills, payments, range.from, TODAY), [bills, payments, firm.cashOpening, range.from]);
  const upiOpening = useMemo(() => bookOpeningOn("upi", firm.upiOpening, bills, payments, range.from, TODAY), [bills, payments, firm.upiOpening, range.from]);
  const cash = useMemo(() => accountBook("cash", cashOpening, bills, payments, parties, range), [bills, payments, parties, cashOpening, range]);
  const upi = useMemo(() => accountBook("upi", upiOpening, bills, payments, parties, range), [bills, payments, parties, upiOpening, range]);
  const udh = useMemo(() => udhaarBook(bills, parties, range), [bills, parties, range]);
  const single = isSingleDay(range);
  const period = rangeLabel(range, TODAY);
  /** Row time: just the time for one day, date + time for a range. */
  const when = (r: { day: string; time: string }) => (single ? r.time : `${fmtDate(r.day)} · ${r.time}`);

  const cards: { id: Acc; name: string; kind: string; bal: number; inL: string; inV: number; outL: string; outV: number }[] = [
    { id: "cash", name: "Cash", kind: "Cash in hand", bal: cash.closing, inL: "In", inV: cash.totalIn, outL: "Out", outV: cash.totalOut },
    { id: "upi", name: "UPI", kind: "Bank via UPI", bal: upi.closing, inL: "In", inV: upi.totalIn, outL: "Out", outV: upi.totalOut },
    { id: "udhaar", name: "Udhaar", kind: "Credit book · net now", bal: out.net, inL: "Given", inV: udh.given, outL: "Taken", outV: udh.taken },
  ];

  // add-entry form state
  const [type, setType] = useState("expense");
  const [eAcc, setEAcc] = useState<"cash" | "upi">("cash");
  const [amount, setAmount] = useState("");
  const [particulars, setParticulars] = useState("");
  const addEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const a = Number(amount);
    if (!a) return toast.error("Enter an amount");
    if (type === "transfer") {
      const from = eAcc;
      const to = eAcc === "cash" ? "upi" : "cash";
      addPayment({ no: `CT-${Date.now() % 1000}`, date: nowOnBusinessDay(), amount: a, mode: from, direction: "out", kind: "expense", particulars: `Transfer to ${to.toUpperCase()}`, source: "manual" });
      addPayment({ no: `CT-${(Date.now() + 1) % 1000}`, date: nowOnBusinessDay(), amount: a, mode: to, direction: "in", kind: "expense", particulars: `Transfer from ${from.toUpperCase()}`, source: "manual" });
    } else {
      const nums = payments.filter((p) => p.no.startsWith("EX")).map((p) => parseInt(p.no.slice(3), 10) || 0);
      const no = `EX-${String((nums.length ? Math.max(...nums) : 80) + 1).padStart(3, "0")}`;
      addPayment({ no, date: nowOnBusinessDay(), amount: a, mode: eAcc, direction: type === "income" ? "in" : "out", kind: "expense", particulars: particulars || (type === "income" ? "Other income" : "Expense"), source: "manual" });
    }
    logActivity({ source: "manual", kind: "expense", who: "Sajal", title: `${type === "transfer" ? "Transfer" : type === "income" ? "Income" : "Expense"} · ${eAcc.toUpperCase()} ${inr(a)}`, detail: particulars || "Manual entry", status: "done", href: "/ledgers" });
    toast.success("Entry saved");
    setAmount("");
    setParticulars("");
  };

  const book = acc === "cash" ? cash : upi;
  const opening = acc === "cash" ? cashOpening : upiOpening;

  /** The book on screen, in the shape the PDF / WhatsApp export needs. */
  const exportData = (): AccountBookData =>
    acc === "udhaar"
      ? {
          account: "udhaar",
          from: range.from,
          to: range.to,
          rows: udh.rows.map((r) => ({ day: r.day, time: r.time, voucher: r.voucher, particulars: r.particulars, sub: r.sub, inAmt: r.given, outAmt: r.taken, due: r.due })),
          totalIn: udh.given,
          totalOut: udh.taken,
          closing: out.net,
        }
      : {
          account: acc,
          from: range.from,
          to: range.to,
          opening,
          rows: book.rows.map((r) => ({ day: r.day, time: r.time, voucher: r.voucher, particulars: r.particulars, sub: r.sub, inAmt: r.inAmt, outAmt: r.outAmt, balance: r.balance })),
          totalIn: book.totalIn,
          totalOut: book.totalOut,
          closing: book.closing,
        };
  return (
    <>
      <PageHeader
        eyebrow={`Accounts · ${rangeDates(range)}`}
        title="Account ledgers"
        actions={<DateRangePicker value={range} onChange={setRange} min={minDay} />}
      />
      <section data-section role="tablist" aria-label="Choose account" className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
        {cards.map((c) => {
          const on = acc === c.id;
          return (
            <button
              key={c.id}
              role="tab"
              aria-selected={on}
              onClick={() => setAcc(c.id)}
              className={cn(
                "flex cursor-pointer flex-col gap-2.5 rounded-[22px] border-2 p-[18px] text-left transition-colors",
                on ? (c.id === "cash" ? "border-primary bg-ink text-ink-foreground" : c.id === "upi" ? "border-primary bg-primary text-white" : "border-primary bg-accent text-accent-foreground") : "border-transparent bg-card hover:bg-card/80"
              )}
            >
              <span className="flex w-full justify-between"><span className="text-[15px] font-semibold">{c.name}</span><span className="text-xs opacity-80">{c.kind}</span></span>
              <span className="text-[26px] font-bold tracking-tight tabular-nums">{inr(c.bal)}</span>
              <span className="grid w-full grid-cols-2 gap-1.5 text-xs"><span>{c.inL} <b className="tabular-nums">{inr(c.inV)}</b></span><span>{c.outL} <b className="tabular-nums">{inr(c.outV)}</b></span></span>
            </button>
          );
        })}
      </section>
      <section data-section className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[2_1_600px] flex-col gap-3.5 rounded-[26px] bg-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">{acc === "cash" ? "Cash book" : acc === "upi" ? "UPI book" : "Udhaar book"}</h2>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {acc === "udhaar"
                  ? `Credit given to buyers and taken from sellers · ${period.toLowerCase()}`
                  : `Opening ${inr(opening)} on ${fmtDate(range.from)} · ${period.toLowerCase()}${acc === "upi" ? ` · received to ${firm.upiId}` : ""}`}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" size="sm" onClick={() => docs.downloadAccountBook(exportData())} aria-label={`Download ${acc === "udhaar" ? "udhaar" : acc === "cash" ? "cash" : "UPI"} book PDF for ${rangeDates(range)}`}><Download />PDF</Button>
              <Button variant="outline" size="sm" onClick={() => docs.shareAccountBook(exportData())}><MessageCircle />WhatsApp</Button>
            </div>
          </div>
          {acc !== "udhaar" ? (
            <>
            {/* Phones: one row per voucher */}
            <ul className="-mx-1 flex flex-col divide-y divide-border md:hidden">
              <li className="flex items-center justify-between gap-3 px-1 py-3 text-sm">
                <span><span className="font-medium">Opening balance</span> <span className="text-xs text-muted-foreground">· {single ? "08:00" : fmtDate(range.from)}</span></span>
                <span className="font-bold tabular-nums">{inr(opening)}</span>
              </li>
              {!book.rows.length && <li className="py-8 text-center text-sm text-muted-foreground">No {acc === "cash" ? "cash" : "UPI"} entries {single ? "on this day" : "in this period"}.</li>}
              {book.rows.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 px-1 py-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">
                      {r.href ? <Link href={r.href} className="hover:underline">{r.voucher}</Link> : r.voucher}
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">{when(r)}</span>
                    </div>
                    <div className="truncate text-[13px]">{r.particulars}</div>
                    {r.sub && <div className="truncate text-xs text-muted-foreground">{r.sub}</div>}
                  </div>
                  <div className="shrink-0 text-right">
                    {r.inAmt ? <div className="font-semibold text-success tabular-nums">+ {inr(r.inAmt)}</div> : null}
                    {r.outAmt ? <div className="font-semibold text-destructive tabular-nums">− {inr(r.outAmt)}</div> : null}
                    <div className="text-xs text-muted-foreground tabular-nums">Bal {inr(r.balance)}</div>
                  </div>
                </li>
              ))}
            </ul>
            <dl className="grid grid-cols-3 gap-2 rounded-2xl bg-muted p-3 text-center text-xs md:hidden">
              <div><dt className="text-muted-foreground">In</dt><dd className="font-semibold text-success tabular-nums">{inr(book.totalIn)}</dd></div>
              <div><dt className="text-muted-foreground">Out</dt><dd className="font-semibold text-destructive tabular-nums">{inr(book.totalOut)}</dd></div>
              <div><dt className="text-muted-foreground">Closing</dt><dd className="font-bold tabular-nums">{inr(book.closing)}</dd></div>
            </dl>
            <div className="hidden md:block">
            <Table className="min-w-[720px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{single ? "Time" : "Date · time"}</TableHead><TableHead>Voucher</TableHead><TableHead>Particulars</TableHead><TableHead className="text-right">In</TableHead><TableHead className="text-right">Out</TableHead><TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow><TableCell className="text-foreground/80">{single ? "08:00" : fmtDate(range.from)}</TableCell><TableCell>—</TableCell><TableCell>Opening balance</TableCell><TableCell /><TableCell /><TableCell className="text-right font-bold tabular-nums">{inr(opening)}</TableCell></TableRow>
                {!book.rows.length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No {acc === "cash" ? "cash" : "UPI"} entries {single ? "on this day" : "in this period"}.</TableCell></TableRow>}
                {book.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-foreground/80">{when(r)}</TableCell>
                    <TableCell className="font-semibold">{r.href ? <Link href={r.href} className="hover:underline">{r.voucher}</Link> : r.voucher}</TableCell>
                    <TableCell>{r.particulars}{r.sub && <div className="text-xs text-muted-foreground">{r.sub}</div>}</TableCell>
                    <TableCell className="text-right text-success tabular-nums">{r.inAmt ? inr(r.inAmt) : ""}</TableCell>
                    <TableCell className="text-right text-destructive tabular-nums">{r.outAmt ? inr(r.outAmt) : ""}</TableCell>
                    <TableCell className="text-right font-bold tabular-nums">{inr(r.balance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow className="hover:bg-transparent"><TableCell colSpan={3}>Closing {acc === "cash" ? "cash" : "UPI"}{single ? "" : ` on ${fmtDate(range.to)}`}</TableCell><TableCell className="text-right text-success tabular-nums">{inr(book.totalIn)}</TableCell><TableCell className="text-right text-destructive tabular-nums">{inr(book.totalOut)}</TableCell><TableCell className="text-right tabular-nums">{inr(book.closing)}</TableCell></TableRow>
              </TableFooter>
            </Table>
            </div>
            </>
          ) : (
            <>
            <ul className="-mx-1 flex flex-col divide-y divide-border md:hidden">
              {udh.rows.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 px-1 py-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">
                      <Link href={r.href} className="hover:underline">{r.voucher}</Link>
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">{when(r)}</span>
                    </div>
                    <div className="truncate text-[13px]">{r.particulars}</div>
                    <div className="truncate text-xs text-muted-foreground">{r.sub}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    {r.given ? <div className="font-semibold text-success tabular-nums">{inr(r.given)}</div> : null}
                    {r.taken ? <div className="font-semibold text-destructive tabular-nums">{inr(r.taken)}</div> : null}
                    <div className="text-xs text-muted-foreground">{r.given ? "Given" : "Taken"}{r.due ? ` · due ${fmtDate(r.due)}` : ""}</div>
                  </div>
                </li>
              ))}
              {!udh.rows.length && <li className="py-8 text-center text-sm text-muted-foreground">No udhaar entries {single ? "on this day" : "in this period"}.</li>}
            </ul>
            <dl className="grid grid-cols-3 gap-2 rounded-2xl bg-muted p-3 text-center text-xs md:hidden">
              <div><dt className="text-muted-foreground">Given</dt><dd className="font-semibold text-success tabular-nums">{inr(udh.given)}</dd></div>
              <div><dt className="text-muted-foreground">Taken</dt><dd className="font-semibold text-destructive tabular-nums">{inr(udh.taken)}</dd></div>
              <div><dt className="text-muted-foreground">Net</dt><dd className="font-bold tabular-nums">{inr(out.net)}</dd></div>
            </dl>
            <div className="hidden md:block">
            <Table className="min-w-[720px]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{single ? "Time" : "Date · time"}</TableHead><TableHead>Voucher</TableHead><TableHead>Party</TableHead><TableHead className="text-right">Given (receivable)</TableHead><TableHead className="text-right">Taken (payable)</TableHead><TableHead className="text-right">Due date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!udh.rows.length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No udhaar entries {single ? "on this day" : "in this period"}.</TableCell></TableRow>}
                {udh.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-foreground/80">{when(r)}</TableCell>
                    <TableCell className="font-semibold"><Link href={r.href} className="hover:underline">{r.voucher}</Link></TableCell>
                    <TableCell>{r.particulars}<div className="text-xs text-muted-foreground">{r.sub}</div></TableCell>
                    <TableCell className="text-right text-success tabular-nums">{r.given ? inr(r.given) : ""}</TableCell>
                    <TableCell className="text-right text-destructive tabular-nums">{r.taken ? inr(r.taken) : ""}</TableCell>
                    <TableCell className="text-right">{r.due ? fmtDate(r.due) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow className="hover:bg-transparent"><TableCell colSpan={3}>{period}</TableCell><TableCell className="text-right text-success tabular-nums">{inr(udh.given)}</TableCell><TableCell className="text-right text-destructive tabular-nums">{inr(udh.taken)}</TableCell><TableCell className="text-right tabular-nums">Net {inr(out.net)}</TableCell></TableRow>
              </TableFooter>
            </Table>
            </div>
            </>
          )}
        </div>
        <form onSubmit={addEntry} aria-label="Add entry" className="flex min-w-0 flex-[1_1_300px] flex-col gap-3.5 rounded-[26px] bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Add entry</h2>
          <p className="text-[13px] text-muted-foreground">Or say: “500 rupaye chai-paani cash se likho”</p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="etype">Entry type</Label>
            <select id="etype" value={type} onChange={(e) => setType(e.target.value)} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm">
              <option value="expense">Expense (kharcha)</option>
              <option value="income">Other income</option>
              <option value="transfer">Transfer Cash ↔ UPI</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="eacc">{type === "transfer" ? "From account" : "Account"}</Label>
            <select id="eacc" value={eAcc} onChange={(e) => setEAcc(e.target.value as "cash" | "upi")} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm">
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="eamt">Amount</Label><Input id="eamt" inputMode="decimal" placeholder="₹" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="epart">Particulars</Label><Input id="epart" placeholder="e.g. Hamali, diesel, chai-paani" value={particulars} onChange={(e) => setParticulars(e.target.value)} /></div>
          <Button type="submit">Save entry</Button>
          <p className="text-xs text-muted-foreground">Receipts from parties and payments to parties are recorded from Debtors / Creditors so the khata stays correct.</p>
        </form>
      </section>
    </>
  );
}
