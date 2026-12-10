/**
 * The finance screens' calendar is Riyadh's (A-57, profile audit 2026-12-10):
 * a statement's printed date, and the Gregorian month and year its charts and
 * filters group it under, are read in Asia/Riyadh whatever time zone the
 * server runs in. Pure; no runtime imports.
 */

const RIYADH = "Asia/Riyadh";

const MONTH_YEAR = new Intl.DateTimeFormat("en-US", {
  timeZone: RIYADH,
  year: "numeric",
  month: "numeric",
});

/** Gregorian month (1–12) and year of `iso` in Riyadh; null when unreadable. */
export function riyadhMonthYear(iso: string): { month: number; year: number } | null {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  let month = 0;
  let year = 0;
  for (const part of MONTH_YEAR.formatToParts(d)) {
    if (part.type === "month") month = Number(part.value);
    else if (part.type === "year") year = Number(part.value);
  }
  return month >= 1 && month <= 12 && year > 0 ? { month, year } : null;
}

/**
 * The statement's date as the lawyer screens print it (ar-SA, so Umm al-Qura),
 * on the Riyadh day. An unreadable timestamp is returned as given.
 */
export function formatRiyadhDateAr(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("ar-SA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: RIYADH,
  });
}
