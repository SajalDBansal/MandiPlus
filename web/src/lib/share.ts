import type { Bill, Firm, Party } from "@/lib/types";
import type { PartySummary } from "@/lib/calc";
import { billTotal, itemsSummary } from "@/lib/calc";
import { fmtDate, inr, num } from "@/lib/format";
import type { TradeReportData } from "@/lib/reports";
import { rangeDates, type DaySpan } from "@/lib/range";

/** wa.me link that opens the party's chat with the message filled in. */
export function waLink(phone: string | undefined, text: string) {
  const digits = (phone ?? "").replace(/\D/g, "");
  const num = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
}

export function billMessage(bill: Bill, party: Party, summary: PartySummary | undefined, firm: Firm) {
  const lines = [
    `Namaste ${party.alias} ji,`,
    `Aapka bill ${bill.no} (${itemsSummary(bill)}) ${inr(billTotal(bill))} attached hai.`,
  ];
  if (summary && summary.side === "dr") lines.push(`Kul baaki: ${inr(summary.balance)}${bill.dueDate ? ` · is bill ki due date ${fmtDate(bill.dueDate)}` : ""}.`);
  lines.push(`UPI se payment: ${firm.upiId}`, `— ${firm.name}`);
  return lines.join("\n");
}

export function reminderMessage(party: Party, summary: PartySummary, firm: Firm) {
  return [
    "Namaste,",
    summary.overdue > 0
      ? `Aapka ${inr(summary.overdue)} ka payment ${summary.overdueDays} din se baaki hai (kul baaki ${inr(summary.balance)}).`
      : `Aapka kul baaki ${inr(summary.balance)} hai${summary.nextDue ? `, agli due date ${fmtDate(summary.nextDue.due)}` : ""}.`,
    "Statement attached hai. Kripya jaldi payment karein.",
    `UPI: ${firm.upiId}`,
    `— ${firm.name}`,
  ].join("\n");
}

export function statementMessage(party: Party, summary: PartySummary, firm: Firm) {
  return [
    `Namaste ${party.alias} ji,`,
    "Aapka khata statement attached hai.",
    `Closing balance: ${inr(Math.abs(summary.balance))}${summary.overdue ? ` (${inr(summary.overdue)} overdue)` : ""}.`,
    `— ${firm.name}`,
  ].join("\n");
}

/** WhatsApp text for a sales / purchase report. */
export function reportMessage(d: TradeReportData) {
  const sale = d.kind === "sale";
  return [
    `${sale ? "Sales" : "Purchase"} report · ${rangeDates(d)}`,
    sale
      ? `Sales ${inr(d.total)} (${d.count} bills) · Purchase ${inr(d.otherTotal)} · Margin ${inr(d.margin)}`
      : `Purchase ${inr(d.total)} (${d.count} entries, ${num(d.qty)} qtl) · Sales ${inr(d.otherTotal)}`,
    `Cash ${inr(d.cash)} · UPI ${inr(d.upi)} · Udhaar ${inr(d.udhaar)}`,
  ].join("\n");
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Phone: opens the system share sheet with the PDF attached (pick WhatsApp → the chat).
 * Computer / unsupported: opens wa.me with the message so the user taps Send.
 * Nothing is sent without the user's tap.
 */
export async function shareOnWhatsApp(opts: { getBlob: () => Promise<Blob>; filename: string; phone?: string; text: string; preferLink?: boolean }) {
  const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { canShare?: (d: ShareData) => boolean }) : undefined;
  const mobile = typeof navigator !== "undefined" && /Android|iPhone|iPad/i.test(navigator.userAgent);
  if (!opts.preferLink && mobile && nav?.share && nav.canShare) {
    try {
      const blob = await opts.getBlob();
      const file = new File([blob], opts.filename, { type: "application/pdf" });
      if (nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], text: opts.text });
        return "shared" as const;
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return "cancelled" as const;
    }
  }
  window.open(waLink(opts.phone, opts.text), "_blank", "noopener,noreferrer");
  return "link" as const;
}

/** Add a "Statement period: …" line after the greeting when a statement covers a date range. */
export function withPeriod(text: string, span?: DaySpan) {
  if (!span) return text;
  const i = text.indexOf("\n");
  const line = `Statement period: ${rangeDates(span)}.`;
  return i < 0 ? `${text}\n${line}` : `${text.slice(0, i)}\n${line}${text.slice(i)}`;
}
