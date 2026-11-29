/**
 * aiFirstPaint.ts — what the first HTML of /ai shows (batch seo3, polish).
 *
 * The /ai layout waits for the session before it picks a dashboard shell.
 * The server has no session, so the first HTML of /ai used to be that wait
 * (a logo and «جارٍ التحميل...») and nothing else: no heading, no text.
 *
 * Now, on /ai exactly, the first HTML carries the public hub (its heading,
 * its intro and its list of capabilities) AND the wait, hidden. The style and
 * the script are drawn by the /ai layout BEFORE the page and the wait (the
 * page itself streams in later in the same HTML), so both apply from the
 * first byte that could be painted:
 *
 *   - a visitor (and a search engine) sees the hub at once;
 *   - a browser that holds a session cookie runs the small script below
 *     before the hub is drawn: it marks <html>, the CSS hides the hub and
 *     shows the wait, so a signed-in user still sees what he saw before
 *     (the wait, then his dashboard) — no flash of the visitor page;
 *   - once the session is known the layout removes the mark (an expired
 *     cookie then shows the hub, as for any visitor).
 *
 * The cookie test is the one /laws uses (src/app/laws/components/
 * sessionCookie.ts); aiFirstPaint.test.ts holds the two patterns equal.
 *
 * Pure: no imports, so `node --test` loads it.
 */

/** A Supabase session cookie: `sb-<ref>-auth-token` or one of its `.N` chunks. */
export const AI_SESSION_COOKIE_RE = /(?:^|;\s*)sb-[^=;\s]+-auth-token(?:\.\d+)?=/;

/** The mark on <html> while a session may be loading. */
export const AI_WAIT_ATTR = "data-nz-ai-wait";

/** The wrapper of the public hub, and of the hidden wait. */
export const AI_GUEST_ATTR = "data-ai-guest";
export const AI_WAIT_SLOT_ATTR = "data-ai-wait";

/** Runs before the hub is parsed; never throws. */
export const AI_FIRST_PAINT_SCRIPT =
  `(function(){try{if(${AI_SESSION_COOKIE_RE.toString()}.test(document.cookie))` +
  `document.documentElement.setAttribute(${JSON.stringify(AI_WAIT_ATTR)},"")}catch(e){}})();`;

/**
 * The wait is hidden unless <html> carries the mark; the hub is hidden while
 * it does. The page streams in after the route's own loading fallback
 * (src/app/ai/loading.tsx, a Suspense boundary that React marks with a
 * `<template id="B:…">` until the page replaces it): while that fallback is on
 * screen the wait stays hidden, so there is one spinner, never two.
 */
export const AI_FIRST_PAINT_CSS =
  `[${AI_WAIT_SLOT_ATTR}]{display:none}` +
  `html[${AI_WAIT_ATTR}] [${AI_WAIT_SLOT_ATTR}]{display:block}` +
  `html[${AI_WAIT_ATTR}] template[id^="B:"]~[${AI_WAIT_SLOT_ATTR}]{display:none}` +
  `html[${AI_WAIT_ATTR}] [${AI_GUEST_ATTR}]{display:none}`;
