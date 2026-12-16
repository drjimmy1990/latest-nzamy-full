/**
 * couponWrongPlace.ts — a code used in the wrong place (owner package 12-10).
 *
 *   L-23 — the free-month campaign code on a product it does not cover used to
 *          answer the generic «كود الخصم لا ينطبق على هذا المنتج». It now names
 *          the campaign's plan (the catalog label of its plan_ref) and links to
 *          that plan's checkout with the code: one click to the right plan.
 *   L-30 — any code in the wrong place, at the checkout's code box (preview
 *          and start), the billing gift box and the activation button:
 *            - a free-plan code: its plan (plan_granted, metadata.grant_billing)
 *              — that plan's checkout with the code, where it is activated;
 *            - a points / library-days / days + points code: the gift box in
 *              the billing page, where those are activated (owner 12-10 test
 *              table: a points code on a plan checkout is refused);
 *            - a discount code whose excluded kinds leave exactly ONE of
 *              plan / library / service open: that kind's page;
 *            - otherwise the generic sentence + /pricing (partial until L-28,
 *              which owns the item lists).
 *          Only for a code that passed the checks the old answer needed
 *          (active, dated, uses left, this account type): a closed code keeps
 *          «غير صالح».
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
import { couponProducts, SERVICES_SCOPE, storedScope } from "./couponProducts.ts";
import { checkoutHref } from "./checkoutView.ts";
import { COUPON_NOT_FOR_ITEM_AR, type CouponRow } from "./couponRules.ts";
import { grantablePlan, isLibraryDaysCouponType } from "./couponGrantRules.ts";
import { PRICING_HREF, PRICING_LINK_AR } from "./accountCouponView.ts";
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

// ── L-30 ────────────────────────────────────────────────────────────────────

/** Where points, library-days and days + points codes are activated: the gift box («كود الهدية») of the billing page. */
export const GIFT_BOX_HREF = "/dashboard/billing";
export const POINTS_PLACE_AR = "رصيد النقاط";
export const LIBRARY_PLACE_AR = "المكتبة القانونية";

/** The refusal that sends a gift code to the billing page's gift box. */
export function wrongPlaceBoxReply(labelAr: string): { status: 400; body: WrongPlaceBody } {
  return { status: 400, body: { error: couponMeantForAr(labelAr), code: COUPON_WRONG_PLACE_CODE, href: GIFT_BOX_HREF, hrefLabel: couponGoToAr("كود الهدية") } };
}

type GrantRowFields = Pick<CouponRow, "code" | "discount_type" | "metadata"> & { plan_granted?: unknown };

/**
 * A grant code (free plan, points, library days, days + points) used at the
 * checkout of `here`: the refusal naming where it belongs, or null when it is
 * in its place (its own plan in its billing — the activation stays) or its
 * plan is unreadable (the caller answers as before). The caller has checked
 * the code is open (grantCodeOpen).
 */
export function grantCodeWrongPlace(row: GrantRowFields, here: { itemId: string; billing: string }): { status: 400; body: WrongPlaceBody } | null {
  if (row.discount_type === "plan_upgrade") {
    const billing = row.metadata?.grant_billing;
    const plan = grantablePlan(row.plan_granted, billing);
    if (!plan || typeof billing !== "string") return null;
    if (plan.id === here.itemId && billing === here.billing) return null;
    return wrongPlaceCheckoutReply(row.code, plan.id, billing) ?? wrongPlaceBoxReply(plan.labelAr);
  }
  if (row.discount_type === "points_grant") return wrongPlaceBoxReply(POINTS_PLACE_AR);
  if (isLibraryDaysCouponType(row.discount_type)) return wrongPlaceBoxReply(LIBRARY_PLACE_AR);
  return null;
}

/**
 * The kinds a discount code may be left for, named as the admin coupons page
 * names them (EXCLUDABLE_KINDS) and the page each is bought on.
 */
export const DISCOUNT_KIND_PLACES: Readonly<Record<"plan" | "library" | "service", { labelAr: string; href: string }>> = Object.freeze({
  plan: Object.freeze({ labelAr: "الباقات", href: PRICING_HREF }),
  library: Object.freeze({ labelAr: "المكتبة", href: "/laws/subscribe" }),
  service: Object.freeze({ labelAr: "الخدمات", href: "/services" }),
});

/** The one kind a discount code's excluded_kinds leave open, or null (none, or more than one). */
type ScopeRow = Partial<Pick<CouponRow, "excluded_kinds" | "metadata" | "code">>;

export function discountCodePlace(row: ScopeRow): { labelAr: string; href: string } | null {
  const excluded = new Set(row.excluded_kinds ?? []);
  const scope = storedScope(row.metadata);
  if (scope !== undefined) {
    const service = scope.includes(SERVICES_SCOPE) && !excluded.has("service");
    const items = couponProducts.filter(p => scope.includes(p.id) && !excluded.has(p.kind));
    if (!items.length) return service ? DISCOUNT_KIND_PLACES.service : null;
    if (!row.code) return null;
    const names = [...new Set(items.map(p => p.labelAr))];
    if (service) names.push(DISCOUNT_KIND_PLACES.service.labelAr);
    return { labelAr: names.length > 3 ? "المنتجات المحددة للكود" : names.join("، "), href: "/redeem?code=" + encodeURIComponent(row.code) };
  }
  const open = (Object.keys(DISCOUNT_KIND_PLACES) as Array<keyof typeof DISCOUNT_KIND_PLACES>).filter((k) => !excluded.has(k));
  return open.length === 1 ? DISCOUNT_KIND_PLACES[open[0]] : null;
}

/**
 * A discount code refused as not for this item (couponRules.evaluateCoupon
 * «not_for_item»): the one kind it is left for when that is not this item's
 * kind; otherwise (a launch price, an item excluded by id, several kinds
 * open) the generic sentence and /pricing — partial until L-28.
 */
export function discountNotForItemReply(
  row: ScopeRow,
  itemKind: string,
): WrongPlaceBody | { error: string; href: string; hrefLabel: string } {
  const place = discountCodePlace(row);
  if (place?.href.startsWith("/redeem?")) {
    return { error: "لا ينطبق الكود على هذا الاختيار. نطاقه: " + place.labelAr + ". لم يُستهلك الكود.",
      code: COUPON_WRONG_PLACE_CODE, href: place.href, hrefLabel: "عرض الخيارات المتاحة لحسابك" };
  }
  const kindOpen = Object.entries(DISCOUNT_KIND_PLACES).some(([k, p]) => p === place && k === itemKind);
  if (place && !kindOpen) {
    return { error: couponMeantForAr(place.labelAr), code: COUPON_WRONG_PLACE_CODE, href: place.href, hrefLabel: couponGoToAr(place.labelAr) };
  }
  return { error: COUPON_NOT_FOR_ITEM_AR, href: PRICING_HREF, hrefLabel: PRICING_LINK_AR };
}

/** The gift box's note for a discount code left for one kind (it is used when paying there). */
export function discountCodeNoteAr(labelAr: string): string {
  return `هذا كود خصم شراء مخصّص لـ«${labelAr}» — استخدمه عند الدفع هناك.`;
}
