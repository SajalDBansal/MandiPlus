"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useShallow } from "zustand/react/shallow";
import { Download, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { useAppStore } from "@/stores/app-store";
import { useDayStats } from "@/hooks/use-today";
import { useDocumentActions } from "@/hooks/use-documents";
import { billTotal, itemsSummary } from "@/lib/calc";
import { fmtDate, fmtTime, inr } from "@/lib/format";
import { TODAY } from "@/lib/clock";
import { PageHeader } from "@/components/common/page-header";
import { StatTile } from "@/components/common/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export function BillsRegister() {
  const router = useRouter();
  const params = useSearchParams();
  const docs = useDocumentActions();
  const { bills, parties } = useAppStore(useShallow((s) => ({ bills: s.bills, parties: s.parties })));
  const d = useDayStats();
  const [type, setType] = useState<"all" | "sale" | "purchase">((params.get("type") as "sale" | "purchase") ?? "all");
  const [q, setQ] = useState("");
  const [mode, setMode] = useState("all");
  const [source, setSource] = useState("all");
  const [status, setStatus] = useState("active");
  const [openNo, setOpenNo] = useState("");

  const name = (id: string) => parties.find((p) => p.id === id)?.name ?? "";
  const rows = useMemo(
    () =>
      bills
        .filter((b) => (type === "all" || b.kind === type) && (mode === "all" || b.mode === mode) && (source === "all" || b.source === source))
        .filter((b) => (status === "active" ? b.status !== "cancelled" : status === "all" ? true : b.status === status))
        .filter((b) => !q || `${b.no} ${name(b.partyId)}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => b.date.localeCompare(a.date)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bills, type, mode, source, status, q, parties]
  );
  const drafts = bills.filter((b) => b.status === "draft");
  const voice = bills.filter((b) => b.date.startsWith(TODAY) && b.source === "voice").length;
  const today = bills.filter((b) => b.date.startsWith(TODAY) && b.status !== "cancelled").length;

  const openBill = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = openNo.trim().toUpperCase().replace(/\s+/g, "");
    const no = /^(MB|PB)-?\d+$/.test(raw) ? raw.replace(/^(MB|PB)-?/, "$1-") : raw;
    const found = bills.find((b) => b.no === no || b.no.replace("-", "") === raw);
    if (found) router.push(`/bills/${found.no}`);
    else toast.error(`No bill ${openNo}`);
  };

  return (
    <>
      <PageHeader
        eyebrow="Sales & purchase"
        title="Bills register"
        actions={
          <>
            <form onSubmit={openBill} className="flex items-center gap-2 rounded-full bg-card p-1 pl-4">
              <label htmlFor="open-no" className="text-xs font-medium whitespace-nowrap text-muted-foreground">Edit bill no.</label>
              <Input id="open-no" value={openNo} onChange={(e) => setOpenNo(e.target.value)} placeholder="MB-1037" className="h-9 w-28 rounded-full" />
              <Button size="sm" variant="ink" type="submit">Open</Button>
            </form>
            <Button asChild><Link href="/bills/new"><Plus />New bill</Link></Button>
          </>
        }
      />
      <section data-section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <StatTile label="Sales bills today" value={inr(d.salesTotal)} sub={`${d.salesCount} bills`} />
        <StatTile label="Purchase entries today" value={inr(d.purchaseTotal)} sub={`${d.purchaseCount} entries`} />
        <StatTile label="Made by voice" value={`${voice} of ${today}`} sub={`${today - voice} manual`} />
        <StatTile tone="soft" label="Waiting for confirm" value={`${drafts.length} draft${drafts.length === 1 ? "" : "s"}`} sub={drafts.map((b) => b.no).join(", ") || "None"} />
      </section>
      <section data-section className="flex flex-col gap-4 rounded-[26px] bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Bill type" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-0.5 rounded-full bg-muted p-[3px]">
            {(["all", "sale", "purchase"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={type === t} onClick={() => setType(t)} className={cn("h-9 cursor-pointer rounded-full px-4 text-[13px] capitalize", type === t ? "bg-card font-semibold shadow-sm" : "text-foreground/70")}>
                {t === "all" ? "All" : t === "sale" ? "Sales" : "Purchase"}
              </button>
            ))}
          </div>
          <div className="flex w-full flex-wrap gap-2 lg:w-auto">
            <label className="flex h-10 w-full items-center gap-2 rounded-full border border-input px-3 text-muted-foreground sm:w-auto">
              <Search className="size-4 shrink-0" />
              <span className="sr-only">Search bills</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bill no. or party" className="w-full min-w-0 bg-transparent sm:w-36 text-[13px] text-foreground outline-none" />
            </label>
            <FilterSelect value={mode} onChange={setMode} label="Account" options={[["all", "All accounts"], ["cash", "Cash"], ["upi", "UPI"], ["udhaar", "Udhaar"]]} />
            <FilterSelect value={source} onChange={setSource} label="Source" options={[["all", "Voice + manual"], ["voice", "Voice only"], ["manual", "Manual only"]]} />
            <FilterSelect value={status} onChange={setStatus} label="Status" options={[["active", "Saved + drafts"], ["saved", "Saved"], ["draft", "Drafts"], ["cancelled", "Cancelled"], ["all", "Everything"]]} />
          </div>
        </div>
        <ul className="-mx-1 flex flex-col divide-y divide-border md:hidden">
          {rows.map((b) => (
            <li key={b.id} className="flex flex-col gap-2 px-1 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Link href={`/bills/${b.no}`} className="font-semibold hover:underline">{b.no}</Link>
                    <span className={cn("text-[11px] font-medium", b.kind === "sale" ? "text-brand-text" : "text-muted-foreground")}>{b.kind === "sale" ? "Sale" : "Purchase"}</span>
                  </div>
                  <div className="truncate text-sm font-medium">{name(b.partyId)}</div>
                  <div className="truncate text-xs text-muted-foreground">{itemsSummary(b)}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold tabular-nums">{inr(billTotal(b))}</div>
                  <div className="text-xs text-muted-foreground">{b.mode === "udhaar" ? "Udhaar" : b.mode.toUpperCase()} · {b.date.startsWith(TODAY) ? fmtTime(b.date) : fmtDate(b.date)}</div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  <Badge variant={b.status === "saved" ? (b.editedAt ? "outline" : "success") : b.status === "draft" ? "brand" : "danger"}>
                    {b.status === "saved" ? (b.editedAt ? "Edited" : "Saved") : b.status === "draft" ? "Draft" : "Cancelled"}
                  </Badge>
                  <Badge>{b.source === "voice" ? "Voice" : "Manual"}</Badge>
                </div>
                <div className="flex shrink-0 gap-3 text-[13px] text-brand-text">
                  <Link href={`/bills/${b.no}`} className="hover:underline">Edit</Link>
                  <Link href={`/documents/bill/${b.no}`} className="hover:underline">PDF</Link>
                  <button type="button" onClick={() => docs.shareBill(b.no)} className="cursor-pointer hover:underline">WhatsApp</button>
                </div>
              </div>
            </li>
          ))}
          {!rows.length && <li className="py-10 text-center text-sm text-muted-foreground">No bills match these filters.</li>}
        </ul>
        <div className="hidden md:block">
        <Table className="min-w-[1000px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Bill</TableHead>
              <TableHead>When</TableHead>
              <TableHead>Party</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Account</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Due</TableHead>
              <TableHead>Made by</TableHead>
              <TableHead>Status</TableHead>
              <TableHead><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((b) => (
              <TableRow key={b.id}>
                <TableCell>
                  <Link href={`/bills/${b.no}`} className="font-semibold hover:underline">{b.no}</Link>
                  <div className={cn("text-[11px] font-medium", b.kind === "sale" ? "text-brand-text" : "text-muted-foreground")}>{b.kind === "sale" ? "Sale" : "Purchase"}</div>
                </TableCell>
                <TableCell className="text-foreground/80">{b.date.startsWith(TODAY) ? `Today ${fmtTime(b.date)}` : `${fmtDate(b.date)} ${fmtTime(b.date)}`}</TableCell>
                <TableCell className="font-medium">{name(b.partyId)}</TableCell>
                <TableCell className="text-foreground/80">{itemsSummary(b)}</TableCell>
                <TableCell>{b.mode === "udhaar" ? "Udhaar" : b.mode.toUpperCase()}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{inr(billTotal(b))}</TableCell>
                <TableCell className="text-foreground/80">{b.dueDate ? fmtDate(b.dueDate) : "—"}</TableCell>
                <TableCell><Badge>{b.source === "voice" ? "Voice" : "Manual"}</Badge></TableCell>
                <TableCell>
                  <Badge variant={b.status === "saved" ? (b.editedAt ? "outline" : "success") : b.status === "draft" ? "brand" : "danger"}>
                    {b.status === "saved" ? (b.editedAt ? "Edited" : "Saved") : b.status === "draft" ? "Draft" : "Cancelled"}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Link href={`/bills/${b.no}`} className="text-[13px] text-brand-text hover:underline">Edit</Link>
                  <Link href={`/documents/bill/${b.no}`} className="ml-3 text-[13px] text-brand-text hover:underline">PDF</Link>
                  <button type="button" onClick={() => docs.shareBill(b.no)} className="ml-3 cursor-pointer text-[13px] text-brand-text hover:underline">WhatsApp</button>
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow><TableCell colSpan={10} className="py-10 text-center text-muted-foreground">No bills match these filters.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
          <span>Showing {rows.length} of {bills.length} bills</span>
          <Button variant="ink" size="sm" onClick={() => docs.downloadReport()}><Download />Today’s sales report PDF</Button>
        </div>
      </section>
    </>
  );
}

function FilterSelect({ value, onChange, label, options }: { value: string; onChange: (v: string) => void; label: string; options: [string, string][] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-10 w-auto flex-auto rounded-full text-[13px] sm:min-w-36 sm:flex-none"><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
