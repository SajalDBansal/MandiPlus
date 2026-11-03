/**
 * Client for the MandiKhata backend (server/, FastAPI).
 *
 * Login, data and every write go to NEXT_PUBLIC_API_BASE (default http://localhost:8010).
 *
 * Tokens: the short-lived access token lives only in memory; the refresh token is an
 * httpOnly cookie set by the API (so `credentials: "include"` on every call).
 */
import type { ActivityEntry, Bill, Party, Payment, Settings, Trip, User } from "@/lib/types";

export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8010").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
    public data: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

export const session = {
  get token() {
    return accessToken;
  },
  set(token: string | null) {
    accessToken = token;
  },
};

async function raw(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  return fetch(`${API_BASE}${path}`, { ...init, headers, credentials: "include" });
}

async function toError(res: Response): Promise<ApiError> {
  let body: { error?: { message?: string; code?: string; data?: Record<string, unknown> } } = {};
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const e = body.error ?? {};
  return new ApiError(e.message ?? `${res.status} ${res.statusText}`, res.status, e.code ?? "error", e.data ?? {});
}

/** One refresh at a time; true when a new access token was obtained. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, { method: "POST", credentials: "include" });
      if (!res.ok) return false;
      const out = (await res.json()) as AuthResult;
      accessToken = out.accessToken;
      lastUser = out.user;
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

let lastUser: ApiUser | null = null;
export const currentUser = () => lastUser;

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  let res: Response;
  try {
    res = await raw(path, init);
  } catch {
    throw new ApiError("Can't reach the server. Check your internet or that the API is running.", 0, "offline");
  }
  if (res.status === 401 && retry && !path.startsWith("/auth/")) {
    if (await refreshSession()) return request<T>(path, init, false);
  }
  if (res.status === 304) return undefined as T;
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

const post = <T>(path: string, body?: unknown, headers?: HeadersInit) => request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body), headers });
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: "PATCH", body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) => request<T>(path, { method: "PUT", body: JSON.stringify(body) });

// ------------------------------------------------------------------ types
export interface ApiUser extends User {
  firmId: string;
}
export interface AuthResult {
  accessToken: string;
  expiresIn: number;
  user: ApiUser;
}
export interface OtpSent {
  sent: true;
  email: string;
  expiresIn: number;
  resendIn: number;
  /** Only when the server runs with DEV_EXPOSE_OTP=true (development) */
  devCode?: string;
}
export interface Snapshot {
  meta: { today: string; version: number; note: string };
  currentUserId: string;
  firm: import("@/lib/types").Firm;
  users: User[];
  parties: Party[];
  bills: Bill[];
  payments: Payment[];
  trips: Trip[];
  stock: import("@/lib/types").StockItem[];
  activity: ActivityEntry[];
  notifications: import("@/lib/types").AppNotification[];
  series: import("@/lib/types").AppData["series"];
  settings: Settings;
}

// ------------------------------------------------------------------ endpoints
let syncTag: string | null = null;

export const api = {
  auth: {
    signupStart: (b: { name: string; email: string; phone: string; acceptTerms: boolean; firmName?: string; mandi?: string }) => post<OtpSent>("/auth/signup/start", b),
    signupVerify: async (email: string, code: string) => {
      const out = await post<AuthResult>("/auth/signup/verify", { email, code });
      accessToken = out.accessToken;
      lastUser = out.user;
      return out;
    },
    loginStart: (identifier: string) => post<OtpSent>("/auth/login/start", { identifier }),
    loginVerify: async (identifier: string, code: string) => {
      const out = await post<AuthResult>("/auth/login/verify", { identifier, code });
      accessToken = out.accessToken;
      lastUser = out.user;
      return out;
    },
    logout: async () => {
      try {
        await post("/auth/logout");
      } finally {
        accessToken = null;
        lastUser = null;
        syncTag = null;
      }
    },
  },

  /** Whole-firm snapshot in the store's shapes. null = unchanged since the last call (304). */
  sync: async (): Promise<Snapshot | null> => {
    const headers: HeadersInit = syncTag ? { "If-None-Match": syncTag } : {};
    let res = await raw("/sync", { headers });
    if (res.status === 401 && (await refreshSession())) res = await raw("/sync", { headers });
    if (res.status === 304) return null;
    if (!res.ok) throw await toError(res);
    syncTag = res.headers.get("ETag");
    return res.json() as Promise<Snapshot>;
  },

  bills: {
    create: (b: Bill) =>
      post<Bill>(
        "/bills",
        {
          id: b.id,
          no: b.no,
          kind: b.kind,
          partyId: b.partyId,
          date: b.date,
          items: b.items.map(({ commodity, variety, bags, qty, rate }) => ({ commodity, variety, bags: Number(bags) || 0, qty: Number(qty), rate: Number(rate) })),
          charges: b.charges.map(({ label, kind, value, sign }) => ({ label, kind, value: Number(value) || 0, sign })),
          mode: b.mode,
          paidNow: b.paidNow || undefined,
          paidNowMode: b.paidNow ? b.paidNowMode : undefined,
          dueDate: b.dueDate,
          status: b.status === "cancelled" ? "saved" : b.status,
          upiRef: b.upiRef,
          vehicleNo: b.vehicleNo,
          notes: b.notes,
          source: b.source,
        },
        { "Idempotency-Key": b.id }
      ),
    update: (no: string, p: Partial<Bill>) =>
      patch<Bill>(`/bills/${encodeURIComponent(no)}`, {
        ...(p.partyId ? { partyId: p.partyId } : {}),
        ...(p.items ? { items: p.items.map(({ commodity, variety, bags, qty, rate }) => ({ commodity, variety, bags: Number(bags) || 0, qty: Number(qty), rate: Number(rate) })) } : {}),
        ...(p.charges ? { charges: p.charges.map(({ label, kind, value, sign }) => ({ label, kind, value: Number(value) || 0, sign })) } : {}),
        ...(p.mode ? { mode: p.mode } : {}),
        ...("paidNow" in p ? { paidNow: p.paidNow || null } : {}),
        ...(p.paidNowMode ? { paidNowMode: p.paidNowMode } : {}),
        ...(p.dueDate ? { dueDate: p.dueDate } : {}),
        ...("upiRef" in p ? { upiRef: p.upiRef } : {}),
        ...("vehicleNo" in p ? { vehicleNo: p.vehicleNo } : {}),
        ...("notes" in p ? { notes: p.notes } : {}),
      }),
    confirm: (no: string) => post<Bill>(`/bills/${encodeURIComponent(no)}/confirm`),
    cancel: (no: string, reason = "") => post<Bill>(`/bills/${encodeURIComponent(no)}/cancel`, { reason }),
  },
  payments: {
    create: (p: Payment) =>
      post<Payment>("/payments", { id: p.id, no: p.no, partyId: p.partyId, amount: p.amount, mode: p.mode, direction: p.direction, kind: p.kind, particulars: p.particulars, against: p.against, date: p.date, source: p.source }, { "Idempotency-Key": p.id }),
  },
  parties: {
    create: (p: Party) =>
      post<Party>("/parties", {
        id: p.id,
        code: p.code,
        name: p.name,
        alias: p.alias,
        type: p.type,
        phone: p.phone || undefined,
        whatsapp: p.whatsapp || undefined,
        city: p.city,
        address: p.address,
        gstin: p.gstin,
        upiId: p.upiId,
        creditLimit: p.creditLimit,
        creditDays: p.creditDays,
        opening: p.opening,
        openingDate: p.openingDate,
        openingNote: p.openingNote,
      }),
    update: (id: string, p: Partial<Party>) => patch<Party>(`/parties/${encodeURIComponent(id)}`, p),
    setPhone: (id: string, phone: string) => put<Party>(`/parties/${encodeURIComponent(id)}/phone`, { phone }),
  },
  trips: {
    create: (t: Trip) => post<Trip>("/trips", t),
    update: (id: string, t: Partial<Trip>) => patch<Trip>(`/trips/${encodeURIComponent(id)}`, t),
  },
  stock: { rates: (rates: Record<string, number>) => put("/stock/rates", { rates }) },
  settings: { update: (p: Partial<Settings>) => patch<Settings>("/settings", p) },
  firm: { update: (p: Record<string, unknown>) => patch("/firm", p) },
  users: { invite: (u: { name: string; email: string; phone: string; role: string }) => post("/users", u) },
  notifications: { read: (ids?: string[]) => post("/notifications/read", ids ? { ids } : {}) },
  activity: { log: (a: Pick<ActivityEntry, "kind" | "title" | "detail" | "status"> & { quote?: string; href?: string; source?: string }) => post("/activity", a) },
  agent: { token: () => post<{ token: string; url: string; room: string; uiTopic: string; rpcMethod: string }>("/agent/token") },
  eventsUrl: () => `${API_BASE}/events?token=${encodeURIComponent(accessToken ?? "")}`,
};

/** A readable message for toasts. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
