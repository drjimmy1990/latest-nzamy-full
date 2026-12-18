/**
 * pricingFirstPaint.ts — what the first HTML of /pricing shows (release 30,
 * track F, review M3; the /ai pattern, src/app/ai/_hub/aiFirstPaint.ts).
 *
 * The server has no session, so it cannot tell a guest from a member. The
 * first HTML draws the guest's plan area (seo1, 1285e47e: the first row of
 * cards before any script runs), and:
 *
 *   - the /pricing layout draws the style and the script below BEFORE the
 *     page, so they apply from the first byte that could be painted;
 *   - a browser that holds a session cookie runs the script: it marks <html>,
 *     and the CSS keeps the plan area unseen while the page still says the
 *     session is unknown (`data-session-pending`), so a member never sees the
 *     guest family flash up (F.md item 8);
 *   - a guest has no mark: the cards show at once, as before release 30;
 *   - once the session is known the page drops the attribute and the mark.
 *
 * Pure: no imports, so `node --test` loads it (pricingFirstPaint.test.ts).
 */

/** A Supabase session cookie: `sb-<ref>-auth-token` or one of its `.N` chunks (the /ai and /laws test). */
export const PRICING_SESSION_COOKIE_RE = /(?:^|;\s*)sb-[^=;\s]+-auth-token(?:\.\d+)?=/;

/** The mark on <html> while a session may be loading. */
export const PRICING_SESSION_ATTR = "data-nz-pricing-wait";

/** The plan area, and its flag while the session is unknown. */
export const PRICING_PLANS_ATTR = "data-pricing-plans";
export const PRICING_SESSION_PENDING_ATTR = "data-session-pending";

/** Runs before the plans are parsed; never throws. */
export const PRICING_FIRST_PAINT_SCRIPT =
  `(function(){try{if(${PRICING_SESSION_COOKIE_RE.toString()}.test(document.cookie))` +
  `document.documentElement.setAttribute(${JSON.stringify(PRICING_SESSION_ATTR)},"")}catch(e){}})();`;

/** Unseen (its space kept) only under the mark and only while the session is unknown. */
export const PRICING_FIRST_PAINT_CSS = `html[${PRICING_SESSION_ATTR}] [${PRICING_PLANS_ATTR}][${PRICING_SESSION_PENDING_ATTR}]{visibility:hidden}`;
