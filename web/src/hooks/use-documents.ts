"use client";
import { useMemo } from "react";
import { toast } from "sonner";
import { useAppStore } from "@/stores/app-store";
import { TODAY } from "@/lib/clock";
import { summarizeParty } from "@/lib/calc";
import { billMessage, downloadBlob, reminderMessage, reportMessage, shareOnWhatsApp, statementMessage, withPeriod } from "@/lib/share";
import { accountBookData } from "@/lib/books";
import { REPORT_LABEL, tradeReportData, type ReportKind } from "@/lib/reports";
import { inr } from "@/lib/format";
import { rangeDates, type DaySpan } from "@/lib/range";
import type { AccountBookData } from "@/lib/pdf/documents";

const slug = (s: string) => s.replace(/&/g, "and").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
/** "_2026-11-21" or "_2026-10-23_to_2026-11-21" for file names. */
const spanSuffix = (span?: DaySpan) => (!span ? "" : span.from === span.to ? `_${span.from}` : `_${span.from}_to_${span.to}`);
export type ReportOpts = { kind?: ReportKind; span?: DaySpan; phone?: string };
const reportOpts = (o?: ReportOpts) => ({
  kind: (o?.kind === "purchase" ? "purchase" : "sale") as ReportKind,
  span: o?.span && typeof o.span.from === "string" ? o.span : { from: TODAY, to: TODAY },
  phone: typeof o?.phone === "string" ? o.phone : undefined,
});
const reportFile = (kind: ReportKind, span: DaySpan) => `${kind === "sale" ? "Sales" : "Purchase"}-report${spanSuffix(span)}.pdf`;
const BOOK_NAME = { cash: "Cash-book", upi: "UPI-book", udhaar: "Udhaar-book" } as const;
const BOOK_LABEL = { cash: "Cash book", upi: "UPI book", udhaar: "Udhaar book" } as const;

/** PDF download + WhatsApp share actions, used by buttons all over the app. */
export function useDocumentActions() {
  return useMemo(() => {
    const st = () => useAppStore.getState();

    const billCtx = (no: string) => {
      const s = st();
      const bill = s.bills.find((b) => b.no === no);
      if (!bill) throw new Error(`Bill ${no} not found`);
      const party = s.parties.find((p) => p.id === bill.partyId)!;
      return { s, bill, party };
    };

    const run = async (label: string, fn: () => Promise<unknown>) => {
      const id = toast.loading(label);
      try {
        await fn();
        toast.success("Done", { id });
      } catch (e) {
        toast.error((e as Error).message || "Something went wrong", { id });
      }
    };

    const api = {
      async downloadBill(no: string) {
        await run("Creating bill PDF…", async () => {
          const { s, bill, party } = billCtx(no);
          const { billPdf } = await import("@/lib/pdf/generate");
          const blob = await billPdf(bill, s.parties, s.bills, s.payments, s.firm, TODAY, s.settings.pdf.showBalance);
          downloadBlob(blob, `${bill.no}_${slug(party.name)}.pdf`);
        });
      },
      async shareBill(no: string) {
        const { s, bill, party } = billCtx(no);
        const summary = summarizeParty(party, s.bills, s.payments, TODAY);
        const res = await shareOnWhatsApp({
          filename: `${bill.no}_${slug(party.name)}.pdf`,
          phone: party.whatsapp || party.phone,
          text: billMessage(bill, party, summary, s.firm),
          getBlob: async () => {
            const { billPdf } = await import("@/lib/pdf/generate");
            return billPdf(bill, s.parties, s.bills, s.payments, s.firm, TODAY, s.settings.pdf.showBalance);
          },
        });
        if (res !== "cancelled") {
          s.logActivity({ source: "manual", kind: "share", who: "Sajal", title: `Opened WhatsApp for ${bill.no}`, detail: `To ${party.name} · ${res === "shared" ? "PDF attached" : "message with bill"}`, status: "done", href: `/bills/${bill.no}` });
          toast.success("WhatsApp opened — tap Send there");
        }
      },
      /** Party statement PDF. With `span`, only that period (plus balance brought forward). */
      async downloadStatement(partyId: string, span?: DaySpan) {
        await run("Creating statement PDF…", async () => {
          const s = st();
          const party = s.parties.find((p) => p.id === partyId)!;
          const { statementPdf } = await import("@/lib/pdf/generate");
          downloadBlob(await statementPdf(party, s.bills, s.payments, s.firm, TODAY, span), `Statement_${slug(party.name)}${spanSuffix(span)}.pdf`);
        });
      },
      async shareStatement(partyId: string, reminder = false, span?: DaySpan) {
        const s = st();
        const party = s.parties.find((p) => p.id === partyId)!;
        const summary = summarizeParty(party, s.bills, s.payments, TODAY);
        const base = reminder ? reminderMessage(party, summary, s.firm) : statementMessage(party, summary, s.firm);
        const res = await shareOnWhatsApp({
          filename: `Statement_${slug(party.name)}${spanSuffix(span)}.pdf`,
          phone: party.whatsapp || party.phone,
          text: withPeriod(base, span),
          getBlob: async () => {
            const { statementPdf } = await import("@/lib/pdf/generate");
            return statementPdf(party, s.bills, s.payments, s.firm, TODAY, span);
          },
        });
        if (res !== "cancelled") {
          s.logActivity({ source: "manual", kind: "share", who: "Sajal", title: `${reminder ? "Reminder" : "Statement"} sent to ${party.name}`, detail: "WhatsApp opened", status: "done", href: `/parties/${party.id}` });
          toast.success("WhatsApp opened — tap Send there");
        }
      },
      /** Cash / UPI / Udhaar book for the period shown on the Ledgers page. */
      async downloadAccountBook(data: AccountBookData) {
        await run(`Creating ${BOOK_LABEL[data.account].toLowerCase()} PDF…`, async () => {
          const s = st();
          const { accountBookPdf } = await import("@/lib/pdf/generate");
          downloadBlob(await accountBookPdf(s.firm, data), `${BOOK_NAME[data.account]}${spanSuffix(data)}.pdf`);
        });
      },
      async shareAccountBook(data: AccountBookData, phone?: string) {
        const s = st();
        const udhaar = data.account === "udhaar";
        const text = [
          `${BOOK_LABEL[data.account]} · ${rangeDates(data)}`,
          udhaar
            ? `Credit given ${inr(data.totalIn)} · taken ${inr(data.totalOut)} · net outstanding ${inr(data.closing)}`
            : `Opening ${inr(data.opening ?? 0)} · In ${inr(data.totalIn)} · Out ${inr(data.totalOut)} · Closing ${inr(data.closing)}`,
          `— ${s.firm.name}`,
        ].join("\n");
        const res = await shareOnWhatsApp({
          filename: `${BOOK_NAME[data.account]}${spanSuffix(data)}.pdf`,
          phone,
          text,
          getBlob: async () => {
            const { accountBookPdf } = await import("@/lib/pdf/generate");
            return accountBookPdf(s.firm, data);
          },
        });
        if (res !== "cancelled") toast.success("WhatsApp opened — tap Send there");
      },
      /** Build and download a book straight from the store (used outside the Ledgers page). */
      async downloadBookFor(account: AccountBookData["account"], span: DaySpan) {
        return api.downloadAccountBook(accountBookData(account, st(), span, TODAY));
      },
      async shareBookFor(account: AccountBookData["account"], span: DaySpan) {
        return api.shareAccountBook(accountBookData(account, st(), span, TODAY));
      },
      /**
       * Sales or purchase report PDF. Defaults to today's sales report.
       * Options are read defensively because some buttons pass this function
       * straight to onClick (which hands it a click event).
       */
      async downloadReport(opts?: ReportOpts) {
        const { kind, span } = reportOpts(opts);
        await run(`Creating ${REPORT_LABEL[kind].toLowerCase()} PDF…`, async () => {
          const s = st();
          const { tradeReportPdf } = await import("@/lib/pdf/generate");
          const data = tradeReportData(kind, s.bills, s.payments, s.parties, span);
          downloadBlob(await tradeReportPdf(s.firm, data), reportFile(kind, span));
        });
      },
      async shareReport(opts?: ReportOpts) {
        const { kind, span, phone } = reportOpts(opts);
        const s = st();
        const data = tradeReportData(kind, s.bills, s.payments, s.parties, span);
        await shareOnWhatsApp({
          filename: reportFile(kind, span),
          phone,
          text: reportMessage(data),
          getBlob: async () => {
            const { tradeReportPdf } = await import("@/lib/pdf/generate");
            return tradeReportPdf(s.firm, data);
          },
        });
        toast.success("WhatsApp opened — tap Send there");
      },
    };
    return api;
  }, []);
}
