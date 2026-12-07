/**
 * src/lib/rateLimitRoutes.ts — the pure "which bucket, if any, applies to
 * this (method, pathname)" tables for the proxy's rate limiter.
 *
 * This lives beside src/lib/rateLimit.ts rather than inside src/proxy.ts for
 * the same reason src/lib/auth/routeAccess.ts was split out of that file:
 * proxy.ts imports next/server, so nothing can import proxy.ts itself to pin
 * a claim about which paths are rate-limited — the claim would be untestable.
 * These two functions perform no I/O and read nothing but their own
 * arguments; src/proxy.ts imports both and reads no table of its own.
 */

import { isCloudflareIp, isPrivateOrLoopbackIp } from "./cloudflareIp.ts";

// POST-only, matched against `pathname`. Dynamic segments ([token]/[code])
// are matched with a single-segment wildcard, not a literal value.
export const STRICT_RATE_LIMITED_ROUTES: readonly RegExp[] = [
  /^\/api\/v1\/share\/[^/]+\/verify$/, // POST /api/v1/share/[token]/verify
  /^\/api\/v1\/library\/invitations\/redeem$/, // POST /api/v1/library/invitations/redeem
  /^\/api\/v1\/invite\/[^/]+\/accept$/, // POST /api/v1/invite/[code]/accept
  /^\/api\/v1\/contact$/, // POST /api/v1/contact
  // Batch l13 founder (owner Q144 أ): a founder invite code is redeemed here.
  /^\/api\/v1\/membership\/founder\/invites\/redeem$/, // POST …/membership/founder/invites/redeem
  // Batch l16 (owner س٢١٥): the public appeal against a suspension.
  /^\/api\/v1\/suspension-appeal$/, // POST /api/v1/suspension-appeal
];

export const GENERAL_RATE_LIMITED_METHODS: ReadonlySet<string> = new Set([
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);

/** True when `method` + `pathname` is one of the four strict-bucket POST actions. */
export function isStrictRateLimitedRoute(method: string, pathname: string): boolean {
  return method === "POST" && STRICT_RATE_LIMITED_ROUTES.some((re) => re.test(pathname));
}

// POST /api/v1/coupons/validate (P7) answers whether a coupon code exists for
// this buyer — a guessing oracle. Its own bucket, not the strict one: the
// strict bucket is shared per address by the four routes above, so ten coupon
// tries would also lock a visitor out of the contact form and invite
// acceptance. The proxy's bucket is only a per-address ceiling (X-Real-IP);
// the real budget is per signed-in user inside the route
// (src/lib/payments/couponAttempts.ts), and checkout's coupon refusals spend
// the same budget, so guessing through checkout is limited too. Checkout
// itself stays in the general bucket at the proxy.
export const COUPON_VALIDATE_RE = /^\/api\/v1\/coupons\/validate$/;

/** True for POST /api/v1/coupons/validate. */
export function isCouponValidateRoute(method: string, pathname: string): boolean {
  return method === "POST" && COUPON_VALIDATE_RE.test(pathname);
}

// Owner item 18 (batch l7): a staff backup code (POST /api/v1/auth/mfa/recover).
// Its own bucket, per address: the database also locks the account after 5
// refused codes in 15 minutes (admin_mfa_backup_code_consume, 20261127_50).
export const MFA_RECOVER_RE = /^\/api\/v1\/auth\/mfa\/recover$/;

/** True for POST /api/v1/auth/mfa/recover. */
export function isMfaRecoverRoute(method: string, pathname: string): boolean {
  return method === "POST" && MFA_RECOVER_RE.test(pathname);
}

// The law reader, search, scoped search and autocomplete read article text with the service
// role since 20260929_01 (article text is server-only), which also drops the
// database's anon statement timeout. A per-client ceiling keeps one client
// from walking the corpus or queueing slow searches (plan P0-27).
// Search is a POST (search/route.ts exports only POST); the others are GETs.
export const LIBRARY_READ_RATE_LIMITED_ROUTES: ReadonlyArray<{ method: string; re: RegExp }> = [
  { method: "POST", re: /^\/api\/library\/search$/ }, // POST /api/library/search
  { method: "GET", re: /^\/api\/library\/autocomplete$/ }, // GET /api/library/autocomplete
  // Note ١٢-٣: «هل تقصد» — an unauthenticated service-role RPC on every zero-result search.
  { method: "GET", re: /^\/api\/library\/search\/suggest$/ }, // GET /api/library/search/suggest
  { method: "GET", re: /^\/api\/library\/laws\/[^/]+$/ }, // GET /api/library/laws/[slug]
  // N2.6: search inside one law / collection series / book series — the
  // same server-only text, read as the service role.
  { method: "POST", re: /^\/api\/library\/scoped-search$/ }, // POST /api/library/scoped-search
];

/** True for a request to one of the article-text library routes above. */
export function isLibraryReadRateLimitedRoute(method: string, pathname: string): boolean {
  return LIBRARY_READ_RATE_LIMITED_ROUTES.some((r) => r.method === method && r.re.test(pathname));
}

// Owner note ١٣ C03: EVERY library route and the library invitations are
// under a per-visitor budget — not only the four article-text routes above.
// Three extra buckets, each paired in src/proxy.ts with a wider
// ceiling on the proxy-resolved IP (CF-Connecting-IP alone is forgeable by
// anyone reaching the origin directly):
//   library-any   every method under /api/library/ and /api/v1/library/ — a
//                 catch-all, so a route added later (search/suggest,
//                 folders/titles, v1/library/my-grant on the open library
//                 branch) is covered from the day it exists. Folder writes
//                 live under /api/library/, outside the general /api/v1 bucket.
//   library-doc   GET of one document: laws/[slug], books/[slug],
//                 precedents/[slug], decrees/[id] (the heavy reads; the
//                 durable per-user quota, src/lib/library/readQuota.ts, is
//                 counted on the same four)
//   library-init  GET /api/library/init — the catalogue, up to 200 rows a page
// /api/v1/library/invitations/redeem keeps the strict bucket as well.
// The library AI is POST /api/v1/ai/runs: the general bucket here, and a
// per-tool daily limit in ai_start_run. The old "library-ai" bucket covered
// /api/ai/*, where no route is left since the free explain-article and
// library-chat routes were deleted (Wave 1 task 2 review M8);
// rateLimitRoutes.test.ts fails if a route appears there again.
export type LibraryBudgetBucket = "library-any" | "library-doc" | "library-init";

/**
 * The pathname with each segment percent-decoded once, so `/api/librar%79/…`
 * or `/api/library/law%73/…` cannot slip past a regex written for the plain
 * spelling, whatever the router does with it. A segment that decodes to
 * something containing "/" (an encoded %2F) or does not decode is kept as it
 * came. Pure; used by libraryBudgetBuckets and src/lib/library/readQuota.ts.
 */
export function canonicalApiPath(pathname: string): string {
  return pathname
    .split("/")
    .map((seg) => {
      if (!seg.includes("%")) return seg;
      try {
        const decoded = decodeURIComponent(seg);
        return decoded.includes("/") ? seg : decoded;
      } catch {
        return seg;
      }
    })
    .join("/");
}

export const LIBRARY_ANY_RE = /^\/api\/(?:v1\/)?library(?:\/|$)/;
export const LIBRARY_DOC_RE = /^\/api\/library\/(?:laws|books|precedents|decrees)\/[^/]+$/;
export const LIBRARY_INIT_RE = /^\/api\/library\/init$/;

/** The note-١٣ buckets this request counts against (empty: none). Every method. */
export function libraryBudgetBuckets(method: string, rawPathname: string): LibraryBudgetBucket[] {
  const m = method.toUpperCase();
  const pathname = canonicalApiPath(rawPathname);
  const out: LibraryBudgetBucket[] = [];
  if (LIBRARY_ANY_RE.test(pathname)) out.push("library-any");
  if ((m === "GET" || m === "HEAD") && LIBRARY_DOC_RE.test(pathname)) out.push("library-doc");
  if ((m === "GET" || m === "HEAD") && LIBRARY_INIT_RE.test(pathname)) out.push("library-init");
  return out;
}

// The client's case tracking page (N3.6, /track/[token]) is public and keyed
// only by an unguessable 256-bit token. A per-client ceiling keeps a script
// from walking tokens or hammering the service-role read behind it; a client
// opening his link a few times a day never comes near it. GET and HEAD.
export const TRACKING_PAGE_RE = /^\/track\/[^/]+$/;

/** True for a GET/HEAD of /track/<one segment>. */
export function isTrackingPageRoute(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && TRACKING_PAGE_RE.test(pathname);
}

// The client's 4-digit check on a tracking link (D2, owner ٢٧٦). The database
// locks a link after 5 wrong tries; this pair of buckets caps one visitor
// walking many links. It is NOT the strict bucket: that one keys on the
// proxy-resolved IP alone, which may be one Cloudflare edge shared by many
// clients (see libraryReadClientKey), so the proxy keys it like the tracking
// page — the visitor key plus a wider per-IP ceiling. POST only.
export const TRACKING_UNLOCK_RE = /^\/api\/v1\/track\/[^/]+\/unlock$/;

/** True for a POST of /api/v1/track/<one segment>/unlock. */
export function isTrackingUnlockRoute(method: string, pathname: string): boolean {
  return method === "POST" && TRACKING_UNLOCK_RE.test(pathname);
}

// «تحميل الكل (ZIP)» (D3, owner ٢٥٦): one GET reads up to 200 files / 500 MB
// out of Storage, so it gets its own bucket — the general bucket counts only
// writes. Keyed like the tracking buckets (visitor key plus a wider per-IP
// ceiling), for the same shared-edge reason. The exact path only.
export const ATTACHMENTS_ZIP_RE = /^\/api\/v1\/attachments\/zip$/;

/** True for a GET/HEAD of /api/v1/attachments/zip. */
export function isAttachmentsZipRoute(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && ATTACHMENTS_ZIP_RE.test(pathname);
}

// «معاينة» (S2-B8): a GET that may unzip a Word file of up to 22 MB, so it gets
// its own bucket, as the ZIP download does: the general bucket counts only writes.
export const DOCUMENT_PREVIEW_RE = /^\/api\/v1\/documents\/[^/]+\/preview$/;

/** True for a GET/HEAD of /api/v1/documents/<one segment>/preview. */
export function isDocumentPreviewRoute(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && DOCUMENT_PREVIEW_RE.test(pathname);
}

// GET /api/v1/ai/points-standing (the «رصيدك من النقاط لا يكفي» banner): three
// database reads per call, and a GET, so the general bucket (writes only)
// never counted it (final review M2). The proxy gives it the general bucket's
// policy under its own name, so banner reads never spend the write budget.
// The exact path only: the job-poll GETs on /api/v1/ai/runs/<id> stay free.
export const POINTS_STANDING_RE = /^\/api\/v1\/ai\/points-standing$/;

/** True for a GET/HEAD of /api/v1/ai/points-standing. */
export function isPointsStandingRoute(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && POINTS_STANDING_RE.test(pathname);
}

// GET /api/v1/ai/tool-status (S3-07): the same kind of reads, the same policy, its
// own name. A screen shows a tool's price only after this answers, so a banner that
// spent a shared budget must not close a tool. A 429 here gets one retry in
// toolStatusClient.ts. The exact path only.
export const TOOL_STATUS_RE = /^\/api\/v1\/ai\/tool-status$/;

/** True for a GET/HEAD of /api/v1/ai/tool-status. */
export function isToolStatusRoute(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && TOOL_STATUS_RE.test(pathname);
}

// POST /api/v1/ai/runs may read and unzip up to 22 MB of a caller's files before it
// charges anything, so a script could spend server CPU for free. Keyed like the
// tracking buckets (visitor key plus a wider per-IP ceiling), on top of the general
// write bucket. A 429 here comes before any charge, and every caller shows its error
// text as any refusal. The exact path only: the polls under it stay free.
export const AI_RUN_START_RE = /^\/api\/v1\/ai\/runs$/;

/** True for a POST of /api/v1/ai/runs. */
export function isAiRunStartRoute(method: string, pathname: string): boolean {
  return method === "POST" && AI_RUN_START_RE.test(pathname);
}

// The card a printed QR opens (q343): /verify/<token> and the service-role read it
// makes. Public and keyed only by an unguessable token, as the tracking page, so
// the same arrangement: the visitor key plus a wider ceiling per proxy-resolved IP.
// One scan costs two requests here. A refused read sends the visitor home, as any
// other answer that is not a card does.
export const LETTERHEAD_VERIFY_RE = /^(?:\/verify|\/api\/v1\/letterhead\/verify)\/[^/]+$/;

/** True for a GET/HEAD of /verify/<one segment> or /api/v1/letterhead/verify/<one segment>. */
export function isLetterheadVerifyRoute(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && LETTERHEAD_VERIFY_RE.test(pathname);
}

// GET /api/v1/ai/runs/progress (useAiRun while a POST is in flight): a session
// check plus up to two service reads, about 40 times a minute per open run. The
// same arrangement as points-standing: the general policy under its own name, so
// these reads never spend the write budget. A 429 here costs the waiting screen
// one update: aiRunClient waits and polls again, and the POST still answers.
// The exact path only: the job polls on /api/v1/ai/runs/<id> stay free.
export const AI_RUN_PROGRESS_RE = /^\/api\/v1\/ai\/runs\/progress$/;

/** True for a GET/HEAD of /api/v1/ai/runs/progress. */
export function isAiRunProgressRoute(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && AI_RUN_PROGRESS_RE.test(pathname);
}

// N10 (owner raw log [48], batch l12-access): «معاينة المصدر» — GET
// /api/v1/ai/source-preview — shows the text of a cited source inside an AI
// answer. Every GET was free of any bucket (the general one counts writes
// only), so a script could walk sources through it. Its own bucket, keyed
// like the document preview (visitor key plus a wider per-IP ceiling). The
// exact path only.
export const SOURCE_PREVIEW_RE = /^\/api\/v1\/ai\/source-preview$/;

/** True for a GET/HEAD of /api/v1/ai/source-preview. */
export function isSourcePreviewRoute(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && SOURCE_PREVIEW_RE.test(pathname);
}

// Batch l12-access (owner file 10 ب23): POST /api/v1/auth/sign-in checks a
// password with GoTrue. The account lockout is in the database (5 wrong in
// 15 minutes per account); this bucket stops one visitor spraying many
// accounts through the route. Keyed like the tracking unlock (visitor key
// plus a wider per-IP ceiling). The exact path only.
export const AUTH_SIGN_IN_RE = /^\/api\/v1\/auth\/sign-in$/;

/** True for a POST of /api/v1/auth/sign-in. */
export function isAuthSignInRoute(method: string, pathname: string): boolean {
  return method === "POST" && AUTH_SIGN_IN_RE.test(pathname);
}

// Batch l17: «نسيت كلمة المرور» by a WhatsApp code — POST
// /api/v1/auth/password-reset/whatsapp/start (sends a code) and …/verify
// (checks it and sets the password). Its own bucket, keyed like the sign-in
// (visitor key plus a wider per-IP ceiling); the database caps codes per
// account and per number, and five wrong tries kill a code.
export const PASSWORD_RESET_WHATSAPP_RE = /^\/api\/v1\/auth\/password-reset\/whatsapp\/(?:start|verify)$/;

/** True for a POST of /api/v1/auth/password-reset/whatsapp/start or …/verify. */
export function isPasswordResetWhatsAppRoute(method: string, pathname: string): boolean {
  return method === "POST" && PASSWORD_RESET_WHATSAPP_RE.test(pathname);
}

/**
 * The visitor key for the library-read bucket and the other visitor buckets
 * in src/proxy.ts. nezamy.sa is served through Cloudflare (Server: cloudflare,
 * CF-RAY on every response, 2026-09-29), and nothing in the repo shows nginx
 * restoring the visitor's address — so X-Real-IP may be a Cloudflare edge
 * shared by many readers, and one busy edge would throttle them all.
 * Cloudflare puts the visitor's address in CF-Connecting-IP.
 *
 * That header is used ONLY when `fallback` (the proxy-resolved peer,
 * X-Real-IP first) is a Cloudflare edge address (src/lib/cloudflareIp.ts),
 * where Cloudflare itself sets it, or a loopback / private address (a local
 * hop such as a tunnel daemon or a container network, where the peer says
 * nothing about the visitor and the header is the only per-visitor signal —
 * the behaviour before 2026-11-09). Any other peer is counted by its own
 * address (audit SAST-03, 2026-11-09). Once nginx restores the visitor
 * address itself (real_ip_header), the peer is the visitor and this returns
 * it unchanged.
 */
export function libraryReadClientKey(
  getHeader: (name: string) => string | null | undefined,
  fallback: string,
): string {
  if (!isCloudflareIp(fallback) && !isPrivateOrLoopbackIp(fallback)) return fallback;
  const cf = getHeader("cf-connecting-ip");
  if (cf && cf.trim() !== "") return cf.trim().slice(0, 64);
  return fallback;
}

/**
 * Exact paths outside the general bucket. POST /api/v1/payments/webhook is hit
 * only by Moyasar's servers (a few shared addresses, retrying each event up to
 * six times) and is guarded by the webhook secret instead. The exact path only
 * — the rest of /api/v1/payments/ (checkout included) stays limited.
 */
export const RATE_LIMIT_EXEMPT_API_PATHS: ReadonlySet<string> = new Set([
  "/api/v1/payments/webhook",
  // Zernio's WhatsApp events (lawyer outreach, 2026-12-07): a few shared
  // addresses retrying each event up to 7 times; the route verifies the HMAC
  // signature (X-Zernio-Signature) before it reads anything.
  "/api/v1/webhooks/zernio",
  // n8n's AI job results (20261027_10): one address, key-authenticated;
  // throttling it would leave paid runs to time out and be refunded.
  "/api/v1/ai/callback",
  // n8n mid-workflow Hybrid Legal GraphRAG lookup: key-authenticated via X-Nzamy-Key.
  "/api/v1/ai/graph-retrieve",
]);

/**
 * True for any mutating request (POST/PUT/PATCH/DELETE) under /api/v1, except
 * the /api/v1/cron/* and /api/v1/n8n/* subtrees — hit only by this app's own
 * scheduled job and by the n8n automation backend respectively, never by a
 * browser.
 *
 * Subtree match only (`/api/v1/cron/`, trailing slash), not the bare
 * `/api/v1/cron` or `/api/v1/n8n` path — mirroring the trailing-slash
 * reasoning in src/lib/auth/routeAccess.ts. Verified against the actual route
 * tree rather than assumed: there is no route file at either bare path today
 * (only src/app/api/v1/cron/deadlines/route.ts and
 * src/app/api/v1/n8n/callback/route.ts; n8n/trigger was removed 2026-11-09),
 * so the trailing-slash form
 * excludes everything that exists under both subtrees. If a route is ever
 * added directly at `/api/v1/cron` or `/api/v1/n8n` (no further segment), it
 * would NOT match either exclusion and so WOULD be rate-limited by the
 * general bucket — re-check this the day one is added.
 *
 * Exact paths in RATE_LIMIT_EXEMPT_API_PATHS (above) are excluded too.
 */
export function isGeneralRateLimitedApiPath(method: string, pathname: string): boolean {
  if (!GENERAL_RATE_LIMITED_METHODS.has(method)) return false;
  if (!pathname.startsWith("/api/v1/")) return false;
  if (pathname.startsWith("/api/v1/cron/")) return false;
  if (pathname.startsWith("/api/v1/n8n/")) return false;
  if (RATE_LIMIT_EXEMPT_API_PATHS.has(pathname)) return false;
  return true;
}

// S5 (owner package 17 Nov, file 04): «الحجز 3 كل 10 دقائق لكل مستخدم». The
// founder seat is reserved INSIDE POST /api/v1/payments/checkout
// (founder_reserve_seat, src/lib/payments/checkoutCore.ts), and the proxy
// cannot tell a founder checkout from any other without reading the body,
// which it does not do. So every checkout start counts: 3 per 10 minutes per
// signed-in user (a verified getUser() in the proxy, on this path only),
// and per proxy-resolved IP when there is no verifiable session. A refusal
// comes before any order or reservation is written. POST only; the exact
// path, percent-decoded once (canonicalApiPath) so an encoded spelling of the
// same route is counted too.
export const CHECKOUT_START_RE = /^\/api\/v1\/payments\/checkout$/;

/** True for a POST of /api/v1/payments/checkout. */
export function isCheckoutStartRoute(method: string, pathname: string): boolean {
  return method.toUpperCase() === "POST" && CHECKOUT_START_RE.test(canonicalApiPath(pathname));
}

/** 3 checkout starts per 10 minutes (owner S5). */
export const CHECKOUT_START_POLICY = Object.freeze({ windowMs: 10 * 60 * 1000, max: 3 });

/**
 * The bucket key: the verified user id when there is one, else the IP. The
 * two spaces never collide (prefixes), so a guest's address can never spend
 * a user's budget or the reverse.
 */
export function checkoutStartKey(userId: string | null | undefined, ip: string): string {
  return typeof userId === "string" && userId.length > 0 ? `user:${userId}` : `ip:${ip}`;
}

/** The Arabic refusal, with the wait in whole minutes (at least 1). */
export function checkoutStartRefusalAr(retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil((Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : 60) / 60));
  const wait =
    minutes === 1 ? "دقيقة" : minutes === 2 ? "دقيقتين" : minutes <= 10 ? `${minutes} دقائق` : `${minutes} دقيقة`;
  return `محاولات دفع كثيرة خلال وقت قصير. حاول مرة أخرى بعد ${wait}.`;
}
