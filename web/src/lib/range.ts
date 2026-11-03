import { addDays, daysBetween, fmtDate, fmtDateLong, isoDay } from "./format";

/** An inclusive range of business days (YYYY-MM-DD, India time). */
export interface DaySpan {
  from: string;
  to: string;
}

export type PresetId = "today" | "yesterday" | "7d" | "30d" | "month" | "lastMonth" | "fy" | "all" | "custom";

export interface DayRange extends DaySpan {
  preset: PresetId;
}

export const PRESETS: { id: Exclude<PresetId, "custom">; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "month", label: "This month" },
  { id: "lastMonth", label: "Last month" },
  { id: "fy", label: "This FY" },
  { id: "all", label: "All time" },
];

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;

/** Indian financial year starts on 1 April. */
const fyStart = (day: string) => {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  return `${m >= 4 ? y : y - 1}-04-01`;
};

/**
 * Resolve a preset against the business date. `min` is the earliest day with
 * data; it is used for "All time" and to clamp the other presets.
 */
export function presetRange(id: Exclude<PresetId, "custom">, today: string, min?: string): DayRange {
  let from = today;
  let to = today;
  switch (id) {
    case "yesterday":
      from = to = addDays(today, -1);
      break;
    case "7d":
      from = addDays(today, -6);
      break;
    case "30d":
      from = addDays(today, -29);
      break;
    case "month":
      from = monthStart(today);
      break;
    case "lastMonth": {
      to = addDays(monthStart(today), -1);
      from = monthStart(to);
      break;
    }
    case "fy":
      from = fyStart(today);
      break;
    case "all":
      from = min && min < today ? min : today;
      break;
  }
  return { from, to, preset: id };
}

export const customRange = (from: string, to: string): DayRange => (from <= to ? { from, to, preset: "custom" } : { from: to, to: from, preset: "custom" });

/** Is this timestamp / day inside the range (inclusive)? */
export function inSpan(date: string, span: DaySpan) {
  const d = isoDay(date);
  return d >= span.from && d <= span.to;
}

export const spanDays = (span: DaySpan) => daysBetween(span.from, span.to) + 1;
export const isSingleDay = (span: DaySpan) => span.from === span.to;

/** Human label, e.g. "Today", "Last 7 days", "14 Nov – 21 Nov". */
export function rangeLabel(r: DayRange, today: string) {
  if (r.preset !== "custom") return PRESETS.find((p) => p.id === r.preset)!.label;
  if (isSingleDay(r)) {
    if (r.from === today) return "Today";
    if (r.from === addDays(today, -1)) return "Yesterday";
    return fmtDateLong(r.from);
  }
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
  return `${sameYear ? fmtDate(r.from) : fmtDateLong(r.from)} – ${fmtDateLong(r.to)}`;
}

/** Exact dates for a range, e.g. "21 Nov 2026" or "15 Nov – 21 Nov 2026". */
export function rangeDates(r: DaySpan) {
  if (isSingleDay(r)) return fmtDateLong(r.from);
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
  return `${sameYear ? fmtDate(r.from) : fmtDateLong(r.from)} – ${fmtDateLong(r.to)}`;
}

/** Move a range back (-1) or forward (+1) by its own length, never past `today`. */
export function shiftRange(r: DayRange, dir: 1 | -1, today: string): DayRange {
  if (r.preset === "month" || r.preset === "lastMonth") {
    // Step whole calendar months.
    const anchor = dir < 0 ? addDays(r.from, -1) : addDays(r.to, 1);
    const from = monthStart(anchor);
    const nextMonth = monthStart(addDays(from, 32));
    const to = addDays(nextMonth, -1);
    return customRange(from, to > today ? today : to);
  }
  const n = spanDays(r);
  let from = addDays(r.from, dir * n);
  let to = addDays(r.to, dir * n);
  if (to > today) {
    to = today;
    from = addDays(today, -(n - 1));
  }
  return customRange(from, to);
}

/* ---------------- URL (?range=7d or ?from=…&to=…) ---------------- */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Query string for a range: presets stay relative (`range=7d`), custom ranges are exact. */
export function rangeToQuery(r: DayRange) {
  return r.preset === "custom" ? `from=${r.from}&to=${r.to}` : `range=${r.preset}`;
}

/** Read a range back from search params, falling back to a preset. */
export function rangeFromQuery(get: (key: string) => string | null, today: string, min: string | undefined, fallback: Exclude<PresetId, "custom">): DayRange {
  const preset = get("range");
  if (preset && PRESETS.some((p) => p.id === preset)) return presetRange(preset as Exclude<PresetId, "custom">, today, min);
  const from = get("from");
  const to = get("to");
  if (from && to && ISO.test(from) && ISO.test(to)) return customRange(from > today ? today : from, to > today ? today : to);
  return presetRange(fallback, today, min);
}

/* ---------------- spoken periods (voice agent) ---------------- */

/**
 * Pick a period out of a Hinglish / English command, e.g.
 * "pichle mahine ka statement", "is hafte ka khata", "last 30 days".
 * Returns undefined when no period is mentioned (= full statement).
 */
export function rangeFromSpeech(text: string, today: string): DayRange | undefined {
  const s = ` ${text.toLowerCase()} `;
  const has = (re: RegExp) => re.test(s);
  if (has(/\b(pichle|pichhle|last|previous)\s+(mahine|month)\b/)) return presetRange("lastMonth", today);
  if (has(/\b(is|iss|this)\s+(mahine|month)\b/)) return presetRange("month", today);
  if (has(/\b(30|tees)\s*(din|days)\b/)) return presetRange("30d", today);
  if (has(/\b(pichle|last|is|iss|this)\s+(hafte|hafta|week)\b|\b(7|saat)\s*(din|days)\b/)) return presetRange("7d", today);
  if (has(/\b(is|iss|this)\s+(saal|year)\b|\bfinancial year\b|\bfy\b/)) return presetRange("fy", today);
  if (has(/\b(kal|yesterday)\b/)) return presetRange("yesterday", today);
  if (has(/\b(aaj|today)\b/)) return presetRange("today", today);
  return undefined;
}
