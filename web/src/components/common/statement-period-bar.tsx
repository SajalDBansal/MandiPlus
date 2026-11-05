"use client";
import { MessageCircle } from "lucide-react";
import { DateRangePicker } from "./date-range-picker";
import { rangeDates, type DayRange } from "@/lib/range";
import { cn } from "@/lib/utils";

/**
 * "WhatsApp statements cover …  [range]" — sets the period of the statement PDF
 * attached by the WhatsApp / reminder buttons on a list page.
 * "All time" means the full khata.
 */
export function StatementPeriodBar({
  label = "WhatsApp statements cover",
  value,
  onChange,
  min,
  className,
}: {
  label?: string;
  value: DayRange;
  onChange: (r: DayRange) => void;
  min?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl bg-muted px-3.5 py-2.5", className)}>
      <span className="flex items-center gap-2 text-[13px] text-foreground/80">
        <MessageCircle className="size-4 shrink-0 text-brand-text" aria-hidden />
        <span>
          {label} <b className="text-foreground">{value.preset === "all" ? "the full khata" : rangeDates(value)}</b>
        </span>
      </span>
      <DateRangePicker value={value} onChange={onChange} min={min} />
    </div>
  );
}

/** The span to pass to statement exports: none for "All time". */
export const statementSpan = (r: DayRange) => (r.preset === "all" ? undefined : r);
