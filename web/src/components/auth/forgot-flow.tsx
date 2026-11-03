"use client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Logo } from "@/components/common/logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { OtpInput } from "./otp-input";
import { cn } from "@/lib/utils";

export function ForgotFlow() {
  const [n, setN] = useState(1);
  const [id, setId] = useState("");
  const [otp, setOtp] = useState("");
  const [pw, setPw] = useState({ a: "", b: "" });
  const T = [
    ["", ""],
    ["Forgot password?", "Enter your mobile or email. We’ll send a code on WhatsApp or email."],
    ["Enter the code", `Sent to ${id || "your number"} on WhatsApp.`],
    ["Set a new password", "Use something only you know."],
    ["All set", "You can log in with your new password."],
  ];
  const next = (e: React.FormEvent) => {
    e.preventDefault();
    if (n === 1 && id.length < 3) return toast.error("Enter your mobile number or email");
    if (n === 2 && otp.length !== 6) return toast.error("Enter the 6-digit code");
    if (n === 3 && (pw.a.length < 8 || pw.a !== pw.b)) return toast.error(pw.a.length < 8 ? "Use at least 8 characters" : "Passwords don’t match");
    setN((x) => x + 1);
  };
  return (
    <div className="flex min-h-dvh flex-col items-center gap-8 p-4 sm:p-6">
      <header className="flex w-full max-w-[1080px] items-center justify-between"><Logo href="/login" /><ThemeToggle /></header>
      <main className="flex w-full max-w-[480px] flex-col gap-5 rounded-[32px] bg-card p-7 sm:p-8">
        <div aria-hidden className="flex gap-1.5">
          {[1, 2, 3].map((i) => <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < n ? "bg-success" : i === n ? "bg-primary" : "bg-border")} />)}
        </div>
        <div>
          <div className="text-[13px] text-muted-foreground">{n < 4 ? `Step ${n} of 3` : "Done"}</div>
          <h1 className="mt-1 text-[28px] font-bold tracking-tight">{T[n][0]}</h1>
          <p className="mt-2 text-sm text-foreground/80">{T[n][1]}</p>
        </div>
        <form onSubmit={next} className="flex flex-col gap-4" noValidate>
          {n === 1 && <div className="flex flex-col gap-1.5"><Label htmlFor="fid">Mobile number or email</Label><Input id="fid" autoComplete="username" value={id} onChange={(e) => setId(e.target.value)} className="h-[52px]" /></div>}
          {n === 2 && <OtpInput value={otp} onChange={setOtp} />}
          {n === 3 && (
            <>
              <div className="flex flex-col gap-1.5"><Label htmlFor="np">New password</Label><Input id="np" type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} className="h-[52px]" /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="cp">Confirm password</Label><Input id="cp" type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} className="h-[52px]" /></div>
              <label className="flex items-center gap-2.5 text-[13px]"><Checkbox defaultChecked />Log out of all other devices</label>
            </>
          )}
          {n === 4 && <div className="rounded-2xl bg-success-soft p-3.5 text-sm font-medium text-success">Password changed. Other devices have been logged out.</div>}
          {n < 4 ? <Button type="submit" size="lg" className="h-[52px]">{["", "Send code", "Verify", "Save password"][n]}</Button> : <Button size="lg" className="h-[52px]" asChild><Link href="/login">Back to login</Link></Button>}
        </form>
        <Link href="/login" className="text-center text-sm text-brand-text hover:underline">← Back to login</Link>
      </main>
    </div>
  );
}
