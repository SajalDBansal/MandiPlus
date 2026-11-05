"use client";
import Link from "next/link";
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Mic } from "lucide-react";
import type { PartyType } from "@/lib/types";
import { useShallow } from "zustand/react/shallow";
import { useAppStore } from "@/stores/app-store";
import { TODAY } from "@/lib/clock";
import { initials, inr } from "@/lib/format";
import { matchParties } from "@/lib/match";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

const TYPES: { id: PartyType; label: string; sub: string }[] = [
  { id: "buyer", label: "Buyer", sub: "Buys from you · debtor" },
  { id: "kisan", label: "Kisan", sub: "Sells crop to you" },
  { id: "supplier", label: "Supplier", sub: "Seeds, bags, inputs" },
  { id: "transporter", label: "Transporter", sub: "Trucks & freight" },
  { id: "labour", label: "Labour", sub: "Hamali, palledari" },
];

const schema = z.object({
  type: z.enum(["buyer", "kisan", "supplier", "transporter", "labour"]),
  name: z.string().min(2, "Enter the party name"),
  alias: z.string().min(2, "Give a short name you will say"),
  contact: z.string().optional(),
  phone: z.string().regex(/^\d{10}$/, "10-digit mobile number"),
  waSame: z.boolean(),
  whatsapp: z.string().optional(),
  city: z.string().min(2, "City or village"),
  address: z.string().optional(),
  gstin: z.string().optional(),
  creditDays: z.coerce.number().min(0),
  creditLimit: z.coerce.number().min(0).optional(),
  upiId: z.string().optional(),
  opening: z.coerce.number().min(0),
  openingSide: z.enum(["dr", "cr"]),
  autoWhatsapp: z.boolean(),
});
type Values = z.infer<typeof schema>;

export function AddPartyForm() {
  const router = useRouter();
  const { parties, settings, addParty, logActivity } = useAppStore(useShallow((s) => ({ parties: s.parties, settings: s.settings, addParty: s.addParty, logActivity: s.logActivity })));
  const form = useForm<Values>({
    resolver: zodResolver(schema) as Resolver<Values>,
    defaultValues: { type: "buyer", name: "", alias: "", contact: "", phone: "", waSame: true, whatsapp: "", city: "", address: "", gstin: "", creditDays: settings.defaultCreditDays, creditLimit: settings.defaultCreditLimit, upiId: "", opening: 0, openingSide: "dr", autoWhatsapp: true },
  });
  const { register, handleSubmit, setValue, control, formState } = form;
  const v = useWatch({ control }) as Values;
  const err = formState.errors;
  const similar = useMemo(() => {
    const words = (v.name ?? "").trim().split(/\s+/).filter((w) => w.length > 2);
    if (!words.length) return [];
    return parties.filter((p) => words.some((w) => p.name.toLowerCase().includes(w.toLowerCase())) || matchParties(v.alias ?? "", [p]).length > 0).slice(0, 2);
  }, [v.name, v.alias, parties]);
  const nextCode = `${initials(v.name || "NP") || "NP"}-${String(150 + parties.length).padStart(3, "0")}`;

  const save = (another: boolean) =>
    handleSubmit((d) => {
      const opening = d.opening ? (d.openingSide === "dr" ? d.opening : -d.opening) : 0;
      const p = addParty({
        code: nextCode,
        name: d.name.trim(),
        alias: d.alias.trim(),
        type: d.type,
        phone: d.phone,
        whatsapp: d.waSame ? d.phone : d.whatsapp || d.phone,
        city: d.city,
        address: d.address || undefined,
        gstin: d.gstin || undefined,
        creditDays: d.creditDays,
        creditLimit: d.type === "buyer" ? d.creditLimit : undefined,
        upiId: d.type !== "buyer" ? d.upiId || undefined : undefined,
        opening,
        openingDate: TODAY,
        openingNote: opening ? "Opening balance" : undefined,
        since: TODAY,
      });
      logActivity({ source: "manual", kind: "party", who: "Sajal", title: `Added party ${p.name}`, detail: `${TYPES.find((t) => t.id === p.type)?.label} · ${p.city}`, status: "done", href: `/parties/${p.id}` });
      toast.success(`${p.name} added — Munim will recognise “${p.alias}”`);
      if (another) form.reset({ ...form.getValues(), name: "", alias: "", phone: "", whatsapp: "", city: "", address: "", gstin: "", opening: 0 });
      else router.push(`/parties/${p.id}`);
    }, () => toast.error("Please fix the highlighted fields"))();

  const isBuyer = v.type === "buyer";
  return (
    <>
      <PageHeader eyebrow={<><Link href="/parties" className="hover:underline">Parties</Link> / New</>} title="Add party" />
      <div className="flex flex-wrap items-center gap-3 rounded-full border border-hero-line bg-hero py-1.5 pr-1.5 pl-5 text-white">
        <span className="min-w-0 flex-1 text-[13px] text-[#d4d4d4]">Add by voice: <span className="text-white">“Naya party jodo — Kapoor Rice Mill, Taraori, 15 din udhaar, limit do lakh”</span></span>
        <span className="flex size-10 items-center justify-center rounded-full bg-primary"><Mic className="size-[18px]" /></span>
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <form onSubmit={(e) => e.preventDefault()} className="flex min-w-0 flex-[2_1_560px] flex-col gap-4">
          <fieldset className="flex flex-col gap-3 rounded-3xl bg-card p-5 sm:p-6">
            <legend className="sr-only">Party type</legend>
            <h2 className="text-base font-semibold">1 · Party type</h2>
            <div role="radiogroup" aria-label="Party type" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              {TYPES.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={v.type === t.id} onClick={() => { setValue("type", t.id); setValue("creditDays", t.id === "buyer" ? settings.defaultCreditDays : 7); setValue("openingSide", t.id === "buyer" ? "dr" : "cr"); }} className={cn("flex cursor-pointer flex-col gap-1 rounded-2xl border-2 p-3.5 text-left", v.type === t.id ? "border-primary bg-accent" : "border-border hover:bg-muted")}>
                  <span className="text-[15px] font-semibold">{t.label}</span>
                  <span className="text-xs text-muted-foreground">{t.sub}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-3 rounded-3xl bg-card p-5 sm:p-6">
            <legend className="sr-only">Details</legend>
            <h2 className="text-base font-semibold">2 · Details</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field id="name" label="Party / firm name *" error={err.name?.message}><Input id="name" placeholder="Kapoor Rice Mill" aria-invalid={!!err.name} {...register("name")} /></Field>
              <Field id="alias" label="Voice nickname *" error={err.alias?.message} hint="What you’ll say to Munim. Keep it different from similar names."><Input id="alias" placeholder="Kapoor rice" aria-invalid={!!err.alias} {...register("alias")} /></Field>
              <Field id="contact" label="Contact person"><Input id="contact" placeholder="e.g. Sunil Kapoor" {...register("contact")} /></Field>
              <Field id="phone" label="Mobile *" error={err.phone?.message}><Input id="phone" type="tel" inputMode="numeric" placeholder="10-digit number" aria-invalid={!!err.phone} {...register("phone")} /></Field>
              <div className="flex flex-col gap-1.5">
                <Label>WhatsApp</Label>
                <label className="flex h-11 items-center gap-3 text-sm"><Switch checked={v.waSame} onCheckedChange={(c) => setValue("waSame", c)} aria-label="WhatsApp same as mobile" />Same as mobile</label>
              </div>
              {!v.waSame && <Field id="wa" label="WhatsApp number"><Input id="wa" type="tel" inputMode="numeric" {...register("whatsapp")} /></Field>}
              <Field id="city" label="City / village *" error={err.city?.message}><Input id="city" placeholder="Taraori" aria-invalid={!!err.city} {...register("city")} /></Field>
              <Field id="address" label="Address"><Input id="address" placeholder="Shop / street" {...register("address")} /></Field>
              <Field id="gstin" label="GSTIN (optional)"><Input id="gstin" placeholder="15-character GSTIN" {...register("gstin")} /></Field>
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-3 rounded-3xl bg-card p-5 sm:p-6">
            <legend className="sr-only">Money settings</legend>
            <h2 className="text-base font-semibold">3 · {isBuyer ? "Credit (udhaar) settings" : "Payment settings"}</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field id="cdays" label="Credit days">
                <select id="cdays" {...register("creditDays")} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm">
                  {[0, 7, 8, 15, 30, 45].map((d) => <option key={d} value={d}>{d} days</option>)}
                </select>
              </Field>
              {isBuyer ? (
                <Field id="limit" label="Credit limit ₹"><Input id="limit" inputMode="decimal" {...register("creditLimit")} /></Field>
              ) : (
                <Field id="upi" label="Pay to (UPI ID)"><Input id="upi" placeholder="name@bank" {...register("upiId")} /></Field>
              )}
              <Field id="opening" label="Opening balance ₹"><Input id="opening" inputMode="decimal" {...register("opening")} /></Field>
              <Field id="side" label="Balance type">
                <select id="side" {...register("openingSide")} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm">
                  <option value="dr">Dr · they owe me</option>
                  <option value="cr">Cr · I owe them</option>
                </select>
              </Field>
            </div>
            <label className="flex items-center gap-2.5 text-[13px]"><Checkbox checked={v.autoWhatsapp} onCheckedChange={(c) => setValue("autoWhatsapp", !!c)} />Offer to send bills to this party on WhatsApp after saving</label>
          </fieldset>
          <div className="flex flex-wrap justify-end gap-2.5">
            <Button variant="outline" asChild><Link href="/parties">Cancel</Link></Button>
            <Button variant="outline" type="button" onClick={() => save(true)}>Save &amp; add another</Button>
            <Button type="button" onClick={() => save(false)}>Save party</Button>
          </div>
        </form>
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 lg:sticky lg:top-6">
          {similar.length > 0 && (
            <div className="flex flex-col gap-2 rounded-3xl bg-warning-soft p-5 text-warning">
              <div className="text-sm font-semibold">Similar name found</div>
              {similar.map((p) => (
                <div key={p.id} className="text-[13px]">“{p.name}” ({p.type}, {p.city}) already exists. <Link href={`/parties/${p.id}`} className="font-semibold underline">Open</Link></div>
              ))}
              <div className="text-[13px]">Keep the voice nickname distinct so Munim doesn’t mix them up.</div>
            </div>
          )}
          <div className="flex flex-col gap-3 rounded-3xl bg-card p-5">
            <div className="text-xs text-muted-foreground">Preview</div>
            <div className="flex items-center gap-3">
              <span className="flex size-12 items-center justify-center rounded-full bg-muted font-bold">{initials(v.name || "New party")}</span>
              <div>
                <div className="text-base font-semibold">{v.name || "New party"}</div>
                <div className="text-[13px] text-muted-foreground">{TYPES.find((t) => t.id === v.type)?.label} · {v.city || "City"} · {nextCode}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-[13px]">
              <div className="rounded-xl bg-muted p-2.5"><div className="text-xs text-muted-foreground">Terms</div>{v.creditDays} days</div>
              <div className="rounded-xl bg-muted p-2.5"><div className="text-xs text-muted-foreground">{isBuyer ? "Credit limit" : "Pay to"}</div>{isBuyer ? inr(Number(v.creditLimit) || 0) : v.upiId || "UPI · not set"}</div>
            </div>
            <div className="text-xs text-muted-foreground">Munim will recognise: “{v.alias || "nickname"}”, “{v.name || "full name"}”, “{nextCode}”</div>
          </div>
        </aside>
      </div>
    </>
  );
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <span className="text-xs text-muted-foreground">{hint}</span>}
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
