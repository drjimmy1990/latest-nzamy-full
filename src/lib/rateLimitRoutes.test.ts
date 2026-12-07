/**
 * rateLimitRoutes.test.ts — run with: node --test src/lib/rateLimitRoutes.test.ts
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  isStrictRateLimitedRoute,
  isGeneralRateLimitedApiPath,
  isLibraryReadRateLimitedRoute,
  libraryReadClientKey,
  isTrackingPageRoute,
  isCouponValidateRoute,
  isTrackingUnlockRoute,
  isAttachmentsZipRoute,
  isDocumentPreviewRoute,
  isPointsStandingRoute,
  isAiRunProgressRoute,
  isToolStatusRoute,
  isAiRunStartRoute,
  isLetterheadVerifyRoute,
  libraryBudgetBuckets,
  canonicalApiPath,
  isCheckoutStartRoute,
} from "./rateLimitRoutes.ts";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ─── isStrictRateLimitedRoute ────────────────────────────────────────────────

test("isStrictRateLimitedRoute: matches all four listed POST actions with a real token/code in place", () => {
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/share/abc123/verify"), true);
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/library/invitations/redeem"), true);
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/invite/xyz789/accept"), true);
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/contact"), true);
});

test("isStrictRateLimitedRoute: only POST counts, not GET/PUT/etc on the same path", () => {
  assert.equal(isStrictRateLimitedRoute("GET", "/api/v1/contact"), false);
  assert.equal(isStrictRateLimitedRoute("PUT", "/api/v1/share/abc123/verify"), false);
  assert.equal(isStrictRateLimitedRoute("DELETE", "/api/v1/invite/xyz789/accept"), false);
});

test("isStrictRateLimitedRoute: the dynamic segment is a single path segment, not a multi-segment wildcard", () => {
  // A slash inside what would need to be the [token]/[code] segment must not match.
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/share/abc/def/verify"), false);
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/invite/abc/def/accept"), false);
});

test("isStrictRateLimitedRoute: a neighbouring, unrelated route does not match", () => {
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/invite/xyz789"), false); // no /accept
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/library/invitations"), false); // no /redeem
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/share/abc123/verify/extra"), false);
});

// ─── isGeneralRateLimitedApiPath ─────────────────────────────────────────────

test("isGeneralRateLimitedApiPath: true for each mutating method under /api/v1", () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(isGeneralRateLimitedApiPath(method, "/api/v1/lawyer/consultations"), true, method);
  }
});

test("isGeneralRateLimitedApiPath: false for GET/HEAD/OPTIONS — read-only methods are never limited", () => {
  for (const method of ["GET", "HEAD", "OPTIONS"]) {
    assert.equal(isGeneralRateLimitedApiPath(method, "/api/v1/lawyer/consultations"), false, method);
  }
});

test("isGeneralRateLimitedApiPath: false for anything outside /api/v1", () => {
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v2/lawyer/consultations"), false);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/dashboard/client"), false);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1"), false); // no trailing slash, no subpath
});

test("isGeneralRateLimitedApiPath: excludes the /api/v1/cron/ subtree", () => {
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/cron/deadlines"), false);
});

test("isGeneralRateLimitedApiPath: excludes the /api/v1/n8n/ subtree", () => {
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/n8n/callback"), false);
  // Any path under the subtree, existing or not (n8n/trigger was removed 2026-11-09).
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/n8n/anything"), false);
});

test("isGeneralRateLimitedApiPath: excludes exactly /api/v1/payments/webhook (Moyasar's retries must never be throttled)", () => {
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/payments/webhook"), false);
  // exact path only: the rest of /api/v1/payments/ stays limited
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/payments/checkout"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/payments/webhookx"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/payments/webhook/x"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/payments/webhooks"), true);
});

test("isGeneralRateLimitedApiPath: excludes exactly /api/v1/webhooks/zernio (Zernio's signed retries, as Moyasar's)", () => {
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/webhooks/zernio"), false);
  // exact path only
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/webhooks/zerniox"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/webhooks/zernio/x"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/webhooks/zernios"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/webhooks/other"), true);
  // no other bucket of the proxy matches it either
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/webhooks/zernio"), false);
  assert.equal(isLibraryReadRateLimitedRoute("POST", "/api/v1/webhooks/zernio"), false);
  assert.deepEqual(libraryBudgetBuckets("POST", "/api/v1/webhooks/zernio"), []);
  assert.equal(isAiRunStartRoute("POST", "/api/v1/webhooks/zernio"), false);
  assert.equal(isCheckoutStartRoute("POST", "/api/v1/webhooks/zernio"), false);
  // the admin outreach writes stay in the general bucket
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/admin/outreach/campaigns/x/send-next"), true);
});

test("isGeneralRateLimitedApiPath: does NOT exclude a path that merely starts with the same letters", () => {
  // /api/v1/n8n-lookalike/... must not be swept up by the /api/v1/n8n/ exclusion.
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/n8n-lookalike/foo"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/crontab/foo"), true);
});

test("isGeneralRateLimitedApiPath: the four strict-bucket routes also qualify for the general bucket", () => {
  // Documented, deliberate double-counting — see src/proxy.ts's rate-limiting
  // header. A strict-matched request is checked against BOTH buckets.
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/contact"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/share/abc123/verify"), true);
});

// ─── isLibraryReadRateLimitedRoute ───────────────────────────────────────────

test("isLibraryReadRateLimitedRoute: search (POST) and the two article-text GET routes match", () => {
  // search/route.ts exports only POST — a GET-only rule would never fire on it.
  assert.equal(isLibraryReadRateLimitedRoute("POST", "/api/library/search"), true);
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/autocomplete"), true);
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/laws/labor-law"), true);
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/laws/%D9%86%D8%B8%D8%A7%D9%85"), true);
  // N2.6: the in-document search reads the server-only text as the service role too.
  assert.equal(isLibraryReadRateLimitedRoute("POST", "/api/library/scoped-search"), true);
  // Note ١٢-٣: the «هل تقصد» suggestions are a service-role RPC open to guests.
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/search/suggest"), true);
});

test("isLibraryReadRateLimitedRoute: other methods and other library routes do not", () => {
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/search"), false);
  assert.equal(isLibraryReadRateLimitedRoute("POST", "/api/library/laws/labor-law"), false);
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/init"), false);
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/laws/a/b"), false);
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/books/x"), false);
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/searchx"), false);
  assert.equal(isLibraryReadRateLimitedRoute("GET", "/api/library/scoped-search"), false);
  assert.equal(isLibraryReadRateLimitedRoute("POST", "/api/library/scoped-searchx"), false);
});

test("libraryReadClientKey: behind a Cloudflare edge, Cloudflare's visitor address wins; otherwise the proxy's resolved IP", () => {
  const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": " 203.0.113.9 " }), "172.70.1.1"), "203.0.113.9");
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "203.0.113.9" }), "2606:4700:10::ac43:1"), "203.0.113.9");
  assert.equal(libraryReadClientKey(h({}), "172.70.1.1"), "172.70.1.1");
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "  " }), "172.70.1.1"), "172.70.1.1");
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "x".repeat(200) }), "172.70.1.1").length, 64);
});

test("libraryReadClientKey: the header is ignored when the peer is not a Cloudflare edge", () => {
  const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  // A request that reached the origin directly, or nginx already restored the visitor.
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "203.0.113.9" }), "198.51.100.7"), "198.51.100.7");
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "203.0.113.9" }), "2001:db8::1"), "2001:db8::1");
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "203.0.113.9" }), "unknown"), "unknown");
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "x".repeat(200) }), "f"), "f");
});

test("libraryReadClientKey: a loopback or private peer (a local hop) still uses the header", () => {
  const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "203.0.113.9" }), "127.0.0.1"), "203.0.113.9");
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "203.0.113.9" }), "172.17.0.1"), "203.0.113.9");
  assert.equal(libraryReadClientKey(h({ "cf-connecting-ip": "203.0.113.9" }), "::1"), "203.0.113.9");
  assert.equal(libraryReadClientKey(h({}), "127.0.0.1"), "127.0.0.1");
});

// ─── isTrackingPageRoute (N3.6) ──────────────────────────────────────────────

test("isTrackingPageRoute: the public case tracking page, GET and HEAD, one token segment", () => {
  const token = "a".repeat(64);
  assert.equal(isTrackingPageRoute("GET", `/track/${token}`), true);
  assert.equal(isTrackingPageRoute("HEAD", `/track/${token}`), true);
  assert.equal(isTrackingPageRoute("GET", "/track/anything-a-scanner-tries"), true, "a guessing script is counted whatever it sends");
  assert.equal(isTrackingPageRoute("POST", `/track/${token}`), false);
  assert.equal(isTrackingPageRoute("GET", "/track"), false);
  assert.equal(isTrackingPageRoute("GET", `/track/${token}/x`), false);
  assert.equal(isTrackingPageRoute("GET", "/tracker"), false);
  assert.equal(isTrackingPageRoute("GET", "/ai/tracker"), false);
});

// ─── isCouponValidateRoute (P7) ─────────────────────────────────────────────

test("isCouponValidateRoute: POST /api/v1/coupons/validate only — its own bucket, not the shared strict one", () => {
  assert.equal(isCouponValidateRoute("POST", "/api/v1/coupons/validate"), true);
  assert.equal(isCouponValidateRoute("GET", "/api/v1/coupons/validate"), false);
  assert.equal(isCouponValidateRoute("POST", "/api/v1/coupons/validate/x"), false);
  assert.equal(isCouponValidateRoute("POST", "/api/v1/coupons"), false);
  // not in the strict bucket (ten coupon guesses must not lock out the contact form)
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/coupons/validate"), false);
  // still in the general bucket too
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/coupons/validate"), true);
});

test("isTrackingUnlockRoute: the tracking link's 4-digit check (D2), POST, one token segment — not the shared-IP strict bucket", () => {
  const token = "a".repeat(64);
  assert.equal(isTrackingUnlockRoute("POST", `/api/v1/track/${token}/unlock`), true);
  assert.equal(isTrackingUnlockRoute("GET", `/api/v1/track/${token}/unlock`), false);
  assert.equal(isTrackingUnlockRoute("POST", `/api/v1/track/${token}/x/unlock`), false);
  assert.equal(isTrackingUnlockRoute("POST", `/api/v1/track/${token}`), false);
  assert.equal(isTrackingUnlockRoute("POST", `/track/${token}/unlock`), false);
  assert.equal(isStrictRateLimitedRoute("POST", `/api/v1/track/${token}/unlock`), false);
  assert.equal(isGeneralRateLimitedApiPath("POST", `/api/v1/track/${token}/unlock`), true, "the general write bucket still applies");
});

test("isAttachmentsZipRoute: the ZIP download (D3), GET and HEAD, the exact path only — its own bucket, not the write bucket", () => {
  assert.equal(isAttachmentsZipRoute("GET", "/api/v1/attachments/zip"), true);
  assert.equal(isAttachmentsZipRoute("HEAD", "/api/v1/attachments/zip"), true);
  assert.equal(isAttachmentsZipRoute("POST", "/api/v1/attachments/zip"), false);
  assert.equal(isAttachmentsZipRoute("GET", "/api/v1/attachments/zip/x"), false);
  assert.equal(isAttachmentsZipRoute("GET", "/api/v1/attachments"), false);
  assert.equal(isAttachmentsZipRoute("GET", "/api/v1/attachments/zipper"), false);
  assert.equal(isGeneralRateLimitedApiPath("GET", "/api/v1/attachments/zip"), false, "reads are not in the general bucket");
});
test("isDocumentPreviewRoute: «معاينة» (S2-B8), GET and HEAD, one id segment only, wired to its own buckets", () => {
  assert.equal(isDocumentPreviewRoute("GET", "/api/v1/documents/42/preview"), true);
  assert.equal(isDocumentPreviewRoute("HEAD", "/api/v1/documents/42/preview"), true);
  assert.equal(isDocumentPreviewRoute("POST", "/api/v1/documents/42/preview"), false);
  assert.equal(isDocumentPreviewRoute("GET", "/api/v1/documents/42"), false);
  assert.equal(isDocumentPreviewRoute("GET", "/api/v1/documents/4/2/preview"), false);
  assert.equal(isDocumentPreviewRoute("GET", "/api/v1/documents/42/preview/x"), false);
  assert.equal(isGeneralRateLimitedApiPath("GET", "/api/v1/documents/42/preview"), false, "reads are not in the general bucket");
  const src = fs
    .readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "proxy.ts"), "utf8")
    .replace(/\r\n/g, "\n");
  assert.match(src, /const isDocumentPreviewMatch = isDocumentPreviewRoute\(method, pathname\);/);
  assert.match(src, /!isDocumentPreviewMatch &&/);
  assert.match(src, /rateLimiter\.check\("document-preview", key, DOCUMENT_PREVIEW_RATE_LIMIT\)/);
  assert.match(src, /rateLimiter\.check\("document-preview-ip", ip, DOCUMENT_PREVIEW_IP_RATE_LIMIT\)/);
});

test("isPointsStandingRoute: the banner's GET (final review M2), GET and HEAD, the exact path only — never the run polls", () => {
  assert.equal(isPointsStandingRoute("GET", "/api/v1/ai/points-standing"), true);
  assert.equal(isPointsStandingRoute("HEAD", "/api/v1/ai/points-standing"), true);
  assert.equal(isPointsStandingRoute("POST", "/api/v1/ai/points-standing"), false);
  assert.equal(isPointsStandingRoute("GET", "/api/v1/ai/points-standing/x"), false);
  assert.equal(isPointsStandingRoute("GET", "/api/v1/ai/runs"), false);
  assert.equal(isPointsStandingRoute("GET", "/api/v1/ai/runs/0b6d0c4e-1111-4222-8333-444455556666"), false);
  assert.equal(isGeneralRateLimitedApiPath("GET", "/api/v1/ai/points-standing"), false, "reads are not in the general bucket");
});

test("GET /api/v1/ai/tool-status has its own per-IP bucket, GET and HEAD, the exact path only, apart from the banner's", () => {
  assert.equal(isToolStatusRoute("GET", "/api/v1/ai/tool-status"), true);
  assert.equal(isToolStatusRoute("HEAD", "/api/v1/ai/tool-status"), true);
  assert.equal(isToolStatusRoute("POST", "/api/v1/ai/tool-status"), false);
  assert.equal(isToolStatusRoute("GET", "/api/v1/ai/tool-status/x"), false);
  assert.equal(isToolStatusRoute("GET", "/api/v1/ai/points-standing"), false);
  assert.equal(isPointsStandingRoute("GET", "/api/v1/ai/tool-status"), false, "a busy banner must not close a tool's screen");
  assert.equal(isGeneralRateLimitedApiPath("GET", "/api/v1/ai/tool-status"), false, "reads never spend the write budget");
});

test("proxy: tool-status is in the early-return guard and has its own bucket on the general policy", () => {
  const src = fs
    .readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "proxy.ts"), "utf8")
    .replace(/\r\n/g, "\n");
  assert.match(src, /const isToolStatusMatch = isToolStatusRoute\(method, pathname\);/);
  assert.match(src, /!isToolStatusMatch &&/);
  assert.match(src, /if \(isToolStatusMatch\) \{\n\s*const decision = rateLimiter\.check\("tool-status", ip, GENERAL_RATE_LIMIT\);/);
});

test("proxy: the points-standing match is in the early-return guard and has its own bucket on the general policy", () => {
  const src = fs
    .readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "proxy.ts"), "utf8")
    .replace(/\r\n/g, "\n");
  assert.match(src, /const isPointsStandingMatch = isPointsStandingRoute\(method, pathname\);/);
  assert.match(src, /!isPointsStandingMatch && libraryBuckets\.length === 0\n\s*\) return null;/);
  assert.match(src, /if \(isPointsStandingMatch\) \{\n\s*const decision = rateLimiter\.check\("points-standing", ip, GENERAL_RATE_LIMIT\);/);
});

test("isAiRunProgressRoute: the key poll (E7), GET and HEAD, the exact path only — never a run id's own polls", () => {
  assert.equal(isAiRunProgressRoute("GET", "/api/v1/ai/runs/progress"), true);
  assert.equal(isAiRunProgressRoute("HEAD", "/api/v1/ai/runs/progress"), true);
  assert.equal(isAiRunProgressRoute("POST", "/api/v1/ai/runs/progress"), false);
  assert.equal(isAiRunProgressRoute("GET", "/api/v1/ai/runs/progress/x"), false);
  assert.equal(isAiRunProgressRoute("GET", "/api/v1/ai/runs"), false);
  assert.equal(isAiRunProgressRoute("GET", "/api/v1/ai/runs/0b6d0c4e-1111-4222-8333-444455556666"), false);
  assert.equal(isAiRunProgressRoute("GET", "/api/v1/ai/runs/0b6d0c4e-1111-4222-8333-444455556666/events"), false);
  assert.equal(isGeneralRateLimitedApiPath("GET", "/api/v1/ai/runs/progress"), false, "reads are not in the general bucket");
});

test("proxy: the key poll is in the early-return guard and has its own bucket on the general policy", () => {
  const src = fs
    .readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "proxy.ts"), "utf8")
    .replace(/\r\n/g, "\n");
  assert.match(src, /const isAiRunProgressMatch = isAiRunProgressRoute\(method, pathname\);/);
  assert.match(src, /!isAiRunProgressMatch && !isPointsStandingMatch && libraryBuckets\.length === 0\n\s*\) return null;/);
  assert.match(src, /if \(isAiRunProgressMatch\) \{\n\s*const decision = rateLimiter\.check\("ai-run-progress", ip, GENERAL_RATE_LIMIT\);/);
});

test("isAiRunStartRoute: starting a run, POST and the exact path only — never a poll, never the key's progress", () => {
  assert.equal(isAiRunStartRoute("POST", "/api/v1/ai/runs"), true);
  assert.equal(isAiRunStartRoute("GET", "/api/v1/ai/runs"), false);
  assert.equal(isAiRunStartRoute("HEAD", "/api/v1/ai/runs"), false);
  assert.equal(isAiRunStartRoute("PUT", "/api/v1/ai/runs"), false);
  assert.equal(isAiRunStartRoute("POST", "/api/v1/ai/runs/"), false);
  assert.equal(isAiRunStartRoute("POST", "/api/v1/ai/runs/progress"), false);
  assert.equal(isAiRunStartRoute("POST", "/api/v1/ai/runs/0b6d0c4e-1111-4222-8333-444455556666"), false);
  assert.equal(isAiRunStartRoute("POST", "/api/v1/ai/callback"), false);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/ai/runs"), true, "it still counts toward the write budget");
});

test("proxy: a run start is keyed like the per-visitor buckets, with a wider ceiling per IP", () => {
  const src = fs
    .readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "proxy.ts"), "utf8")
    .replace(/\r\n/g, "\n");
  assert.match(src, /const AI_RUN_START_RATE_LIMIT: RateLimitPolicy = \{ windowMs: 60 \* 1000, max: 20 \};/);
  assert.match(src, /const AI_RUN_START_IP_RATE_LIMIT: RateLimitPolicy = \{ windowMs: 60 \* 1000, max: 200 \};/);
  assert.match(src, /const isAiRunStartMatch = isAiRunStartRoute\(method, pathname\);/);
  assert.match(src, /!isAiRunStartMatch &&/);
  assert.match(
    src,
    /if \(isAiRunStartMatch\) \{\n\s*const perIp = rateLimiter\.check\("ai-run-start-ip", ip, AI_RUN_START_IP_RATE_LIMIT\);\n\s*if \(!perIp\.allowed\) return rateLimitResponse\(perIp\);\n\s*const key = libraryReadClientKey\(\(name\) => req\.headers\.get\(name\), ip\);\n\s*const decision = rateLimiter\.check\("ai-run-start", key, AI_RUN_START_RATE_LIMIT\);\n\s*if \(!decision\.allowed\) return rateLimitResponse\(decision\);/,
  );
});

test("isLetterheadVerifyRoute: the printed QR's page and its read, GET and HEAD, one token segment only", () => {
  for (const p of ["/verify/abc", "/api/v1/letterhead/verify/abc"]) {
    assert.equal(isLetterheadVerifyRoute("GET", p), true, p);
    assert.equal(isLetterheadVerifyRoute("HEAD", p), true, p);
    assert.equal(isLetterheadVerifyRoute("POST", p), false, p);
    assert.equal(isLetterheadVerifyRoute("GET", `${p}/x`), false, p);
  }
  assert.equal(isLetterheadVerifyRoute("GET", "/verify"), false);
  assert.equal(isLetterheadVerifyRoute("GET", "/api/v1/branding/verify-card"), false);
  assert.equal(isLetterheadVerifyRoute("GET", "/api/v1/share/abc/verify"), false);
});

test("proxy: the verify read is keyed like the tracking page, the visitor key plus a wider ceiling per IP", () => {
  const src = fs
    .readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "proxy.ts"), "utf8")
    .replace(/\r\n/g, "\n");
  assert.match(src, /const LETTERHEAD_VERIFY_RATE_LIMIT: RateLimitPolicy = \{ windowMs: 60 \* 1000, max: 30 \};/);
  assert.match(src, /const LETTERHEAD_VERIFY_IP_RATE_LIMIT: RateLimitPolicy = \{ windowMs: 60 \* 1000, max: 300 \};/);
  assert.match(src, /const isLetterheadVerifyMatch = isLetterheadVerifyRoute\(method, pathname\);/);
  assert.match(src, /!isLetterheadVerifyMatch &&/);
  assert.match(
    src,
    /if \(isLetterheadVerifyMatch\) \{\n\s*const perIp = rateLimiter\.check\("letterhead-verify-ip", ip, LETTERHEAD_VERIFY_IP_RATE_LIMIT\);\n\s*if \(!perIp\.allowed\) return rateLimitResponse\(perIp\);\n\s*const key = libraryReadClientKey\(\(name\) => req\.headers\.get\(name\), ip\);\n\s*const decision = rateLimiter\.check\("letterhead-verify", key, LETTERHEAD_VERIFY_RATE_LIMIT\);\n\s*if \(!decision\.allowed\) return rateLimitResponse\(decision\);/,
  );
});

test("isGeneralRateLimitedApiPath: n8n's AI callback is exempt, the browser's AI runs route is not", () => {
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/ai/callback"), false);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/ai/graph-retrieve"), false);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/ai/runs"), true);
  assert.equal(isGeneralRateLimitedApiPath("POST", "/api/v1/ai/callback/x"), true);
});

// ─── libraryBudgetBuckets (owner note ١٣ C03) ────────────────────────────────

const API_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "app", "api");

/** Every route.ts under `dir`, as [url path with sample segments, exported methods]. */
function routesUnder(dir: string): Array<{ url: string; methods: string[] }> {
  const out: Array<{ url: string; methods: string[] }> = [];
  const walk = (abs: string) => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const next = path.join(abs, entry.name);
      if (entry.isDirectory()) walk(next);
      else if (entry.name === "route.ts") {
        const rel = path.relative(API_DIR, path.dirname(next)).split(path.sep)
          .map((seg) => (/^\[.+\]$/.test(seg) ? "sample-1" : seg));
        const src = fs.readFileSync(next, "utf8");
        const methods = [...src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD)\b/g)]
          .map((m) => m[1]);
        out.push({ url: "/api/" + rel.join("/"), methods });
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

test("note ١٣ C03: EVERY route under /api/library and /api/v1/library has a budget, for every method it exports", () => {
  const routes = [
    ...routesUnder(path.join(API_DIR, "library")),
    ...routesUnder(path.join(API_DIR, "v1", "library")),
  ];
  assert.ok(routes.length >= 20, `only ${routes.length} routes found — is the walk looking in the right place?`);
  for (const { url, methods } of routes) {
    assert.ok(methods.length > 0, `${url}: no exported handler found`);
    for (const method of methods) {
      assert.ok(libraryBudgetBuckets(method, url).length > 0, `${method} ${url} has no budget`);
    }
  }
});

test("libraryBudgetBuckets: documents, catalogue and AI get their own tighter bucket as well", () => {
  for (const p of ["/api/library/laws/x", "/api/library/books/x", "/api/library/precedents/x", "/api/library/decrees/x"]) {
    assert.deepEqual(libraryBudgetBuckets("GET", p), ["library-any", "library-doc"], p);
  }
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/library/init"), ["library-any", "library-init"]);
  // Routes that only exist on the open library branch are covered already.
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/library/search/suggest"), ["library-any"]);
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/v1/library/my-grant"), ["library-any"]);
  // Invitations: the redeem keeps the strict bucket AND the library catch-all.
  assert.deepEqual(libraryBudgetBuckets("POST", "/api/v1/library/invitations/redeem"), ["library-any"]);
  assert.equal(isStrictRateLimitedRoute("POST", "/api/v1/library/invitations/redeem"), true);
});

test("task 2 review M8: no route is left under /api/ai/ — the dead library-ai bucket is gone; a new route there needs a budget first", () => {
  assert.deepEqual(routesUnder(path.join(API_DIR, "ai")), [], "a route under /api/ai/ has no rate-limit bucket: add one in rateLimitRoutes.ts");
});

test("libraryBudgetBuckets: percent-encoding a static segment does not dodge a bucket", () => {
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/librar%79/laws/x"), ["library-any", "library-doc"]);
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/library/law%73/x"), ["library-any", "library-doc"]);
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/library/ini%74"), ["library-any", "library-init"]);
  assert.equal(canonicalApiPath("/api/library/laws%2Fx"), "/api/library/laws%2Fx");
  assert.equal(canonicalApiPath("/api/library/%E0%A4%A"), "/api/library/%E0%A4%A");
});

test("libraryBudgetBuckets: neighbours are not swept in", () => {
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/librarything"), []);
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/v1/libraryx/status"), []);
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/aim"), []);
  assert.deepEqual(libraryBudgetBuckets("POST", "/api/ai/anything"), []);
  assert.deepEqual(libraryBudgetBuckets("GET", "/laws/labor-law"), []);
  assert.deepEqual(libraryBudgetBuckets("POST", "/api/v1/ai/runs"), []);
  // A document sub-path or a write is not a document read.
  assert.deepEqual(libraryBudgetBuckets("GET", "/api/library/laws/x/y"), ["library-any"]);
  assert.deepEqual(libraryBudgetBuckets("POST", "/api/library/laws/x"), ["library-any"]);
});
