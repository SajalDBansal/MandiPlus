"use client";
import Link from "next/link";
import { useAppStore } from "@/stores/app-store";
import { tripStats } from "@/lib/calc";
import { fmtTime12, inr } from "@/lib/format";
import { RouteLine } from "@/components/common/route-line";
import { TripStatusBadge } from "@/components/common/status-pill";

export function TransportCard() {
  const trips = useAppStore((s) => s.trips);
  const t = tripStats(trips);
  return (
    <section data-section id="transport" aria-label="Transportation" className="flex min-w-0 flex-col gap-3 rounded-[26px] bg-card p-5 sm:p-6">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold">Transportation</h2>
        <span className="text-[13px] text-muted-foreground">{t.total} trips · {inr(t.freight)}</span>
      </div>
      {trips.slice(0, 3).map((trip) => (
        <div key={trip.id} className="flex flex-col gap-2 rounded-2xl bg-muted p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold tracking-wide">{trip.vehicleNo}</span>
            <TripStatusBadge status={trip.status} />
          </div>
          <RouteLine from={trip.from.split(",")[0]} to={trip.to.split(",")[0]} progress={trip.progress} delivered={trip.status === "delivered"} compact />
          <div className="text-xs text-muted-foreground">
            {trip.load} {trip.qty} qtl · {trip.status === "delivered" ? "Reached" : "ETA"} {fmtTime12(trip.eta)} · {inr(trip.freight)}
          </div>
        </div>
      ))}
      <Link href="/transport" className="text-[13px] font-medium text-brand-text hover:underline">All trips →</Link>
    </section>
  );
}
