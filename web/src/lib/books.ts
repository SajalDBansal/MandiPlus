import type { Bill, Firm, Party, Payment } from "@/lib/types";
import type { AccountBookData } from "@/lib/pdf/documents";
import { accountBook, bookOpeningOn, summarizeParty, udhaarBook } from "@/lib/calc";
import type { DaySpan } from "@/lib/range";

/**
 * Cash / UPI / Udhaar book for a period, in the shape the PDF and WhatsApp
 * export use. Same numbers as the Account ledgers page.
 */
export function accountBookData(
  account: AccountBookData["account"],
  data: { bills: Bill[]; payments: Payment[]; parties: Party[]; firm: Firm },
  span: DaySpan,
  today: string
): AccountBookData {
  const { bills, payments, parties, firm } = data;
  if (account === "udhaar") {
    const udh = udhaarBook(bills, parties, span);
    // Net outstanding now: everything receivable minus everything payable.
    const net = parties.reduce((a, p) => a + summarizeParty(p, bills, payments, today).balance, 0);
    return {
      account,
      from: span.from,
      to: span.to,
      rows: udh.rows.map((r) => ({ day: r.day, time: r.time, voucher: r.voucher, particulars: r.particulars, sub: r.sub, inAmt: r.given, outAmt: r.taken, due: r.due })),
      totalIn: udh.given,
      totalOut: udh.taken,
      closing: net,
    };
  }
  const opening = bookOpeningOn(account, account === "cash" ? firm.cashOpening : firm.upiOpening, bills, payments, span.from, today);
  const book = accountBook(account, opening, bills, payments, parties, span);
  return {
    account,
    from: span.from,
    to: span.to,
    opening,
    rows: book.rows.map((r) => ({ day: r.day, time: r.time, voucher: r.voucher, particulars: r.particulars, sub: r.sub, inAmt: r.inAmt, outAmt: r.outAmt, balance: r.balance })),
    totalIn: book.totalIn,
    totalOut: book.totalOut,
    closing: book.closing,
  };
}
