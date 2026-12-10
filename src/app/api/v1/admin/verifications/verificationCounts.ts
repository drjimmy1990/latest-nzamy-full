/**
 * The verification queue's real totals (profile audit 2026-12-10, F-19).
 *
 * GET /api/v1/admin/verifications returns at most `limit` rows per table, so
 * the Community tab's figures can not be counted from the rows. The route
 * asks each table for head counts (total, and one per status) and this sums
 * them. Any count that failed or came back empty makes the whole answer null:
 * the tab then reads «—», never a partial figure.
 *
 * Pure, no imports (`node --test` loads it: ./verificationCounts.test.ts).
 */

export const VERIFICATION_TABLES = ["lawyer_profiles", "provider_profiles", "firm_profiles"] as const;
export const VERIFICATION_COUNT_KEYS = ["total", "pending", "verified", "rejected"] as const;

export type VerificationCountKey = (typeof VERIFICATION_COUNT_KEYS)[number];
export type VerificationCounts = Record<VerificationCountKey, number>;
export type HeadCount = { count: number | null; error: unknown };

/** One key's per-table head counts summed, or null when any is missing. */
function sumOne(results: readonly HeadCount[] | undefined): number | null {
  if (!results || results.length !== VERIFICATION_TABLES.length) return null;
  let sum = 0;
  for (const r of results) {
    if (r.error) return null;
    if (typeof r.count !== "number" || !Number.isFinite(r.count) || r.count < 0) return null;
    sum += r.count;
  }
  return sum;
}

export function sumVerificationCounts(
  byKey: Partial<Record<VerificationCountKey, readonly HeadCount[]>>,
): VerificationCounts | null {
  const out = {} as VerificationCounts;
  for (const key of VERIFICATION_COUNT_KEYS) {
    const n = sumOne(byKey[key]);
    if (n === null) return null;
    out[key] = n;
  }
  return out;
}

/** The counts as the Community tab reads them off the response, or null. */
export function verificationCountsFrom(body: unknown): VerificationCounts | null {
  if (typeof body !== "object" || body === null) return null;
  const counts = (body as { counts?: unknown }).counts;
  if (typeof counts !== "object" || counts === null) return null;
  const out = {} as VerificationCounts;
  for (const key of VERIFICATION_COUNT_KEYS) {
    const v = (counts as Record<string, unknown>)[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
    out[key] = v;
  }
  return out;
}
