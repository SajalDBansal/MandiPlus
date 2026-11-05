"use client";
import Link from "next/link";
import { useOutstanding } from "@/hooks/use-today";
import { inr, fmtDate, initials } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { dueStatus, type PartySummary } from "@/lib/calc";
import { cn } from "@/lib/utils";

function PartyRow({ s, side }: { s: PartySummary; side: "dr" | "cr" }) {
  const st = dueStatus(s, TODAY);
  const sub =
    side === "dr"
      ? s.overdue > 0
        ? `${inr(s.overdue)} overdue${s.nextDue ? ` · next due ${fmtDate(s.nextDue.due)}` : ""}`
        : s.nextDue
          ? `Due ${fmtDate(s.nextDue.due)}`
          : "No dues"
      : s.overdue > 0
        ? `Overdue ${s.overdueDays} d`
        : s.nextDue
          ? `Due ${fmtDate(s.nextDue.due)}`
          : s.party.openingNote ?? "";
  return (
    <Link href={`/parties/${s.party.id}`} className="flex items-center gap-3 border-b border-border py-2.5 last:border-0 hover:opacity-80">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{initials(s.party.name)}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{s.party.name}</div>
        <div className={cn("truncate text-xs", st.key === "over" ? "text-destructive" : "text-muted-foreground")}>{sub}</div>
      </div>
      <span className="text-sm font-semibold tabular-nums">{inr(Math.abs(s.balance))}</span>
    </Link>
  );
}

export function PartiesRow() {
  const out = useOutstanding();
  const total = out.aging.b0 + out.aging.b16 + out.aging.b31 + out.aging.b60 || 1;
  const aging = [
    { label: "0–15 d", v: out.aging.b0, color: "#ffffff" },
    { label: "16–30 d", v: out.aging.b16, color: "#f7a47c" },
    { label: "31–60 d", v: out.aging.b31, color: "#f26a2e" },
    { label: "60+ d", v: out.aging.b60, color: "#e04b3c" },
  ];
  return (
    <section data-section id="parties" className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
      <div className="flex min-w-0 flex-col gap-2 rounded-[26px] bg-card p-5 sm:p-6">
        <div className="flex items-baseline justify-between"><h2 className="text-lg font-semibold">Debtors</h2><span className="text-[13px] text-muted-foreground">To receive</span></div>
        <div>{out.debtors.slice(0, 5).map((s) => <PartyRow key={s.party.id} s={s} side="dr" />)}</div>
        <Link href="/debtors" className="text-[13px] font-medium text-brand-text hover:underline">View all {out.debtors.length} debtors →</Link>
      </div>
      <div className="flex min-w-0 flex-col gap-2 rounded-[26px] bg-card p-5 sm:p-6">
        <div className="flex items-baseline justify-between"><h2 className="text-lg font-semibold">Creditors</h2><span className="text-[13px] text-muted-foreground">To pay</span></div>
        <div>{out.creditors.slice(0, 5).map((s) => <PartyRow key={s.party.id} s={s} side="cr" />)}</div>
        <Link href="/creditors" className="text-[13px] font-medium text-brand-text hover:underline">View all {out.creditors.length} creditors →</Link>
      </div>
      <div className="flex min-w-0 flex-col gap-3.5 rounded-[26px] border border-hero-line bg-hero p-5 text-white sm:p-6 md:col-span-2 xl:col-span-1">
        <h2 className="text-lg font-semibold">Outstanding</h2>
        <div className="grid grid-cols-2 gap-3">
          <div><div className="text-xs text-[#a8a8a8]">Receivable</div><div className="text-xl font-bold tabular-nums">{inr(out.receivable)}</div></div>
          <div><div className="text-xs text-[#a8a8a8]">Payable</div><div className="text-xl font-bold tabular-nums">{inr(out.payable)}</div></div>
        </div>
        <div className="rounded-2xl bg-[#242424] p-3.5">
          <div className="text-xs text-[#a8a8a8]">Net position</div>
          <div className="text-2xl font-bold text-[#f7a47c] tabular-nums">{out.net >= 0 ? "+ " : "− "}{inr(Math.abs(out.net))}</div>
        </div>
        <div className="text-xs text-[#a8a8a8]">Receivable ageing</div>
        {aging.map((g) => (
          <div key={g.label} className="flex items-center gap-2.5 text-xs">
            <span className="w-16 shrink-0 text-[#d4d4d4]">{g.label}</span>
            <span className="flex h-2 flex-1 overflow-hidden rounded-full bg-[#2e2e2e]"><span className="rounded-full transition-[width] duration-500" style={{ width: `${(g.v / total) * 100}%`, background: g.color }} /></span>
            <span className="w-20 shrink-0 text-right font-semibold tabular-nums">{inr(g.v)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
