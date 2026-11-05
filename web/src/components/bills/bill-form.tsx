"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { FileText, Mic, Plus, Trash2 } from "lucide-react";
import type { AccountMode, Bill, BillCharge } from "@/lib/types";
import { useAppStore } from "@/stores/app-store";
import { useAgentStore } from "@/stores/agent-store";
import { useDocumentActions } from "@/hooks/use-documents";
import { TODAY, nowOnBusinessDay, uid } from "@/lib/clock";
import { billQty, billSubtotal, billTotal, chargeLabel, chargeLines, draftImpact, nextBillNo, summarizeParty } from "@/lib/calc";
import { addDays, daysBetween, fmtDate, fmtTime, inr, num } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { normalizePhone } from "@/stores/agent-store";

const itemSchema = z.object({
  id: z.string(),
  commodity: z.string().min(1, "Pick a commodity"),
  variety: z.string(),
  bags: z.coerce.number().min(0),
  qty: z.coerce.number().positive("Qty?"),
  rate: z.coerce.number().positive("Rate?"),
});
const chargeSchema = z.object({ id: z.string(), label: z.string(), kind: z.enum(["percent", "perQtl", "flat"]), value: z.coerce.number().min(0), sign: z.union([z.literal(1), z.literal(-1)]) });
const schema = z
  .object({
    kind: z.enum(["sale", "purchase"]),
    partyId: z.string().min(1, "Choose a party"),
    date: z.string(),
    vehicleNo: z.string().optional(),
    items: z.array(itemSchema).min(1),
    charges: z.array(chargeSchema),
    mode: z.enum(["cash", "upi", "udhaar"]),
    paidNow: z.coerce.number().min(0).optional(),
    paidNowMode: z.enum(["cash", "upi"]).optional(),
    dueDate: z.string().optional(),
    upiRef: z.string().optional(),
    notes: z.string().optional(),
  })
  .refine((v) => v.mode !== "udhaar" || !!v.dueDate, { path: ["dueDate"], message: "Set a due date" });

type FormValues = z.infer<typeof schema>;

/** Items: 2-column card on phones, a single table-like row from md up. */
const ITEM_GRID = "grid grid-cols-2 items-end gap-x-3 gap-y-2.5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_4.5rem_5.5rem_6.5rem_6.5rem_2.25rem] md:items-center md:gap-x-2 md:gap-y-0";

function ItemCell({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span aria-hidden className="text-xs text-muted-foreground md:hidden">{label}</span>
      {children}
    </div>
  );
}

export function BillForm({ bill, initialKind = "sale" }: { bill?: Bill; initialKind?: "sale" | "purchase" }) {
  const router = useRouter();
  const docs = useDocumentActions();
  const { parties, bills, payments, stock, settings, addBill, updateBill, cancelBill, logActivity, updateParty } = useAppStore(
    useShallow((s) => ({ parties: s.parties, bills: s.bills, payments: s.payments, stock: s.stock, settings: s.settings, addBill: s.addBill, updateBill: s.updateBill, cancelBill: s.cancelBill, logActivity: s.logActivity, updateParty: s.updateParty }))
  );
  const [partyPhone, setPartyPhone] = useState("");
  const isEdit = !!bill;

  const defaultCharges = (kind: "sale" | "purchase"): BillCharge[] =>
    kind === "sale"
      ? [
          { id: uid("c"), label: "Aadhat", kind: "percent", value: settings.aadhatPct, sign: 1 },
          { id: uid("c"), label: "Mandi fee", kind: "percent", value: settings.mandiFeePct, sign: 1 },
          { id: uid("c"), label: "Palledari", kind: "perQtl", value: settings.palledariPerQtl, sign: 1 },
        ]
      : [{ id: uid("c"), label: "Hamali", kind: "perQtl", value: settings.hamaliPerQtl, sign: -1 }];

  const form = useForm<FormValues>({
    resolver: zodResolver(schema) as Resolver<FormValues>,
    defaultValues: bill
      ? { ...bill, date: bill.date.slice(0, 10), vehicleNo: bill.vehicleNo ?? "", notes: bill.notes ?? "", upiRef: bill.upiRef ?? "", paidNow: bill.paidNow ?? 0, paidNowMode: bill.paidNowMode ?? "cash" }
      : {
          kind: initialKind,
          partyId: "",
          date: TODAY,
          vehicleNo: "",
          items: [{ id: uid("it"), commodity: "", variety: "", bags: 0, qty: 0, rate: 0 }],
          charges: defaultCharges(initialKind),
          mode: "udhaar",
          paidNow: 0,
          paidNowMode: "cash",
          dueDate: addDays(TODAY, settings.defaultCreditDays),
          upiRef: "",
          notes: "",
        },
  });
  const { register, control, handleSubmit, setValue, formState } = form;
  const items = useFieldArray({ control, name: "items" });
  const charges = useFieldArray({ control, name: "charges" });
  const values = useWatch({ control }) as FormValues;

  const kind = values.kind;
  const billNo = bill?.no ?? nextBillNo(bills, kind);
  const partyOptions = useMemo(() => parties.filter((p) => (kind === "sale" ? p.type === "buyer" : p.type !== "buyer")), [parties, kind]);
  const party = parties.find((p) => p.id === values.partyId);

  const preview: Bill = {
    id: bill?.id ?? "preview",
    no: billNo,
    kind,
    partyId: values.partyId,
    date: values.date,
    items: (values.items ?? []).map((i) => ({ ...i, qty: Number(i.qty) || 0, rate: Number(i.rate) || 0, bags: Number(i.bags) || 0 })),
    charges: (values.charges ?? []).map((c) => ({ ...c, value: Number(c.value) || 0 })),
    mode: values.mode,
    paidNow: Number(values.paidNow) || 0,
    paidNowMode: values.paidNowMode,
    dueDate: values.dueDate,
    status: "draft",
    source: "manual",
    createdBy: "u-sajal",
  };
  const total = billTotal(preview);
  const otherBills = bills.filter((b) => b.no !== bill?.no);
  const summary = party ? summarizeParty(party, otherBills, payments, TODAY) : null;
  const impact = summary ? draftImpact(preview, summary) : null;

  const setKind = (k: "sale" | "purchase") => {
    if (isEdit) return;
    setValue("kind", k);
    setValue("partyId", "");
    charges.replace(defaultCharges(k));
  };
  const setMode = (m: AccountMode) => {
    setValue("mode", m);
    if (m === "udhaar" && !values.dueDate) setValue("dueDate", addDays(TODAY, party?.creditDays ?? settings.defaultCreditDays));
  };

  const save = (status: "draft" | "saved", then?: "share" | "pdf") =>
    handleSubmit((v) => {
      const target = parties.find((p) => p.id === v.partyId);
      if (v.mode === "udhaar" && target && !normalizePhone(target.phone)) {
        document.getElementById("party-phone")?.focus();
        return toast.error(`Add ${target.name}'s mobile number — it's needed for udhaar`);
      }
      const date = v.date === TODAY ? nowOnBusinessDay() : `${v.date}T10:00:00+05:30`;
      const payload: Bill = {
        ...(bill ?? { id: uid("b"), no: billNo, source: "manual" as const, createdBy: "u-sajal" }),
        kind: v.kind,
        partyId: v.partyId,
        date: bill && bill.date.slice(0, 10) === v.date ? bill.date : date,
        vehicleNo: v.vehicleNo || undefined,
        items: v.items,
        charges: v.charges as BillCharge[],
        mode: v.mode,
        paidNow: v.mode === "udhaar" ? v.paidNow || undefined : undefined,
        paidNowMode: v.mode === "udhaar" && v.paidNow ? v.paidNowMode : undefined,
        dueDate: v.mode === "udhaar" ? v.dueDate : undefined,
        upiRef: v.mode === "upi" ? v.upiRef || undefined : undefined,
        notes: v.notes || undefined,
        status: bill && bill.status === "saved" ? "saved" : status,
      };
      if (bill) {
        const changes: { field: string; from: string; to: string }[] = [];
        bill.items.forEach((it, i) => {
          const n = v.items[i];
          if (!n) changes.push({ field: `${it.commodity} line`, from: `${it.qty} qtl`, to: "removed" });
          else {
            if (n.rate !== it.rate) changes.push({ field: `${n.commodity} rate / qtl`, from: String(it.rate), to: String(n.rate) });
            if (n.qty !== it.qty) changes.push({ field: `${n.commodity} quantity`, from: `${it.qty}`, to: `${n.qty}` });
            if (n.commodity !== it.commodity) changes.push({ field: "Commodity", from: it.commodity, to: n.commodity });
          }
        });
        if (v.items.length > bill.items.length) changes.push({ field: "Items", from: String(bill.items.length), to: String(v.items.length) });
        if (v.mode !== bill.mode) changes.push({ field: "Account", from: bill.mode, to: v.mode });
        if (v.partyId !== bill.partyId) changes.push({ field: "Party", from: parties.find((p) => p.id === bill.partyId)?.name ?? "", to: parties.find((p) => p.id === v.partyId)?.name ?? "" });
        if ((v.dueDate ?? "") !== (bill.dueDate ?? "") && v.mode === "udhaar") changes.push({ field: "Due date", from: bill.dueDate ?? "—", to: v.dueDate ?? "—" });
        const oldTotal = billTotal(bill);
        const newTotal = billTotal(payload);
        if (oldTotal !== newTotal) changes.push({ field: "Bill total", from: inr(oldTotal), to: inr(newTotal) });
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { id: _id, no: _no, ...patch } = payload;
        updateBill(bill.no, status === "saved" ? { ...patch, status: "saved" } : patch, changes);
        logActivity({ source: "manual", kind: "update", who: "Sajal", title: `${status === "saved" && bill.status === "draft" ? "Saved" : "Updated"} ${bill.no} · ${parties.find((p) => p.id === v.partyId)?.name}`, detail: changes.length ? changes.map((c) => `${c.field} ${c.from} → ${c.to}`).join(", ") : "No changes", status: "done", href: `/bills/${bill.no}` });
        toast.success(changes.length ? `${bill.no} updated — ${changes.length} change${changes.length > 1 ? "s" : ""}` : `${bill.no} saved`);
      } else {
        addBill(payload);
        logActivity({ source: "manual", kind: v.kind === "sale" ? "bill" : "purchase", who: "Sajal", title: `${status === "draft" ? "Draft " : ""}${v.kind === "sale" ? "Sale bill" : "Purchase"} ${billNo} · ${parties.find((p) => p.id === v.partyId)?.name}`, detail: `${inr(billTotal(payload))} · ${v.mode === "udhaar" ? "Udhaar" : v.mode.toUpperCase()}`, status: status === "draft" ? "waiting" : "done", href: `/bills/${billNo}` });
        toast.success(`${billNo} ${status === "draft" ? "saved as draft" : "saved"}`);
      }
      const no = bill?.no ?? billNo;
      if (then === "share") void docs.shareBill(no);
      if (then === "pdf") router.push(`/documents/bill/${no}`);
      else if (!bill) router.push(`/bills/${no}`);
    }, () => toast.error("Please fix the highlighted fields"))();

  const err = formState.errors;

  return (
    <form onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Bill type" className="flex max-w-full overflow-x-auto no-scrollbar [&>*]:shrink-0 [&>*]:whitespace-nowrap gap-1 rounded-full bg-card p-1">
          {(["sale", "purchase"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              disabled={isEdit && kind !== k}
              onClick={() => setKind(k)}
              className={cn("h-10 cursor-pointer rounded-full px-5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40", kind === k ? "bg-ink text-ink-foreground" : "text-foreground/70")}
            >
              {k === "sale" ? "Sale bill" : "Purchase entry"}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            useAgentStore.getState().openAndListen();
          }}
          className="flex min-w-0 flex-1 basis-80 cursor-pointer items-center gap-3 rounded-full border border-hero-line bg-hero py-1.5 pr-1.5 pl-5 text-left text-white"
        >
          <span className="min-w-0 flex-1 truncate text-[13px] text-[#d4d4d4]">
            Fill by voice: <span className="text-white">“{kind === "sale" ? "Ramesh ko 40 quintal gehun, 2,450 ke rate se" : "Sukhdev se 50 quintal dhaan, 3,850 pe, udhaar"}”</span>
          </span>
          <span className="flex size-10 items-center justify-center rounded-full bg-primary"><Mic className="size-[18px]" /></span>
        </button>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[2_1_560px] flex-col gap-4">
          <fieldset className="flex flex-col gap-4 rounded-3xl bg-card p-5 sm:p-6">
            <legend className="sr-only">Party and bill details</legend>
            <h2 className="text-base font-semibold">1 · Party &amp; bill details</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="party">{kind === "sale" ? "Buyer (party)" : "Seller (kisan / supplier)"}</Label>
                <Select value={values.partyId} onValueChange={(v) => { setValue("partyId", v, { shouldValidate: true }); const p = parties.find((x) => x.id === v); if (p && values.mode === "udhaar") setValue("dueDate", addDays(TODAY, p.creditDays || settings.defaultCreditDays)); }}>
                  <SelectTrigger id="party" aria-invalid={!!err.partyId}><SelectValue placeholder="Choose party" /></SelectTrigger>
                  <SelectContent>
                    {partyOptions.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name} · {p.city}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {err.partyId && <span className="text-xs text-destructive">{err.partyId.message}</span>}
                <Link href="/parties/new" className="text-xs text-brand-text hover:underline">+ New party</Link>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="billno">Bill no.</Label>
                <Input id="billno" value={billNo} readOnly className="bg-muted" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="date">Date</Label>
                <Input id="date" type="date" {...register("date")} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Phone</Label>
                <Input value={party?.phone ? `+91 ${party.phone}` : ""} readOnly placeholder="From party profile" className="bg-muted" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>City / village</Label>
                <Input value={party?.city ?? ""} readOnly placeholder="From party profile" className="bg-muted" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="vehicle">Vehicle no. (optional)</Label>
                <Input id="vehicle" placeholder="HR 38 T 1190" {...register("vehicleNo")} />
              </div>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-3 rounded-3xl bg-card p-5 sm:p-6">
            <legend className="sr-only">Items</legend>
            <h2 className="text-base font-semibold">2 · Items</h2>
            {/* Desktop: one row per item with a header. Phones: each item is a small card with its own labels. */}
            <div aria-hidden className={cn(ITEM_GRID, "hidden pb-1 text-xs font-medium text-muted-foreground md:grid")}>
              <span>Commodity</span>
              <span>Variety</span>
              <span>Bags</span>
              <span>Qty (qtl)</span>
              <span>Rate ₹/qtl</span>
              <span className="text-right">Amount</span>
              <span />
            </div>
            <ul className="flex flex-col gap-3 md:gap-2">
                  {items.fields.map((f, i) => {
                    const it = values.items?.[i];
                    const e = err.items?.[i];
                    return (
                      <li key={f.id} className={cn(ITEM_GRID, "rounded-2xl border border-border p-3 text-sm md:rounded-none md:border-0 md:p-0")}>
                        <ItemCell label="Commodity" className="col-span-2 md:col-span-1">
                          <Select
                            value={it?.commodity}
                            onValueChange={(v) => {
                              const s = stock.find((x) => x.commodity === v);
                              setValue(`items.${i}.commodity`, v, { shouldValidate: true });
                              if (s) {
                                setValue(`items.${i}.variety`, s.variety.split(",")[0]);
                                if (!Number(it?.rate)) setValue(`items.${i}.rate`, s.rate);
                              }
                            }}
                          >
                            <SelectTrigger aria-label="Commodity" aria-invalid={!!e?.commodity} className="h-10 w-full"><SelectValue placeholder="Select" /></SelectTrigger>
                            <SelectContent>
                              {stock.map((s) => (
                                <SelectItem key={s.id} value={s.commodity}>{s.commodity} ({s.hindi})</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </ItemCell>
                        <ItemCell label="Variety" className="col-span-2 md:col-span-1"><Input aria-label="Variety" className="h-10" {...register(`items.${i}.variety`)} /></ItemCell>
                        <ItemCell label="Bags"><Input aria-label="Bags" inputMode="numeric" className="h-10" {...register(`items.${i}.bags`)} /></ItemCell>
                        <ItemCell label="Qty (qtl)"><Input aria-label="Quantity in quintal" inputMode="decimal" aria-invalid={!!e?.qty} className="h-10" {...register(`items.${i}.qty`, { onChange: (ev) => setValue(`items.${i}.bags`, Math.round(Number(ev.target.value) * 2) || 0) })} /></ItemCell>
                        <ItemCell label="Rate ₹/qtl" className="col-span-2 md:col-span-1"><Input aria-label="Rate per quintal" inputMode="decimal" aria-invalid={!!e?.rate} className="h-10" {...register(`items.${i}.rate`)} /></ItemCell>
                        <div className="col-span-2 flex items-center justify-between gap-2 border-t border-dashed border-border pt-2.5 md:contents">
                          <span className="text-xs text-muted-foreground md:hidden">Amount</span>
                          <span className="font-semibold tabular-nums md:text-right">{inr((Number(it?.qty) || 0) * (Number(it?.rate) || 0))}</span>
                          <Button type="button" variant="ghost" size="icon-sm" className="md:justify-self-end" aria-label="Remove item" disabled={items.fields.length === 1} onClick={() => items.remove(i)}><Trash2 /></Button>
                        </div>
                      </li>
                    );
                  })}
            </ul>
            <Button type="button" variant="outline" size="sm" className="self-start border-dashed" onClick={() => items.append({ id: uid("it"), commodity: "", variety: "", bags: 0, qty: 0, rate: 0 })}>
              <Plus />Add item
            </Button>
          </fieldset>

          <fieldset className="flex flex-col gap-3 rounded-3xl bg-card p-5 sm:p-6">
            <legend className="sr-only">Charges</legend>
            <h2 className="text-base font-semibold">3 · {kind === "sale" ? "Charges added to buyer" : "Deductions from seller"}</h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {charges.fields.map((c, i) => (
                <div key={c.id} className="flex flex-col gap-1.5">
                  <Label htmlFor={`ch-${i}`}>{chargeLabel({ ...c, value: Number(values.charges?.[i]?.value) || 0 }).replace(/ [\d.]+%$| ₹[\d.]+\/qtl$/, "")} {c.kind === "percent" ? "%" : c.kind === "perQtl" ? "₹/qtl" : "₹"}</Label>
                  <Input id={`ch-${i}`} inputMode="decimal" {...register(`charges.${i}.value`)} />
                </div>
              ))}
              <div className="flex flex-col gap-1.5">
                <Label>Extra charge</Label>
                <Button type="button" variant="outline" className="border-dashed" onClick={() => charges.append({ id: uid("c"), label: kind === "sale" ? "Freight" : "Weighing", kind: "flat", value: kind === "sale" ? 0 : settings.weighingFlat, sign: kind === "sale" ? 1 : -1 })}>
                  <Plus />{kind === "sale" ? "Freight" : "Weighing"}
                </Button>
              </div>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-4 rounded-3xl bg-card p-5 sm:p-6">
            <legend className="sr-only">Payment account</legend>
            <h2 className="text-base font-semibold">4 · Payment account</h2>
            <div role="radiogroup" aria-label="Payment account" className="grid grid-cols-3 gap-2.5">
              {([
                ["cash", "Cash", "Paid at counter"],
                ["upi", "UPI", "Paid to your UPI"],
                ["udhaar", "Udhaar", "On credit · due date"],
              ] as const).map(([m, l, s]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={values.mode === m}
                  onClick={() => setMode(m)}
                  className={cn("flex cursor-pointer flex-col gap-1 rounded-2xl border-2 p-3.5 text-left transition-colors", values.mode === m ? "border-primary bg-accent" : "border-border bg-card hover:bg-muted")}
                >
                  <span className="text-[15px] font-semibold">{l}</span>
                  <span className="text-xs text-muted-foreground">{s}</span>
                </button>
              ))}
            </div>
            {values.mode === "udhaar" && party && !normalizePhone(party.phone) && (
              <div className="flex flex-col gap-2.5 rounded-2xl border-2 border-primary bg-accent/60 p-4" role="group" aria-labelledby="party-phone-label">
                <div>
                  <div id="party-phone-label" className="text-sm font-semibold">{party.name} ka mobile number</div>
                  <p className="text-[13px] text-foreground/80">Needed for udhaar — reminders and statements go to this number.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className="flex h-11 items-center rounded-xl border border-input bg-card px-3 text-sm text-muted-foreground">+91</span>
                  <Input
                    id="party-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="98765 43210"
                    value={partyPhone}
                    onChange={(e) => setPartyPhone(e.target.value.replace(/[^\d\s]/g, "").slice(0, 12))}
                    className="h-11 min-w-0 flex-1 bg-card"
                  />
                  <Button
                    type="button"
                    disabled={partyPhone.replace(/\D/g, "").length < 10}
                    onClick={() => {
                      const phone = normalizePhone(partyPhone);
                      if (!phone) return toast.error("Enter a valid 10-digit mobile number (starts with 6–9)");
                      updateParty(party.id, { phone, whatsapp: phone });
                      setPartyPhone("");
                      toast.success(`Saved ${party.name}'s number`);
                    }}
                  >
                    Save number
                  </Button>
                </div>
              </div>
            )}
            {values.mode === "udhaar" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label>Credit period</Label>
                  <Select value={String(daysBetween(values.date || TODAY, values.dueDate || TODAY))} onValueChange={(v) => setValue("dueDate", addDays(values.date || TODAY, Number(v)), { shouldValidate: true })}>
                    <SelectTrigger><SelectValue placeholder="Custom" /></SelectTrigger>
                    <SelectContent>
                      {[7, 8, 15, 30, 45].map((d) => <SelectItem key={d} value={String(d)}>{d} days</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="due">Payment due on</Label>
                  <Input id="due" type="date" aria-invalid={!!err.dueDate} {...register("dueDate")} />
                  {err.dueDate && <span className="text-xs text-destructive">{err.dueDate.message}</span>}
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="paid">Part paid now (optional)</Label>
                  <div className="flex gap-2">
                    <Input id="paid" inputMode="decimal" placeholder="₹0" {...register("paidNow")} />
                    <Select value={values.paidNowMode} onValueChange={(v) => setValue("paidNowMode", v as "cash" | "upi")}>
                      <SelectTrigger className="w-24" aria-label="Paid in"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="cash">Cash</SelectItem><SelectItem value="upi">UPI</SelectItem></SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}
            {values.mode === "upi" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="upiref">UPI transaction ID</Label>
                  <Input id="upiref" placeholder="e.g. 432198765012" {...register("upiRef")} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Received in</Label>
                  <Input value={settings && useAppStore.getState().firm.upiId} readOnly className="bg-muted" />
                </div>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea id="notes" rows={2} placeholder="Anything to print on the bill" {...register("notes")} />
            </div>
            <div className="flex flex-col-reverse gap-2.5 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:justify-end [&>button]:w-full sm:[&>button]:w-auto">
              {isEdit && bill.status !== "cancelled" && (
                <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" onClick={() => { cancelBill(bill.no); logActivity({ source: "manual", kind: "bill", who: "Sajal", title: `Cancelled ${bill.no}`, detail: "Cancelled from the form", status: "undone" }); toast.success(`${bill.no} cancelled`); router.push("/bills"); }}>
                  Cancel bill
                </Button>
              )}
              {(!isEdit || bill.status === "draft") && <Button type="button" variant="outline" onClick={() => save("draft")}>Save draft</Button>}
              <Button type="button" variant="outline" onClick={() => save("saved", "pdf")}><FileText />Save &amp; preview PDF</Button>
              <Button type="button" variant="outline" onClick={() => save("saved", "share")}>Save &amp; send on WhatsApp</Button>
              <Button type="button" onClick={() => save("saved")}>{isEdit ? "Save changes" : "Save bill"}</Button>
            </div>
          </fieldset>
        </div>

        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 lg:sticky lg:top-6">
          <section aria-label="Party balance" className="flex flex-col gap-3.5 rounded-3xl bg-card p-5">
            {!party || !summary || !impact ? (
              <p className="text-sm text-muted-foreground">Choose a party to see their balance, credit limit and due dates while you bill.</p>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-muted-foreground">Party balance · {summary.side === "cr" ? "you owe" : "receivable"}</div>
                    <Link href={`/parties/${party.id}`} className="text-[17px] font-semibold hover:underline">{party.name}</Link>
                  </div>
                  {summary.overdue > 0 ? <Badge variant="danger">{inr(summary.overdue)} overdue</Badge> : summary.nextDue ? <Badge variant="brand">Due {fmtDate(summary.nextDue.due)}</Badge> : <Badge variant="success">Clear</Badge>}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-muted p-3"><div className="text-xs text-muted-foreground">Previous balance</div><div className="text-[17px] font-semibold tabular-nums">{inr(Math.abs(summary.balance))}</div></div>
                  <div className="rounded-2xl bg-muted p-3"><div className="text-xs text-muted-foreground">After this bill</div><div className="text-[17px] font-bold text-brand-text tabular-nums">{inr(Math.abs(impact.newBalance))}</div></div>
                </div>
                {party.creditLimit ? (
                  <div>
                    <div className="flex h-2 overflow-hidden rounded-full bg-border">
                      <span className="bg-ink" style={{ width: `${Math.min(100, (Math.max(0, summary.balance) / party.creditLimit) * 100)}%` }} />
                      <span className="bg-primary" style={{ width: `${Math.max(0, impact.limitUsedAfter - Math.min(100, (Math.max(0, summary.balance) / party.creditLimit) * 100))}%` }} />
                    </div>
                    <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                      <span>{impact.limitUsedAfter}% of {inr(party.creditLimit)} limit</span>
                      <span className={cn(impact.overLimit && "font-semibold text-destructive")}>{impact.overLimit ? "Over limit" : `${inr(impact.limitLeft ?? 0)} left`}</span>
                    </div>
                  </div>
                ) : null}
                <div className="flex flex-col gap-2">
                  <div className="text-xs text-muted-foreground">Payment due</div>
                  {summary.open.slice(0, 3).map((o) => {
                    const late = daysBetween(o.due, TODAY);
                    return (
                      <div key={o.ref + o.date} className="flex justify-between gap-2 rounded-xl bg-muted px-3 py-2.5 text-[13px]">
                        <span>{o.ref} · {inr(o.amount)}<span className="block text-xs text-muted-foreground">{late > 0 ? "Was due" : "Due"} {fmtDate(o.due)}</span></span>
                        <span className={cn("text-right font-semibold", late > 0 ? "text-destructive" : "")}>{late > 0 ? `${late} d overdue` : late === 0 ? "Today" : `In ${-late} d`}</span>
                      </div>
                    );
                  })}
                  {values.mode === "udhaar" && values.dueDate && (
                    <div className="flex justify-between gap-2 rounded-xl bg-accent px-3 py-2.5 text-[13px] text-accent-foreground">
                      <span>{billNo} (this bill) · {inr(total - (Number(values.paidNow) || 0))}</span>
                      <span className="font-semibold">Due {fmtDate(values.dueDate)}</span>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          <section aria-label="Summary" className="flex flex-col gap-2.5 rounded-3xl bg-card p-5">
            <h2 className="mb-1 text-base font-semibold">Summary</h2>
            <div className="flex justify-between text-[13px] text-foreground/80"><span>Items · {num(billQty(preview))} qtl</span><span className="tabular-nums">{inr(billSubtotal(preview))}</span></div>
            {chargeLines(preview).map((c) => (
              <div key={c.id} className="flex justify-between text-[13px] text-foreground/80"><span>{chargeLabel(c)}</span><span className="tabular-nums">{c.amount < 0 ? `− ${inr(-c.amount)}` : inr(c.amount)}</span></div>
            ))}
            <div className="mt-1 flex items-baseline justify-between border-t border-dashed border-border pt-3">
              <span className="text-sm font-semibold">{kind === "sale" ? "Bill total" : "Payable to seller"}</span>
              <span className="text-[26px] font-bold tabular-nums">{inr(total)}</span>
            </div>
          </section>

          {bill?.history?.length ? (
            <section aria-label="Edit history" className="flex flex-col gap-2 rounded-3xl bg-card p-5">
              <h2 className="text-base font-semibold">Edit history</h2>
              {bill.history.slice().reverse().map((h, i) => (
                <div key={i} className="flex justify-between gap-2 border-b border-border py-2 text-[13px] last:border-0">
                  <span>{h.field}: <span className="text-muted-foreground line-through">{h.from}</span> → <b>{h.to}</b></span>
                  <span className="shrink-0 text-xs text-muted-foreground">{fmtTime(h.at)}</span>
                </div>
              ))}
            </section>
          ) : null}
        </aside>
      </div>
    </form>
  );
}
