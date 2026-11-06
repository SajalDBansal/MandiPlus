"use client";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import { useAppStore } from "@/stores/app-store";
import { billQty } from "@/lib/calc";
import { inr, num } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { StatTile } from "@/components/common/stat-tile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export function StockView() {
  const { stock, bills, updateStock, logActivity } = useAppStore(useShallow((s) => ({ stock: s.stock, bills: s.bills, updateStock: s.updateStock, logActivity: s.logActivity })));
  const moves = useMemo(() => {
    const m = new Map<string, { in: number; out: number }>();
    for (const b of bills) {
      if (b.status !== "saved" || !b.date.startsWith(TODAY)) continue;
      for (const it of b.items) {
        const cur = m.get(it.commodity) ?? { in: 0, out: 0 };
        if (b.kind === "purchase") cur.in += it.qty;
        else cur.out += it.qty;
        m.set(it.commodity, cur);
      }
    }
    return m;
  }, [bills]);
  const [rates, setRates] = useState<Record<string, string>>(() => Object.fromEntries(stock.map((s) => [s.id, String(s.rate)])));
  const total = stock.reduce((a, s) => a + s.stockQty, 0);
  const value = stock.reduce((a, s) => a + s.stockQty * s.avgCost, 0);
  const tin = [...moves.values()].reduce((a, m) => a + m.in, 0);
  const tout = [...moves.values()].reduce((a, m) => a + m.out, 0);
  const maxQty = Math.max(...stock.map((s) => s.stockQty), 1);
  const drafts = bills.filter((b) => b.status === "draft").reduce((a, b) => a + billQty(b), 0);

  const saveRates = (e: React.FormEvent) => {
    e.preventDefault();
    let changed = 0;
    for (const s of stock) {
      const r = Number(rates[s.id]);
      if (r && r !== s.rate) {
        updateStock(s.id, { rate: r, rateChange: r - s.rate });
        changed++;
      }
    }
    if (changed) logActivity({ source: "manual", kind: "update", who: "Sajal", title: `Updated ${changed} mandi rate${changed > 1 ? "s" : ""}`, detail: "Today’s rates", status: "done", href: "/stock" });
    toast.success(changed ? `${changed} rate${changed > 1 ? "s" : ""} updated` : "No changes");
  };

  return (
    <>
      <PageHeader eyebrow="Godown · Karnal Mandi" title="Stock" />
      <section data-section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <StatTile tone="ink" label="In godown" value={`${num(total)} qtl`} sub={`${stock.length} commodities`} />
        <StatTile label="Stock value (at cost)" value={inr(value)} sub={`₹${(value / 1e5).toFixed(1)} lakh`} />
        <StatTile label={<span className="text-success">Arrived today</span>} value={`${num(tin)} qtl`} sub="From purchase entries" />
        <StatTile label={<span className="text-brand-text">Dispatched today</span>} value={`${num(tout)} qtl`} sub={drafts ? `+ ${num(drafts)} qtl on drafts` : "Saved sale bills"} />
      </section>
      <section data-section className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[2_1_620px] flex-col gap-3.5 rounded-[26px] bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Commodities</h2>
          {/* Phones: one card per commodity */}
          <ul className="flex flex-col gap-2.5 md:hidden">
            {stock.map((s) => {
              const m = moves.get(s.commodity);
              const daysLeft = s.avgDailySale ? s.stockQty / s.avgDailySale : 99;
              const note = daysLeft < 7 ? "Low stock" : s.daysInGodown > 8 ? `Sell soon · ${s.daysInGodown} days in godown` : "";
              return (
                <li key={s.id} className="flex flex-col gap-2.5 rounded-2xl border border-border p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{s.commodity} ({s.hindi})</div>
                      <div className="truncate text-xs text-muted-foreground">{s.variety}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-bold tabular-nums">{inr(s.stockQty * s.avgCost)}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">avg ₹{num(s.avgCost)}/qtl</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-2 flex-1 overflow-hidden rounded-full bg-border"><span className={note ? "bg-primary" : "bg-ink"} style={{ width: `${(s.stockQty / maxQty) * 100}%` }} /></span>
                    <b className="text-sm tabular-nums">{num(s.stockQty)} qtl</b>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex gap-3 tabular-nums">
                      <span className="text-success">In {m?.in ? `+${num(m.in)}` : "—"}</span>
                      <span className="text-brand-text">Out {m?.out ? `−${num(m.out)}` : "—"}</span>
                    </span>
                    {note && <span className="font-medium text-brand-text">{note}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="hidden md:block">
          <Table className="min-w-[800px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Commodity</TableHead><TableHead className="text-right">In today</TableHead><TableHead className="text-right">Out today</TableHead><TableHead className="w-56">In stock</TableHead><TableHead className="text-right">Avg cost</TableHead><TableHead className="text-right">Value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stock.map((s) => {
                const m = moves.get(s.commodity);
                const daysLeft = s.avgDailySale ? s.stockQty / s.avgDailySale : 99;
                const note = daysLeft < 7 ? "Low stock" : s.daysInGodown > 8 ? `Sell soon · ${s.daysInGodown} days in godown` : "";
                return (
                  <TableRow key={s.id}>
                    <TableCell><div className="font-semibold">{s.commodity} ({s.hindi})</div><div className="text-xs text-muted-foreground">{s.variety}</div></TableCell>
                    <TableCell className="text-right text-success tabular-nums">{m?.in ? `+${num(m.in)}` : "—"}</TableCell>
                    <TableCell className="text-right text-brand-text tabular-nums">{m?.out ? `−${num(m.out)}` : "—"}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-2 flex-1 overflow-hidden rounded-full bg-border"><span className={note ? "bg-primary" : "bg-ink"} style={{ width: `${(s.stockQty / maxQty) * 100}%` }} /></span>
                        <b className="w-20 text-right tabular-nums">{num(s.stockQty)} qtl</b>
                      </div>
                      {note && <div className="text-xs text-brand-text">{note}</div>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">₹{num(s.avgCost)}</TableCell>
                    <TableCell className="text-right font-bold tabular-nums">{inr(s.stockQty * s.avgCost)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </div>
        </div>
        <form onSubmit={saveRates} aria-label="Today’s mandi rates" className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 rounded-[26px] bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Today’s mandi rates</h2>
          <p className="text-[13px] text-muted-foreground">Munim uses these when you don’t say a rate. Say “Gehun ka rate 2,460 karo” to change one.</p>
          {stock.map((s) => (
            <label key={s.id} className="flex items-center justify-between gap-3 border-b border-border py-1.5 text-sm">
              <span>
                {s.commodity}{" "}
                <span className={cn("text-xs", s.rateChange > 0 ? "text-success" : s.rateChange < 0 ? "text-destructive" : "text-muted-foreground")}>{s.rateChange > 0 ? `▲ ₹${s.rateChange}` : s.rateChange < 0 ? `▼ ₹${-s.rateChange}` : "—"}</span>
              </span>
              <Input aria-label={`${s.commodity} rate per quintal`} inputMode="decimal" className="h-10 w-28 text-right" value={rates[s.id] ?? ""} onChange={(e) => setRates((r) => ({ ...r, [s.id]: e.target.value }))} />
            </label>
          ))}
          <Button type="submit" variant="ink" className="mt-1">Save rates</Button>
        </form>
      </section>
    </>
  );
}
