import { cn } from "@/lib/utils";

export function StatTile({ label, value, sub, tone = "card", className }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; tone?: "card" | "ink" | "brand" | "soft"; className?: string }) {
  const tones = {
    card: "bg-card",
    ink: "bg-ink text-ink-foreground",
    brand: "bg-primary text-primary-foreground",
    soft: "bg-accent text-accent-foreground",
  } as const;
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-[22px] p-4", tones[tone], className)}>
      <span className={cn("text-xs font-medium", tone === "card" ? "text-muted-foreground" : "opacity-85")}>{label}</span>
      <span className="text-2xl font-bold tracking-tight tabular-nums">{value}</span>
      {sub && <span className={cn("text-xs", tone === "card" ? "text-muted-foreground" : "opacity-85")}>{sub}</span>}
    </div>
  );
}
