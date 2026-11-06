"use client";
import { useState } from "react";
import { useTheme } from "next-themes";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import type { Settings } from "@/lib/types";
import { syncNow, useAppStore } from "@/stores/app-store";
import { errorMessage } from "@/lib/api";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

function Card({ id, title, children, className }: { id?: string; title: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} data-section aria-labelledby={`${id ?? title}-h`} className={cn("flex flex-col gap-3.5 rounded-[26px] bg-card p-5 sm:p-6", className)}>
      <h2 id={`${id ?? title}-h`} className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function SettingsView() {
  const { theme, setTheme } = useTheme();
  const { settings, firm, users, updateSettings, updateFirm, addUser } = useAppStore(useShallow((s) => ({ settings: s.settings, firm: s.firm, users: s.users, updateSettings: s.updateSettings, updateFirm: s.updateFirm, addUser: s.addUser })));
  const [firmDraft, setFirmDraft] = useState(firm);
  const [charges, setCharges] = useState({ aadhatPct: settings.aadhatPct, mandiFeePct: settings.mandiFeePct, palledariPerQtl: settings.palledariPerQtl, weighingFlat: settings.weighingFlat, hamaliPerQtl: settings.hamaliPerQtl, defaultCreditDays: settings.defaultCreditDays, defaultCreditLimit: settings.defaultCreditLimit });
  const [newUser, setNewUser] = useState("");

  const toggles: [keyof Settings, string, string][] = [
    ["confirmBeforeSave", "Confirm before saving", "Munim shows the draft and waits for “haan” before saving bills or payments"],
    ["warnOverdue", "Warn about overdue & credit limit", "Shows the party balance card while a bill is being made"],
    ["readTotals", "Read replies aloud", "Speaks the bill total and new balance after each task"],
    ["voiceOwnerOnly", "Voice only for owner", "Counter staff can use forms but not voice commands"],
  ];

  return (
    <>
      <PageHeader eyebrow={firm.name} title="Settings" />
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <Card id="appearance" title="Appearance">
          <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2.5">
            {([["light", "Light", "#f4f4f4", "#ffffff", "#e0e0e0"], ["dark", "Dark", "#121212", "#2a2a2a", "#3a3a3a"], ["system", "System", "#8a8a8a", "#ffffff", "#2a2a2a"]] as const).map(([k, l, bg, card, rail]) => (
              <button key={k} type="button" role="radio" aria-checked={theme === k} onClick={() => setTheme(k)} className={cn("flex cursor-pointer flex-col gap-2 rounded-2xl border-2 p-2.5 text-left", theme === k ? "border-primary" : "border-border")}>
                <span aria-hidden className="flex h-16 gap-1 rounded-xl p-2" style={{ background: bg }}>
                  <span className="w-3 rounded-md" style={{ background: rail }} />
                  <span className="flex-1 rounded-md" style={{ background: card }} />
                  <span className="w-6 rounded-md bg-primary" />
                </span>
                <span className="text-sm font-semibold">{l}</span>
              </button>
            ))}
          </div>
          <p className="text-[13px] text-muted-foreground">Or say “Dark mode on karo”. System follows the phone or computer setting.</p>
        </Card>

        <Card id="voice" title="Voice agent (Munim)">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5"><Label htmlFor="wake">Wake word</Label><Input id="wake" value={settings.wakeWord} onChange={(e) => updateSettings({ wakeWord: e.target.value })} /></div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="lang">Language</Label>
              <select id="lang" value={settings.language} onChange={(e) => updateSettings({ language: e.target.value as Settings["language"] })} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm">
                <option value="hinglish">Hinglish</option><option value="hindi">Hindi</option><option value="english">English</option><option value="punjabi">Punjabi</option>
              </select>
            </div>
          </div>
          {toggles.map(([k, l, s]) => (
            <div key={k} className="flex items-center gap-4 border-t border-border pt-3">
              <div className="min-w-0 flex-1"><div className="text-sm font-medium">{l}</div><div className="text-xs text-muted-foreground">{s}</div></div>
              <Switch aria-label={l} checked={settings[k] as boolean} onCheckedChange={(c) => updateSettings({ [k]: c } as Partial<Settings>)} />
            </div>
          ))}
        </Card>

        <Card id="accounts" title="Accounts">
          {[
            ["bg-ink", "Cash", `Counter cash · today’s opening ₹${firm.cashOpening.toLocaleString("en-IN")}`],
            ["bg-primary", "UPI", `${firm.upiId} · linked bank account`],
            ["bg-udhaar", "Udhaar", `Default ${charges.defaultCreditDays} days credit · limit ₹${Number(charges.defaultCreditLimit).toLocaleString("en-IN")} per party`],
          ].map(([c, n, s]) => (
            <div key={n} className="flex items-center gap-3 rounded-2xl bg-muted p-3.5">
              <span className={cn("size-3 rounded", c)} />
              <div className="flex-1"><div className="text-sm font-semibold">{n}</div><div className="text-xs text-muted-foreground">{s}</div></div>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5"><Label htmlFor="cdays">Default udhaar days</Label><Input id="cdays" inputMode="numeric" value={charges.defaultCreditDays} onChange={(e) => setCharges({ ...charges, defaultCreditDays: Number(e.target.value) || 0 })} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="climit">Default credit limit ₹</Label><Input id="climit" inputMode="numeric" value={charges.defaultCreditLimit} onChange={(e) => setCharges({ ...charges, defaultCreditLimit: Number(e.target.value) || 0 })} /></div>
          </div>
        </Card>

        <Card id="charges" title="Default charges on bills">
          <div className="grid grid-cols-2 gap-3">
            {([["aadhatPct", "Aadhat (commission) %"], ["mandiFeePct", "Mandi fee %"], ["palledariPerQtl", "Palledari ₹/qtl"], ["hamaliPerQtl", "Hamali on purchase ₹/qtl"], ["weighingFlat", "Weighing ₹/entry"]] as const).map(([k, l]) => (
              <div key={k} className="flex flex-col gap-1.5"><Label htmlFor={k}>{l}</Label><Input id={k} inputMode="decimal" value={charges[k]} onChange={(e) => setCharges({ ...charges, [k]: Number(e.target.value) || 0 })} /></div>
            ))}
          </div>
          <Button className="self-start" onClick={() => { updateSettings(charges); toast.success("Charges saved — used on new bills"); }}>Save charges</Button>
        </Card>

        <Card id="firm" title="Firm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {([["name", "Firm name"], ["mandi", "Mandi"], ["licenceNo", "Licence no."], ["upiId", "UPI ID"], ["phone", "Phone"], ["address", "Address"]] as const).map(([k, l]) => (
              <div key={k} className="flex flex-col gap-1.5"><Label htmlFor={`f-${k}`}>{l}</Label><Input id={`f-${k}`} value={firmDraft[k]} onChange={(e) => setFirmDraft({ ...firmDraft, [k]: e.target.value })} /></div>
            ))}
          </div>
          <Button className="self-start" onClick={() => { updateFirm(firmDraft); toast.success("Firm details saved — PDFs use them"); }}>Save firm</Button>
        </Card>

        <Card id="users" title="Users & devices">
          {users.map((u) => (
            <div key={u.id} className="flex items-center gap-3 border-t border-border pt-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-muted text-xs font-bold">{u.initials}</span>
              <div className="flex-1"><div className="text-sm font-semibold">{u.name}</div><div className="text-xs text-muted-foreground">{u.roleLabel}</div></div>
              <Badge>{u.voice ? "Voice + forms" : "Forms only"}</Badge>
            </div>
          ))}
          <form className="flex gap-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); if (!newUser.trim()) return; addUser({ name: newUser.trim(), initials: newUser.trim().slice(0, 2).toUpperCase(), role: "staff", roleLabel: "Counter staff", phone: "", email: "", voice: !settings.voiceOwnerOnly }); setNewUser(""); toast.success("User added"); }}>
            <Label htmlFor="nu" className="sr-only">New user name</Label>
            <Input id="nu" placeholder="Staff name" value={newUser} onChange={(e) => setNewUser(e.target.value)} />
            <Button type="submit" variant="ink">Add user</Button>
          </form>
        </Card>

        <Card id="data" title="Your data" className="xl:col-span-2">
          <p className="text-[13px] text-muted-foreground">Your khata is kept on the MandiKhata server, not in this browser. Every phone and computer logged in to {firm.name || "this firm"} sees changes within a second or two.</p>
          <Button variant="outline" className="self-start" onClick={() => syncNow().then(() => toast.success("Up to date")).catch((e) => toast.error(errorMessage(e)))}>Sync now</Button>
        </Card>
      </div>
    </>
  );
}
