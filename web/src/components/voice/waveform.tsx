"use client";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

const BARS = [10, 18, 28, 14, 34, 22, 40, 26, 16, 32, 44, 30, 20, 36, 24, 12, 30, 38, 18, 26, 14, 22, 10, 16];

export function Waveform({ active, className }: { active: boolean; className?: string }) {
  return (
    <div aria-hidden className={cn("flex h-11 items-center justify-center gap-1", className)}>
      {BARS.map((h, i) => (
        <motion.span
          key={i}
          className="w-1 rounded-full bg-[#f26a2e]"
          initial={false}
          animate={active ? { height: [h * 0.4, h, h * 0.6, h * 0.9, h * 0.4] } : { height: Math.max(4, h * 0.25) }}
          transition={active ? { duration: 1.1 + (i % 5) * 0.12, repeat: Infinity, ease: "easeInOut" } : { duration: 0.3 }}
        />
      ))}
    </div>
  );
}
