export type AccountMode = "cash" | "upi" | "udhaar";
export type PayMode = "cash" | "upi";
export type PartyType = "buyer" | "kisan" | "supplier" | "transporter" | "labour";
export type BillKind = "sale" | "purchase";
export type BillStatus = "draft" | "saved" | "cancelled";
export type Source = "voice" | "manual" | "auto";

export interface Firm {
  name: string;
  shortName: string;
  business: string;
  mandi: string;
  address: string;
  phone: string;
  licenceNo: string;
  financialYear: string;
  upiId: string;
  cashOpening: number;
  upiOpening: number;
}

export interface User {
  id: string;
  name: string;
  initials: string;
  role: "owner" | "staff";
  roleLabel: string;
  phone: string;
  email: string;
  voice: boolean;
}

export interface Party {
  id: string;
  code: string;
  name: string;
  alias: string;
  type: PartyType;
  phone: string;
  whatsapp: string;
  city: string;
  address?: string;
  gstin?: string;
  creditLimit?: number;
  creditDays: number;
  upiId?: string;
  /** Opening balance carried in, positive = they owe us (Dr), negative = we owe them (Cr) */
  opening: number;
  openingDate: string;
  /** Due date of the opening balance (defaults to openingDate + creditDays) */
  openingDue?: string;
  openingNote?: string;
  since: string;
}

export interface BillItem {
  id: string;
  commodity: string;
  variety: string;
  bags: number;
  qty: number;
  rate: number;
}

export interface BillCharge {
  id: string;
  label: string;
  kind: "percent" | "perQtl" | "flat";
  value: number;
  /** +1 added to the bill (sale charges), -1 deducted (purchase deductions) */
  sign: 1 | -1;
}

export interface Bill {
  id: string;
  no: string;
  kind: BillKind;
  partyId: string;
  date: string;
  items: BillItem[];
  charges: BillCharge[];
  mode: AccountMode;
  /** For udhaar bills: part paid at the counter */
  paidNow?: number;
  paidNowMode?: PayMode;
  dueDate?: string;
  status: BillStatus;
  source: Source;
  vehicleNo?: string;
  notes?: string;
  upiRef?: string;
  createdBy: string;
  editedAt?: string;
  history?: { at: string; field: string; from: string; to: string }[];
}

export interface Payment {
  id: string;
  no: string;
  partyId?: string;
  date: string;
  amount: number;
  mode: PayMode;
  direction: "in" | "out";
  kind: "receipt" | "payment" | "expense";
  particulars: string;
  against?: string;
  source: Source;
}

export type TripStatus = "scheduled" | "loading" | "transit" | "delivered";

export interface Trip {
  id: string;
  vehicleNo: string;
  status: TripStatus;
  from: string;
  to: string;
  departure: string;
  eta: string;
  progress: number;
  load: string;
  qty: number;
  billNo?: string;
  driver: string;
  driverPhone: string;
  freight: number;
  freightPaid: "unpaid" | "paid-upi" | "paid-cash" | "buyer";
  transporterId?: string;
  note?: string;
}

export interface StockItem {
  id: string;
  commodity: string;
  hindi: string;
  variety: string;
  stockQty: number;
  avgCost: number;
  rate: number;
  rateChange: number;
  daysInGodown: number;
  avgDailySale: number;
}

export interface ActivityEntry {
  id: string;
  seq: number;
  at: string;
  source: Source;
  kind: "bill" | "purchase" | "update" | "query" | "payment" | "expense" | "transport" | "share" | "party" | "report" | "system";
  who: string;
  title: string;
  detail: string;
  quote?: string;
  status: "done" | "waiting" | "undone";
  href?: string;
}

export interface AppNotification {
  id: string;
  kind: "payment" | "transport" | "report" | "stock";
  tone: "danger" | "brand" | "neutral" | "success";
  tag: string;
  title: string;
  detail: string;
  at: string;
  href: string;
  action: string;
  read: boolean;
}

export interface SeriesPoint {
  label: string;
  sales: number;
  purchase: number;
  cash: number;
  upi: number;
  udhaar: number;
}

export interface Settings {
  wakeWord: string;
  language: "hinglish" | "hindi" | "english" | "punjabi";
  confirmBeforeSave: boolean;
  warnOverdue: boolean;
  readTotals: boolean;
  voiceOwnerOnly: boolean;
  aadhatPct: number;
  mandiFeePct: number;
  palledariPerQtl: number;
  hamaliPerQtl: number;
  weighingFlat: number;
  defaultCreditDays: number;
  defaultCreditLimit: number;
  autoReports: { daily: boolean; weekly: boolean; monthly: boolean };
  alerts: { due: boolean; limit: boolean; truck: boolean; report: boolean; stock: boolean };
  pdf: { paper: "a4" | "a5" | "thermal"; language: "english" | "hindi" | "both"; showBalance: boolean; upiQr: boolean };
}

/** Everything the app shows for one firm (GET /sync). */
export interface AppData {
  firm: Firm;
  users: User[];
  parties: Party[];
  bills: Bill[];
  payments: Payment[];
  trips: Trip[];
  stock: StockItem[];
  activity: ActivityEntry[];
  notifications: AppNotification[];
  series: { d7: SeriesPoint[]; d30: SeriesPoint[]; m12: SeriesPoint[] };
  settings: Settings;
}
