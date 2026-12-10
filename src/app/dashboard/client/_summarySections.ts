/**
 * _summarySections.ts — which parts of /api/v1/dashboard/summary could not be
 * read (profile audit 2026-12-10, C-03).
 *
 * The route answers 200 even when one of its seven queries fails, and lists
 * that query's section name in `unavailable`. A card fed by a listed section
 * says «تعذّرت القراءة» with a retry, never «لا يوجد…»: an unread answer is not
 * an empty one.
 *
 * Pure and free of "@/" imports so `node --test` can load it.
 */

/** The section names the route can list. */
export type SummarySection =
  | "activeCases"
  | "nextAppointment"
  | "recentMessages"
  | "subscription"
  | "communityPreview"
  | "walletBalance"
  | "unreadNotifications";

/**
 * The sections the summary says it could not read. A response without the
 * key (an older one) or with something other than a list names none.
 */
export function unavailableSections(summary: unknown): ReadonlySet<string> {
  if (typeof summary !== "object" || summary === null) return new Set();
  const list = (summary as { unavailable?: unknown }).unavailable;
  if (!Array.isArray(list)) return new Set();
  return new Set(list.filter((v): v is string => typeof v === "string"));
}
