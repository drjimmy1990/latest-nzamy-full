/**
 * topupOffers.ts — what the screens say about a point pack, from the LIVE
 * settings (owner v9, 16 Dec 2026, decision 12 / OWN16-20):
 *   - its bonus points (platform_settings topup_bonus_pct, topupBonus.ts):
 *     «٣٠٠ نقطة (منها ٥٠ نقطة مكافأة)» and the pill «+٥٠ نقطة مكافأة»;
 *   - the yearly subscriber's percent (annual_topup_discount_pct,
 *     annualTopupDiscount.ts): «خصم ١٥٪ لمشترك «الباقة الذكية» السنوية».
 *
 * GET /api/v1/pricing/topup-offers answers both maps (useTopupOffers). Until
 * it answers, when it fails, or while a percent is 0, a pack shows the price
 * book's own points and no word about a bonus or a discount. Display only:
 * checkout reads the settings again and freezes what the buyer gets.
 *
 * Pure (no imports beyond the price book and the two rules): `node --test` and
 * the browser load it.
 */
import { bookEntry, formatSarAmount, topupLabelAr, topupPointsText, type BookEntry } from "../pricing/priceBook.ts";
import { annualTopupDiscountIssue, annualTopupPct, type AnnualTopupDiscountMap } from "./annualTopupDiscount.ts";
import { bonusPctFor, bonusPoints, topupBonusIssue } from "./topupBonus.ts";

export interface TopupOffers {
  /** pack id → bonus percent of its points. */
  bonus: Readonly<Record<string, number>>;
  /** plan id → pack id → percent off the price before VAT. */
  annual: AnnualTopupDiscountMap;
}

/** The route's answer, or null when it is not one (nothing extra is shown). */
export function parseTopupOffers(body: unknown): TopupOffers | null {
  const b = body as { bonus?: unknown; annual?: unknown } | null;
  if (!b || topupBonusIssue(b.bonus) !== null || annualTopupDiscountIssue(b.annual) !== null) return null;
  return { bonus: b.bonus as TopupOffers["bonus"], annual: b.annual as AnnualTopupDiscountMap };
}

function bonusOf(entry: BookEntry, offers: TopupOffers | null): number {
  return offers && entry.kind === "topup" ? bonusPoints(entry.points ?? 0, bonusPctFor(offers.bonus, entry.id)) : 0;
}

/** The pack with its bonus in its points — for the book's own wording only, never stored. */
function packWithBonus(id: string, offers: TopupOffers | null): BookEntry {
  const entry = bookEntry(id);
  if (!entry || entry.kind !== "topup") throw new Error(`not a top-up: ${id}`);
  return { ...entry, points: (entry.points ?? 0) + bonusOf(entry, offers) };
}

/** «٣٠٠ نقطة (منها ٥٠ نقطة مكافأة)», or «٢٥٠ نقطة» without a bonus. */
export function offerPointsText(id: string, offers: TopupOffers | null, lang: "ar" | "en"): string {
  return topupPointsText(packWithBonus(id, offers), lang);
}

/** «شحن ٥٠٠ — ٧٠٠ نقطة (منها ٢٠٠ نقطة مكافأة)», or «شحن ٥٠٠ (٥٠٠ نقطة)». */
export function offerLabelAr(id: string, offers: TopupOffers | null): string {
  return topupLabelAr(packWithBonus(id, offers));
}

/** «+٥٠ نقطة مكافأة»; null without a bonus (or for an id that is not a pack). */
export function offerBonusPill(id: string, offers: TopupOffers | null, lang: "ar" | "en"): string | null {
  const entry = bookEntry(id);
  const bonus = entry ? bonusOf(entry, offers) : 0;
  if (bonus <= 0) return null;
  return lang === "ar" ? `+${formatSarAmount(bonus, "ar")} نقطة مكافأة` : `+${formatSarAmount(bonus, "en")} bonus points`;
}

/** True while any pack carries a bonus. */
export function anyTopupBonus(offers: TopupOffers | null): boolean {
  return !!offers && Object.keys(offers.bonus).some((id) => bonusPctFor(offers.bonus, id) > 0);
}

/** The card names in English (the price book holds Arabic names only). */
const PLAN_NAME_EN: Readonly<Record<string, string>> = Object.freeze({ "ind-ai": "Smart AI Self-Service" });

/** One line per yearly plan that gets a percent off this pack. */
export function annualOfferLines(id: string, offers: TopupOffers | null, lang: "ar" | "en"): string[] {
  if (!offers) return [];
  return Object.keys(offers.annual).flatMap((planId) => {
    const pct = annualTopupPct(offers.annual, planId, id);
    const plan = bookEntry(planId);
    if (pct <= 0 || !plan) return [];
    return lang === "ar"
      ? [`خصم ${formatSarAmount(pct, "ar")}٪ لمشترك «${plan.labelAr}» السنوية`]
      : [`${pct}% off for yearly ${PLAN_NAME_EN[planId] ?? "plan"} subscribers`];
  });
}
