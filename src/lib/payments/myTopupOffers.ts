/**
 * myTopupOffers.ts — release 32 track B (owner v10, 19 Dec 2026): the discount
 * ONE account has now on each point pack it may buy, for the line under the
 * pack (GET /api/v1/pricing/topup-offers/mine → useMyTopupOffers). A visitor
 * without one reads topupOffers' short general line instead.
 *
 * The same reads and the same rule as checkout (readYearlyHoldings,
 * founderDiscountDue, readFounderModeFor, decideTopupTerms), once for all the
 * packs. Display only: checkout decides again and freezes what it charges.
 *
 * Relative imports only (type-only for Supabase), so `node --test` and the
 * browser load it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { bookEntry, formatSarAmount } from "../pricing/priceBook.ts";
import { annualTopupPct, bestAnnual, decideTopupTerms, readAnnualTopupDiscountMap, readFounderModeFor, readYearlyHoldings } from "./annualTopupDiscount.ts";
import { quote } from "./catalog.ts";
import { founderDiscountBps, founderDiscountDue, founderDiscountHalalas } from "./founderDiscount.ts";
import { bonusPctFor, DEFAULT_FOUNDER_BONUS_MODE, readTopupBonusMap, TOPUP_BONUS_PACK_IDS } from "./topupBonus.ts";

export interface MyTopupOffer {
  /** Whose rule gives it: his yearly plan, or his founder status. */
  readonly kind: "annual" | "founder";
  /** Percent off the pack's price before VAT. */
  readonly pct: number;
  /** The pack's bonus points: they come with it, it stands in their place, or the pack has none. */
  readonly bonus: "with" | "instead" | "none";
}
/** pack id → his discount on it; a pack without one is not named. */
export type MyTopupOffers = Readonly<Record<string, MyTopupOffer>>;

/** This account's discounts at `now`; "failed" when something they rest on cannot be read. Never throws. */
export async function readMyTopupOffers(admin: SupabaseClient, userId: string, now: Date): Promise<MyTopupOffers | "failed"> {
  try {
    const { data, error } = await admin.from("profiles").select("user_type").eq("id", userId).maybeSingle();
    if (error) {
      console.error("[payments/my-topup-offers] reading the account type failed:", error.code);
      return "failed";
    }
    const userType = (data as { user_type?: unknown } | null)?.user_type;
    const packs = TOPUP_BONUS_PACK_IDS.filter((id) => typeof userType === "string" && bookEntry(id)?.buyers.includes(userType));
    if (packs.length === 0) return {};
    const map = await readAnnualTopupDiscountMap(admin);
    if (map === "failed") return "failed";
    const [held, founder, bonus] = await Promise.all([
      readYearlyHoldings(admin, userId, Object.keys(map).filter((plan) => packs.some((id) => annualTopupPct(map, plan, id) > 0)), now),
      founderDiscountDue(admin, userId, "topup", now),
      readTopupBonusMap(admin),
    ]);
    if (held === "failed" || founder === null || bonus === "failed") return "failed";
    const bps = founder ? await founderDiscountBps(admin) : 0;
    const founderMode = bps > 0 ? await readFounderModeFor(admin, userId, now) : DEFAULT_FOUNDER_BONUS_MODE;
    if (founderMode === "failed") return "failed";
    const mine: Record<string, MyTopupOffer> = {};
    for (const id of packs) {
      const price = quote(id, "once");
      if (!price.ok) continue;
      const bonusPct = bonusPctFor(bonus, id);
      const terms = decideTopupTerms({
        netHalalas: price.netHalalas,
        points: bookEntry(id)?.points ?? 0,
        bonusPct,
        founderHalalas: founderDiscountHalalas(price.netHalalas, bps),
        founderMode,
        annual: bestAnnual(map, held, id),
      });
      const kind = terms.founderHalalas > 0 ? "founder" : terms.annual ? "annual" : null;
      if (!kind) continue;
      mine[id] = {
        kind,
        pct: terms.annual ? terms.annual.pct : bps / 100,
        bonus: terms.grant.bonus_points > 0 ? "with" : bonusPct > 0 ? "instead" : "none",
      };
    }
    return mine;
  } catch (err) {
    console.error("[payments/my-topup-offers] threw:", err instanceof Error ? err.name : "error");
    return "failed";
  }
}

/** The route's answer as the cards use it; null when it is not one. */
export function parseMyTopupOffers(body: unknown): MyTopupOffers | null {
  const mine = (body as { mine?: unknown } | null)?.mine;
  if (!mine || typeof mine !== "object" || Array.isArray(mine)) return null;
  for (const [id, offer] of Object.entries(mine)) {
    const o = (offer ?? {}) as { kind?: unknown; pct?: unknown; bonus?: unknown };
    if (bookEntry(id)?.kind !== "topup" || (o.kind !== "annual" && o.kind !== "founder")) return null;
    if (typeof o.pct !== "number" || !(o.pct > 0 && o.pct <= 100) || !["with", "instead", "none"].includes(o.bonus as string)) return null;
  }
  return mine as MyTopupOffers;
}

/** «خصم اشتراكك السنوي ١٠٪ مع نقاط المكافأة» */
export function myTopupOfferLine(offer: MyTopupOffer, lang: "ar" | "en"): string {
  const pct = formatSarAmount(offer.pct, lang);
  if (lang === "en") {
    const bonus = { with: " plus the bonus points", instead: " instead of the bonus points", none: "" }[offer.bonus];
    return `${offer.kind === "annual" ? "Your yearly discount" : "Founder discount"}: ${pct}%${bonus}`;
  }
  const bonus = { with: " مع نقاط المكافأة", instead: " بدلاً من نقاط المكافأة", none: "" }[offer.bonus];
  return `${offer.kind === "annual" ? "خصم اشتراكك السنوي" : "خصم المؤسس"} ${pct}٪${bonus}`;
}
