"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Search } from "lucide-react";
import { useAppStore } from "@/stores/app-store";
import { fmtTime, fmtWeekday, isoDay } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { inSpan, presetRange, rangeDates, type DayRange } from "@/lib/range";
import { DateRangePicker } from "@/components/common/date-range-picker";
import { PageHeader } from "@/components/common/page-header";
import { StatTile } from "@/components/common/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<string, string> = { bill: "Bill", purchase: "Purchase", update: "Update", query: "Query", payment: "Payment", expense: "Expense", transport: "Transport", share: "Share", party: "Party", report: "Report", system: "System" };

export function ActivityView() {
  const { activity: allActivity, bills } = useAppStore(useShallow((s) => ({ activity: s.activity, bills: s.bills })));
  const [range, setRange] = useState<DayRange>(() => presetRange("7d", TODAY));
  const minDay = useMemo(() => allActivity.map((a) => isoDay(a.at)).sort()[0] ?? TODAY, [allActivity]);
  /** Everything below (filters, counts, side stats) works on the chosen date range. */
  const activity = useMemo(() => allActivity.filter((a) => inSpan(a.at, range)), [allActivity, range]);
  const [src, setSrc] = useState<"all" | "voice" | "manual">("all");
  const [kind, setKind] = useState("all");
  const [q, setQ] = useState("");
  const list = useMemo(
    () => activity.filter((a) => (src === "all" || a.source === src) && (kind === "all" || a.kind === kind) && (!q || `${a.title} ${a.detail} ${a.who} ${a.quote ?? ""}`.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => b.seq - a.seq),
    [activity, src, kind, q]
  );
  const groups = useMemo(() => {
    const m = new Map<string, typeof list>();
    for (const a of list) {
      const d = isoDay(a.at);
      m.set(d, [...(m.get(d) ?? []), a]);
    }
    return [...m.entries()];
  }, [list]);
  const voice = activity.filter((a) => a.source === "voice").length;
  const people = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of activity) m.set(a.who.split(" via")[0].split(" ·")[0], (m.get(a.who.split(" via")[0].split(" ·")[0]) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [activity]);
  const drafts = bills.filter((b) => b.status === "draft");

  return (
    <>
      <PageHeader
        eyebrow={`Everything that happened, in order · ${rangeDates(range)}`}
        title="Activity log"
        actions={<DateRangePicker value={range} onChange={setRange} min={minDay} />}
      />
      <section data-section className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[2_1_620px] flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Source" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 rounded-full bg-muted p-[3px]">
              {([["all", `All ${activity.length}`], ["voice", `Voice ${voice}`], ["manual", `Manual ${activity.length - voice}`]] as const).map(([k, l]) => (
                <button key={k} role="tab" aria-selected={src === k} onClick={() => setSrc(k)} className={cn("h-9 cursor-pointer rounded-full px-4 text-[13px]", src === k ? "bg-card font-semibold shadow-sm" : "text-foreground/70")}>{l}</button>
              ))}
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full border border-input px-3 text-muted-foreground sm:flex-none">
                <Search className="size-4 shrink-0" /><span className="sr-only">Search the log</span>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bill, party, words spoken" className="w-full min-w-0 bg-transparent sm:w-44 text-[13px] text-foreground outline-none" />
              </label>
              <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 cursor-pointer rounded-full border border-input bg-card px-3 text-[13px]">
                <option value="all">All types</option>
                {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
          </div>
          {groups.map(([day, items]) => (
            <div key={day} className="flex flex-col gap-3">
              <div className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">{fmtWeekday(day)}</div>
              <ol className="flex flex-col">
                {items.map((e) => (
                  <li key={e.id} className="flex gap-3.5">
                    <div className="flex w-14 shrink-0 flex-col items-center">
                      <span className="text-xs font-semibold">{fmtTime(e.at)}</span>
                      <span className="text-[11px] text-muted-foreground">#{e.seq}</span>
                      <span className="mt-1.5 min-h-4 w-0.5 flex-1 bg-border" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 pb-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={e.source === "voice" ? "solid" : "ink"} className="text-[11px]">{e.source === "voice" ? "VOICE" : e.source === "auto" ? "AUTO" : "MANUAL"}</Badge>
                        <Badge className="text-[11px]">{KIND_LABEL[e.kind]}</Badge>
                        <span className="text-xs text-muted-foreground">{e.who}</span>
                        <span className={cn("ml-auto text-xs font-semibold", e.status === "done" ? "text-success" : e.status === "waiting" ? "text-brand-text" : "text-destructive")}>{e.status === "done" ? "Done" : e.status === "waiting" ? "Waiting for confirm" : "Undone"}</span>
                      </div>
                      <div className="text-sm font-semibold">{e.href ? <Link href={e.href} className="hover:underline">{e.title}</Link> : e.title}</div>
                      <div className="text-[13px] text-foreground/80">{e.detail}</div>
                      {e.quote && <div className="rounded-xl bg-muted px-3 py-2 text-[13px] text-foreground/80">“{e.quote}”</div>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {!list.length && <p className="py-8 text-center text-sm text-muted-foreground">{activity.length ? "Nothing matches these filters." : "No activity in this period."}</p>}
        </div>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <StatTile label="Actions" value={activity.length} />
            <StatTile label="By voice" value={voice} />
            <StatTile label="Manual" value={activity.filter((a) => a.source === "manual").length} />
            <StatTile label="Undone" value={activity.filter((a) => a.status === "undone").length} />
          </div>
          <div className="flex flex-col gap-2.5 rounded-[26px] bg-card p-5">
            <h2 className="text-base font-semibold">By person</h2>
            {people.map(([n, c]) => (
              <div key={n} className="flex items-center gap-2.5 text-[13px]">
                <span className="flex size-8 items-center justify-center rounded-full bg-muted text-[11px] font-bold">{n.slice(0, 2).toUpperCase()}</span>
                <span className="flex-1">{n}</span><b>{c}</b>
              </div>
            ))}
          </div>
          {drafts.length > 0 && (
            <div className="flex flex-col gap-2.5 rounded-[26px] bg-accent p-5 text-accent-foreground">
              <h2 className="text-base font-semibold">Needs attention</h2>
              {drafts.map((d) => <div key={d.id} className="text-[13px]">{d.no} is waiting for confirmation.</div>)}
              <Button size="sm" className="self-start" asChild><Link href={`/bills/${drafts[0].no}`}>Review draft</Link></Button>
            </div>
          )}
        </aside>
      </section>
    </>
  );
}
