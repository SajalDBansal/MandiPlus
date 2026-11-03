"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { Check, Mic } from "lucide-react";
import { useAuthStore } from "@/stores/auth-store";
import { useAppStore, syncNow } from "@/stores/app-store";
import { api, errorMessage } from "@/lib/api";
import { Logo } from "@/components/common/logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { OtpInput } from "./otp-input";
import { useMicCheck } from "@/components/voice/use-mic-check";
import { cn } from "@/lib/utils";

const STEPS = [
  ["Your account", "Name, mobile, email"],
  ["Verify", "Code on your email"],
  ["Your firm", "Firm, accounts, charges"],
  ["Voice setup", "Language & mic check"],
] as const;

export function SignupFlow() {
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const [n, setN] = useState(0);
  const [acc, setAcc] = useState({ name: "", phone: "", email: "", agree: false });
  const [otp, setOtp] = useState("");
  const [firm, setFirm] = useState({ name: "", mandi: "", cash: "", upi: "", days: "15", aadhat: "2" });
  const mic = useMicCheck();

  const [busy, setBusy] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);

  const sendCode = async () => {
    const out = await api.auth.signupStart({ name: acc.name.trim(), email: acc.email.trim(), phone: acc.phone, acceptTerms: acc.agree });
    setDevCode(out.devCode ?? null);
    toast.success(`Code sent to ${out.email}`);
  };

  const next = async () => {
    if (busy) return;
    if (n === 0 || n === 1) {
      if (n === 0) {
        if (acc.name.trim().length < 2) return toast.error("Enter your name");
        if (!/^[6-9]\d{9}$/.test(acc.phone)) return toast.error("Enter a valid 10-digit mobile number");
        if (!/^\S+@\S+\.\S+$/.test(acc.email.trim())) return toast.error("Enter your email — the login code is sent there");
        if (!acc.agree) return toast.error("Please accept the terms");
      }
      if (n === 1 && otp.length !== 6) return toast.error("Enter the 6-digit code");
      setBusy(true);
      try {
        if (n === 0) await sendCode();
        else {
          await api.auth.signupVerify(acc.email.trim(), otp);
          login(acc.email.trim());
        }
        setN((x) => x + 1);
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (n === 2 && firm.name.length < 2) return toast.error("Enter your firm name");
    setN((x) => Math.min(3, x + 1));
  };
  const finish = async () => {
    const firmPatch = {
      ...(firm.name ? { name: firm.name, shortName: firm.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() } : {}),
      mandi: firm.mandi || "Mandi",
      upiId: firm.upi || "",
      ...(firm.cash ? { cashOpening: Number(firm.cash) || 0 } : {}),
    };
    const settingsPatch = { defaultCreditDays: Number(firm.days) || 15, aadhatPct: Number(firm.aadhat) || 2 };
    setBusy(true);
    try {
      // Already logged in after the code step: save the firm details straight to the server.
      await api.firm.update(firmPatch);
      await api.settings.update(settingsPatch);
      await syncNow();
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
      return;
    }
    toast.success("Your khata is ready");
    router.push("/dashboard");
  };

  return (
    <div className="flex min-h-dvh flex-col items-center gap-6 p-4 sm:p-6">
      <header className="flex w-full max-w-[1080px] items-center justify-between gap-3">
        <Logo href="/" />
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-muted-foreground sm:inline">Have an account? <Link href="/login" className="font-semibold text-brand-text hover:underline">Log in</Link></span>
          <ThemeToggle />
        </div>
      </header>
      <main className="flex w-full max-w-[1080px] flex-wrap gap-8 rounded-[32px] bg-card p-6 sm:p-8">
        <ol aria-label="Sign-up steps" className="flex flex-[1_1_240px] flex-col gap-1.5">
          {STEPS.map(([t, s], i) => (
            <li key={t} aria-current={i === n ? "step" : undefined} className={cn("flex items-center gap-3 rounded-2xl p-3", i === n && "bg-accent")}>
              <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-bold", i < n ? "bg-success text-white" : i === n ? "bg-primary text-white" : "bg-muted text-foreground/70")}>{i < n ? <Check className="size-4" strokeWidth={3} /> : i + 1}</span>
              <div><div className="text-sm font-semibold">{t}</div><div className="text-xs text-muted-foreground">{s}</div></div>
            </li>
          ))}
        </ol>
        <form onSubmit={(e) => { e.preventDefault(); if (n < 3) next(); else finish(); }} className="flex min-w-0 flex-[2_1_480px] flex-col gap-5" noValidate>
          <div>
            <div className="text-[13px] text-muted-foreground">Step {n + 1} of 4</div>
            <h1 className="mt-1 text-[28px] font-bold tracking-tight">{["Create your account", "Enter the code", "Set up your firm", "Meet Munim, your voice munshi"][n]}</h1>
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={n} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.2 }} className="flex flex-col gap-4">
              {n === 0 && (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <F id="name" label="Your name"><Input id="name" autoComplete="name" value={acc.name} onChange={(e) => setAcc({ ...acc, name: e.target.value })} placeholder="Full name" /></F>
                    <F id="phone" label="Mobile number"><Input id="phone" type="tel" inputMode="numeric" autoComplete="tel-national" value={acc.phone} onChange={(e) => setAcc({ ...acc, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} placeholder="10-digit number" /></F>
                    <F id="email" label="Email (login codes come here)"><Input id="email" type="email" autoComplete="email" required value={acc.email} onChange={(e) => setAcc({ ...acc, email: e.target.value })} placeholder="you@email.com" /></F>
                  </div>
                  <label className="flex items-center gap-2.5 text-[13px]"><Checkbox checked={acc.agree} onCheckedChange={(c) => setAcc({ ...acc, agree: !!c })} />I agree to the terms and privacy policy</label>
                </>
              )}
              {n === 1 && (
                <>
                  <p className="text-sm text-foreground/80">We sent a 6-digit code to <b>{acc.email.trim()}</b>. Your mobile <b>+91 {acc.phone.slice(0, 5)} {acc.phone.slice(5)}</b> is saved for udhaar reminders and WhatsApp.</p>
                  <OtpInput value={otp} onChange={setOtp} />
                  <button type="button" onClick={() => sendCode().catch((e) => toast.error(errorMessage(e)))} className="cursor-pointer self-start text-[13px] font-semibold text-brand-text hover:underline">Resend code</button>
                  {devCode && (
                    <button type="button" onClick={() => setOtp(devCode)} className="cursor-pointer self-start rounded-lg bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning">
                      Development server — code {devCode} (tap to fill)
                    </button>
                  )}
                </>
              )}
              {n === 2 && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <F id="fname" label="Firm name"><Input id="fname" value={firm.name} onChange={(e) => setFirm({ ...firm, name: e.target.value })} placeholder="e.g. Bansal Trading Co." /></F>
                  <F id="mandi" label="Mandi / city"><Input id="mandi" value={firm.mandi} onChange={(e) => setFirm({ ...firm, mandi: e.target.value })} placeholder="e.g. Karnal Mandi" /></F>
                  <F id="cash" label="Cash in hand today ₹"><Input id="cash" inputMode="decimal" value={firm.cash} onChange={(e) => setFirm({ ...firm, cash: e.target.value })} placeholder="Opening cash" /></F>
                  <F id="upi" label="UPI ID for payments"><Input id="upi" value={firm.upi} onChange={(e) => setFirm({ ...firm, upi: e.target.value })} placeholder="name@bank" /></F>
                  <F id="days" label="Default udhaar days">
                    <select id="days" value={firm.days} onChange={(e) => setFirm({ ...firm, days: e.target.value })} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm"><option value="7">7 days</option><option value="15">15 days</option><option value="30">30 days</option></select>
                  </F>
                  <F id="aadhat" label="Aadhat %"><Input id="aadhat" inputMode="decimal" value={firm.aadhat} onChange={(e) => setFirm({ ...firm, aadhat: e.target.value })} /></F>
                </div>
              )}
              {n === 3 && (
                <>
                  <F id="vlang" label="Munim should reply in">
                    <select id="vlang" onChange={(e) => updateSettings({ language: e.target.value as "hinglish" })} className="h-11 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm"><option value="hinglish">Hinglish</option><option value="hindi">Hindi</option><option value="english">English</option><option value="punjabi">Punjabi</option></select>
                  </F>
                  <div className="flex flex-wrap items-center gap-5 rounded-[22px] bg-[#161616] p-6 text-white">
                    <button type="button" aria-label="Test the microphone" onClick={() => (mic.listening ? mic.stop() : void mic.start())} className="relative flex size-[72px] cursor-pointer items-center justify-center rounded-full border-[6px] border-[#3a1e12] bg-primary">
                      {mic.listening && <motion.span className="absolute inset-0 rounded-full bg-primary" animate={{ scale: [1, 1.4], opacity: [0.5, 0] }} transition={{ duration: 1.3, repeat: Infinity }} />}
                      <Mic className="relative size-7" />
                    </button>
                    <div className="min-w-56 flex-1">
                      <div className="text-base font-semibold">Tap the mic and say “Munim, aaj ki sale batao”</div>
                      <div className="mt-1 text-[13px] text-[#bdbdbd]">Allow the microphone when the browser asks. This only checks your mic — nothing is recorded.</div>
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden>
                        <div className="h-full rounded-full bg-primary transition-[width] duration-75" style={{ width: `${Math.min(100, mic.level * 180)}%` }} />
                      </div>
                    </div>
                  </div>
                  {mic.heard && <div className="rounded-2xl bg-success-soft px-4 py-3 text-[13px] font-medium text-success">Your microphone works — Munim will hear you.</div>}
                  {mic.error && <div className="text-[13px] text-destructive">{mic.error}</div>}
                  <label className="flex items-center gap-2.5 text-[13px]"><Checkbox defaultChecked onCheckedChange={(c) => updateSettings({ confirmBeforeSave: !!c })} />Always ask me to confirm before Munim saves a bill or payment</label>
                </>
              )}
            </motion.div>
          </AnimatePresence>
          <div className="flex flex-wrap justify-between gap-2.5 border-t border-border pt-5">
            {n === 0 ? (
              <Button variant="outline" asChild><Link href="/">Cancel</Link></Button>
            ) : n === 1 ? (
              <Button type="button" variant="outline" onClick={() => setN((x) => x - 1)}>Back</Button>
            ) : (
              <span /> /* already verified and logged in: no going back to the code step */
            )}
            <Button type="submit">{n === 1 ? "Verify" : n === 3 ? "Open my dashboard" : "Continue"}</Button>
          </div>
        </form>
      </main>
    </div>
  );
}

function F({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
