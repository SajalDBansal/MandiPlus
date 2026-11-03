import type { Bill, Party, Payment } from "@/lib/types";
import { billQty, billTotal, dayStats, isSaved, itemsSummary } from "@/lib/calc";
import { fmtTime, isoDay } from "@/lib/format";
import { inSpan, spanDays, type DaySpan } from "@/lib/range";

export type ReportKind = "sale" | "purchase";

/** Sales or purchase report for one day or a date range (PDF, preview and WhatsApp). */
export interface TradeReportData {
  kind: ReportKind;
  from: string;
  to: string;
  days: number;
  /** This kind */
  total: number;
  count: number;
  qty: number;
  /** The other side, for context (purchase on a sales report and vice versa) */
  otherTotal: number;
  otherCount: number;
  margin: number;
  aadhat: number;
  /** Split of this kind by payment account */
  cash: number;
  upi: number;
  udhaar: number;
  byCommodity: { commodity: string; qty: number; amount: number }[];
  /** Buyer-wise (sales) or kisan-wise (purchase) */
  byParty: { party: string; count: number; qty: number; amount: number }[];
  bills: { no: string; day: string; time: string; party: string; items: string; mode: string; amount: number }[];
  drafts: number;
}

export const REPORT_LABEL: Record<ReportKind, string> = { sale: "Sales report", purchase: "Purchase report" };
export const reportSlug = (k: ReportKind) => (k === "sale" ? "sales" : "purchase");
export const reportKindFromSlug = (slug: string): ReportKind => (slug === "purchase" ? "purchase" : "sale");

export function tradeReportData(kind: ReportKind, bills: Bill[], payments: Payment[], parties: Party[], span: DaySpan): TradeReportData {
  const stats = dayStats(bills, payments, span);
  const list = bills.filter((b) => b.kind === kind && isSaved(b) && inSpan(b.date, span)).sort((a, b) => a.date.localeCompare(b.date));
  const name = (id: string) => parties.find((p) => p.id === id)?.name ?? "";
  const mode = (m: Bill["mode"]) => list.filter((b) => b.mode === m).reduce((a, b) => a + billTotal(b), 0);

  // Commodity-wise: share each bill's total across its items by quantity (so charges are included).
  const byCom = new Map<string, { qty: number; amount: number }>();
  for (const b of list) {
    const total = billTotal(b);
    const q = billQty(b) || 1;
    for (const it of b.items) {
      const cur = byCom.get(it.commodity) ?? { qty: 0, amount: 0 };
      cur.qty += it.qty;
      cur.amount += (total * it.qty) / q;
      byCom.set(it.commodity, cur);
    }
  }
  const byParty = new Map<string, { count: number; qty: number; amount: number }>();
  for (const b of list) {
    const cur = byParty.get(b.partyId) ?? { count: 0, qty: 0, amount: 0 };
    cur.count += 1;
    cur.qty += billQty(b);
    cur.amount += billTotal(b);
    byParty.set(b.partyId, cur);
  }

  const sale = kind === "sale";
  return {
    kind,
    from: span.from,
    to: span.to,
    days: spanDays(span),
    total: sale ? stats.salesTotal : stats.purchaseTotal,
    count: sale ? stats.salesCount : stats.purchaseCount,
    qty: sale ? stats.salesQty : stats.purchaseQty,
    otherTotal: sale ? stats.purchaseTotal : stats.salesTotal,
    otherCount: sale ? stats.purchaseCount : stats.salesCount,
    margin: stats.margin,
    aadhat: stats.aadhat,
    cash: mode("cash"),
    upi: mode("upi"),
    udhaar: mode("udhaar"),
    byCommodity: [...byCom.entries()].map(([commodity, v]) => ({ commodity, qty: v.qty, amount: Math.round(v.amount) })).sort((a, b) => b.amount - a.amount),
    byParty: [...byParty.entries()].map(([id, v]) => ({ party: name(id), ...v })).sort((a, b) => b.amount - a.amount),
    bills: list.map((b) => ({ no: b.no, day: isoDay(b.date), time: fmtTime(b.date), party: name(b.partyId), items: itemsSummary(b), mode: b.mode === "udhaar" ? "Udhaar" : b.mode.toUpperCase(), amount: billTotal(b) })),
    drafts: bills.filter((b) => b.kind === kind && b.status === "draft" && inSpan(b.date, span)).length,
  };
}
