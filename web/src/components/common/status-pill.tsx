import { Badge } from "@/components/ui/badge";
import type { TripStatus } from "@/lib/types";

export function TripStatusBadge({ status }: { status: TripStatus }) {
  const map = {
    transit: { v: "brand", t: "In transit" },
    loading: { v: "default", t: "Loading" },
    scheduled: { v: "outline", t: "Scheduled" },
    delivered: { v: "success", t: "Delivered" },
  } as const;
  const m = map[status];
  return <Badge variant={m.v}>{m.t}</Badge>;
}

export function ModeDot({ mode }: { mode: "cash" | "upi" | "udhaar" }) {
  const cls = mode === "cash" ? "bg-ink" : mode === "upi" ? "bg-primary" : "bg-udhaar";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
      <span className={`size-2 rounded-full ${cls}`} />
      {mode === "cash" ? "Cash" : mode === "upi" ? "UPI" : "Udhaar"}
    </span>
  );
}
