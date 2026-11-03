"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/auth-store";
import { api, errorMessage } from "@/lib/api";
import { Logo } from "@/components/common/logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const schema = z.object({
  id: z.string().refine((v) => /^\S+@\S+\.\S+$/.test(v.trim()) || /^[6-9]\d{9}$/.test(v.replace(/\D/g, "").slice(-10)), "Enter your email or 10-digit mobile number"),
});

export function LoginForm() {
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  // Passwordless: the code always goes to the account's email (the backend's /auth/login/*).
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  /** Development only: the server returns the code when DEV_EXPOSE_OTP=true. */
  const [devCode, setDevCode] = useState<string | null>(null);

  const sendCode = async (id: string) => {
    const out = await api.auth.loginStart(id.trim());
    setSentTo(out.email);
    setDevCode(out.devCode ?? null);
    toast.success(`Code sent to ${out.email}`);
  };
  const { register, handleSubmit, formState, getValues } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) as Resolver<z.infer<typeof schema>>, defaultValues: { id: "" } });

  const submit = handleSubmit(async (v) => {
    if (busy) return;
    setBusy(true);
    try {
      if (!sentTo) return await sendCode(v.id);
      if (code.length !== 6) return toast.error("Enter the 6-digit code");
      await api.auth.loginVerify(v.id.trim(), code);
      login(v.id.trim());
      toast.success("Welcome back");
      router.push("/dashboard");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  });

  return (
    <div className="flex min-h-dvh flex-wrap gap-6 p-4 sm:p-6">
      <section aria-label="About MandiKhata" className="flex min-w-0 flex-[1_1_420px] flex-col justify-between gap-7 rounded-[32px] bg-[#161616] p-8 text-white sm:p-10">
        <Logo href="/" className="text-white [&_.text-brand-text]:text-[#f58a57]" />
        <div className="flex flex-col gap-4">
          <h1 className="text-4xl leading-[1.08] font-bold tracking-tight sm:text-[44px]">Mandi ka hisaab,<br />ab bol ke.</h1>
          <p className="max-w-md text-base leading-relaxed text-[#bdbdbd]">Make bills, check outstanding and send PDFs on WhatsApp by voice — or with the forms, whichever is faster.</p>
        </div>
        <div className="flex max-w-md flex-col gap-2.5">
          <div className="self-end rounded-[16px_16px_4px_16px] bg-[#2a2a2a] px-3.5 py-2.5 text-sm">Ramesh ko bill WhatsApp kar do</div>
          <div className="self-start rounded-[16px_16px_16px_4px] bg-white px-3.5 py-2.5 text-sm text-[#151515]">PDF ready — WhatsApp opened. Bas Send dabaiye.</div>
        </div>
        <div className="flex flex-wrap gap-5 text-[13px] text-[#bdbdbd]"><span>Cash · UPI · Udhaar</span><span>Hindi · English · Hinglish</span><span>Phone &amp; computer</span></div>
      </section>
      <section className="flex min-w-0 flex-[1_1_420px] items-center justify-center py-6">
        <div className="flex w-full max-w-[440px] flex-col gap-5">
          <div className="flex items-center justify-between">
            <select aria-label="Language" className="h-10 cursor-pointer rounded-full border border-input bg-card px-3 text-[13px]"><option>English</option><option>हिंदी</option></select>
            <ThemeToggle />
          </div>
          <div>
            <h2 className="text-3xl font-bold tracking-tight">Welcome back</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">Log in to your firm’s khata</p>
          </div>
          <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="id">Mobile number or email</Label>
              <Input id="id" autoComplete="username" placeholder="you@email.com or 98XXX XXXXX" className="h-[52px] text-[15px]" aria-invalid={!!formState.errors.id} readOnly={!!sentTo} {...register("id")} />
              {formState.errors.id && <span className="text-xs text-destructive">{formState.errors.id.message}</span>}
            </div>
            {sentTo ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="otp">6-digit code sent to {sentTo}</Label>
                <Input id="otp" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="h-[52px] text-center text-xl font-bold tracking-[0.5em]" />
                <div className="flex justify-between text-[13px]">
                  <button type="button" className="cursor-pointer text-brand-text hover:underline" onClick={() => { setSentTo(null); setCode(""); setDevCode(null); }}>Use a different email or number</button>
                  <button type="button" className="cursor-pointer text-brand-text hover:underline" onClick={() => sendCode(getValues("id")).catch((e) => toast.error(errorMessage(e)))}>Resend code</button>
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-muted-foreground">No password needed — we’ll email you a 6-digit code. You can type your mobile number instead; the code still goes to your email.</p>
            )}
            {devCode && (
              <button type="button" onClick={() => setCode(devCode)} className="cursor-pointer self-start rounded-lg bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning">
                Development server — code {devCode} (tap to fill)
              </button>
            )}
            <Button type="submit" size="lg" disabled={busy} className="h-[52px] text-[15px]">{busy ? "Please wait…" : sentTo ? "Verify & log in" : "Email me a code"}</Button>
          </form>
          <p className="text-xs text-muted-foreground">Codes work for 10 minutes. Didn&apos;t get one? Check spam, or tap Resend after a minute.</p>
          <div className="border-t border-border pt-4 text-center text-sm">New to MandiKhata? <Link href="/signup" className="font-semibold text-brand-text hover:underline">Create an account</Link></div>
        </div>
      </section>
    </div>
  );
}
