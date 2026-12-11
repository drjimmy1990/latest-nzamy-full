/**
 * alreadyEntitled.ts — checkout refuses to sell what the account already holds
 * for FREE (D2, owner emergency package 2026-12-07; widened by the owner's
 * reply of 2026-12-08, Section 1 decisions 1–3).
 *
 * Live case: the grant code DRASHRAF99 activated lib-q2 at 0 SAR (receipt
 * NZ-2026-000006) and, 3.2 s later, POST /api/v1/payments/checkout created a
 * real Moyasar order for the same item (payment_orders 7b98d78b, initiated).
 *
 * WHAT COUNTS AS GRANTED (decision 3: «الاشتراكات الممنوحة من الإدارة أو
 * الدعوات أو باقة المؤسس تُمنع من الشراء المكرر لنفس الفئة مثل المنح بالكوبونات»):
 *   - a library_access_grants row of ANY source but 'purchase': a coupon /
 *     library-days / bundle code and the admin's own grant ('admin'), an
 *     approved library request ('request' — entitlement_requests keeps no
 *     payment reference, so it is the admin's grant), a library invitation
 *     ('invite_code'), a colleague invite ('colleague_invite'), a founder
 *     invite ('founder_campaign') and the LAWYER30 month ('campaign_trial');
 *   - the founder membership's library year: founder_activate writes it as
 *     source 'purchase' with plan_ref 'lib-founder' (20261215_11) — it was
 *     paid for as the membership, not as a library pass;
 *   - a subscriptions row that no ORDER bought (isPaidPlanRow): a coupon row
 *     (markRedemptionPlanRow stamps method 'coupon' and its order_id is the
 *     redemption id), grantEntitlement's 'admin_grant' (admin grants and
 *     approved requests), POST /admin/subscriptions' 'admin_assignment', a
 *     row with no metadata. A paid row carries grant_plan_subscription's
 *     metadata.order_id (+ method 'moyasar', 20261025_10).
 *
 * THE ORDERING (purchaseStanding — decision 1: «السماح بالشراء المدفوع لباقة
 * أطول أو أعلى في أي وقت … مع منع شراء نفس المدة أو باقة أقل»):
 *   - a library pass against a library grant: by LENGTH in days — the pass's
 *     catalogue libraryDays (30 / 90 / 180 / 365; the test holds that the
 *     book's prices rise with them) against the grant's own window
 *     (grantLengthDays; lib-admin / lib-trial / lib-invite have no catalogue
 *     length). Longer = higher;
 *   - a plan against a plan row: by tier RANK (TIER_RANK); the same rank is
 *     the same product only for the same plan id (lawyer-pro is not the
 *     lawyer-bundle, which adds the library) — the coupon rule of D2, kept;
 *   - anything else (the founder membership, top-ups, the bundle against a
 *     library grant): unrelated, never refused here.
 *
 * THE RULE: while a granted grant runs NOW (starts_at <= now; review I1: a
 * gift stacked after a paid pass is not running yet and never blocks renewing
 * the paid one) and ends MORE than RENEWAL_WINDOW_DAYS from now, a purchase
 * that stands "same" or "lower" against it is refused: 409 {code:
 * already_entitled, already_entitled: true}, nothing written, no intent.
 *
 * L-08 (owner package 12-10; his directive of 2026-12-09, line 35 — it
 * replaces decision 1 for LIBRARY passes): any subscriber (a gift, the
 * LAWYER30 month, the founder year, a paid pass) may buy a library pass of
 * the SAME length or longer at will; it stacks after the current end
 * (library_grant_access: the latest end of every live grant). So checkout's
 * step 2e refuses only a SHORTER pass (libraryPurchaseRefusedBy) — «مساويةً
 * في المستوى أو أطول». Plans are unchanged (grantedPlanHeld): the decision
 * speaks of «باقة مكتبة» only. libraryPurchaseBlockedBy keeps the older
 * "same or shorter" rule for ONE caller: the supersede after a box
 * activation (supersedeAfterActivation.ts, review I2) still closes an order
 * of the same pass opened BEFORE the free code — the accidental double of
 * the D2 incident, which the owner keeps refused. The buyer is told before
 * paying when the new pass starts (libraryStacksAfterAr, the latest end that
 * readFreeLibraryHolds reads in the same query).
 *
 * Kept on purpose:
 *   - inside the last RENEWAL_WINDOW_DAYS the free grant may be renewed: the
 *     purchase stacks after it (library_grant_access / planWindow), the same
 *     window as the library card's renew button (grantNeedsRenewal) and the
 *     LAWYER30 day-23 follow-up;
 *   - decision 2: a PAID grant renewed early still stacks
 *     (libraryAccessServer.ts, controller ruling 2026-10-18; upgradeProration's
 *     same-rank renewal);
 *   - an upgrade (a longer pass, a higher plan; no credit: nothing was paid),
 *     top-ups, the founder membership, the laws offer — never refused here.
 *
 * Relative imports only (type-only for Supabase), so `node --test` loads it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingLibraryGrantsTable, libraryEndsAtAr } from "../libraryAccess.ts";
import { planEndsAtMs, tierRank, type TierRankTable } from "../entitlementGrantRules.ts";
import type { HeldPlanRow } from "./upgradeProration.ts";
import { ALREADY_ENTITLED_CODE } from "./checkoutRules.ts";
import { PAYABLE_ITEMS, type PayableItem } from "./catalog.ts";
import { LAWS_OFFER_ITEM_ID } from "../campaigns/lawsOfferStage.ts";

/** The 409 `code` (in checkoutRules.ts, so the client form reads the same string). */
export { ALREADY_ENTITLED_CODE };

/** The renew window: the library card's (grantNeedsRenewal: 7 days or less left). */
export const RENEWAL_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;
const WINDOW_MS = RENEWAL_WINDOW_DAYS * DAY_MS;

/** The founder membership's library year (founder_activate, 20261215_11). */
export const FOUNDER_LIBRARY_PLAN_REF = "lib-founder";

/**
 * The library refusal of a SHORTER pass (L-08). `canBuySameOrLonger`: a pass
 * at least as long as the grant that refuses is on sale
 * (libraryPassAtLeastOnSale) — said only when it is true.
 */
export function alreadyEntitledLibraryAr(endsAt: string, canBuySameOrLonger = true): string {
  const date = libraryEndsAtAr(endsAt);
  const until = date ? ` حتى ${date}` : "";
  const open = canBuySameOrLonger
    ? "ويمكنك الآن شراء اشتراك بالمدة نفسها أو أطول، فيبدأ بعد انتهاء اشتراكك الحالي، أو التجديد خلال الأيام السبعة الأخيرة قبل انتهائه."
    : "ويمكنك التجديد خلال الأيام السبعة الأخيرة قبل انتهائه.";
  return `اشتراكك في المكتبة القانونية مفعّل بالفعل${until}، فلا يُباع الآن اشتراك أقصر منه. ${open}`;
}

/**
 * L-08: before paying, when the new pass starts — after the end of his
 * current library (`latestEndsAt`, readFreeLibraryHolds). Null without a
 * readable date (nothing is said).
 */
export function libraryStacksAfterAr(latestEndsAt: string | null | undefined): string | null {
  const date = libraryEndsAtAr(latestEndsAt);
  return date ? `يبدأ هذا الاشتراك بعد انتهاء اشتراكك الحالي في المكتبة، في ${date}، وتُضاف مدته كاملة.` : null;
}

export function alreadyEntitledPlanAr(endsAt: string): string {
  const date = libraryEndsAtAr(endsAt);
  return `هذه الباقة مفعّلة في حسابك بالفعل${date ? ` حتى ${date}` : ""}، فلا حاجة إلى الدفع الآن. يمكنك الترقية إلى باقة أعلى، أو التجديد خلال الأيام السبعة الأخيرة قبل انتهائها.`;
}

// ── the ordering ─────────────────────────────────────────────────────────────

/** What is bought, or held, as the ordering reads it. */
export type ProductLine =
  | { line: "library"; days: number }
  | { line: "plan"; planId: string; rank: number };

export type PurchaseStanding = "higher" | "same" | "lower" | "unrelated";

/**
 * How a purchase stands against what is held (see the header). Pure.
 * An unreadable length or rank is "unrelated" here; the callers that refuse
 * treat an unknown purchase length as not longer (libraryPurchaseBlockedBy).
 */
export function purchaseStanding(bought: ProductLine, held: ProductLine): PurchaseStanding {
  if (bought.line === "library" && held.line === "library") {
    if (!Number.isFinite(bought.days) || !Number.isFinite(held.days)) return "unrelated";
    return bought.days > held.days ? "higher" : bought.days === held.days ? "same" : "lower";
  }
  if (bought.line === "plan" && held.line === "plan") {
    if (!Number.isFinite(bought.rank) || !Number.isFinite(held.rank) || bought.rank < 0 || held.rank < 0) return "unrelated";
    if (bought.rank !== held.rank) return bought.rank > held.rank ? "higher" : "lower";
    return bought.planId === held.planId ? "same" : "unrelated";
  }
  return "unrelated";
}

// ── the library ──────────────────────────────────────────────────────────────

export interface FreeLibraryGrantRow {
  id: string;
  source: string;
  plan_ref?: string | null;
  starts_at: string;
  ends_at: string;
  revoked_at?: string | null;
}

/** Decision 3: a library grant nobody bought as a library pass (see the header). */
export function isGrantedLibraryRow(row: { source?: unknown; plan_ref?: unknown }): boolean {
  if (row.plan_ref === FOUNDER_LIBRARY_PLAN_REF) return true;
  return typeof row.source === "string" && row.source !== "purchase";
}

/** A grant's own window in whole days (rounded); null when unreadable or inverted. */
export function grantLengthDays(startsAt: unknown, endsAt: unknown): number | null {
  if (typeof startsAt !== "string" || typeof endsAt !== "string") return null;
  const s = Date.parse(startsAt);
  const e = Date.parse(endsAt);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return null;
  return Math.round((e - s) / DAY_MS);
}

/** Review I1: a row runs now when its start is readable and not in the future. */
function startedBy(start: unknown, t: number): boolean {
  if (typeof start !== "string") return false;
  const s = Date.parse(start);
  return Number.isFinite(s) && s <= t;
}

export interface FreeLibraryHold {
  endsAt: string;
  days: number;
}

/**
 * The granted library grants RUNNING now (started, not revoked) that end more
 * than the renew window from now, each with its own length. Pure.
 */
export function freeLibraryHolds(rows: readonly FreeLibraryGrantRow[] | null | undefined, now: Date): FreeLibraryHold[] {
  const t = now.getTime();
  if (!Number.isFinite(t)) return [];
  const out: FreeLibraryHold[] = [];
  for (const r of rows ?? []) {
    if (!r || r.revoked_at || !isGrantedLibraryRow(r)) continue;
    if (!startedBy(r.starts_at, t)) continue;
    const e = Date.parse(r.ends_at);
    if (!Number.isFinite(e) || e - t <= WINDOW_MS) continue;
    const days = grantLengthDays(r.starts_at, r.ends_at);
    if (days === null) continue;
    out.push({ endsAt: r.ends_at, days });
  }
  return out;
}

/**
 * The hold that refuses a pass of `boughtDays`: among the holds the pass does
 * not stand "higher" against (same length or longer than it), the one that
 * ends last; null = the pass may be sold. An unknown `boughtDays` is never
 * guessed longer: every hold refuses it. Pure.
 */
export function libraryPurchaseBlockedBy(holds: readonly FreeLibraryHold[], boughtDays: number): FreeLibraryHold | null {
  let best: { ms: number; hold: FreeLibraryHold } | null = null;
  for (const h of holds) {
    const standing = purchaseStanding({ line: "library", days: boughtDays }, { line: "library", days: h.days });
    if (standing === "higher") continue;
    const ms = Date.parse(h.endsAt);
    if (!best || ms > best.ms) best = { ms, hold: h };
  }
  return best ? { endsAt: best.hold.endsAt, days: best.hold.days } : null;
}

/**
 * L-08 — checkout's step 2e: the hold that refuses a pass of `boughtDays`
 * only when the pass is SHORTER than it (stands "lower"); the same length and
 * longer are sold and stack. Among the refusing holds, the one that ends
 * last; null = the pass may be sold. An unknown `boughtDays` is never guessed
 * long enough: every hold refuses it. Pure.
 */
export function libraryPurchaseRefusedBy(holds: readonly FreeLibraryHold[], boughtDays: number): FreeLibraryHold | null {
  let best: { ms: number; hold: FreeLibraryHold } | null = null;
  for (const h of holds) {
    const standing = purchaseStanding({ line: "library", days: boughtDays }, { line: "library", days: h.days });
    if (standing === "higher" || standing === "same") continue;
    const ms = Date.parse(h.endsAt);
    if (!best || ms > best.ms) best = { ms, hold: h };
  }
  return best ? { endsAt: best.hold.endsAt, days: best.hold.days } : null;
}

/** L-08: is a library pass at least `days` long on sale (the refusal's «بالمدة نفسها أو أطول» line)? */
export function libraryPassAtLeastOnSale(
  days: number,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
): boolean {
  return Object.values(catalog).some(
    (i) => i.kind === "library" && i.onSale && i.id !== LAWS_OFFER_ITEM_ID && typeof i.libraryDays === "number" && i.libraryDays >= days,
  );
}

/**
 * L-08: where a new library grant starts — the latest end among the user's
 * live grants (not revoked, ending after `now`), of ANY source and whether
 * running or stacked: library_grant_access's own rule (20261030_65,
 * stackedGrantWindow). Null when none. Pure.
 */
export function libraryStackStartsAt(rows: readonly FreeLibraryGrantRow[] | null | undefined, now: Date): string | null {
  const t = now.getTime();
  let best: { ms: number; endsAt: string } | null = null;
  for (const r of rows ?? []) {
    if (!r || r.revoked_at || typeof r.ends_at !== "string") continue;
    const e = Date.parse(r.ends_at);
    if (!Number.isFinite(e) || e <= t) continue;
    if (!best || e > best.ms) best = { ms: e, endsAt: r.ends_at };
  }
  return best ? best.endsAt : null;
}

/** Is a library pass LONGER than `days` on sale (the refusal's «اشترِ أطول» line)? */
export function longerLibraryPassOnSale(
  days: number,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
): boolean {
  return Object.values(catalog).some(
    (i) => i.kind === "library" && i.onSale && i.id !== LAWS_OFFER_ITEM_ID && typeof i.libraryDays === "number" && i.libraryDays > days,
  );
}

/**
 * The IO half for a library pass: the user's live grants (not revoked, not
 * ended), as holds, and (L-08) where a new pass would start — the latest end
 * among them all (libraryStackStartsAt). {ok: false} = could not tell — the
 * caller answers 503 rather than guess. A missing library_access_grants
 * table (20261019_10 not run) is no grant.
 */
export async function readFreeLibraryHolds(
  admin: SupabaseClient,
  userId: string,
  now: Date,
): Promise<{ ok: true; holds: FreeLibraryHold[]; latestEndsAt: string | null } | { ok: false }> {
  const { data, error } = await admin
    .from("library_access_grants")
    .select("id, source, plan_ref, starts_at, ends_at, revoked_at")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .gt("ends_at", now.toISOString())
    .limit(50);
  if (error) {
    if (isMissingLibraryGrantsTable(error.code)) return { ok: true, holds: [], latestEndsAt: null };
    console.error("[payments/checkout] reading the library grants failed:", error.code);
    return { ok: false };
  }
  const rows = Array.isArray(data) ? (data as FreeLibraryGrantRow[]) : [];
  return { ok: true, holds: freeLibraryHolds(rows, now), latestEndsAt: libraryStackStartsAt(rows, now) };
}

// ── plans ────────────────────────────────────────────────────────────────────

/**
 * A subscriptions row an ORDER bought: metadata.order_id set and not a coupon
 * redemption's (markRedemptionPlanRow keeps the redemption id there, with
 * method 'coupon' and coupon_redemption_id). Everything else was granted.
 */
export function isPaidPlanRow(row: HeldPlanRow): boolean {
  const m = row.metadata;
  if (!m || typeof m !== "object") return false;
  if (m.method === "coupon") return false;
  if (typeof m.coupon_redemption_id === "string" && m.coupon_redemption_id !== "") return false;
  return typeof m.order_id === "string" && m.order_id !== "";
}

/**
 * A GRANTED row (coupon, admin, invite, request …) that the plan being bought
 * stands "same" or "lower" against, RUNNING now (its period started; review
 * I1: one stacked after a paid row is not) and ending more than the window
 * from now; the latest such end, or null. An open-ended row is left to
 * upgradeDecision, which already refuses it. Pure.
 */
export function grantedPlanHeld(
  rows: readonly HeldPlanRow[] | null | undefined,
  plan: { id: string; tier: string },
  ranks: TierRankTable,
  now: Date,
): { endsAt: string } | null {
  const t = now.getTime();
  const bought: ProductLine = { line: "plan", planId: plan.id, rank: tierRank(plan.tier, ranks) };
  let best: { ms: number; endsAt: string } | null = null;
  for (const r of rows ?? []) {
    if ((r.status ?? "active") !== "active" || isPaidPlanRow(r)) continue;
    const standing = purchaseStanding(bought, { line: "plan", planId: String(r.plan_id ?? ""), rank: tierRank(r.tier, ranks) });
    if (standing !== "same" && standing !== "lower") continue;
    if (!startedBy(r.current_period_start ?? r.started_at, t)) continue;
    const e = planEndsAtMs(r);
    if (!Number.isFinite(e) || e - t <= WINDOW_MS || typeof r.current_period_end !== "string") continue;
    if (!best || e > best.ms) best = { ms: e, endsAt: r.current_period_end };
  }
  return best ? { endsAt: best.endsAt } : null;
}
