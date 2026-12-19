/**
 * planPeriods.ts — the periods of one plan an account holds, when it was
 * renewed early (release 32, 19 Dec 2026). grant_plan_subscription keeps ONE
 * active row: a renewal paid early is that row and starts in the future, and
 * the period running now is the cancelled row it replaced
 * (metadata.replaced_ids), whose end is its start. Two rules walk that chain:
 * what an upgrade credits (upgradeProration.ts) and which plan is running
 * today (the yearly point-pack percent, annualTopupDiscount.ts).
 *
 * Relative imports only (type-only for Supabase), so `node --test` and the
 * browser load it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { planEndsAtMs } from "../entitlementGrantRules.ts";

/** The columns of a `subscriptions` row the rule reads. */
export interface HeldPlanRow {
  id: string;
  plan_id?: string | null;
  tier?: string | null;
  status?: string | null;
  billing_cycle?: string | null;
  started_at?: string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  metadata?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export const HELD_PLAN_COLUMNS = "id, plan_id, tier, status, billing_cycle, started_at, current_period_start, current_period_end, metadata";

export function parseMs(raw: string | null | undefined): number {
  if (!raw) return Number.NaN;
  return Date.parse(raw);
}

/** The rows a stacked row replaced when it was granted (grant_plan_subscription writes metadata.replaced_ids). */
function replacedIds(row: HeldPlanRow): string[] {
  const ids = row.metadata?.replaced_ids;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && id !== "") : [];
}

export const rowStartMs = (row: HeldPlanRow): number => parseMs(row.current_period_start ?? row.started_at);

/** How many early renewals in a row are followed back. */
const MAX_EARLIER_PERIODS = 5;

/**
 * A running row's periods still ahead: the row and, when it starts in the
 * future, the period it was stacked after (the row it replaced, whose end is
 * its start), and so on back to the one running now — the last of `periods`
 * when `complete`. Not complete: a period behind could not be found.
 */
export function periodsAhead(row: HeldPlanRow, earlier: ReadonlyMap<string, HeldPlanRow>, nowMs: number): { periods: HeldPlanRow[]; complete: boolean } {
  const periods = [row];
  let first = row;
  while (rowStartMs(first) > nowMs) {
    if (periods.length > MAX_EARLIER_PERIODS) return { periods, complete: false };
    const startMs = rowStartMs(first);
    const before = replacedIds(first)
      .map((id) => earlier.get(id))
      .filter((r): r is HeldPlanRow => !!r && !periods.includes(r) && r.tier === row.tier)
      .filter((r) => planEndsAtMs(r) > nowMs && planEndsAtMs(r) <= startMs)
      .sort((a, b) => planEndsAtMs(b) - planEndsAtMs(a))[0];
    if (!before) return { periods, complete: false };
    periods.push(before);
    first = before;
  }
  return { periods, complete: true };
}

/**
 * Owner v10: for the active rows that start in the future, the rows they were
 * stacked after (this user's own, whatever their status), followed back to the
 * one running now — what periodsAhead walks. null = a read failed.
 */
export async function readEarlierPeriods(
  admin: SupabaseClient,
  userId: string,
  rows: readonly HeldPlanRow[],
  nowMs: number,
): Promise<Map<string, HeldPlanRow> | null> {
  const earlier = new Map<string, HeldPlanRow>();
  let stacked = rows.filter((r) => rowStartMs(r) > nowMs);
  for (let i = 0; i < MAX_EARLIER_PERIODS; i++) {
    const ids = [...new Set(stacked.flatMap(replacedIds))].filter((id) => !earlier.has(id));
    if (ids.length === 0) break;
    const { data, error } = await admin.from("subscriptions").select(HELD_PLAN_COLUMNS).eq("user_id", userId).in("id", ids).limit(ids.length);
    if (error) {
      console.error("[payments/plan-periods] reading the period behind a renewed plan failed:", error.code);
      return null;
    }
    const found = Array.isArray(data) ? (data as HeldPlanRow[]) : [];
    for (const r of found) earlier.set(r.id, r);
    stacked = found.filter((r) => rowStartMs(r) > nowMs);
  }
  return earlier;
}
