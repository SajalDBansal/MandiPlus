/** Today's date in India (YYYY-MM-DD). */
function istToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/**
 * The business date. Starts as today in India and is replaced by the server's
 * date from every snapshot (setBusinessToday) before screens render data.
 * (An exported `let` is a live binding, so every importer sees the update.)
 */
export let TODAY = istToday();

export function setBusinessToday(day: string) {
  TODAY = day;
}

/** Current clock time on the business date, as an ISO string in IST. */
export function nowOnBusinessDay() {
  const t = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date());
  return `${TODAY}T${t}:00+05:30`;
}

export const uid = (p = "id") => `${p}-${Math.random().toString(36).slice(2, 9)}`;
