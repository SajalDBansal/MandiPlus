const inrFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const qtyFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** ₹1,01,420 */
export function inr(n: number, opts: { sign?: boolean } = {}) {
  const v = Math.round(n);
  const s = `₹${inrFmt.format(Math.abs(v))}`;
  if (opts.sign) return v < 0 ? `− ${s}` : `+ ${s}`;
  return v < 0 ? `−${s}` : s;
}

/** Plain number with Indian grouping: 1,01,420 */
export function num(n: number) {
  return inrFmt.format(Math.round(n));
}

/** ₹4.82L / ₹1.2Cr / ₹9,647 */
export function inrShort(n: number) {
  const a = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)}Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)}L`;
  return `${sign}₹${inrFmt.format(Math.round(a))}`;
}

export function lakh(n: number, digits = 1) {
  return `${(n / 1e5).toFixed(digits)}L`;
}

export function qty(n: number) {
  return `${qtyFmt.format(n)} qtl`;
}

export function pct(n: number) {
  return `${Math.round(n)}%`;
}

const dShort = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });
const dLong = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const dWeek = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });
const tFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const t12 = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

const toDate = (d: string | Date) => (typeof d === "string" ? new Date(d.length === 10 ? `${d}T00:00:00+05:30` : d) : d);

export const fmtDate = (d: string | Date) => dShort.format(toDate(d));
export const fmtDateLong = (d: string | Date) => dLong.format(toDate(d));
export const fmtWeekday = (d: string | Date) => dWeek.format(toDate(d));
export const fmtTime = (d: string | Date) => tFmt.format(toDate(d));
export const fmtTime12 = (d: string | Date) => t12.format(toDate(d));

/** YYYY-MM-DD in India time */
export function isoDay(d: string | Date) {
  if (typeof d === "string" && d.length === 10) return d;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(toDate(d));
  return parts;
}

export function addDays(day: string, n: number) {
  const x = new Date(`${day}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  return Math.round((new Date(`${isoDay(to)}T00:00:00Z`).getTime() - new Date(`${isoDay(from)}T00:00:00Z`).getTime()) / 86400000);
}

export function initials(name: string) {
  return name
    .replace(/&/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** Indian-style number to words (for bill PDFs). */
export function amountInWords(amount: number) {
  const n = Math.round(amount);
  if (n === 0) return "Rupees Zero only";
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (x: number) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? " " + ones[x % 10] : ""}`);
  const three = (x: number) => (x >= 100 ? `${ones[Math.floor(x / 100)]} Hundred${x % 100 ? " " + two(x % 100) : ""}` : two(x));
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  const lakhs = Math.floor((n % 1e7) / 1e5);
  const thousand = Math.floor((n % 1e5) / 1e3);
  const rest = n % 1e3;
  if (crore) parts.push(`${two(crore)} Crore`);
  if (lakhs) parts.push(`${two(lakhs)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (rest) parts.push(three(rest));
  return `Rupees ${parts.join(" ")} only`;
}
