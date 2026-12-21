/**
 * lawInForce.ts — a law that is issued and not yet in force (release 37).
 *
 * «نظام المعاملات التجارية» was published with a start date months ahead. The library says so on the law
 * (laws.status, laws.effective_date_hijri), while its articles read «active» like any others, so the AI
 * tools built whole studies on it as the law in force. The date decides: a law whose day has come is in
 * force whatever its stored status still says.
 *
 * Relative imports only, so `node --test` runs it.
 */
import { hijriPartsOf } from "../services/hijri.ts";

export interface LawDates {
  status?: unknown;
  effective_date_hijri?: unknown;
}

const key = (year: number, month: number, day: number) => year * 10000 + month * 100 + day;

/** Today's Hijri date as a sortable number, or null when the runtime cannot say. */
export function hijriToday(now: Date = new Date()): number | null {
  const h = hijriPartsOf(now);
  return h ? key(h.year, h.month, h.day) : null;
}

/** Null when the law is in force (or the library does not say otherwise); else the day it starts, «1448/12/07هـ», or "" when no day is recorded. */
export function startsLater(law: LawDates, today: number | null = hijriToday()): string | null {
  const status = typeof law.status === "string" ? law.status.trim() : "";
  if (status === "repealed") return null;
  // The library keeps it as «1448/12/07».
  const d = /^\s*(1[34]\d\d)[/-](\d{1,2})[/-](\d{1,2})/.exec(typeof law.effective_date_hijri === "string" ? law.effective_date_hijri : "");
  if (d && today) return key(+d[1], +d[2], +d[3]) > today ? `${d[1]}/${d[2].padStart(2, "0")}/${d[3].padStart(2, "0")}هـ` : null;
  return status === "deferred_effective" ? "" : null;
}

/** What the model reads beside such a law's title. */
export const notYetInForceNote = (from: string): string =>
  from ? `لم يبدأ نفاذه بعد، يُعمل به من ${from}، فلا يحكم واقعة قبل ذلك` : "لم يبدأ نفاذه بعد، فلا يحكم واقعة اليوم";
