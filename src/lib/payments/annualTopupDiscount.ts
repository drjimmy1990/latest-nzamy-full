/**
 * annualTopupDiscount.ts — owner v9 (16 Dec 2026), decision 12 / OWN16-20
 * «النموذج المزدوج لشحن النقاط»: a yearly subscriber pays less for a point
 * pack AND keeps the pack's bonus points (topupBonus.ts). Owner v10 (19 Dec
 * 2026, R29 Q2 / Q3, R30 Q1) named the professionals' percents too.
 *
 *   platform_settings 'annual_topup_discount_pct' =
 *     {"<plan id>": {"<pack id>": whole percent off the price before VAT}}
 *   default (absent or malformed row):
 *     {"ind-ai": {"topup-100": 5, "topup-250": 15}}
 *   the professionals' percents (OWNER_V10_TOPUP_DISCOUNT) are written by SQL
 *   20270121_20 and read from the setting only: no setting, no new discount.
 *
 * A plan not listed has no discount. {} switches the discount off for everyone.
 *
 * Who (readYearlyHoldings): the account that HOLDS the yearly plan, read on
 * the server — a firm's member buying on his own account gets none (the points
 * are his, not the firm's; R30 Q1's default until the owner answers):
 *   - a plan: the period of his own `subscriptions` running NOW is paid yearly
 *     (billing_cycle 'yearly'); an admin gift (billing_cycle 'custom') is not.
 *     A plan renewed early is one active row that starts later (19 Dec 2026):
 *     the running period is the row it replaced (planPeriods.ts), so a yearly
 *     holder keeps the percent to the end of the year he paid, and a year that
 *     has not begun gives none yet;
 *   - `lib-annual`: his own running library_access_grants row of that plan
 *     that was BOUGHT (source 'purchase'), not revoked; a named seat, a gift,
 *     a trial or a shorter pass is not;
 *   - `lawyer-founder-2026`: his advocate-founder seat is the one the founder
 *     discount accepts (activeFounderSeat) and its paid year has not ended.
 * A read that fails — of what he holds, or of the percents themselves (19 Dec
 * 2026) — answers "failed": the caller refuses (503) rather than charge a
 * subscriber the full price (the founder discount's rule). A screen shows no percent.
 *
 * One price discount per top-up, never two: the founder discount
 * (founderDiscount.ts) and this one are compared and the lower price wins; no
 * coupon reaches a top-up at all (couponRules). The money is the founder
 * discount's own arithmetic (founderDiscountHalalas + couponRules.applyDiscount).
 *
 * Decided on the server at checkout (checkoutCore 3e) and frozen in
 * payment_orders.metadata.annual_discount; /checkout shows it before paying
 * from the same functions. Pure apart from the client it is handed (type-only
 * Supabase import), so `node --test` and the browser load it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { bookEntry } from "../pricing/priceBook.ts";
import { FOUNDER_PLAN_CAMPAIGNS } from "../membership/founderCampaigns.ts";
import { activeFounderSeat, founderDiscountHalalas, founderPlanCampaignsHeld, MISSING_CODES } from "./founderDiscount.ts";
import { HELD_PLAN_COLUMNS, periodsAhead, readEarlierPeriods, type HeldPlanRow } from "./planPeriods.ts";
import {
  DEFAULT_FOUNDER_BONUS_MODE,
  founderVsBonus,
  readFounderBonusMode,
  readTopupBonusPct,
  topupGrantMeta,
  type FounderBonusMode,
  type TopupGrantMeta,
} from "./topupBonus.ts";

export const ANNUAL_TOPUP_DISCOUNT_KEY = "annual_topup_discount_pct";
/** plan id → pack id → whole percent. */
export type AnnualTopupDiscountMap = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** The owner's percents (decision 12): the individual's yearly smart plan. */
export const DEFAULT_ANNUAL_TOPUP_DISCOUNT: AnnualTopupDiscountMap = Object.freeze({
  "ind-ai": Object.freeze({ "topup-100": 5, "topup-250": 15 }),
});
const onProPacks = (pct: number) =>
  Object.freeze({ "topup-500": pct, "topup-1000": pct, "topup-2500": pct, "topup-5000": pct, "topup-10000": pct });
/** The yearly library pass and the advocate founder's membership: yearly holdings that are not a `subscriptions` row. */
const YEARLY_LIBRARY_ID = "lib-annual";
const LAWYER_FOUNDER_ID = "lawyer-founder-2026";
/**
 * The owner's professional percents (v10, 19 Dec 2026), as SQL 20270121_20 adds
 * them to the setting (annualTopupDiscount.test.ts holds the two equal). Never
 * a fallback: while the setting is missing nobody gets them.
 */
export const OWNER_V10_TOPUP_DISCOUNT: AnnualTopupDiscountMap = Object.freeze({
  "lawyer-pro": onProPacks(5),
  "firm-basic": onProPacks(10),
  "lawyer-bundle": onProPacks(15),
  "firm-enterprise": onProPacks(15),
  [YEARLY_LIBRARY_ID]: onProPacks(10),
  [LAWYER_FOUNDER_ID]: onProPacks(10),
});
/** The highest percent an admin may set (a typing slip must not give the points away). */
export const MAX_ANNUAL_TOPUP_DISCOUNT_PCT = 50;

/** Without the percent: the browser shows the server's amount, whatever the setting says. */
export const ANNUAL_TOPUP_DISCOUNT_LABEL_AR = "خصم مشتركي الباقة السنوية";
/** 503 of a top-up whose terms — his yearly discount, the pack's bonus, the founder rule — cannot be read. */
export const TOPUP_TERMS_FAILED_AR = "تعذّر التحقق من سعر هذه الباقة ونقاطها، حاول مرة أخرى بعد قليل";

/** «خصم مشتركي الباقة السنوية (١٥٪)» */
export function annualTopupDiscountLabelAr(pct: number): string {
  return `${ANNUAL_TOPUP_DISCOUNT_LABEL_AR} (${pct.toLocaleString("ar-SA-u-nu-arab")}٪)`;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** null = acceptable, else the Arabic reason (PATCH /api/v1/admin/settings). */
export function annualTopupDiscountIssue(value: unknown): string | null {
  if (!isPlainObject(value)) return `قيمة ${ANNUAL_TOPUP_DISCOUNT_KEY} يجب أن تكون كائناً من الشكل {"ind-ai": {"topup-250": نسبة مئوية}}`;
  for (const [planId, packs] of Object.entries(value)) {
    if (bookEntry(planId)?.kind !== "plan" && planId !== YEARLY_LIBRARY_ID && planId !== LAWYER_FOUNDER_ID) return `باقة غير معروفة في ${ANNUAL_TOPUP_DISCOUNT_KEY}: "${planId}"`;
    if (!isPlainObject(packs)) return `قيمة "${planId}" في ${ANNUAL_TOPUP_DISCOUNT_KEY} يجب أن تكون كائناً من الشكل {"topup-250": نسبة مئوية}`;
    for (const [packId, pct] of Object.entries(packs)) {
      if (bookEntry(packId)?.kind !== "topup") return `حزمة شحن غير معروفة في ${ANNUAL_TOPUP_DISCOUNT_KEY}: "${packId}"`;
      if (typeof pct !== "number" || !Number.isInteger(pct) || pct < 0 || pct > MAX_ANNUAL_TOPUP_DISCOUNT_PCT) {
        return `نسبة "${packId}" للباقة "${planId}" يجب أن تكون عدداً صحيحاً بين 0 و${MAX_ANNUAL_TOPUP_DISCOUNT_PCT}`;
      }
    }
  }
  return null;
}

/** The stored map; the owner's default when absent or malformed. */
export function parseAnnualTopupDiscount(value: unknown): AnnualTopupDiscountMap {
  return annualTopupDiscountIssue(value) === null ? (value as AnnualTopupDiscountMap) : DEFAULT_ANNUAL_TOPUP_DISCOUNT;
}

/** The percent of one pack for one plan (0 when the map does not name it). */
export function annualTopupPct(map: AnnualTopupDiscountMap, planId: string, packId: string): number {
  const packs = Object.hasOwn(map, planId) ? map[planId] : undefined;
  return packs && Object.hasOwn(packs, packId) ? packs[packId] : 0;
}

/** The stored map (the owner's default when the row is missing or malformed); "failed" when it cannot be read. Never throws. */
export async function readAnnualTopupDiscountMap(admin: SupabaseClient): Promise<AnnualTopupDiscountMap | "failed"> {
  try {
    const { data, error } = await admin.from("platform_settings").select("value").eq("key", ANNUAL_TOPUP_DISCOUNT_KEY).maybeSingle();
    if (error) {
      console.error("[payments/annual-topup-discount] reading the percents failed:", error.code);
      return "failed";
    }
    return parseAnnualTopupDiscount((data as { value?: unknown } | null)?.value);
  } catch (err) {
    console.error("[payments/annual-topup-discount] reading the percents threw:", err instanceof Error ? err.name : "error");
    return "failed";
  }
}

const runsAt = (end: unknown, now: Date): boolean => typeof end === "string" && Date.parse(end) > now.getTime();

/** The plans among `ids` whose period running at `now` is a yearly one of his own. */
async function yearlyPlansHeld(admin: SupabaseClient, userId: string, ids: string[], now: Date): Promise<string[] | "failed"> {
  if (ids.length === 0) return [];
  const { data, error } = await admin
    .from("subscriptions")
    .select(HELD_PLAN_COLUMNS)
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(20);
  if (error) {
    console.error("[payments/annual-topup-discount] reading the subscription failed:", error.code);
    return "failed";
  }
  const rows = ((Array.isArray(data) ? data : []) as HeldPlanRow[]).filter((r) => (r.current_period_end ?? null) === null || runsAt(r.current_period_end, now));
  const earlier = await readEarlierPeriods(admin, userId, rows, now.getTime());
  if (!earlier) return "failed";
  return rows.flatMap((row) => {
    const { periods, complete } = periodsAhead(row, earlier, now.getTime());
    const today = complete ? periods[periods.length - 1] : undefined;
    return today?.billing_cycle === "yearly" && typeof today.plan_id === "string" && ids.includes(today.plan_id) ? [today.plan_id] : [];
  });
}

/** Does he hold a yearly library pass he bought, running now? */
async function yearlyLibraryHeld(admin: SupabaseClient, userId: string, now: Date): Promise<string[] | "failed"> {
  const { data, error } = await admin
    .from("library_access_grants")
    .select("starts_at, ends_at")
    .eq("user_id", userId)
    .eq("plan_ref", YEARLY_LIBRARY_ID)
    .eq("source", "purchase")
    .is("revoked_at", null)
    .limit(20);
  if (error) {
    if (MISSING_CODES.includes(error.code ?? "")) return [];
    console.error("[payments/annual-topup-discount] reading the library pass failed:", error.code);
    return "failed";
  }
  const runs = ((Array.isArray(data) ? data : []) as Array<{ starts_at?: unknown; ends_at?: unknown }>).some(
    (g) => typeof g.starts_at === "string" && Date.parse(g.starts_at) <= now.getTime() && runsAt(g.ends_at, now),
  );
  return runs ? [YEARLY_LIBRARY_ID] : [];
}

/** Is he an advocate founder inside his paid year? */
async function lawyerFounderHeld(admin: SupabaseClient, userId: string, now: Date): Promise<string[] | "failed"> {
  const seat = await activeFounderSeat(admin, userId, now);
  if (seat === null) return "failed";
  return seat && runsAt(seat.ends_at, now) ? [LAWYER_FOUNDER_ID] : [];
}

/** Which of the yearly holdings `ids` this account has running at `now`; "failed" when one of them cannot be read. Never throws. */
export async function readYearlyHoldings(
  admin: SupabaseClient,
  userId: string,
  ids: readonly string[],
  now: Date,
): Promise<string[] | "failed"> {
  try {
    const held = await Promise.all([
      yearlyPlansHeld(admin, userId, ids.filter((id) => id !== YEARLY_LIBRARY_ID && id !== LAWYER_FOUNDER_ID), now),
      ids.includes(YEARLY_LIBRARY_ID) ? yearlyLibraryHeld(admin, userId, now) : [],
      ids.includes(LAWYER_FOUNDER_ID) ? lawyerFounderHeld(admin, userId, now) : [],
    ]);
    return held.some((h) => h === "failed") ? "failed" : held.flat();
  } catch (err) {
    console.error("[payments/annual-topup-discount] reading the yearly holdings threw:", err instanceof Error ? err.name : "error");
    return "failed";
  }
}

/** The plans of the map with a percent on this pack. */
const plansOnPack = (map: AnnualTopupDiscountMap, packId: string): string[] => Object.keys(map).filter((id) => annualTopupPct(map, id, packId) > 0);

/** The largest percent among what he holds — one discount, never a sum; null when none. */
export function bestAnnual(map: AnnualTopupDiscountMap, held: readonly string[], packId: string): { planId: string; pct: number } | null {
  let best: { planId: string; pct: number } | null = null;
  for (const planId of held) {
    const pct = annualTopupPct(map, planId, packId);
    if (pct > (best?.pct ?? 0)) best = { planId, pct };
  }
  return best;
}

/**
 * This buyer's discount on this pack at `now`: the largest among his yearly
 * holdings, null when he has none, "failed" when they or the percents cannot be read.
 */
export async function readAnnualTopupDiscount(
  admin: SupabaseClient,
  userId: string,
  packId: string,
  now: Date,
): Promise<{ planId: string; pct: number } | null | "failed"> {
  const map = await readAnnualTopupDiscountMap(admin);
  if (map === "failed") return "failed";
  const held = await readYearlyHoldings(admin, userId, plansOnPack(map, packId), now);
  return held === "failed" ? "failed" : bestAnnual(map, held, packId);
}

/** What one top-up costs and grants for its buyer. */
export interface TopupTerms {
  /** The founder discount that stands (0 = it lost to the bonus or to the subscriber's discount). */
  founderHalalas: number;
  /** The yearly subscriber's discount that stands; never beside the founder's. */
  annual: { planId: string; pct: number; discountHalalas: number } | null;
  grant: TopupGrantMeta;
}

/**
 * One answer for checkout and the /checkout page:
 *   1. the founder discount and the subscriber's are never added — the lower
 *      price wins (a tie goes to the subscriber's: it keeps the bonus);
 *   2. a founder discount that stands is weighed against the bonus
 *      (readFounderModeFor, topupBonus.founderVsBonus);
 *   3. the subscriber's discount comes with the bonus (decision 12), and also
 *      when the founder gave his discount up for the bonus in step 2.
 */
export function decideTopupTerms(input: {
  netHalalas: number;
  points: number;
  bonusPct: number;
  founderHalalas: number;
  founderMode: FounderBonusMode;
  annual: { planId: string; pct: number } | null;
}): TopupTerms {
  const annualHalalas = input.annual ? founderDiscountHalalas(input.netHalalas, input.annual.pct * 100) : 0;
  let founderHalalas = input.founderHalalas > annualHalalas ? input.founderHalalas : 0;
  let grant = topupGrantMeta(input.points, input.bonusPct);
  if (founderHalalas > 0 && grant.bonus_points > 0) {
    const keep = founderVsBonus(input.founderMode, founderHalalas, grant.bonus_points);
    if (!keep.keepDiscount) founderHalalas = 0;
    if (!keep.keepBonus) grant = topupGrantMeta(input.points, 0);
  }
  return {
    founderHalalas,
    annual: input.annual && founderHalalas === 0 && annualHalalas > 0 ? { ...input.annual, discountHalalas: annualHalalas } : null,
    grant,
  };
}

/**
 * How this founder's discount meets the pack's bonus: a company founder keeps
 * both (owner v10, 19 Dec 2026, R30 Q6 — his campaign's own rule, so the global
 * switch never gives it to the others); anyone else by founder_bonus_rule.
 * "failed": his campaign could not be read.
 */
export async function readFounderModeFor(admin: SupabaseClient, userId: string, now: Date): Promise<FounderBonusMode | "failed"> {
  const held = await founderPlanCampaignsHeld(admin, userId, now);
  if (held === null) return "failed";
  return held.some((id) => FOUNDER_PLAN_CAMPAIGNS[id].topupDiscountKeepsBonus) ? "both" : readFounderBonusMode(admin);
}

/**
 * The terms of one top-up for this buyer now, from the live settings and his
 * yearly holdings — the ONE read both checkout (checkoutCore 3e) and the
 * /checkout page make, so what he is shown is what he is charged. `founderHalalas`
 * is his founder discount on this pack (0 = none). "failed": what he holds
 * or one of the settings could not be read.
 */
export async function readTopupTerms(
  admin: SupabaseClient,
  input: { userId: string; packId: string; netHalalas: number; points: number; founderHalalas: number; now: Date },
): Promise<TopupTerms | "failed"> {
  const annual = await readAnnualTopupDiscount(admin, input.userId, input.packId, input.now);
  if (annual === "failed") return "failed";
  const founderMode = input.founderHalalas > 0 ? await readFounderModeFor(admin, input.userId, input.now) : DEFAULT_FOUNDER_BONUS_MODE;
  if (founderMode === "failed") return "failed";
  const bonusPct = await readTopupBonusPct(admin, input.packId);
  if (bonusPct === "failed") return "failed";
  return decideTopupTerms({
    netHalalas: input.netHalalas,
    points: input.points,
    bonusPct,
    founderHalalas: input.founderHalalas,
    founderMode,
    annual,
  });
}

/** payment_orders.metadata.annual_discount */
export function annualTopupDiscountMetadata(annual: NonNullable<TopupTerms["annual"]>, listNetHalalas: number) {
  return { plan_id: annual.planId, pct: annual.pct, discount_halalas: annual.discountHalalas, list_net_halalas: listNetHalalas };
}
