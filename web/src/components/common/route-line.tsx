import { cn } from "@/lib/utils";

/** Delivery line: origin ● ——◉—— ■ destination */
export function RouteLine({ from, to, progress, delivered, className, compact }: { from: string; to: string; progress: number; delivered?: boolean; className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-center gap-2 text-[13px]">
        {compact && <span className="shrink-0">{from}</span>}
        {!compact && <span aria-hidden className="size-3 shrink-0 rounded-full border-[3px] border-ink" />}
        <span role="img" aria-label={`${progress}% of the route covered`} className="relative flex h-1 flex-1 items-center rounded-full bg-border">
          <span className={cn("h-1 rounded-full", delivered ? "bg-success" : "bg-[#f26a2e]")} style={{ width: `${progress}%` }} />
          {!delivered && progress > 0 && <span aria-hidden className="absolute size-3.5 -translate-x-1/2 rounded-full border-[3px] border-card bg-primary" style={{ left: `${progress}%` }} />}
        </span>
        {!compact && <span aria-hidden className="size-3 shrink-0 rounded-[3px] bg-ink" />}
        {compact && <span className="shrink-0">{to}</span>}
      </div>
    </div>
  );
}
