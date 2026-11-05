"use client";
import { Clock } from "lucide-react";
import { useNow } from "@/hooks/use-now";
import { cn } from "@/lib/utils";

const dateFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/** Today's real date and a live clock (India time). */
export function LiveDate({ variant = "chip", className }: { variant?: "chip" | "inline"; className?: string }) {
  const now = useNow();
  if (now === null) return <span className={cn(variant === "chip" && "inline-flex h-11 w-52 rounded-full bg-card", className)} aria-hidden />;
  const d = new Date(now);
  const date = dateFmt.format(d).replace(",", "");
  const time = timeFmt.format(d);

  if (variant === "inline")
    return (
      <time dateTime={d.toISOString()} className={className}>
        {date} · <span className="tabular-nums">{time}</span>
      </time>
    );

  return (
    <time dateTime={d.toISOString()} className={cn("inline-flex h-11 items-center gap-2.5 rounded-full bg-card px-4 text-sm text-foreground/80", className)}>
      <span>{date}</span>
      <span className="h-4 w-px bg-border" aria-hidden />
      <span className="inline-flex items-center gap-1.5 font-semibold text-foreground tabular-nums">
        <Clock className="size-3.5 text-brand-text" aria-hidden />
        {time}
      </span>
    </time>
  );
}
