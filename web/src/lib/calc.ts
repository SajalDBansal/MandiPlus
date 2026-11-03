import type { Bill, BillCharge, Party, Payment, SeriesPoint, StockItem, Trip } from "@/lib/types";
import { addDays, daysBetween, fmtTime, isoDay } from "@/lib/format";
import { inSpan, type DaySpan } from "@/lib/range";

/* ---------------- bills ---------------- */

export function billQty(bill: Pick<Bill, "items">) {
  return bill.items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
}

export function billSubtotal(bill: Pick<Bill, "items">) {
  return bill.items.reduce((s, i) => s + (Number(i.qty) || 0) * (Number(i.rate) || 0), 0);
}

export function chargeAmount(c: BillCharge, subtotal: number, qty: number) {
  const v = Number(c.value) || 0;
  if (c.kind === "percent") return (subtotal * v) / 100;
  if (c.kind === "perQtl") return qty * v;
  return v;
}

export function chargeLines(bill: Pick<Bill, "items" | "charges">) {
  const sub = billSubtotal(bill);
  const q = billQty(bill);
  return bill.charges.map((c) => ({ ...c, amount: Math.round(chargeAmount(c, sub, q)) * c.sign }));
}

export function billTotal(bill: Pick<Bill, "items" | "charges">) {
  const sub = billSubtotal(bill);
  return Math.round(sub + chargeLines(bill).reduce((s, c) => s + c.amount, 0));
}

export function aadhatOf(bill: Bill) {
  const c = bill.charges.find((x) => x.label.toLowerCase().startsWith("aadhat"));
  return c ? Math.round(chargeAmount(c, billSubtotal(bill), billQty(bill))) : 0;
}

export function chargeLabel(c: BillCharge) {
  if (c.kind === "percent") return `${c.label} ${c.value}%`;
  if (c.kind === "perQtl") return `${c.label} ₹${c.value}/qtl`;
  return c.label;
}

export function itemsSummary(bill: Bill) {
  const first = bill.items[0];
  if (!first) return "—";
  const more = bill.items.length > 1 ? ` +${bill.items.length - 1}` : "";
  return `${first.commodity} ${+first.qty.toFixed(2)} qtl${more}`;
}

export const isSaved = (b: Bill) => b.status === "saved";
export const onDay = (date: string, day: string) => isoDay(date) === day;

/* ---------------- party ledger ---------------- */

export interface LedgerEntry {
  id: string;
  date: string;
  voucher: string;
  particulars: string;
  sub?: string;
  dr: number;
  cr: number;
  balance: number;
  due?: string;
  ref?: string;
}

/** Entries in a party's khata. Positive balance = party owes us (Dr). */
export function partyLedger(party: Party, bills: Bill[], payments: Payment[]): LedgerEntry[] {
  const raw: Omit<LedgerEntry, "balance">[] = [];
  if (party.opening) {
    raw.push({
      id: `${party.id}-open`,
      date: party.openingDate,
      voucher: "—",
      particulars: "Opening balance",
      sub: party.openingNote,
      dr: party.opening > 0 ? party.opening : 0,
      cr: party.opening < 0 ? -party.opening : 0,
      due: party.openingDue ?? addDays(party.openingDate, party.creditDays),
    });
  }
  for (const b of bills) {
    if (b.partyId !== party.id || b.status !== "saved") continue;
    const total = billTotal(b);
    const label = `${b.kind === "sale" ? "Sale" : "Purchase"} · ${itemsSummary(b)}`;
    const how = `${b.mode === "udhaar" ? "Udhaar" : b.mode === "upi" ? "UPI" : "Cash"} · ${b.source === "voice" ? "by voice" : "manual"}`;
    if (b.kind === "sale") {
      raw.push({ id: b.id, date: b.date, voucher: b.no, particulars: label, sub: how, dr: total, cr: 0, due: b.mode === "udhaar" ? b.dueDate : undefined, ref: b.no });
      const paid = b.mode === "udhaar" ? b.paidNow ?? 0 : total;
      if (paid) raw.push({ id: `${b.id}-paid`, date: b.date, voucher: b.no, particulars: `Paid at counter · ${b.mode === "udhaar" ? b.paidNowMode?.toUpperCase() : b.mode.toUpperCase()}`, dr: 0, cr: paid, ref: b.no });
    } else {
      raw.push({ id: b.id, date: b.date, voucher: b.no, particulars: label, sub: how, dr: 0, cr: total, due: b.mode === "udhaar" ? b.dueDate : undefined, ref: b.no });
      const paid = b.mode === "udhaar" ? b.paidNow ?? 0 : total;
      if (paid) raw.push({ id: `${b.id}-paid`, date: b.date, voucher: b.no, particulars: `Paid · ${b.mode === "udhaar" ? b.paidNowMode?.toUpperCase() : b.mode.toUpperCase()}`, dr: paid, cr: 0, ref: b.no });
    }
  }
  for (const p of payments) {
    if (p.partyId !== party.id || p.kind === "expense") continue;
    raw.push({
      id: p.id,
      date: p.date,
      voucher: p.no,
      particulars: p.direction === "in" ? `Received · ${p.mode.toUpperCase()}` : `Paid · ${p.mode.toUpperCase()}`,
      sub: p.particulars,
      dr: p.direction === "out" ? p.amount : 0,
      cr: p.direction === "in" ? p.amount : 0,
    });
  }
  raw.sort((a, b) => a.date.localeCompare(b.date));
  let bal = 0;
  return raw.map((e) => {
    bal += e.dr - e.cr;
    return { ...e, balance: bal };
  });
}

/**
 * A party ledger cut to a date range: entries inside the range, the balance
 * brought forward from before it, and the balance at the end of it.
 * Without a span (or for "all time") it is the whole ledger.
 */
export function sliceLedger(entries: LedgerEntry[], span?: DaySpan) {
  const before = span ? entries.filter((e) => isoDay(e.date) < span.from) : [];
  const rows = span ? entries.filter((e) => inSpan(e.date, span)) : entries;
  const broughtForward = before.length ? before[before.length - 1].balance : 0;
  return {
    rows,
    hasBf: before.length > 0,
    broughtForward,
    closing: rows.length ? rows[rows.length - 1].balance : broughtForward,
    dr: rows.reduce((a, e) => a + e.dr, 0),
    cr: rows.reduce((a, e) => a + e.cr, 0),
  };
}

export interface OpenItem {
  ref: string;
  date: string;
  due: string;
  amount: number;
}

/** FIFO allocation of payments against the oldest dues. Works for both sides. */
export function openItems(entries: LedgerEntry[], side: "dr" | "cr"): OpenItem[] {
  const debits = entries.filter((e) => (side === "dr" ? e.dr > 0 && e.due !== undefined : e.cr > 0 && e.due !== undefined));
  let credits = entries.reduce((s, e) => s + (side === "dr" ? e.cr : e.dr), 0);
  // counter-cash entries already settle their own bill: subtract fully-paid bills first
  const items: OpenItem[] = [];
  for (const d of debits) {
    const amt = side === "dr" ? d.dr : d.cr;
    const used = Math.min(credits, amt);
    credits -= used;
    if (amt - used > 0.5) items.push({ ref: d.voucher === "—" ? "Opening" : d.voucher, date: d.date, due: d.due!, amount: Math.round(amt - used) });
  }
  // cash/upi bills (no due) consume their own counter payments; remove their share from credits
  return items;
}

export interface PartySummary {
  party: Party;
  balance: number;
  side: "dr" | "cr" | "nil";
  open: OpenItem[];
  overdue: number;
  overdueDays: number;
  nextDue?: OpenItem;
  aging: { b0: number; b16: number; b31: number; b60: number };
  limitUsed: number;
  lastActivity?: string;
  lastRef?: string;
}

export function summarizeParty(party: Party, bills: Bill[], payments: Payment[], today: string): PartySummary {
  const entries = partyLedger(party, bills, payments);
  const balance = entries.length ? entries[entries.length - 1].balance : 0;
  const side = balance > 0.5 ? "dr" : balance < -0.5 ? "cr" : "nil";
  // allocate: counter payments on cash/upi bills cancel their own dr; generic credits allocate FIFO
  const dueEntries = entries.filter((e) => e.due !== undefined);
  const nonDueDebit = entries.filter((e) => e.due === undefined).reduce((s, e) => s + (side === "cr" ? e.cr : e.dr), 0);
  const allCredits = entries.reduce((s, e) => s + (side === "cr" ? e.dr : e.cr), 0) - nonDueDebit;
  let credits = Math.max(0, allCredits);
  const open: OpenItem[] = [];
  if (side !== "nil") {
    for (const d of dueEntries) {
      const amt = side === "dr" ? d.dr : d.cr;
      if (!amt) continue;
      const used = Math.min(credits, amt);
      credits -= used;
      if (amt - used > 0.5) open.push({ ref: d.voucher === "—" ? "Opening" : d.voucher, date: d.date, due: d.due!, amount: Math.round(amt - used) });
    }
  }
  const overdueItems = open.filter((o) => daysBetween(o.due, today) > 0);
  const overdue = overdueItems.reduce((s, o) => s + o.amount, 0);
  const overdueDays = overdueItems.length ? Math.max(...overdueItems.map((o) => daysBetween(o.due, today))) : 0;
  const upcoming = open.filter((o) => daysBetween(o.due, today) <= 0).sort((a, b) => a.due.localeCompare(b.due));
  const aging = { b0: 0, b16: 0, b31: 0, b60: 0 };
  for (const o of open) {
    const age = daysBetween(o.date, today);
    if (age <= 15) aging.b0 += o.amount;
    else if (age <= 30) aging.b16 += o.amount;
    else if (age <= 60) aging.b31 += o.amount;
    else aging.b60 += o.amount;
  }
  const last = entries[entries.length - 1];
  return {
    party,
    balance,
    side,
    open,
    overdue,
    overdueDays,
    nextDue: upcoming[0],
    aging,
    limitUsed: party.creditLimit ? Math.min(100, Math.round((Math.max(balance, 0) / party.creditLimit) * 100)) : 0,
    lastActivity: last?.date,
    lastRef: last?.voucher !== "—" ? last?.voucher : undefined,
  };
}

export function dueStatus(s: PartySummary, today: string): { key: "over" | "week" | "later" | "none"; label: string } {
  if (s.overdue > 0) return { key: "over", label: `Overdue ${s.overdueDays} d` };
  if (!s.nextDue) return { key: "none", label: "No dues" };
  const d = daysBetween(today, s.nextDue.due);
  if (d <= 7) return { key: "week", label: d === 0 ? "Due today" : `Due in ${d} d` };
  return { key: "later", label: `Due in ${d} d` };
}

/** If a draft bill is confirmed, what will the party's balance look like? */
export function draftImpact(bill: Bill, summary: PartySummary) {
  const total = billTotal(bill);
  const add = bill.mode === "udhaar" ? total - (bill.paidNow ?? 0) : 0;
  const sign = bill.kind === "sale" ? 1 : -1;
  const newBalance = summary.balance + sign * add;
  const limit = summary.party.creditLimit;
  return {
    total,
    previous: summary.balance,
    newBalance,
    limitUsedAfter: limit ? Math.min(100, Math.round((Math.max(newBalance, 0) / limit) * 100)) : 0,
    limitLeft: limit ? Math.max(0, limit - Math.max(newBalance, 0)) : undefined,
    overLimit: limit ? newBalance > limit : false,
  };
}

/* ---------------- day stats ---------------- */

/** Sales / purchase totals for one day or a date range. */
export function dayStats(bills: Bill[], payments: Payment[], day: string | DaySpan) {
  const span = typeof day === "string" ? { from: day, to: day } : day;
  const todays = bills.filter((b) => isSaved(b) && inSpan(b.date, span));
  const sales = todays.filter((b) => b.kind === "sale");
  const purchases = todays.filter((b) => b.kind === "purchase");
  const sum = (list: Bill[]) => list.reduce((s, b) => s + billTotal(b), 0);
  const byMode = (mode: Bill["mode"]) => sales.filter((b) => b.mode === mode);
  const salesTotal = sum(sales);
  const purchaseTotal = sum(purchases);
  return {
    salesTotal,
    salesCount: sales.length,
    purchaseTotal,
    purchaseCount: purchases.length,
    purchaseQty: purchases.reduce((s, b) => s + billQty(b), 0),
    salesQty: sales.reduce((s, b) => s + billQty(b), 0),
    margin: salesTotal - purchaseTotal,
    aadhat: sales.reduce((s, b) => s + aadhatOf(b), 0),
    cash: sum(byMode("cash")),
    upi: sum(byMode("upi")),
    udhaar: sum(byMode("udhaar")),
    cashCount: byMode("cash").length,
    upiCount: byMode("upi").length,
    udhaarCount: byMode("udhaar").length,
    voiceCount: todays.filter((b) => b.source === "voice").length,
    manualCount: todays.filter((b) => b.source === "manual").length,
    kisans: new Set(purchases.map((b) => b.partyId)).size,
    receipts: payments.filter((p) => inSpan(p.date, span) && p.direction === "in").reduce((s, p) => s + p.amount, 0),
  };
}

/* ---------------- account books ---------------- */

export interface BookRow {
  id: string;
  /** Business day (YYYY-MM-DD) */
  day: string;
  time: string;
  voucher: string;
  particulars: string;
  sub?: string;
  inAmt: number;
  outAmt: number;
  balance: number;
  href?: string;
}

type DayOrSpan = string | DaySpan;
const toSpan = (d: DayOrSpan): DaySpan => (typeof d === "string" ? { from: d, to: d } : d);

/** Cash/UPI money that moved on one bill or payment (+ in, − out). */
function bookMovements(mode: "cash" | "upi", bills: Bill[], payments: Payment[]) {
  const out: { date: string; net: number }[] = [];
  for (const b of bills) {
    if (!isSaved(b)) continue;
    let amt = 0;
    if (b.mode === mode) amt = billTotal(b);
    else if (b.mode === "udhaar" && b.paidNow && b.paidNowMode === mode) amt = b.paidNow;
    if (amt) out.push({ date: b.date, net: b.kind === "sale" ? amt : -amt });
  }
  for (const p of payments) if (p.mode === mode) out.push({ date: p.date, net: p.direction === "in" ? p.amount : -p.amount });
  return out;
}

/**
 * Opening balance of a cash/UPI book at the start of `from`. Only today's
 * opening is stored, so earlier openings are worked back from it:
 * opening(from) = opening(today) − everything that moved from `from` up to yesterday.
 */
export function bookOpeningOn(mode: "cash" | "upi", todayOpening: number, bills: Bill[], payments: Payment[], from: string, today: string) {
  if (from >= today) return todayOpening;
  const moved = bookMovements(mode, bills, payments)
    .filter((m) => {
      const d = isoDay(m.date);
      return d >= from && d < today;
    })
    .reduce((s, m) => s + m.net, 0);
  return todayOpening - moved;
}

/** Cash or UPI book for one day or a range. `opening` is the balance at the start of the range. */
export function accountBook(mode: "cash" | "upi", opening: number, bills: Bill[], payments: Payment[], parties: Party[], day: DayOrSpan): { rows: BookRow[]; totalIn: number; totalOut: number; closing: number } {
  const span = toSpan(day);
  const name = (id?: string) => parties.find((p) => p.id === id)?.name ?? "";
  const raw: Omit<BookRow, "balance" | "day">[] = [];
  for (const b of bills) {
    if (!isSaved(b) || !inSpan(b.date, span)) continue;
    const total = billTotal(b);
    let amt = 0;
    if (b.mode === mode) amt = total;
    else if (b.mode === "udhaar" && b.paidNow && b.paidNowMode === mode) amt = b.paidNow;
    if (!amt) continue;
    raw.push({
      id: b.id,
      time: b.date,
      voucher: b.no,
      particulars: `${b.kind === "sale" ? "Sale" : "Purchase"} · ${name(b.partyId)}`,
      sub: `${itemsSummary(b)} · ${b.source === "voice" ? "voice" : "manual"}${b.upiRef ? ` · ref ••${b.upiRef}` : ""}`,
      inAmt: b.kind === "sale" ? amt : 0,
      outAmt: b.kind === "purchase" ? amt : 0,
      href: `/bills/${b.no}`,
    });
  }
  for (const p of payments) {
    if (p.mode !== mode || !inSpan(p.date, span)) continue;
    raw.push({ id: p.id, time: p.date, voucher: p.no, particulars: p.particulars, sub: name(p.partyId), inAmt: p.direction === "in" ? p.amount : 0, outAmt: p.direction === "out" ? p.amount : 0 });
  }
  raw.sort((a, b) => a.time.localeCompare(b.time));
  let bal = opening;
  const rows = raw.map((r) => {
    bal += r.inAmt - r.outAmt;
    return { ...r, day: isoDay(r.time), time: fmtTime(r.time), balance: bal };
  });
  const totalIn = rows.reduce((s, r) => s + r.inAmt, 0);
  const totalOut = rows.reduce((s, r) => s + r.outAmt, 0);
  return { rows, totalIn, totalOut, closing: opening + totalIn - totalOut };
}

export function udhaarBook(bills: Bill[], parties: Party[], day: DayOrSpan) {
  const name = (id?: string) => parties.find((p) => p.id === id)?.name ?? "";
  const span = toSpan(day);
  const rows = bills
    .filter((b) => isSaved(b) && inSpan(b.date, span) && b.mode === "udhaar")
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => {
      const amt = billTotal(b) - (b.paidNow ?? 0);
      return {
        id: b.id,
        day: isoDay(b.date),
        time: fmtTime(b.date),
        voucher: b.no,
        particulars: name(b.partyId),
        sub: `${itemsSummary(b)} · ${b.source === "voice" ? "voice" : "manual"}`,
        given: b.kind === "sale" ? amt : 0,
        taken: b.kind === "purchase" ? amt : 0,
        due: b.dueDate,
        href: `/bills/${b.no}`,
      };
    });
  return { rows, given: rows.reduce((s, r) => s + r.given, 0), taken: rows.reduce((s, r) => s + r.taken, 0) };
}

/* ---------------- series ---------------- */

export function withToday(series: SeriesPoint[], todayPoint: SeriesPoint, mode: "append" | "addLast") {
  if (mode === "append") return [...series, todayPoint];
  const copy = series.slice();
  const last = copy[copy.length - 1];
  copy[copy.length - 1] = {
    label: last.label,
    sales: last.sales + todayPoint.sales,
    purchase: last.purchase + todayPoint.purchase,
    cash: last.cash + todayPoint.cash,
    upi: last.upi + todayPoint.upi,
    udhaar: last.udhaar + todayPoint.udhaar,
  };
  return copy;
}

/* ---------------- stock & transport ---------------- */

export function stockValue(items: StockItem[]) {
  return items.reduce((s, i) => s + i.stockQty * i.avgCost, 0);
}

export function tripStats(trips: Trip[]) {
  return {
    total: trips.length,
    onRoad: trips.filter((t) => t.status === "transit").length,
    freight: trips.reduce((s, t) => s + t.freight, 0),
    freightToPay: trips.filter((t) => t.freightPaid === "unpaid").reduce((s, t) => s + t.freight, 0),
    toPayCount: trips.filter((t) => t.freightPaid === "unpaid").length,
    qty: trips.reduce((s, t) => s + t.qty, 0),
  };
}

export function nextBillNo(bills: Bill[], kind: "sale" | "purchase") {
  const prefix = kind === "sale" ? "MB-" : "PB-";
  const nums = bills.filter((b) => b.no.startsWith(prefix)).map((b) => parseInt(b.no.slice(3), 10) || 0);
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `${prefix}${String(next).padStart(kind === "sale" ? 4 : 3, "0")}`;
}
