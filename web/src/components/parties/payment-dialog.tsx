"use client";
import { useState } from "react";
import { toast } from "sonner";
import type { PartySummary } from "@/lib/calc";
import { useAppStore } from "@/stores/app-store";
import { nowOnBusinessDay } from "@/lib/clock";
import { inr } from "@/lib/format";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Record a receipt (from a debtor) or a payment (to a creditor). */
export function PaymentDialog({ summary, direction, onOpenChange }: { summary: PartySummary | null; direction: "in" | "out"; onOpenChange: (o: boolean) => void }) {
  const suggested = (s: PartySummary | null) => (s ? String(Math.abs(Math.round(s.overdue || s.balance))) : "");
  const [amount, setAmount] = useState(() => suggested(summary));
  const [mode, setMode] = useState<"cash" | "upi">("upi");
  const [note, setNote] = useState("");
  // Reset the form when a different party is opened (adjusting state during render, no effect needed).
  const [prev, setPrev] = useState(summary);
  if (summary !== prev) {
    setPrev(summary);
    if (summary && summary.party.id !== prev?.party.id) {
      setAmount(suggested(summary));
      setNote("");
    }
  }
  if (!summary) return null;
  const p = summary.party;
  const submit = () => {
    const a = Number(amount);
    if (!a || a <= 0) return toast.error("Enter an amount");
    const s = useAppStore.getState();
    const prefix = direction === "in" ? "RC" : "PY";
    const nums = s.payments.filter((x) => x.no.startsWith(prefix)).map((x) => parseInt(x.no.slice(3), 10) || 0);
    const no = `${prefix}-${String((nums.length ? Math.max(...nums) : 400) + 1).padStart(4, "0")}`;
    s.addPayment({ no, partyId: p.id, date: nowOnBusinessDay(), amount: a, mode, direction, kind: direction === "in" ? "receipt" : "payment", particulars: note || (direction === "in" ? `Received from ${p.name}` : `Paid to ${p.name}`), source: "manual" });
    s.logActivity({ source: "manual", kind: "payment", who: "Sajal", title: `${direction === "in" ? "Receipt" : "Payment"} ${no} · ${p.name}`, detail: `${mode.toUpperCase()} ${inr(a)}`, status: "done", href: `/parties/${p.id}` });
    toast.success(`${no} saved · ${inr(a)} ${direction === "in" ? "received" : "paid"}`);
    onOpenChange(false);
  };
  return (
    <Dialog open={!!summary} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{direction === "in" ? "Record payment received" : "Pay"} · {p.name}</DialogTitle>
          <DialogDescription>
            Balance {inr(Math.abs(summary.balance))}{summary.overdue ? ` · ${inr(summary.overdue)} overdue` : ""}. Or say: “{p.alias} {direction === "in" ? "ne 50 hazaar UPI diya" : "ko 50 hazaar UPI diya"}”.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pay-amt">Amount</Label>
          <Input id="pay-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div role="radiogroup" aria-label="Paid by" className="grid grid-cols-2 gap-2">
          {(["cash", "upi"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn("h-11 cursor-pointer rounded-xl border-2 text-sm font-semibold", mode === m ? "border-primary bg-accent" : "border-border")}>
              {m === "cash" ? "Cash" : "UPI"}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pay-note">Note (optional)</Label>
          <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Adjusted against oldest bills" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit}>{direction === "in" ? "Save receipt" : "Save payment"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
