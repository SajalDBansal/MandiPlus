import type { Bill, Firm, Party, Payment } from "@/lib/types";
import { partyLedger, sliceLedger, summarizeParty } from "@/lib/calc";
import type { DaySpan } from "@/lib/range";
import type { AccountBookData } from "./documents";
import type { TradeReportData } from "@/lib/reports";

/** react-pdf is ~500 KB, so it is only loaded when a PDF is actually requested. */
async function load() {
  const [{ pdf }, docs] = await Promise.all([import("@react-pdf/renderer"), import("./documents")]);
  return { pdf, docs };
}

export async function billPdf(bill: Bill, parties: Party[], bills: Bill[], payments: Payment[], firm: Firm, today: string, showBalance = true) {
  const { pdf, docs } = await load();
  const party = parties.find((p) => p.id === bill.partyId)!;
  const summary = summarizeParty(party, bills, payments, today);
  return pdf(<docs.BillDocument bill={bill} party={party} firm={firm} summary={summary} showBalance={showBalance} />).toBlob();
}

/** Party statement; with `span`, only that period (plus balance brought forward). */
export async function statementPdf(party: Party, bills: Bill[], payments: Payment[], firm: Firm, today: string, span?: DaySpan) {
  const { pdf, docs } = await load();
  const summary = summarizeParty(party, bills, payments, today);
  const cut = sliceLedger(partyLedger(party, bills, payments), span);
  return pdf(
    <docs.StatementDocument
      party={party}
      firm={firm}
      entries={cut.rows}
      summary={summary}
      period={span}
      broughtForward={span && cut.hasBf ? cut.broughtForward : undefined}
      closing={span ? cut.closing : undefined}
    />
  ).toBlob();
}

export async function accountBookPdf(firm: Firm, data: AccountBookData) {
  const { pdf, docs } = await load();
  return pdf(<docs.AccountBookDocument firm={firm} data={data} />).toBlob();
}

export async function tradeReportPdf(firm: Firm, data: TradeReportData) {
  const { pdf, docs } = await load();
  return pdf(<docs.TradeReportDocument firm={firm} data={data} />).toBlob();
}
