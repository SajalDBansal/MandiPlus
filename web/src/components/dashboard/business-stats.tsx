"use client";
import { useDayStats } from "@/hooks/use-today";
import { useAppStore } from "@/stores/app-store";
import { inr, num } from "@/lib/format";
import { stockValue } from "@/lib/calc";

export function BusinessStats() {
  const d = useDayStats();
  const stock = useAppStore((s) => s.stock);
  const parties = useAppStore((s) => s.parties.length);
  const stats = [
    { label: "Gross margin today", value: inr(d.margin), sub: "Sales − purchase" },
    { label: "Aadhat earned", value: inr(d.aadhat), sub: "Commission on sales" },
    { label: "Bills today", value: String(d.salesCount + d.purchaseCount), sub: `${d.voiceCount} by voice · ${d.manualCount} manual` },
    { label: "Arrivals", value: `${num(d.purchaseQty)} qtl`, sub: `${d.purchaseCount} purchase entries` },
    { label: "Stock in godown", value: `${num(stock.reduce((a, s) => a + s.stockQty, 0))} qtl`, sub: `${inr(stockValue(stock))} at cost` },
    { label: "Active parties", value: String(parties), sub: `Receipts today ${inr(d.receipts)}` },
  ];
  return (
    <section aria-label="Business stats" className="flex min-w-0 flex-col gap-3.5 rounded-[26px] bg-card p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Business stats</h2>
      <div className="grid grid-cols-2 gap-3">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl bg-muted p-3.5">
            <div className="text-xs text-muted-foreground">{s.label}</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{s.value}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">{s.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
