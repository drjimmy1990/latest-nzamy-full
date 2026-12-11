/**
 * couponWrongPlace.ts — a code used in the wrong place (owner package 12-10).
 *
 *   L-23 — the free-month campaign code on a product it does not cover used to
 *          answer the generic «كود الخصم لا ينطبق على هذا المنتج». It now names
 *          the campaign's plan (the catalog label of its plan_ref) and links to
 *          that plan's checkout with the code: one click to the right plan.
 *
 * The refusal writes nothing and consumes nothing: the code stays good for the
 * right product. A product is named only where the row makes it knowable;
 * otherwise the caller keeps its generic sentence.
 *
 * Never names a code (couponCodeLiterals.test.ts): the code is the caller's.
 * Pure: relative imports only, so `node --test` loads it. Not imported by
 * checkoutView's own imports (lawsOfferCheckout → libraryTrialCore), so no
 * cycle; libraryTrialCore takes its named refusal from the caller instead.
 */

import { PAYABLE_ITEMS, type Billing } from "./catalog.ts";
import { checkoutHref } from "./checkoutView.ts";
import { COUPON_NOT_FOR_ITEM_AR } from "./couponRules.ts";
import type { LibraryTrialCampaignRow } from "../library/libraryTrialCore.ts";
import { LIBRARY_TRIAL_BILLING } from "../library/libraryTrialCore.ts";

/** The code of a refusal that names where the code belongs. */
export const COUPON_WRONG_PLACE_CODE = "coupon_wrong_place";

/** The refusal: not this product, but that one — and the code is still good. */
export function couponMeantForAr(labelAr: string): string {
  return `هذا الكود لا ينطبق على هذا المنتج، وهو مخصّص لـ«${labelAr}». لم يُستهلك الكود، ويمكنك استخدامه هناك.`;
}

/** The link's label. */
export function couponGoToAr(labelAr: string): string {
  return `اذهب إلى «${labelAr}»`;
}

export interface WrongPlaceBody {
  error: string;
  code: typeof COUPON_WRONG_PLACE_CODE;
  href: string;
  hrefLabel: string;
}

/**
 * The refusal that sends the buyer to `itemId`'s checkout in `billing`, with
 * the code. Null when that item is not sold online in that billing (the
 * caller keeps its own sentence).
 */
export function wrongPlaceCheckoutReply(code: string, itemId: string, billing: string): { status: 400; body: WrongPlaceBody } | null {
  const item = Object.hasOwn(PAYABLE_ITEMS, itemId) ? PAYABLE_ITEMS[itemId] : undefined;
  if (!item) return null;
  const href = checkoutHref(itemId, billing as Billing, true, true);
  if (!href) return null;
  return {
    status: 400,
    body: {
      error: couponMeantForAr(item.labelAr),
      code: COUPON_WRONG_PLACE_CODE,
      href: `${href}&coupon=${encodeURIComponent(code)}`,
      hrefLabel: couponGoToAr(item.labelAr),
    },
  };
}

/**
 * L-23: the free-month campaign code on another item or billing — its plan
 * (plan_ref) in the campaign billing, with the code; the generic sentence
 * when that plan is not on sale.
 */
export function trialWrongPlaceReply(
  campaign: Pick<LibraryTrialCampaignRow, "coupon_code" | "plan_ref">,
): { status: 400; body: WrongPlaceBody | { error: string } } {
  return wrongPlaceCheckoutReply(campaign.coupon_code, campaign.plan_ref, LIBRARY_TRIAL_BILLING) ?? { status: 400, body: { error: COUPON_NOT_FOR_ITEM_AR } };
}
