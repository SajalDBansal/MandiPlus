"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FileText, Mic } from "lucide-react";

const DEMOS = [
  { say: "Ramesh Traders ko 40 quintal gehun 2,450 ke rate pe udhaar", reply: "MB-1042 taiyaar — ₹1,01,420 udhaar. Dhyan dein, Ramesh ka ₹2,40,682 pehle se overdue hai. Save karun?", card: ["Bill MB-1042", "Wheat · 40 qtl × ₹2,450", "₹1,01,420"] },
  { say: "Ramesh ko bill WhatsApp kar do", reply: "PDF ready. WhatsApp khol diya — bas Send dabaiye.", card: ["WhatsApp · Ramesh Traders", "MB-1042.pdf attached", "Tap Send"] },
  { say: "Aaj ki sale kitni hui?", reply: "Aaj 19 bills, ₹6.8 lakh ki sale. Cash ₹2.1L, UPI ₹1.9L, udhaar ₹2.8L.", card: ["Today", "19 sale bills", "₹6.8L"] },
];

export function VoiceDemo() {
  const [i, setI] = useState(0);
  const d = DEMOS[i];
  return (
    <div className="flex flex-col gap-4 rounded-[28px] bg-[#161616] p-6 text-white shadow-2xl">
      <div className="flex items-center justify-between text-[13px] text-[#bdbdbd]">
        <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-[#2bb673]" />Munim · listening</span>
        <span>Try a command ↓</span>
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }} className="flex min-h-[230px] flex-col gap-3">
          <div className="self-end rounded-[18px_18px_4px_18px] bg-[#2a2a2a] px-4 py-3 text-sm">{d.say}</div>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.35 }} className="self-start rounded-[18px_18px_18px_4px] bg-white px-4 py-3 text-sm text-[#151515]">{d.reply}</motion.div>
          <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.6 }} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3.5">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary"><FileText className="size-5" /></span>
            <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{d.card[0]}</div><div className="text-xs text-[#bdbdbd]">{d.card[1]}</div></div>
            <span className="text-base font-bold">{d.card[2]}</span>
          </motion.div>
        </motion.div>
      </AnimatePresence>
      <div className="flex flex-wrap gap-2">
        {DEMOS.map((x, k) => (
          <button key={k} type="button" onClick={() => setI(k)} aria-pressed={k === i} className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-xs ${k === i ? "bg-primary text-white" : "bg-white/10 text-[#ddd] hover:bg-white/15"}`}>
            <Mic className="size-3.5" />{["Make a bill", "Send on WhatsApp", "Today’s sales"][k]}
          </button>
        ))}
      </div>
    </div>
  );
}
