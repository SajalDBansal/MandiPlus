"use client";
import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PRESETS, customRange, presetRange, rangeDates, rangeLabel, shiftRange, type DayRange, type PresetId } from "@/lib/range";
import { TODAY } from "@/lib/clock";
import { cn } from "@/lib/utils";

interface Props {
  value: DayRange;
  onChange: (r: DayRange) => void;
  /** Earliest day with data (used by "All time" and as the input minimum). */
  min?: string;
  /** Which presets to offer; defaults to all of them. */
  presets?: Exclude<PresetId, "custom">[];
  today?: string;
  className?: string;
}

/**
 * Date range control: ‹ [range ▾] ›. The arrows step the range back/forward by
 * its own length (a day at a time for "Today"); the middle opens presets and a
 * custom From/To picker.
 */
export function DateRangePicker({ value, onChange, min, presets, today = TODAY, className }: Props) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const list = presets ? PRESETS.filter((p) => presets.includes(p.id)) : PRESETS;
  const isAll = value.preset === "all";
  const canBack = !isAll && (!min || value.from > min);
  const canFwd = !isAll && value.to < today;
  const label = rangeLabel(value, today);
  const dates = rangeDates(value);

  const onOpenChange = (o: boolean) => {
    if (o) {
      setFrom(value.from);
      setTo(value.to);
    }
    setOpen(o);
  };
  const pick = (id: Exclude<PresetId, "custom">) => {
    onChange(presetRange(id, today, min));
    setOpen(false);
  };
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!from || !to) return;
    onChange(customRange(from, to));
    setOpen(false);
  };

  return (
    <div className={cn("flex h-11 max-w-full items-center gap-0.5 rounded-full bg-card p-1 ring-1 ring-border/70", className)}>
      <button
        type="button"
        aria-label="Previous period"
        disabled={!canBack}
        onClick={() => onChange(shiftRange(value, -1, today))}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
      >
        <ChevronLeft className="size-4" />
      </button>

      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Date range: ${label === dates ? label : `${label}, ${dates}`}. Change`}
            className="flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-full px-3 text-[13px] transition-colors hover:bg-muted data-[state=open]:bg-muted"
          >
            <CalendarDays className="size-4 shrink-0 text-brand-text" aria-hidden />
            <span className="truncate font-semibold">{label}</span>
            {value.preset !== "custom" && <span className="hidden truncate text-muted-foreground sm:inline">· {dates}</span>}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-[min(19rem,calc(100vw-2rem))] flex-col gap-3 p-3">
          <div className="grid grid-cols-2 gap-1" role="listbox" aria-label="Quick ranges">
            {list.map((p) => {
              const on = value.preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => pick(p.id)}
                  className={cn("h-9 cursor-pointer rounded-xl px-3 text-left text-[13px] transition-colors", on ? "bg-ink font-semibold text-ink-foreground" : "hover:bg-muted")}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <form onSubmit={apply} className="flex flex-col gap-2.5 border-t border-border pt-3">
            <span className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">Custom range</span>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="range-from" className="text-xs">From</Label>
                <input id="range-from" type="date" value={from} min={min} max={to || today} onChange={(e) => setFrom(e.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-input bg-card px-2.5 text-[13px] outline-none focus:border-ring" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="range-to" className="text-xs">To</Label>
                <input id="range-to" type="date" value={to} min={from || min} max={today} onChange={(e) => setTo(e.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-input bg-card px-2.5 text-[13px] outline-none focus:border-ring" />
              </div>
            </div>
            <Button type="submit" size="sm" variant="ink" disabled={!from || !to}>Show {from && to ? rangeDates(customRange(from, to)) : "range"}</Button>
          </form>
        </PopoverContent>
      </Popover>

      <button
        type="button"
        aria-label="Next period"
        disabled={!canFwd}
        onClick={() => onChange(shiftRange(value, 1, today))}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}
