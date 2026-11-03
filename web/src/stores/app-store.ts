"use client";
import { create } from "zustand";
import { toast } from "sonner";
import type { ActivityEntry, AppData, AppNotification, Bill, Firm, Party, Payment, Settings, StockItem, Trip, User } from "@/lib/types";
import { nowOnBusinessDay, setBusinessToday, uid } from "@/lib/clock";
import { api, errorMessage, type Snapshot } from "@/lib/api";

type DataSlice = Pick<AppData, "firm" | "users" | "parties" | "bills" | "payments" | "trips" | "stock" | "activity" | "notifications" | "series" | "settings">;

export interface AppState extends DataSlice {
  hydrated: boolean;
  currentUserId: string;
  // bills
  addBill: (bill: Bill) => void;
  updateBill: (no: string, patch: Partial<Bill>, changes?: { field: string; from: string; to: string }[]) => void;
  confirmBill: (no: string) => void;
  cancelBill: (no: string) => void;
  // money & parties
  addPayment: (p: Omit<Payment, "id">) => Payment;
  addParty: (p: Omit<Party, "id">) => Party;
  updateParty: (id: string, patch: Partial<Party>) => void;
  // transport & stock
  addTrip: (t: Omit<Trip, "id">) => Trip;
  updateTrip: (id: string, patch: Partial<Trip>) => void;
  updateStock: (id: string, patch: Partial<StockItem>) => void;
  // activity & notifications
  logActivity: (a: Omit<ActivityEntry, "id" | "seq" | "at"> & { at?: string }) => void;
  markNotification: (id: string, read?: boolean) => void;
  markAllRead: () => void;
  // settings
  updateSettings: (patch: Partial<Settings>) => void;
  updateFirm: (patch: Partial<Firm>) => void;
  addUser: (u: Omit<User, "id">) => void;
}

/** Empty until the first GET /sync (screens wait for `hydrated`). Settings mirror the server defaults. */
const emptyData = (): DataSlice => ({
  firm: { name: "", shortName: "", business: "", mandi: "", address: "", phone: "", licenceNo: "", financialYear: "", upiId: "", cashOpening: 0, upiOpening: 0 },
  users: [],
  parties: [],
  bills: [],
  payments: [],
  trips: [],
  stock: [],
  activity: [],
  notifications: [],
  series: { d7: [], d30: [], m12: [] },
  settings: {
    wakeWord: "Hey Munim",
    language: "hinglish",
    confirmBeforeSave: true,
    warnOverdue: true,
    readTotals: true,
    voiceOwnerOnly: false,
    aadhatPct: 2,
    mandiFeePct: 1,
    palledariPerQtl: 12,
    hamaliPerQtl: 10,
    weighingFlat: 150,
    defaultCreditDays: 15,
    defaultCreditLimit: 200000,
    autoReports: { daily: true, weekly: true, monthly: false },
    alerts: { due: true, limit: true, truck: true, report: true, stock: true },
    pdf: { paper: "a4", language: "english", showBalance: true, upiQr: true },
  },
});

/** Forget the previous user's firm (logout). */
export function clearAppData() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
  useAppStore.setState({ ...emptyData(), currentUserId: "", hydrated: false });
}

// ------------------------------------------------------------------ API mode: sync + write-through

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncing: Promise<void> | null = null;

function applySnapshot(s: Snapshot) {
  setBusinessToday(s.meta.today);
  useAppStore.setState({
    firm: s.firm,
    users: s.users,
    parties: s.parties,
    bills: s.bills,
    payments: s.payments,
    trips: s.trips,
    stock: s.stock,
    activity: s.activity,
    notifications: s.notifications,
    series: s.series,
    settings: s.settings,
    currentUserId: s.currentUserId,
    hydrated: true,
  });
}

/** Load the firm's data from the server now (304 = nothing changed). */
export async function syncNow(): Promise<void> {
  syncing ??= (async () => {
    try {
      // Never overwrite changes that are still on their way to the server.
      await writeQueue;
      const seq = writeSeq;
      const snap = await api.sync();
      if (seq !== writeSeq) {
        scheduleSync(100); // new writes started meanwhile: this snapshot may miss them
        return;
      }
      if (snap) applySnapshot(snap);
      else if (!useAppStore.getState().hydrated) useAppStore.setState({ hydrated: true });
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

/** Re-sync soon (several writes or live events in a burst become one fetch). */
export function scheduleSync(delay = 150) {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    syncNow().catch(() => undefined);
  }, delay);
}

/** Writes go to the server one at a time, in the order they happened on screen
 *  (e.g. "save the party's mobile number" must land before "create the udhaar bill",
 *  and "create draft" before "confirm"). */
let writeQueue: Promise<unknown> = Promise.resolve();
let writeSeq = 0;

/** Send a write to the server. The local change is already on screen; the next sync
 *  brings the server's truth (numbers, stock, activity). On failure the sync rolls it back. */
function remote(call: () => Promise<unknown>) {
  writeSeq += 1;
  writeQueue = writeQueue.then(() =>
    call()
      .then(() => scheduleSync())
      .catch((e) => {
        toast.error(errorMessage(e));
        scheduleSync(0);
      })
  );
}

/** Resolves when every write sent so far has reached the server. */
export const writesSettled = () => writeQueue;

/** Log types only the browser knows about; the server logs bills, payments, parties … itself. */
const CLIENT_LOG_KINDS = new Set(["share", "query", "report"]);
const PARTY_FIELDS = ["name", "alias", "type", "phone", "whatsapp", "city", "address", "gstin", "upiId", "creditLimit", "creditDays"] as const;
const FIRM_FIELDS = ["name", "shortName", "business", "mandi", "address", "phone", "licenceNo", "financialYear", "upiId", "cashOpening", "upiOpening"] as const;
const TRIP_FIELDS = ["vehicleNo", "status", "from", "to", "departure", "eta", "progress", "load", "qty", "billNo", "driver", "driverPhone", "freight", "freightPaid", "transporterId", "note"] as const;

function pick<T extends object>(obj: T, keys: readonly string[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const v = (obj as Record<string, unknown>)[k];
    if (v !== undefined && v !== "") out[k] = v;
  }
  return out;
}

// Business data is never stored in the browser: it always comes from the server.
export const useAppStore = create<AppState>()(
    (set, get) => ({
      ...emptyData(),
      hydrated: false,
      currentUserId: "",

      addBill: (bill) => {
        set((s) => ({ bills: [...s.bills, bill] }));
        remote(() => api.bills.create(bill));
      },
      updateBill: (no, patch, changes) => {
        const before = get().bills.find((b) => b.no === no);
        set((s) => ({
          bills: s.bills.map((b) =>
            b.no === no
              ? { ...b, ...patch, editedAt: nowOnBusinessDay(), history: [...(b.history ?? []), ...(changes ?? []).map((c) => ({ ...c, at: nowOnBusinessDay() }))] }
              : b
          ),
        }));
        remote(async () => {
          await api.bills.update(no, patch);
          if (patch.status === "saved" && before?.status === "draft") await api.bills.confirm(no);
        });
      },
      confirmBill: (no) => {
        set((s) => ({ bills: s.bills.map((b) => (b.no === no ? { ...b, status: "saved" } : b)) }));
        remote(() => api.bills.confirm(no));
      },
      cancelBill: (no) => {
        set((s) => ({ bills: s.bills.map((b) => (b.no === no ? { ...b, status: "cancelled" } : b)) }));
        remote(() => api.bills.cancel(no));
      },

      addPayment: (p) => {
        const payment = { ...p, id: uid("pay") };
        set((s) => ({ payments: [...s.payments, payment] }));
        remote(() => api.payments.create(payment));
        return payment;
      },
      addParty: (p) => {
        const party = { ...p, id: uid("p") };
        set((s) => ({ parties: [...s.parties, party] }));
        remote(() => api.parties.create(party));
        return party;
      },
      updateParty: (id, patch) => {
        set((s) => ({ parties: s.parties.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
        const fields = pick(patch, PARTY_FIELDS);
        const onlyPhone = Object.keys(fields).every((k) => k === "phone" || k === "whatsapp");
        if (onlyPhone && patch.phone) remote(() => api.parties.setPhone(id, patch.phone!));
        else if (Object.keys(fields).length) remote(() => api.parties.update(id, fields));
      },

      addTrip: (t) => {
        const trip = { ...t, id: uid("t") };
        set((s) => ({ trips: [trip, ...s.trips] }));
        remote(() => api.trips.create({ id: trip.id, ...pick(trip, TRIP_FIELDS) } as Trip));
        return trip;
      },
      updateTrip: (id, patch) => {
        set((s) => ({ trips: s.trips.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
        const fields = pick(patch, TRIP_FIELDS);
        if (Object.keys(fields).length) remote(() => api.trips.update(id, fields as Partial<Trip>));
      },
      updateStock: (id, patch) => {
        const item = get().stock.find((i) => i.id === id);
        set((s) => ({ stock: s.stock.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
        if (item && patch.rate !== undefined) remote(() => api.stock.rates({ [item.commodity]: Number(patch.rate) }));
      },

      logActivity: (a) => {
        set((s) => {
          const seq = Math.max(0, ...s.activity.map((x) => x.seq)) + 1;
          return { activity: [{ ...a, id: uid("a"), seq, at: a.at ?? nowOnBusinessDay() }, ...s.activity] };
        });
        if (CLIENT_LOG_KINDS.has(a.kind)) remote(() => api.activity.log({ kind: a.kind, title: a.title, detail: a.detail, status: a.status, quote: a.quote, href: a.href, source: a.source }));
      },
      markNotification: (id, read = true) => {
        set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read } : n)) }));
        if (read) remote(() => api.notifications.read([id]));
      },
      markAllRead: () => {
        set((s) => ({ notifications: s.notifications.map((n: AppNotification) => ({ ...n, read: true })) }));
        remote(() => api.notifications.read());
      },

      updateSettings: (patch) => {
        set((s) => ({ settings: { ...s.settings, ...patch } }));
        remote(() => api.settings.update(patch));
      },
      updateFirm: (patch) => {
        set((s) => ({ firm: { ...s.firm, ...patch } }));
        const fields = pick(patch, FIRM_FIELDS);
        if (Object.keys(fields).length) remote(() => api.firm.update(fields));
      },
      addUser: (u) => {
        set((s) => ({ users: [...s.users, { ...u, id: uid("u") }] }));
        remote(() => api.users.invite({ name: u.name, email: u.email, phone: u.phone, role: u.role }));
      },
    })
);

/** Lookups used across screens */
export const selectParty = (id?: string) => (s: AppState) => s.parties.find((p) => p.id === id);
export const selectBill = (no?: string) => (s: AppState) => s.bills.find((b) => b.no.toLowerCase() === no?.toLowerCase());
