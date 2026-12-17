/**
 * annualTopupDiscount.ts — owner v9 (16 Dec 2026), decision 12 / OWN16-20
 * «النموذج المزدوج لشحن النقاط»: a yearly subscriber pays less for a point
 * pack AND keeps the pack's bonus points (topupBonus.ts).
 *
 *   platform_settings 'annual_topup_discount_pct' =
 *     {"<plan id>": {"<pack id>": whole percent off the price before VAT}}
 *   default (absent or malformed row, failed read):
 *     {"ind-ai": {"topup-100": 5, "topup-250": 15}}
 *
 * The owner named percents for the individual's smart plan only. A lawyer's or
 * firm's yearly plan gets a line here the day he names them (the admin setting
 * already takes it); until then a plan not listed has no discount. {} switches
 * the discount off for everyone.
 *
 * Who: an account whose own `subscriptions` row is active, unexpired, paid
 * yearly (billing_cycle 'yearly') and of a plan the setting lists. An admin
 * gift (billing_cycle 'custom') is not a yearly subscription. A subscription
 * read that fails answers "failed" — the caller refuses (503) rather than
 * charge a subscriber the full price (the founder discount's rule).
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
import { founderDiscountHalalas } from "./founderDiscount.ts";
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
/** The highest percent an admin may set (a typing slip must not give the points away). */
export const MAX_ANNUAL_TOPUP_DISCOUNT_PCT = 50;

/** Without the percent: the browser shows the server's amount, whatever the setting says. */
export const ANNUAL_TOPUP_DISCOUNT_LABEL_AR = "خصم مشتركي الباقة السنوية";
export const ANNUAL_TOPUP_DISCOUNT_FAILED_AR = "تعذّر التحقق من خصم اشتراكك السنوي، حاول مرة أخرى بعد قليل";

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
    if (bookEntry(planId)?.kind !== "plan") return `باقة غير معروفة في ${ANNUAL_TOPUP_DISCOUNT_KEY}: "${planId}"`;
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

/** The stored map; a failed read is the owner's default. Never throws. */
export async function readAnnualTopupDiscountMap(admin: SupabaseClient): Promise<AnnualTopupDiscountMap> {
  try {
    const { data, error } = await admin.from("platform_settings").select("value").eq("key", ANNUAL_TOPUP_DISCOUNT_KEY).maybeSingle();
    if (error) console.error("[payments/annual-topup-discount] reading the percents failed:", error.code);
    return parseAnnualTopupDiscount(error ? undefined : (data as { value?: unknown } | null)?.value);
  } catch (err) {
    console.error("[payments/annual-topup-discount] reading the percents threw:", err instanceof Error ? err.name : "error");
    return DEFAULT_ANNUAL_TOPUP_DISCOUNT;
  }
}

/**
 * This buyer's discount on this pack at `now`: the largest among his yearly
 * plans, null when he has none, "failed" when his subscription cannot be read.
 */
export async function readAnnualTopupDiscount(
  admin: SupabaseClient,
  userId: string,
  packId: string,
  now: Date,
): Promise<{ planId: string; pct: number } | null | "failed"> {
  const map = await readAnnualTopupDiscountMap(admin);
  const planIds = Object.keys(map).filter((id) => annualTopupPct(map, id, packId) > 0);
  if (planIds.length === 0) return null;
  try {
    const { data, error } = await admin
      .from("subscriptions")
      .select("plan_id, current_period_end")
      .eq("user_id", userId)
      .eq("status", "active")
      .eq("billing_cycle", "yearly")
      .in("plan_id", planIds)
      .limit(20);
    if (error) {
      console.error("[payments/annual-topup-discount] reading the subscription failed:", error.code);
      return "failed";
    }
    let best: { planId: string; pct: number } | null = null;
    for (const row of (Array.isArray(data) ? data : []) as Array<{ plan_id?: unknown; current_period_end?: unknown }>) {
      const end = row.current_period_end;
      const running = end === null || end === undefined || (typeof end === "string" && Date.parse(end) > now.getTime());
      if (!running || typeof row.plan_id !== "string") continue;
      const pct = annualTopupPct(map, row.plan_id, packId);
      if (pct > (best?.pct ?? 0)) best = { planId: row.plan_id, pct };
    }
    return best;
  } catch (err) {
    console.error("[payments/annual-topup-discount] reading the subscription threw:", err instanceof Error ? err.name : "error");
    return "failed";
  }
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
 *      (founder_bonus_rule, topupBonus.founderVsBonus);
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
 * The terms of one top-up for this buyer now, from the live settings and his
 * subscription — the ONE read both checkout (checkoutCore 3e) and the
 * /checkout page make, so what he is shown is what he is charged. `founderHalalas`
 * is his founder discount on this pack (0 = none). "failed": his subscription
 * could not be read.
 */
export async function readTopupTerms(
  admin: SupabaseClient,
  input: { userId: string; packId: string; netHalalas: number; points: number; founderHalalas: number; now: Date },
): Promise<TopupTerms | "failed"> {
  const annual = await readAnnualTopupDiscount(admin, input.userId, input.packId, input.now);
  if (annual === "failed") return "failed";
  return decideTopupTerms({
    netHalalas: input.netHalalas,
    points: input.points,
    bonusPct: await readTopupBonusPct(admin, input.packId),
    founderHalalas: input.founderHalalas,
    founderMode: input.founderHalalas > 0 ? await readFounderBonusMode(admin) : DEFAULT_FOUNDER_BONUS_MODE,
    annual,
  });
}

/** payment_orders.metadata.annual_discount */
export function annualTopupDiscountMetadata(annual: NonNullable<TopupTerms["annual"]>, listNetHalalas: number) {
  return { plan_id: annual.planId, pct: annual.pct, discount_halalas: annual.discountHalalas, list_net_halalas: listNetHalalas };
}
