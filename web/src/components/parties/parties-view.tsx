"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { usePartySummaries } from "@/hooks/use-today";
import { useDocumentActions } from "@/hooks/use-documents";
import { fmtDate, inr, isoDay } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { presetRange, type DayRange } from "@/lib/range";
import { useAppStore } from "@/stores/app-store";
import { StatementPeriodBar, statementSpan } from "@/components/common/statement-period-bar";
import { PageHeader } from "@/components/common/page-header";
import { StatTile } from "@/components/common/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

const TYPES = [["all", "All"], ["buyer", "Buyers"], ["kisan", "Kisans"], ["supplier", "Suppliers"], ["transporter", "Transporters"], ["labour", "Labour"]] as const;
const LABEL = { buyer: "Buyer", kisan: "Kisan", supplier: "Supplier", transporter: "Transporter", labour: "Labour" } as const;

export function PartiesView() {
  const all = usePartySummaries();
  const docs = useDocumentActions();
  const [t, setT] = useState<(typeof TYPES)[number][0]>("all");
  const [q, setQ] = useState("");
  // Period of the statement sent by the WhatsApp links (All time = full khata).
  const minDay = useAppStore((s) => s.bills.map((b) => isoDay(b.date)).sort()[0] ?? TODAY);
  const [period, setPeriod] = useState<DayRange>(() => presetRange("all", TODAY, minDay));
  const span = statementSpan(period);
  const count = (k: string) => all.filter((s) => s.party.type === k).length;
  const rows = useMemo(
    () => all.filter((s) => (t === "all" || s.party.type === t) && (!q || `${s.party.name} ${s.party.alias} ${s.party.phone} ${s.party.city} ${s.party.code}`.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => a.party.name.localeCompare(b.party.name)),
    [all, t, q]
  );
  return (
    <>
      <PageHeader eyebrow="Buyers, kisans, suppliers, transporters, labour" title="All parties" actions={<Button asChild><Link href="/parties/new"><Plus />Add party</Link></Button>} />
      <section data-section className="grid grid-cols-2 gap-3.5 md:grid-cols-5">
        <StatTile tone="ink" label="Parties" value={all.length} />
        <StatTile label="Buyers" value={count("buyer")} />
        <StatTile label="Kisans" value={count("kisan")} />
        <StatTile label="Suppliers" value={count("supplier")} />
        <StatTile label="Transport & labour" value={count("transporter") + count("labour")} />
      </section>
      <section data-section className="flex flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6">
        <StatementPeriodBar value={period} onChange={setPeriod} min={minDay} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Party type" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 rounded-full bg-muted p-[3px]">
            {TYPES.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={t === k} onClick={() => setT(k)} className={cn("h-9 cursor-pointer rounded-full px-4 text-[13px]", t === k ? "bg-card font-semibold shadow-sm" : "text-foreground/70")}>{l}</button>
            ))}
          </div>
          <label className="flex h-10 w-full items-center gap-2 rounded-full border border-input px-3 text-muted-foreground sm:w-auto">
            <Search className="size-4 shrink-0" />
            <span className="sr-only">Search parties</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, nickname, phone, city" className="w-full min-w-0 bg-transparent sm:w-52 text-[13px] text-foreground outline-none" />
          </label>
        </div>
        <ul className="-mx-1 flex flex-col divide-y divide-border md:hidden">
          {rows.map((s) => (
            <li key={s.party.id} className="flex items-center justify-between gap-3 px-1 py-3.5">
              <div className="min-w-0">
                <Link href={`/parties/${s.party.id}`} className="block truncate font-semibold hover:underline">{s.party.name}</Link>
                <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <Badge className="shrink-0">{LABEL[s.party.type]}</Badge>
                  <span className="truncate">{s.party.city}{s.lastActivity ? ` · ${fmtDate(s.lastActivity)}` : ""}</span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div>
                  <span className="font-bold tabular-nums">{inr(Math.abs(s.balance))}</span>{" "}
                  <span className={cn("text-xs", s.side === "dr" ? "text-success" : s.side === "cr" ? "text-brand-text" : "text-muted-foreground")}>{s.side === "dr" ? "Dr" : s.side === "cr" ? "Cr" : ""}</span>
                </div>
                {s.party.phone && <button type="button" onClick={() => docs.shareStatement(s.party.id, false, span)} className="cursor-pointer text-xs text-brand-text hover:underline">WhatsApp</button>}
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden md:block">
        <Table className="min-w-[900px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Party</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>City</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead>Last activity</TableHead>
              <TableHead><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((s) => (
              <TableRow key={s.party.id}>
                <TableCell>
                  <Link href={`/parties/${s.party.id}`} className="font-semibold hover:underline">{s.party.name}</Link>
                  <div className="text-xs text-muted-foreground">Voice name: “{s.party.alias}” · {s.party.code}</div>
                </TableCell>
                <TableCell><Badge>{LABEL[s.party.type]}</Badge></TableCell>
                <TableCell className="text-foreground/80">{s.party.phone ? `+91 ${s.party.phone}` : "—"}</TableCell>
                <TableCell className="text-foreground/80">{s.party.city}</TableCell>
                <TableCell className="text-right">
                  <span className="font-bold tabular-nums">{inr(Math.abs(s.balance))}</span>{" "}
                  <span className={cn("text-xs", s.side === "dr" ? "text-success" : s.side === "cr" ? "text-brand-text" : "text-muted-foreground")}>{s.side === "dr" ? "Dr" : s.side === "cr" ? "Cr" : ""}</span>
                </TableCell>
                <TableCell className="text-foreground/80">{s.lastActivity ? `${fmtDate(s.lastActivity)}${s.lastRef ? ` · ${s.lastRef}` : ""}` : "—"}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Link href={`/parties/${s.party.id}`} className="text-xs text-brand-text hover:underline">Khata</Link>
                  {s.party.phone && <button type="button" onClick={() => docs.shareStatement(s.party.id, false, span)} className="ml-3 cursor-pointer text-xs text-brand-text hover:underline">WhatsApp</button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-[13px] text-muted-foreground">
          <span>Showing {rows.length} of {all.length} parties</span>
          <span>Dr = they owe you · Cr = you owe them</span>
        </div>
      </section>
    </>
  );
}
