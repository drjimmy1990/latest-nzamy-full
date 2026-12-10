/**
 * «عمولات الشهر» on the admin Marketplace tab (profile audit 2026-12-10, F-16).
 *
 * The figure is the commission of the deals COMPLETED in the current calendar
 * month in Riyadh time (Asia/Riyadh, UTC+3 all year), from each workspace's
 * completed_at. Active deals and deals completed in another month do not
 * count. No completed deal with a known commission this month → null, and the
 * tab reads «—» rather than «0 ر.س».
 *
 * Pure, no imports (`node --test` loads it: ./_marketplaceMonth.test.ts).
 */

const RIYADH_MONTH = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Riyadh",
  year: "numeric",
  month: "2-digit",
});

/** "YYYY-MM" of a moment in Riyadh time, or null for a missing/invalid date. */
export function riyadhMonthKey(value: unknown): string | null {
  if (!(value instanceof Date) && typeof value !== "string") return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const parts = RIYADH_MONTH.formatToParts(d);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  return year && month ? `${year}-${month}` : null;
}

export type MarketplaceRow = { status?: unknown; completedAt?: unknown; commission?: unknown };

/** The month's completed-deal commission, or null when there is none. */
export function monthCommission(rows: readonly MarketplaceRow[], now: Date): number | null {
  const month = riyadhMonthKey(now);
  if (!month) return null;
  let sum = 0;
  let any = false;
  for (const r of rows) {
    if (r.status !== "completed") continue;
    if (riyadhMonthKey(r.completedAt) !== month) continue;
    const c = typeof r.commission === "number" ? r.commission : Number.NaN;
    if (!Number.isFinite(c)) continue;
    sum += c;
    any = true;
  }
  return any ? Math.round(sum * 100) / 100 : null;
}
