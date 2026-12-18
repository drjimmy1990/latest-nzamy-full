/**
 * plansOfferStrip.ts — the gold offer strip at the top of the plans step
 * (owner v3: L-31 (أ) «شريط عرض ذهبي مضغوط في الأعلى (سطر واحد وزر «استخدم
 * العرض»)»; L-33 «كل عرض … يظهر بإطار ذهبي وفي صدارة أي شاشة فيها باقات …
 * مع تاريخ نهايته؛ وعند انتهائه يختفي تلقائياً … مكوّناً مشتركاً واحداً»;
 * L-35 «عروض «المؤسس» المقترحة … بإطار ذهبي متقطع حتى يعتمدها المالك»).
 *
 *   - Live offers are the server's (/api/v1/offers: audience, window, seats,
 *     end date on the server clock), so an ended offer is simply not answered.
 *     Nothing here holds a date.
 *   - A proposed offer is a title and one line: no link, no price, no button.
 *     Owner v9 (16 Dec 2026, file 10): the founding-client offer is no longer
 *     proposed — «باقة العميل المؤسس» is on sale, so the individual's strip
 *     names it live (`founderPlan`: the server's sale state and seats) and the
 *     «قريباً» preview line is gone.
 *   - Advocates use their dedicated campaign endpoints. Firms have no offer.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import { FOUNDER_PLAN_ID } from "../membership/founderPlan.ts";
import type { FounderPlanCampaignId } from "../membership/founderCampaigns.ts";
import { PLANS_CONFIG, type PlansCategory, type PlansChoice } from "./plansStep.ts";

export interface ProposedOffer {
  id: string;
  titleAr: string;
  titleEn: string;
  lineAr: string;
  lineEn: string;
}

export interface PlansStripConfig {
  /** Show the server's offers for this viewer. */
  live: boolean;
  /** Proposed (not approved) offers: dashed gold, «قريباً». */
  proposed: readonly ProposedOffer[];
  /** A founder plan this category buys: named while its sale is open (release 30). */
  founderPlan?: FounderPlanCampaignId;
}

export const PLANS_OFFER_STRIP: Readonly<Record<PlansCategory, PlansStripConfig>> = Object.freeze({
  lawyer: Object.freeze({ live: false, proposed: Object.freeze([]) }),
  ngo: Object.freeze({ live: false, proposed: Object.freeze([]) }),
  government: Object.freeze({ live: false, proposed: Object.freeze([]) }),
  provider: Object.freeze({ live: false, proposed: Object.freeze([]) }),
  consultant: Object.freeze({ live: false, proposed: Object.freeze([]) }),
  firm: Object.freeze({ live: false, proposed: Object.freeze([]) }),
  individual: Object.freeze({ live: true, proposed: Object.freeze([]), founderPlan: "client-founder-2026" as const }),
});

/** Whether the category's plans step carries the strip at all. */
export function stripShown(category: PlansCategory): boolean {
  const cfg = PLANS_OFFER_STRIP[category];
  return category === "lawyer" || cfg.live || cfg.proposed.length > 0 || !!cfg.founderPlan;
}

/**
 * «استخدم العرض» in place: the offer's plan (offers.plan_ref) as this
 * category's choice, the code kept — the yearly option first, as a /pricing
 * link does. null when the offer names no plan or one this category does not
 * sell («قريباً» cards included): the button opens the offer's own page.
 */
export function offerChoiceFor(
  category: PlansCategory,
  offer: { planRef: string | null },
  coupon: string | null,
): PlansChoice | null {
  const ref = offer.planRef?.trim();
  if (!ref) return null;
  if (ref === FOUNDER_PLAN_ID) {
    return category === "lawyer" ? { card: "founder", option: { itemId: ref, billing: "once" }, coupon: null } : null;
  }
  const found: PlansChoice[] = [];
  for (const card of PLANS_CONFIG[category].cards) {
    if (card.soon) continue;
    for (const option of card.options) if (option.itemId === ref) found.push({ card: card.key, option, coupon });
  }
  return found.find((c) => c.option?.billing === "yearly") ?? found[0] ?? null;
}
