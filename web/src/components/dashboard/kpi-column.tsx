"use client";
import Link from "next/link";
import { Banknote, Smartphone, NotebookPen } from "lucide-react";
import { useDayStats, useOutstanding } from "@/hooks/use-today";
import { inr, inrShort, num } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/app-store";

export function KpiColumn({ className }: { className?: string }) {
  const d = useDayStats();
  const out = useOutstanding();
  const prevSales = useAppStore((s) => s.series.d7[0]?.sales ?? 0);
  const delta = prevSales ? Math.round(((d.salesTotal - prevSales) / prevSales) * 100) : 0;
  const share = (v: number) => (d.salesTotal ? Math.round((v / d.salesTotal) * 100) : 0);
  const accounts = [
    { name: "Cash", sub: `${d.cashCount} bills`, amt: d.cash, icon: Banknote, color: "text-foreground" },
    { name: "UPI", sub: `${d.upiCount} bills`, amt: d.upi, icon: Smartphone, color: "text-primary" },
    { name: "Udhaar", sub: `${d.udhaarCount} bills · credit`, amt: d.udhaar, icon: NotebookPen, color: "text-brand-text" },
  ];
  return (
    // Phones/tablets: one block — tiles beside the account card when there's room (@2xl).
    // 1024–1279: stacked under the voice card. ≥1280 (xl): both wrappers become
    // `display: contents`, so the tiles and the account card are placed separately
    // by the dashboard grid (`tiles` and `acct` areas, see dashboard-view.tsx).
    <div id="kpis" className={cn("@container min-w-0 xl:contents", className)}>
    <div className="grid grid-cols-1 gap-3 sm:gap-3.5 @2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:contents">
      <div className="grid grid-cols-2 gap-3 sm:gap-3.5 xl:[grid-area:tiles]">
        <div className="flex flex-col gap-2.5 rounded-[22px] bg-primary p-4 text-primary-foreground">
          <span className="text-[13px] font-medium">Today’s sales</span>
          <span className="text-2xl font-bold tabular-nums">{inrShort(d.salesTotal)}</span>
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
            <span className="rounded-lg bg-white px-1.5 py-0.5 font-semibold whitespace-nowrap text-[#9a320a]">{delta >= 0 ? "↑" : "↓"} {Math.abs(delta)}%</span>
            <span className="whitespace-nowrap">vs last Sun</span>
          </span>
        </div>
        <div className="flex flex-col gap-2.5 rounded-[22px] bg-card p-4">
          <span className="text-[13px] font-medium">Today’s purchase</span>
          <span className="text-2xl font-bold tabular-nums">{inrShort(d.purchaseTotal)}</span>
          <span className="text-xs text-muted-foreground">{num(d.purchaseQty)} qtl · {d.kisans} kisans</span>
        </div>
        <Link href="/debtors" className="flex flex-col gap-2.5 rounded-[22px] bg-card p-4 transition-colors hover:bg-card/80">
          <span className="text-[13px] font-medium">Receivable</span>
          <span className="text-2xl font-bold tabular-nums">{inrShort(out.receivable)}</span>
          <span className="text-xs text-muted-foreground">{out.debtors.length} debtors →</span>
        </Link>
        <Link href="/creditors" className="flex flex-col gap-2.5 rounded-[22px] bg-card p-4 transition-colors hover:bg-card/80">
          <span className="text-[13px] font-medium">Payable</span>
          <span className="text-2xl font-bold tabular-nums">{inrShort(out.payable)}</span>
          <span className="text-xs text-muted-foreground">{out.creditors.length} creditors →</span>
        </Link>
      </div>
      <div className="flex flex-col gap-3.5 rounded-[22px] bg-card p-[18px] xl:[grid-area:acct]">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Today by account</h2>
          <Link href="/ledgers" className="text-xs font-medium text-brand-text hover:underline">Ledgers →</Link>
        </div>
        <div className="flex h-3.5 gap-[3px] overflow-hidden rounded-full">
          <span className="bg-ink transition-[width] duration-500" style={{ width: `${share(d.cash)}%` }} />
          <span className="bg-primary transition-[width] duration-500" style={{ width: `${share(d.upi)}%` }} />
          <span className="stripe-udhaar transition-[width] duration-500" style={{ width: `${share(d.udhaar)}%` }} />
        </div>
        {accounts.map((a) => {
          const Icon = a.icon;
          return (
            <div key={a.name} className="flex items-center gap-3">
              <span className={`flex size-9 items-center justify-center rounded-xl bg-muted ${a.color}`}>
                <Icon className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{a.name}</div>
                <div className="text-xs text-muted-foreground">{a.sub}</div>
              </div>
              <div className="text-right">
                <div className="text-sm font-semibold tabular-nums">{inr(a.amt)}</div>
                <div className="text-xs text-muted-foreground">{share(a.amt)}%</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
    </div>
  );
}
