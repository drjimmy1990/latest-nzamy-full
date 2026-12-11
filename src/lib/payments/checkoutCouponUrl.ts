/**
 * checkoutCouponUrl.ts — the code box's code in the /checkout address (owner
 * package v3 12-11, §8 rows 1–2; the owner's live test, cases أ and ب).
 *
 * The page reads `&coupon=` (src/app/checkout/page.tsx) and MoyasarCheckout
 * previews it. So the address is where an applied code lives through a
 * refresh:
 *   - a code the server's preview ACCEPTED is written there (router.replace:
 *     the same history entry, no new page) — a refresh previews it again and
 *     the server checks it again; nothing is spent before payment;
 *   - a removed code, or one a free activation just used, is taken out, so a
 *     refresh (or Back) never brings it back;
 *   - a refused code leaves the address as it is.
 * Only /checkout's address is touched (the top-up modal mounts the same form
 * on other pages).
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { normalizeCouponCode } from "./couponRules.ts";

export const CHECKOUT_PATH = "/checkout";

/**
 * `href` (a path, or a full URL) with `coupon=` set to `code`, or removed when
 * `code` is null — the path, the other parameters and the hash kept. Null when
 * nothing would change, when the address is not /checkout, or when the page
 * would not read the code (normalizeCouponCode).
 */
export function checkoutHrefWithCoupon(href: string, code: string | null): string | null {
  let url: URL;
  try {
    url = new URL(href, "https://nezamy.sa");
  } catch {
    return null;
  }
  if (url.pathname !== CHECKOUT_PATH) return null;
  const next = code === null ? null : normalizeCouponCode(code);
  if (code !== null && next === null) return null;
  if (url.searchParams.get("coupon") === next) return null;
  if (next === null) url.searchParams.delete("coupon");
  else url.searchParams.set("coupon", next);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The page's `coupon=` the form previews now, or null. On arrival (the
 * one-click links: the free month's, the plans screen's), and when a link
 * later brings a DIFFERENT code — /checkout keys the form on the item and
 * billing only, so a new code arrives as a new prop, not a new form. The
 * form's own address writes come back as the code already applied, or as
 * none: nothing to preview. Never after a free activation ended the checkout.
 */
export function pageCouponToPreview(input: {
  /** The page's `coupon=` (null when the code field is not shown). */
  pageCoupon: string | null;
  /** The page code the form saw last (null at first). */
  lastPageCoupon: string | null;
  /** The code of the preview on screen, if any. */
  appliedCode: string | null;
  activated: boolean;
}): string | null {
  const code = normalizeCouponCode(input.pageCoupon);
  if (input.activated || code === null) return null;
  if (code === normalizeCouponCode(input.lastPageCoupon) || code === normalizeCouponCode(input.appliedCode)) return null;
  return code;
}
