"use client";
import { create } from "zustand";
import { toast } from "sonner";
import { scheduleSync, useAppStore } from "@/stores/app-store";
import { nowOnBusinessDay, uid } from "@/lib/clock";
import { errorMessage } from "@/lib/api";
import type { DayRange } from "@/lib/range";
import * as munim from "@/lib/munim";

export type PanelTab = "bill" | "update" | "share" | "outstanding" | "today" | "trucks" | "activity";
export type AgentStatus = "idle" | "listening" | "thinking" | "speaking";
export type Connection = "off" | "connecting" | "live";

export interface ChatMessage {
  id: string;
  role: "user" | "agent";
  text: string;
  at: string;
}

export interface TaskStep {
  label: string;
  state: "done" | "active" | "pending";
}

export interface AgentTask {
  id: string;
  title: string;
  steps: TaskStep[];
  billNo?: string;
  partyId?: string;
  update?: { billNo: string; changes: { field: string; from: string; to: string }[]; before: number; after: number };
  share?: { kind: "bill" | "report" | "statement"; billNo?: string; partyId?: string; report?: "sale" | "purchase" };
  /**
   * Period for the task's PDF: statements / reminders (none = full khata) and
   * sales / purchase reports (none = today).
   */
  statementRange?: DayRange;
}

export interface PhoneRequest {
  partyId: string;
  partyName: string;
  reason: string;
  title: string;
  message: string;
  error?: string;
}

type PartyRef = { id: string; name: string };
type Period = { from: string; to: string; preset?: string } | null;

/** UI events Munim sends on the "munim.ui" topic (server: mandikhata/agent/brain.py). */
export type AgentUiEvent =
  | { type: "navigate"; href: string; label?: string }
  | { type: "request_phone"; party: PartyRef; reason: string; title: string; message: string }
  | { type: "phone_error"; message: string }
  | { type: "phone_saved"; party: PartyRef & { phone: string } }
  | { type: "dismiss_phone" }
  | { type: "panel"; tab: string; period?: Period }
  | { type: "bill"; bill: { no: string; kind: "sale" | "purchase"; partyId?: string; party?: PartyRef; status?: string }; awaiting: "confirm" | null; changes?: string }
  | { type: "saved"; entity: "bill" | "payment" | "party"; ref: string }
  | { type: "bill_cancelled"; ref: string }
  | { type: "ask"; question: "payment" | "confirm_payment" | "new_party"; options?: string[]; party?: PartyRef; name?: string }
  | { type: "choose_party"; options: PartyRef[] }
  | { type: "outstanding"; partyId: string }
  | { type: "open_whatsapp"; url: string; text?: string; ref?: string; kind?: "bill" | "statement" | "report"; partyId?: string; period?: Period }
  | { type: "toast"; text: string; tone?: "danger" | "info" };

/** 10-digit Indian mobile (6–9 first), or "" — same rule as the server. */
export function normalizePhone(raw?: string | null): string {
  let d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}

interface AgentState {
  conn: Connection;
  connError: string | null;
  micOn: boolean;
  status: AgentStatus;
  /** What the person is saying right now (not final yet). */
  interim: string;
  messages: ChatMessage[];
  /** Quick replies for Munim's latest question. */
  choices: string[];
  tab: PanelTab;
  task: AgentTask | null;
  /** Udhaar needs the party's mobile number: the AI panel shows a number form while this is set. */
  phoneRequest: PhoneRequest | null;
  navigateTo: string | null;
  /** The "Ask Munim" sheet on pages other than the dashboard. */
  dockOpen: boolean;

  connect: (opts?: { mic?: boolean }) => Promise<void>;
  disconnect: () => void;
  toggleMic: () => Promise<void>;
  /** Talk to Munim: opens the sheet (off the dashboard), connects and turns the mic on. */
  openAndListen: () => void;
  /** A typed command (or a quick reply). */
  submit: (text: string) => void;
  confirm: () => void;
  cancel: () => void;
  submitPhone: (phone: string) => void;
  dismissPhone: () => void;
  applyAgentEvent: (event: AgentUiEvent) => void;
  setTab: (t: PanelTab) => void;
  setDockOpen: (open: boolean) => void;
  clearNavigate: () => void;
  resetConversation: () => void;
  setStatementRange: (r: DayRange | undefined) => void;
}

const steps = (labels: string[], activeIndex = labels.length): TaskStep[] =>
  labels.map((label, i) => ({ label, state: i < activeIndex ? "done" : i === activeIndex ? "active" : "pending" }));

const TABS: PanelTab[] = ["bill", "update", "share", "outstanding", "today", "trucks", "activity"];
const IDLE_MS = 3 * 60_000; // hang up after 3 quiet minutes (agent minutes cost money)

const partyName = (id?: string) => useAppStore.getState().parties.find((p) => p.id === id)?.name ?? "";
const toRange = (p?: Period): DayRange | undefined => (p ? ({ from: p.from, to: p.to, preset: p.preset ?? "custom" } as DayRange) : undefined);

export const useAgentStore = create<AgentState>()((set, get) => {
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const touch = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (get().conn === "live" && get().status !== "speaking") {
        get().disconnect();
        note("Munim ne call band kar di (3 minute se koi baat nahi). Mic dabaiye, phir se baat karein.");
      }
    }, IDLE_MS);
  };

  const push = (m: Omit<ChatMessage, "at">) => set((s) => ({ messages: [...s.messages.filter((x) => x.id !== m.id), { ...m, at: nowOnBusinessDay() }].slice(-40) }));
  const upsert = (m: Omit<ChatMessage, "at">) =>
    set((s) => {
      const i = s.messages.findIndex((x) => x.id === m.id);
      if (i === -1) return { messages: [...s.messages, { ...m, at: nowOnBusinessDay() }].slice(-40) };
      const messages = s.messages.slice();
      messages[i] = { ...messages[i], text: m.text };
      return { messages };
    });
  /** A line from the app itself (connection problems), shown as Munim's. */
  const note = (text: string) => push({ id: uid("m"), role: "agent", text });

  const handlers: munim.MunimHandlers = {
    onUiEvent: (e) => {
      touch();
      get().applyAgentEvent(e as unknown as AgentUiEvent);
    },
    onTranscript: (t) => {
      touch();
      if (t.role === "user") {
        if (!t.final) return set({ interim: t.text });
        set({ interim: "", choices: [] });
        if (t.text.trim()) push({ id: `seg-${t.id}`, role: "user", text: t.text.trim() });
        return;
      }
      if (t.text.trim()) upsert({ id: `seg-${t.id}`, role: "agent", text: t.text.trim() });
    },
    onAgentPhase: (phase) => {
      const micOn = get().micOn;
      set({ status: phase === "speaking" ? "speaking" : phase === "thinking" || phase === "initializing" ? "thinking" : micOn ? "listening" : "idle" });
    },
    onDisconnected: () => {
      if (idleTimer) clearTimeout(idleTimer);
      set({ conn: "off", micOn: false, status: "idle", interim: "" });
    },
  };

  const ensureConnected = async (mic: boolean) => {
    const st = get();
    if (st.conn === "live") {
      if (mic && !st.micOn) {
        await munim.setMic(true);
        set({ micOn: true, status: st.status === "idle" ? "listening" : st.status });
      }
      return;
    }
    set({ conn: "connecting", connError: null, status: "thinking" });
    try {
      await munim.connect(handlers);
      munim.setMuted(!useAppStore.getState().settings.readTotals);
      set({ conn: "live" });
      if (mic) {
        await munim.setMic(true);
        set({ micOn: true });
      }
      set({ status: mic ? "listening" : "idle" });
      touch();
    } catch (e) {
      const msg = (e as DOMException)?.name === "NotAllowedError" ? "Microphone permission was denied. Allow it in the browser's site settings, or type your command." : errorMessage(e);
      set({ conn: munim.isConnected() ? "live" : "off", connError: msg, status: "idle", micOn: false });
      throw e;
    }
  };

  /** Send an action to Munim; failures show in the chat. */
  const send = async (payload: Record<string, unknown>) => {
    try {
      await ensureConnected(false);
      set({ status: "thinking" });
      touch();
      const r = await munim.action(payload);
      if (!r.ok) {
        if (r.error) note(`Munim: ${r.error}`);
        set({ status: "idle" }); // a refused action is not spoken, so no agent state change will reset it
      }
    } catch (e) {
      if (!get().connError) note(`Munim tak baat nahi pahunchi — ${errorMessage(e)}`);
      set({ status: "idle" });
    }
  };

  const applyAgentEvent = (e: AgentUiEvent) => {
    switch (e.type) {
      case "navigate":
        set({ navigateTo: e.href, dockOpen: false });
        break;
      case "request_phone":
        set({
          phoneRequest: { partyId: e.party.id, partyName: e.party.name, reason: e.reason, title: e.title, message: e.message },
          tab: "bill",
          dockOpen: true,
          task: { id: uid("task"), title: `Mobile number needed · ${e.party.name}`, steps: steps(["Understood: bill", "Party matched", "Mobile number", "Draft"], 2), partyId: e.party.id },
        });
        break;
      case "phone_error":
        set((s) => (s.phoneRequest ? { phoneRequest: { ...s.phoneRequest, error: e.message } } : {}));
        break;
      case "phone_saved":
        set({ phoneRequest: null });
        scheduleSync(0);
        break;
      case "dismiss_phone":
        set({ phoneRequest: null });
        break;
      case "panel": {
        const tab = TABS.includes(e.tab as PanelTab) ? (e.tab as PanelTab) : "activity";
        const range = toRange(e.period);
        const titles: Partial<Record<PanelTab, string>> = { today: "Today’s summary", trucks: "Trucks today", outstanding: "Outstanding" };
        set((s) => ({
          tab,
          task: tab === "bill" ? s.task : { id: uid("task"), title: titles[tab] ?? s.task?.title ?? "Munim", steps: [], partyId: tab === "outstanding" ? s.task?.partyId : undefined, statementRange: range },
        }));
        break;
      }
      case "bill": {
        const partyId = e.bill.partyId ?? e.bill.party?.id;
        const kind = e.bill.kind === "sale" ? "sale bill" : "purchase";
        const draft = e.awaiting === "confirm";
        set({
          tab: "bill",
          choices: draft ? ["Haan, save karo", "Nahi, cancel"] : [],
          task: {
            id: uid("task"),
            title: `${draft ? "Draft" : "Updated"} ${kind} ${e.bill.no} · ${e.bill.party?.name ?? partyName(partyId)}`,
            steps: steps([`Understood: ${kind}`, "Party matched", "Balance checked", "Bill drafted", draft ? "Awaiting confirm" : "Saved"], draft ? 4 : 5),
            billNo: e.bill.no,
            partyId,
          },
        });
        scheduleSync(0);
        break;
      }
      case "saved":
        if (e.entity === "bill")
          set((s) => ({
            choices: ["Bill WhatsApp karo"],
            task: s.task && s.task.billNo === e.ref ? { ...s.task, title: s.task.title.replace(/^Draft|^Updated/, "Saved"), steps: s.task.steps.map((x) => ({ ...x, state: "done" as const })) } : s.task,
          }));
        else set({ choices: [] });
        scheduleSync(0);
        break;
      case "bill_cancelled":
        set({ task: null, tab: "activity", choices: [] });
        scheduleSync(0);
        break;
      case "ask":
        if (e.question === "payment")
          set({
            choices: ["Cash", "UPI", "Udhaar"],
            tab: "bill",
            task: e.party ? { id: uid("task"), title: `Bill for ${e.party.name}`, steps: steps(["Understood: bill", "Party matched", "Rate found", "Payment mode", "Draft"], 3), partyId: e.party.id } : get().task,
          });
        else if (e.question === "new_party") set({ choices: ["Haan, bana do", "Nahi"], tab: "bill", task: { id: uid("task"), title: `New party · ${e.name ?? ""}`, steps: steps(["Understood: bill", "New party?", "Draft"], 1) } });
        else set({ choices: ["Haan", "Nahi"], tab: "outstanding", task: e.party ? { id: uid("task"), title: `Payment · ${e.party.name}`, steps: [], partyId: e.party.id } : get().task });
        break;
      case "choose_party":
        set({ choices: e.options.map((o) => o.name) });
        break;
      case "outstanding":
        set({ tab: "outstanding", task: { id: uid("task"), title: `Outstanding: ${partyName(e.partyId)}`, steps: steps(["Understood: outstanding", "Party matched", "Khata checked"]), partyId: e.partyId } });
        break;
      case "open_whatsapp": {
        const kind = e.kind ?? (e.ref ? "bill" : "report");
        const partyId = e.partyId ?? useAppStore.getState().bills.find((b) => b.no === e.ref)?.partyId;
        set({
          tab: "share",
          task: {
            id: uid("task"),
            title: kind === "bill" ? `Sending ${e.ref} on WhatsApp` : kind === "statement" ? `Statement for ${partyName(partyId)}` : "Sales report",
            steps: steps(["Understood: share", "PDF created", "WhatsApp ready", "You tap Send"], 3),
            billNo: e.ref,
            partyId,
            share: { kind, billNo: e.ref, partyId, report: kind === "report" ? "sale" : undefined },
            statementRange: toRange(e.period),
          },
        });
        break;
      }
      case "toast":
        if (e.tone === "danger") toast.error(e.text);
        else toast.message(e.text);
        break;
    }
  };

  return {
    conn: "off",
    connError: null,
    micOn: false,
    status: "idle",
    interim: "",
    messages: [],
    choices: [],
    tab: "bill",
    task: null,
    phoneRequest: null,
    navigateTo: null,
    dockOpen: false,

    connect: async ({ mic = true } = {}) => {
      try {
        await ensureConnected(mic);
      } catch {
        /* connError is shown on the card */
      }
    },
    disconnect: () => {
      if (idleTimer) clearTimeout(idleTimer);
      void munim.disconnect();
      set({ conn: "off", micOn: false, status: "idle", interim: "" });
    },
    toggleMic: async () => {
      const st = get();
      if (st.conn === "live" && st.micOn) {
        await munim.setMic(false).catch(() => undefined);
        set({ micOn: false, status: st.status === "listening" ? "idle" : st.status, interim: "" });
        return;
      }
      await get().connect({ mic: true });
    },
    openAndListen: () => {
      set({ dockOpen: true });
      void get().connect({ mic: true });
    },
    submit: (text) => {
      const clean = text.trim();
      if (!clean) return;
      push({ id: uid("m"), role: "user", text: clean });
      set({ choices: [], interim: "" });
      void send({ action: "say", text: clean });
    },
    confirm: () => {
      set({ choices: [] });
      void send({ action: "confirm" });
    },
    cancel: () => {
      set({ choices: [] });
      void send({ action: "cancel" });
    },
    submitPhone: (raw) => {
      const req = get().phoneRequest;
      if (!req) return;
      const phone = normalizePhone(raw);
      if (!phone) {
        set({ phoneRequest: { ...req, error: "Enter a valid 10-digit mobile number (starts with 6–9)" } });
        return;
      }
      set({ phoneRequest: { ...req, error: undefined } });
      push({ id: uid("m"), role: "user", text: `Mobile: ${phone.slice(0, 5)} ${phone.slice(5)}` });
      void send({ action: "submit_phone", phone, partyId: req.partyId });
    },
    dismissPhone: () => {
      if (!get().phoneRequest) return;
      set({ phoneRequest: null, task: null });
      void send({ action: "dismiss_phone" });
    },
    applyAgentEvent,
    setTab: (tab) => set({ tab }),
    setDockOpen: (dockOpen) => set({ dockOpen }),
    clearNavigate: () => set({ navigateTo: null }),
    setStatementRange: (r) => set((s) => (s.task ? { task: { ...s.task, statementRange: r } } : {})),
    resetConversation: () => set({ messages: [], choices: [], task: null, phoneRequest: null, tab: "bill", interim: "", connError: null }),
  };
});
