"use client";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Mic } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { VoiceAgentCard } from "./voice-agent-card";
import { AiWorkPanel } from "./ai-work-panel";
import { useAgentStore } from "@/stores/agent-store";

/** Floating "Ask Munim" button — the voice agent on every screen except the dashboard. */
export function VoiceDock() {
  const pathname = usePathname();
  const open = useAgentStore((s) => s.dockOpen);
  const setOpen = useAgentStore((s) => s.setDockOpen);
  if (pathname === "/dashboard") return null;
  return (
    <>
      <motion.button
        type="button"
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        whileHover={{ scale: 1.04 }}
        whileTap={{ scale: 0.96 }}
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex h-14 cursor-pointer items-center gap-2.5 rounded-full bg-hero p-2 text-sm font-semibold text-white shadow-xl ring-1 ring-hero-line sm:right-6 sm:pr-5 lg:right-6 lg:bottom-6"
        aria-label="Ask Munim, the voice agent"
      >
        <span className="flex size-10 items-center justify-center rounded-full bg-primary">
          <Mic className="size-5" />
        </span>
        <span className="hidden sm:inline">Ask Munim</span>
      </motion.button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-[min(560px,100vw)] max-w-none gap-4 overflow-y-auto bg-shell p-4 sm:p-5">
          <SheetTitle className="sr-only">Munim voice agent</SheetTitle>
          <SheetDescription className="sr-only">Talk or type a command; the AI work panel shows the result.</SheetDescription>
          <VoiceAgentCard compact className="mt-8" />
          <AiWorkPanel />
        </SheetContent>
      </Sheet>
    </>
  );
}
