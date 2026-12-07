/**
 * alreadyEntitled.ts — D2 (owner emergency package 2026-12-07): checkout
 * refuses to sell what a FREE activation already gave the account.
 *
 * Live case: the grant code DRASHRAF99 activated lib-q2 at 0 SAR (receipt
 * NZ-2026-000006) and, 3.2 s later, POST /api/v1/payments/checkout created a
 * real Moyasar order for the same item (payment_orders 7b98d78b, initiated):
 * nothing on the server looked at the grant the code had just written.
 *
 * How each free grant is stored (the rule reads exactly these):
 *   - a library pass from a free-plan code, a 100 % code (3f), a library_days
 *     code or a bundle code: a library_access_grants row (source 'admin')
 *     whose id is coupon_redemptions.library_grant_id of a GRANTED redemption
 *     of this user (20261208_30 coupon_redeem_grant_library, 20261215_30
 *     redeem_account_coupon);
 *   - the LAWYER30 free month: a library_access_grants row with source
 *     'campaign_trial' (20261215_10);
 *   - a plan from a free-plan code or a 100 % code: a subscriptions row that
 *     markRedemptionPlanRow (freeActivationCore.ts) stamped metadata.method
 *     'coupon' + coupon_redemption_id.
 *
 * The rule: while such a grant runs NOW (starts_at <= now; review I1: a gift
 * stacked after a paid pass — library_grant_access / planWindow start it at the
 * latest end — is not running yet and never blocks renewing the paid one) and
 * ends MORE than RENEWAL_WINDOW_DAYS from now, the same
 * product is refused — any library pass for a free library grant (every pass
 * opens the same library; they differ only in length), the SAME plan id for
 * a coupon plan row (lawyer-pro is not the lawyer-bundle, which adds the
 * library). 409 {code: already_entitled, already_entitled: true}, nothing
 * written, no intent.
 *
 * Kept on purpose:
 *   - inside the last RENEWAL_WINDOW_DAYS the free grant may be renewed: the
 *     purchase stacks after it (library_grant_access / planWindow), the same
 *     window as the library card's renew button (grantNeedsRenewal) and the
 *     LAWYER30 day-23 follow-up;
 *   - a PAID grant renewed early still stacks (libraryAccessServer.ts,
 *     controller ruling 2026-10-18; upgradeProration's same-rank renewal);
 *   - an upgrade to a higher plan (no credit: nothing was paid), top-ups,
 *     the founder membership, the laws offer — never read here.
 *   - admin / invite / founder grants not made by a coupon are NOT refused
 *     (an owner decision, listed in the report).
 *
 * Relative imports only (type-only for Supabase), so `node --test` loads it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingLibraryGrantsTable, libraryEndsAtAr } from "../libraryAccess.ts";
import { planEndsAtMs, tierRank, type TierRankTable } from "../entitlementGrantRules.ts";
import type { HeldPlanRow } from "./upgradeProration.ts";
import { isMissingPaymentsObject } from "./fulfillDecision.ts";
import { ALREADY_ENTITLED_CODE } from "./checkoutRules.ts";

/** The 409 `code` (in checkoutRules.ts, so the client form reads the same string). */
export { ALREADY_ENTITLED_CODE };

/** The renew window: the library card's (grantNeedsRenewal: 7 days or less left). */
export const RENEWAL_WINDOW_DAYS = 7;
const WINDOW_MS = RENEWAL_WINDOW_DAYS * 86_400_000;

export function alreadyEntitledLibraryAr(endsAt: string): string {
  const date = libraryEndsAtAr(endsAt);
  return `اشتراكك في المكتبة القانونية مفعّل بالفعل${date ? ` حتى ${date}` : ""}، فلا حاجة إلى الدفع الآن. يمكنك التجديد خلال الأيام السبعة الأخيرة قبل انتهائه.`;
}

export function alreadyEntitledPlanAr(endsAt: string): string {
  const date = libraryEndsAtAr(endsAt);
  return `هذه الباقة مفعّلة في حسابك بالفعل${date ? ` حتى ${date}` : ""}، فلا حاجة إلى الدفع الآن. يمكنك التجديد خلال الأيام السبعة الأخيرة قبل انتهائها.`;
}

export interface FreeLibraryGrantRow {
  id: string;
  source: string;
  starts_at: string;
  ends_at: string;
  revoked_at?: string | null;
}

/** Review I1: a row runs now when its start is readable and not in the future. */
function startedBy(start: unknown, t: number): boolean {
  if (typeof start !== "string") return false;
  const s = Date.parse(start);
  return Number.isFinite(s) && s <= t;
}

/**
 * The latest end among the FREE library grants (linked from a granted
 * redemption, or the LAWYER30 month) RUNNING now (started, not ended) that end
 * more than the window from now; null when there is none. Pure.
 */
export function freeLibraryHeld(
  rows: readonly FreeLibraryGrantRow[] | null | undefined,
  linkedGrantIds: ReadonlySet<string>,
  now: Date,
): { endsAt: string } | null {
  const t = now.getTime();
  if (!Number.isFinite(t)) return null;
  let best: { ms: number; endsAt: string } | null = null;
  for (const r of rows ?? []) {
    if (!r || r.revoked_at) continue;
    if (r.source !== "campaign_trial" && !linkedGrantIds.has(r.id)) continue;
    if (!startedBy(r.starts_at, t)) continue;
    const e = Date.parse(r.ends_at);
    if (!Number.isFinite(e) || e - t <= WINDOW_MS) continue;
    if (!best || e > best.ms) best = { ms: e, endsAt: r.ends_at };
  }
  return best ? { endsAt: best.endsAt } : null;
}

/** A subscriptions row granted by a coupon redemption (markRedemptionPlanRow's stamp). */
export function isCouponPlanRow(row: HeldPlanRow): boolean {
  const m = row.metadata;
  if (!m || typeof m !== "object") return false;
  return m.method === "coupon" || (typeof m.coupon_redemption_id === "string" && m.coupon_redemption_id !== "");
}

/**
 * A coupon-granted row of the plan being bought (same plan id, same rank)
 * RUNNING now (its period started; review I1: one stacked after a paid row is
 * not) that ends more than the window from now (an open-ended one is already
 * refused by upgradeDecision); null otherwise. Pure.
 */
export function couponPlanHeld(
  rows: readonly HeldPlanRow[] | null | undefined,
  plan: { id: string; tier: string },
  ranks: TierRankTable,
  now: Date,
): { endsAt: string } | null {
  const t = now.getTime();
  const rank = tierRank(plan.tier, ranks);
  let best: { ms: number; endsAt: string } | null = null;
  for (const r of rows ?? []) {
    if ((r.status ?? "active") !== "active") continue;
    if (r.plan_id !== plan.id || tierRank(r.tier, ranks) !== rank || !isCouponPlanRow(r)) continue;
    if (!startedBy(r.current_period_start ?? r.started_at, t)) continue;
    const e = planEndsAtMs(r);
    if (!Number.isFinite(e) || e - t <= WINDOW_MS || typeof r.current_period_end !== "string") continue;
    if (!best || e > best.ms) best = { ms: e, endsAt: r.current_period_end };
  }
  return best ? { endsAt: best.endsAt } : null;
}

/**
 * The IO half for a library pass: the user's live grants, then (only when a
 * non-trial grant could matter) which of them a granted redemption links.
 * {ok: false} = could not tell — the caller answers 503 rather than guess.
 * A missing library_access_grants table (20261019_10 not run) is no grant;
 * a missing coupon_redemptions object (20261206_30 / 20261208_30) links none.
 */
export async function readFreeLibraryHeld(
  admin: SupabaseClient,
  userId: string,
  now: Date,
): Promise<{ ok: true; held: { endsAt: string } | null } | { ok: false }> {
  const { data, error } = await admin
    .from("library_access_grants")
    .select("id, source, starts_at, ends_at, revoked_at")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .gt("ends_at", now.toISOString())
    .limit(50);
  if (error) {
    if (isMissingLibraryGrantsTable(error.code)) return { ok: true, held: null };
    console.error("[payments/checkout] reading the library grants failed:", error.code);
    return { ok: false };
  }
  const rows = Array.isArray(data) ? (data as FreeLibraryGrantRow[]) : [];
  // the window first: a grant that ends inside it can never refuse
  const candidates = rows.filter((r) => freeLibraryHeld([r], new Set([r.id]), now) !== null);
  if (candidates.length === 0) return { ok: true, held: null };
  const trial = freeLibraryHeld(candidates, new Set(), now);
  const ids = candidates.filter((r) => r.source !== "campaign_trial").map((r) => r.id);
  const linked = new Set<string>();
  if (ids.length > 0) {
    const { data: red, error: redErr } = await admin
      .from("coupon_redemptions")
      .select("library_grant_id")
      .eq("user_id", userId)
      .eq("status", "granted")
      .in("library_grant_id", ids)
      .limit(ids.length);
    if (redErr && !isMissingPaymentsObject(redErr.code)) {
      if (trial) return { ok: true, held: trial };
      console.error("[payments/checkout] reading the coupon redemptions failed:", redErr.code);
      return { ok: false };
    }
    for (const r of Array.isArray(red) ? (red as Array<{ library_grant_id?: unknown }>) : []) {
      if (typeof r.library_grant_id === "string") linked.add(r.library_grant_id);
    }
  }
  return { ok: true, held: freeLibraryHeld(candidates, linked, now) };
}
