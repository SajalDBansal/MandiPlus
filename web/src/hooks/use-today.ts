"use client";
import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/stores/app-store";
import { TODAY } from "@/lib/clock";
import { dayStats, summarizeParty, type PartySummary } from "@/lib/calc";

/** Today's computed numbers; recalculates only when bills/payments change. */
export function useDayStats(day = TODAY) {
  const { bills, payments } = useAppStore(useShallow((s) => ({ bills: s.bills, payments: s.payments })));
  return useMemo(() => dayStats(bills, payments, day), [bills, payments, day]);
}

/** Summaries for every party (balance, dues, aging). */
export function usePartySummaries() {
  const { parties, bills, payments } = useAppStore(useShallow((s) => ({ parties: s.parties, bills: s.bills, payments: s.payments })));
  return useMemo(() => parties.map((p) => summarizeParty(p, bills, payments, TODAY)), [parties, bills, payments]);
}

export function useOutstanding() {
  const all = usePartySummaries();
  return useMemo(() => {
    const debtors = all.filter((s) => s.side === "dr").sort((a, b) => b.balance - a.balance);
    const creditors = all.filter((s) => s.side === "cr").sort((a, b) => a.balance - b.balance);
    const receivable = debtors.reduce((a, s) => a + s.balance, 0);
    const payable = creditors.reduce((a, s) => a - s.balance, 0);
    const aging = debtors.reduce(
      (acc, s) => ({ b0: acc.b0 + s.aging.b0, b16: acc.b16 + s.aging.b16, b31: acc.b31 + s.aging.b31, b60: acc.b60 + s.aging.b60 }),
      { b0: 0, b16: 0, b31: 0, b60: 0 }
    );
    const overdueReceivable = debtors.reduce((a, s) => a + s.overdue, 0);
    const overduePayable = creditors.reduce((a, s) => a + s.overdue, 0);
    return { all, debtors, creditors, receivable, payable, net: receivable - payable, aging, overdueReceivable, overduePayable } as {
      all: PartySummary[]; debtors: PartySummary[]; creditors: PartySummary[]; receivable: number; payable: number; net: number;
      aging: { b0: number; b16: number; b31: number; b60: number }; overdueReceivable: number; overduePayable: number;
    };
  }, [all]);
}
