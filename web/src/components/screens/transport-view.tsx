"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import { AnimatePresence, motion } from "motion/react";
import type { Trip, TripStatus } from "@/lib/types";
import { useAppStore } from "@/stores/app-store";
import { tripStats } from "@/lib/calc";
import { fmtTime12, inr } from "@/lib/format";
import { TODAY, nowOnBusinessDay } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { StatTile } from "@/components/common/stat-tile";
import { RouteLine } from "@/components/common/route-line";
import { TripStatusBadge } from "@/components/common/status-pill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const FILTERS: [TripStatus | "all", string][] = [["all", "All"], ["transit", "In transit"], ["loading", "Loading"], ["scheduled", "Scheduled"], ["delivered", "Delivered"]];
const PAID = { unpaid: ["To pay", "text-destructive"], "paid-upi": ["Paid UPI", "text-success"], "paid-cash": ["Paid cash", "text-success"], buyer: ["Buyer pays", "text-muted-foreground"] } as const;

export function TransportView() {
  const { trips, bills, parties, addTrip, updateTrip, logActivity } = useAppStore(useShallow((s) => ({ trips: s.trips, bills: s.bills, parties: s.parties, addTrip: s.addTrip, updateTrip: s.updateTrip, logActivity: s.logActivity })));
  const [f, setF] = useState<TripStatus | "all">("all");
  const st = tripStats(trips);
  const list = useMemo(() => trips.filter((t) => f === "all" || t.status === f), [trips, f]);
  const count = (k: TripStatus | "all") => (k === "all" ? trips.length : trips.filter((t) => t.status === k).length);

  const [form, setForm] = useState({ vehicleNo: "", from: "Karnal Mandi", to: "", billNo: "", load: "Wheat", qty: "", driver: "", driverPhone: "", freight: "", paid: "unpaid" as Trip["freightPaid"] });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((x) => ({ ...x, [k]: e.target.value }));
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.vehicleNo || !form.to) return toast.error("Vehicle number and destination are needed");
    const t = addTrip({ vehicleNo: form.vehicleNo.toUpperCase(), status: "scheduled", from: form.from, to: form.to, departure: nowOnBusinessDay(), eta: nowOnBusinessDay(), progress: 0, load: form.load, qty: Number(form.qty) || 0, billNo: form.billNo || undefined, driver: form.driver || "Not assigned", driverPhone: form.driverPhone, freight: Number(form.freight) || 0, freightPaid: form.paid });
    logActivity({ source: "manual", kind: "transport", who: "Sajal", title: `Trip created · ${t.vehicleNo}`, detail: `${t.from} → ${t.to}`, status: "done", href: "/transport" });
    toast.success(`Trip ${t.vehicleNo} created`);
    setForm((x) => ({ ...x, vehicleNo: "", to: "", qty: "", driver: "", driverPhone: "", freight: "" }));
  };
  const move = (t: Trip, status: TripStatus) => {
    updateTrip(t.id, { status, progress: status === "delivered" ? 100 : status === "transit" ? Math.max(t.progress, 10) : status === "loading" ? 5 : 0 });
    logActivity({ source: "manual", kind: "transport", who: "Sajal", title: `${t.vehicleNo} marked ${status}`, detail: `${t.from} → ${t.to}`, status: "done", href: "/transport" });
    toast.success(`${t.vehicleNo} → ${status}`);
  };

  return (
    <>
      <PageHeader eyebrow={`Trips · ${TODAY}`} title="Transportation" />
      <section data-section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <StatTile tone="ink" label="Trips today" value={st.total} sub={`${st.qty} qtl moved`} />
        <StatTile label={<span className="text-brand-text">On the road</span>} value={st.onRoad} sub="Live from drivers" />
        <StatTile label="Freight today" value={inr(st.freight)} sub={`${st.total} trips`} />
        <StatTile label={<span className="text-destructive">Freight to pay</span>} value={inr(st.freightToPay)} sub={`${st.toPayCount} trips`} />
      </section>
      <section data-section className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[2_1_600px] flex-col gap-3.5">
          <div role="tablist" aria-label="Trip status" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 self-start rounded-full bg-card p-1">
            {FILTERS.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={f === k} onClick={() => setF(k)} className={cn("h-9 cursor-pointer rounded-full px-4 text-[13px]", f === k ? "bg-ink font-semibold text-ink-foreground" : "text-foreground/70")}>{l} {count(k)}</button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <AnimatePresence initial={false}>
              {list.map((t) => {
                const bill = bills.find((b) => b.no === t.billNo);
                const paid = PAID[t.freightPaid];
                return (
                  <motion.article layout key={t.id} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex flex-col gap-3.5 rounded-[22px] bg-card p-[18px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-bold tracking-wide">{t.vehicleNo}</span>
                      <div className="flex items-center gap-1.5">
                        <TripStatusBadge status={t.status} />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" aria-label={`Update ${t.vehicleNo}`}>Update</Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {(["scheduled", "loading", "transit", "delivered"] as TripStatus[]).map((s) => <DropdownMenuItem key={s} onSelect={() => move(t, s)} disabled={s === t.status}>Mark {s}</DropdownMenuItem>)}
                            <DropdownMenuItem onSelect={() => { updateTrip(t.id, { freightPaid: "paid-upi" }); toast.success("Freight marked paid (UPI)"); }} disabled={t.freightPaid !== "unpaid"}>Freight paid by UPI</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                    <div>
                      <RouteLine from={t.from} to={t.to} progress={t.progress} delivered={t.status === "delivered"} />
                      <div className="mt-2 flex justify-between text-[13px]">
                        <span><b>{t.from}</b><span className="block text-xs text-muted-foreground">{t.status === "scheduled" ? "Leaves" : "Left"} {fmtTime12(t.departure)}</span></span>
                        <span className="text-right"><b>{t.to}</b><span className="block text-xs text-muted-foreground">{t.status === "delivered" ? "Reached" : "ETA"} {fmtTime12(t.eta)}</span></span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-2xl bg-muted p-3 text-xs">
                      <div><div className="text-muted-foreground">Load</div><div className="text-[13px] font-semibold">{t.load} {t.qty} qtl</div></div>
                      <div><div className="text-muted-foreground">Linked bill</div><div className="text-[13px] font-semibold">{bill ? <Link href={`/bills/${bill.no}`} className="hover:underline">{bill.no} · {parties.find((p) => p.id === bill.partyId)?.alias}</Link> : t.billNo ?? "—"}</div></div>
                      <div><div className="text-muted-foreground">Driver</div><div className="text-[13px] font-semibold">{t.driver}{t.note ? ` · ${t.note}` : ""}</div></div>
                      <div><div className="text-muted-foreground">Freight</div><div className="text-[13px] font-semibold">{inr(t.freight)} <span className={cn("font-medium", paid[1])}>· {paid[0]}</span></div></div>
                    </div>
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </div>
        </div>
        <form onSubmit={create} aria-label="New trip" className="flex min-w-0 flex-[1_1_300px] flex-col gap-3.5 rounded-[26px] bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">New trip</h2>
          <p className="text-[13px] text-muted-foreground">Or say: “HR 38 gaadi Panipat bhejo, Ramesh ka maal”</p>
          <div className="flex flex-col gap-1.5"><Label htmlFor="veh">Vehicle no.</Label><Input id="veh" placeholder="HR 38 T 1190" value={form.vehicleNo} onChange={set("vehicleNo")} /></div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1.5"><Label htmlFor="from">From</Label><Input id="from" value={form.from} onChange={set("from")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="to">To</Label><Input id="to" placeholder="City / party" value={form.to} onChange={set("to")} /></div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bill">Link to bill</Label>
            <select id="bill" value={form.billNo} onChange={set("billNo")} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm">
              <option value="">None</option>
              {bills.filter((b) => b.status !== "cancelled").slice(-12).reverse().map((b) => <option key={b.id} value={b.no}>{b.no} · {parties.find((p) => p.id === b.partyId)?.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1.5"><Label htmlFor="load">Load</Label><Input id="load" value={form.load} onChange={set("load")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="qty">Qty (qtl)</Label><Input id="qty" inputMode="decimal" value={form.qty} onChange={set("qty")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="drv">Driver</Label><Input id="drv" value={form.driver} onChange={set("driver")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="dph">Driver phone</Label><Input id="dph" type="tel" value={form.driverPhone} onChange={set("driverPhone")} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="frt">Freight ₹</Label><Input id="frt" inputMode="decimal" value={form.freight} onChange={set("freight")} /></div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pby">Freight paid by</Label>
              <select id="pby" value={form.paid} onChange={set("paid")} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm">
                <option value="unpaid">Us · to pay</option>
                <option value="paid-cash">Us · cash</option>
                <option value="paid-upi">Us · UPI</option>
                <option value="buyer">Buyer</option>
              </select>
            </div>
          </div>
          <Button type="submit">Create trip</Button>
        </form>
      </section>
    </>
  );
}
