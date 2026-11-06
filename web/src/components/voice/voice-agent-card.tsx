"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useShallow } from "zustand/react/shallow";
import { Keyboard, Loader2, Mic, MicOff, PhoneOff, SendHorizontal, Sparkles } from "lucide-react";
import { useAgentStore } from "@/stores/agent-store";
import { useAppStore } from "@/stores/app-store";
import { Waveform } from "./waveform";
import { cn } from "@/lib/utils";

const EXAMPLES = ["Aaj ki sale batao", "Naya bill banao", "Ledger page dikhao"];

export function VoiceAgentCard({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { messages, status, interim, choices, conn, connError, micOn } = useAgentStore(
    useShallow((s) => ({ messages: s.messages, status: s.status, interim: s.interim, choices: s.choices, conn: s.conn, connError: s.connError, micOn: s.micOn }))
  );
  const { submit, toggleMic, disconnect, resetConversation } = useAgentStore.getState();
  const wakeWord = useAppStore((s) => s.settings.wakeWord);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, interim, choices.length]);

  const live = conn === "live";
  const statusLabel =
    conn === "connecting" ? "Connecting…" : !live ? "Offline" : status === "speaking" ? "Speaking" : status === "thinking" ? "Working…" : micOn ? "Listening" : "Mic off";
  const micLabel = conn === "connecting" ? "Connecting to Munim" : live && micOn ? "Mute the microphone" : "Start talking to Munim";

  return (
    <section aria-label="Voice agent" className={cn("flex min-w-0 flex-col gap-4 rounded-[26px] border border-hero-line bg-hero p-5 text-white sm:p-6", className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-[#2a2a2a] text-[#f58a57]">
            <Sparkles className="size-[18px]" />
          </span>
          <div>
            <div className="text-[15px] font-semibold">Munim · Voice agent</div>
            <div className="text-xs text-[#a8a8a8]">“{wakeWord}” · Hinglish · Hindi · English</div>
          </div>
        </div>
        <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-[#3a1e12] px-2.5 py-1.5 text-xs font-semibold text-[#f7a47c]">
          <span className={cn("size-[7px] rounded-full", live ? "bg-[#f26a2e]" : "bg-[#777]", (status !== "idle" || conn === "connecting") && "animate-pulse")} />
          {statusLabel}
        </span>
      </div>

      <div
        ref={listRef}
        aria-live="polite"
        className={cn(
          // Messages sit at the bottom, next to the mic (first child takes the free space above).
          "flex flex-1 flex-col gap-2.5 overflow-y-auto pr-1 no-scrollbar [&>*:first-child]:mt-auto",
          compact
            ? "max-h-[46vh] min-h-48"
            : // ≥ xl the card is sized by the dashboard grid: the chat fills it and scrolls instead of growing the row.
              "max-h-[340px] min-h-44 xl:max-h-none xl:min-h-60 xl:[contain:size]"
        )}
      >
        {messages.length === 0 && !interim && (
          <div className="flex flex-col gap-2.5 rounded-2xl bg-white/5 p-4 text-[13px] text-[#cfcfcf]">
            <p>Mic dabaiye aur boliye — bill, payment, khata ya koi bhi page. Munim aapke firm ke asli data se jawab dega.</p>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((c) => (
                <button key={c} type="button" onClick={() => submit(c)} className="cursor-pointer rounded-full border border-[#3a3a3a] px-3 py-1.5 text-xs text-[#e6e6e6] hover:border-[#f26a2e]">
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}
        <AnimatePresence initial={false}>
          {messages.map((m) => (
            <motion.div key={m.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn("flex max-w-[88%] flex-col gap-2", m.role === "user" ? "self-end" : "self-start")}>
              <div className={cn("px-3.5 py-2.5 text-[13px] leading-relaxed", m.role === "user" ? "rounded-[16px_16px_4px_16px] bg-[#2a2a2a]" : "rounded-[16px_16px_16px_4px] bg-white text-[#151515]")}>{m.text}</div>
            </motion.div>
          ))}
          {choices.length > 0 && (
            <motion.div key="choices" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-wrap gap-1.5 self-start">
              {choices.map((c) => (
                <button key={c} type="button" onClick={() => submit(c)} className="cursor-pointer rounded-full border border-[#3a3a3a] px-3 py-1.5 text-xs text-[#e6e6e6] hover:border-[#f26a2e]">
                  {c}
                </button>
              ))}
            </motion.div>
          )}
          {status === "thinking" && (
            <motion.div key="thinking" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-1 self-start rounded-2xl bg-white/10 px-3.5 py-3" aria-label="Munim is working">
              {[0, 1, 2].map((i) => (
                <motion.span key={i} className="size-1.5 rounded-full bg-white/70" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        {interim && <div className="self-end rounded-2xl bg-[#2a2a2a]/60 px-3.5 py-2 text-[13px] text-white/70 italic">{interim}…</div>}
      </div>

      <Waveform active={live && (status === "listening" || status === "speaking")} className="mt-auto pt-2" />

      <div className="flex items-center justify-center gap-4">
        <button type="button" aria-label="Type a command" aria-pressed={typing} onClick={() => setTyping((t) => !t)} className="flex size-12 cursor-pointer items-center justify-center rounded-full bg-[#2a2a2a] hover:bg-[#333]">
          <Keyboard className="size-[18px]" />
        </button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          aria-label={micLabel}
          aria-pressed={live && micOn}
          disabled={conn === "connecting"}
          onClick={() => void toggleMic()}
          className="relative flex size-[72px] cursor-pointer items-center justify-center rounded-full border-[6px] border-[#3a1e12] bg-primary disabled:cursor-wait"
        >
          {live && micOn && status === "listening" && <motion.span className="absolute inset-0 rounded-full bg-primary" animate={{ scale: [1, 1.45], opacity: [0.5, 0] }} transition={{ duration: 1.4, repeat: Infinity }} />}
          {conn === "connecting" ? <Loader2 className="relative size-7 animate-spin" /> : live && micOn ? <MicOff className="relative size-7" /> : <Mic className="relative size-7" />}
        </motion.button>
        {live ? (
          <button type="button" aria-label="End the conversation with Munim" onClick={disconnect} className="flex size-12 cursor-pointer items-center justify-center rounded-full bg-[#2a2a2a] text-[#f7a47c] hover:bg-[#333]">
            <PhoneOff className="size-[18px]" />
          </button>
        ) : (
          <button type="button" aria-label="Clear the conversation" onClick={resetConversation} className="flex size-12 cursor-pointer items-center justify-center rounded-full bg-[#2a2a2a] text-xs font-semibold hover:bg-[#333]">
            New
          </button>
        )}
      </div>

      {connError && <p className="text-center text-xs text-[#f7a47c]">{connError}</p>}

      <AnimatePresence>
        {typing && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={(e) => {
              e.preventDefault();
              submit(draft);
              setDraft("");
            }}
            className="flex items-center gap-2 overflow-hidden"
          >
            <label htmlFor="agent-input" className="sr-only">Command</label>
            <input
              id="agent-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. Ramesh ko 40 quintal gehun 2450 pe udhaar"
              className="h-11 min-w-0 flex-1 rounded-full border border-[#3a3a3a] bg-[#1f1f1f] px-4 text-sm text-white outline-none placeholder:text-[#8a8a8a] focus:border-[#f26a2e]"
            />
            <button type="submit" aria-label="Send command" className="flex size-11 cursor-pointer items-center justify-center rounded-full bg-primary">
              <SendHorizontal className="size-[18px]" />
            </button>
          </motion.form>
        )}
      </AnimatePresence>
    </section>
  );
}
