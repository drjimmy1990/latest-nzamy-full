import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { supabaseServerOptions } from "@/lib/supabase/serverRoute";
import { needsOnboarding } from "@/lib/auth/onboardingGate";
import {
  dashboardPathFor,
  isDbUserType,
  FALLBACK_DASHBOARD_PATH,
} from "@/lib/auth/userTypes";
// Both tables moved to src/lib/auth/routeAccess.ts so they could be tested:
// this file imports next/server, so nothing could import it to make a claim
// about who is allowed where. See routeAccess.test.ts for what is pinned.
import { routeAccessRuleFor, isProtectedApiPath } from "@/lib/auth/routeAccess";
import {
  CONSULTANT_HOME_PATH,
  consultantApiVerdict,
  consultantPageVerdict,
  isConsultantAllowedApiPath,
  isConsultantAllowedPath,
  isConsultantScopedApiPath,
  isConsultantScopedPagePath,
} from "@/lib/auth/consultantScope";
import { readConsultantStandingCached } from "@/lib/auth/consultantScopeServer";
import { CONSULTANT_RESERVED_MESSAGE } from "@/lib/auth/practiceKind";
// Gate 2 asks this which membership table (if any) can additionally open a
// path. Pure — it imports routeAccess and nothing else — so it is safe in the
// edge bundle, and it is the SAME function the browser guard's membership
// arms read, which is what keeps the two gates from drifting apart.
import { entityMembershipKindForPath } from "@/lib/auth/entityMembership";
// N01-25/26/27: a firm member's landing. Pure, edge-safe (imports userTypes only).
import { isFirmLandingCheckPath, FIRM_DASHBOARD_PATH } from "@/lib/auth/firmLanding";
import { resolveAuthOutcome, AUTH_UNAVAILABLE_AR } from "@/lib/auth/resolveAuthOutcome";
// D6 (owner ٢٩٨): a frozen account opens nothing but /account-frozen. Pure; it
// reads the user `getUser()` already returned (app_metadata), no query.
import { freezeStateFromUser, ACCOUNT_FROZEN_PATH, ACCOUNT_FROZEN_AR } from "@/lib/auth/accountFreeze";
// TODO 3.5: an account suspended by the administration. Pure; reads the user
// getUser() returned (GoTrue's banned_until, app_metadata), no query.
import { isSuspendedUser, ACCOUNT_SUSPENDED_PATH, ACCOUNT_SUSPENDED_AR, ACCOUNT_SUSPENDED_CODE } from "@/lib/auth/accountSuspension";
import { isSupabaseMode, isDemoMode } from "@/lib/runtimeMode";
// Owner item 18 (batch l7): two-step sign-in for staff. Pure, edge-safe
// (atob/TextDecoder only); reads the user getUser() returned and the aal
// claim of the token GoTrue just accepted, no query.
import {
  aalFromAccessToken,
  accessTokensFromCookies,
  hasVerifiedFactor,
  isAdminApiPath,
  isTeamAccount,
  MFA_REQUIRED_AR,
  MFA_REQUIRED_CODE,
  staffMfaDecision,
  staffMfaUrlFor,
  teamApiHeld,
  twoStepModeFor,
} from "@/lib/auth/staffMfa";
import {
  RateLimiter,
  resolveClientIp,
  type RateLimitDecision,
  type RateLimitPolicy,
} from "@/lib/rateLimit";
import {
  isStrictRateLimitedRoute,
  isGeneralRateLimitedApiPath,
  isLibraryReadRateLimitedRoute,
  isTrackingPageRoute,
  isCouponValidateRoute,
  isMfaRecoverRoute,
  isSourcePreviewRoute,
  isAuthSignInRoute,
  isPasswordResetWhatsAppRoute,
  isTrackingUnlockRoute,
  isAttachmentsZipRoute,
  isDocumentPreviewRoute,
  isPointsStandingRoute,
  isAiRunProgressRoute,
  isToolStatusRoute,
  isAiRunStartRoute,
  isLetterheadVerifyRoute,
  isCheckoutStartRoute,
  checkoutStartKey,
  checkoutStartRefusalAr,
  CHECKOUT_START_POLICY,
  libraryReadClientKey,
  libraryBudgetBuckets,
  type LibraryBudgetBucket,
} from "@/lib/rateLimitRoutes";
// Owner note ١٣ C07 / C09: the durable per-user library quota and the
// library-only security lock (public.library_read_quota_hit, 20261030_80).
import { libraryQuotaTarget, hasSupabaseAuthCookie, quotaRefusal } from "@/lib/library/readQuota";
import { libraryReadQuotaHit } from "@/lib/library/readQuotaServer";
// Owner item 2 (batch l8): the public-library guard — per-session + per-IP
// budgets, a Turnstile challenge past a threshold, consecutive-page cap.
import {
  isLibraryGuardedRequest,
  isPagedLibraryRequest,
  librarySessionId,
  libraryPassSecret,
  passBinding,
  verifyLibraryPass,
  newLibraryId,
  LIBRARY_SESSION_COOKIE,
  LIBRARY_PASS_COOKIE,
  LIBRARY_CHALLENGE_HEADER,
  LIBRARY_CHALLENGE_MESSAGE_AR,
  LIBRARY_BUSY_MESSAGE_AR,
} from "@/lib/library/publicGuard";
import { loadLibraryGuardSettings } from "@/lib/library/publicGuardServer";
// F13: the first-touch utm cookie. Pure, no DB, no network.
import {
  ATTRIBUTION_COOKIE,
  attributionCookieOptions,
  attributionFromUrl,
  serializeAttribution,
  shouldCaptureAttribution,
} from "@/lib/attribution/utmAttribution";
// «نشاط المكتبة» (20261031_10): the per-reader activity tally.
import { libraryActivityKind } from "@/lib/library/activityMeter";
import { recordLibraryActivity } from "@/lib/library/activityMeterServer";
import { hasValidSaudiMobile } from "@/lib/services/saudiMobile";
import { isLibraryApiPath, LIBRARY_API_ROBOTS_HEADER, LIBRARY_API_ROBOTS_VALUE } from "@/lib/publicSeo/libraryApiRobots";
// Batch l15: the WhatsApp sign-up code. A new account (created at/after the
// admin's switch-on) is held on PROTECTED pages and /api/v1 until its mobile
// is confirmed. Pure rules + a fetch-only server half (no client, no node:).
import {
  isPhoneGatedApiPath,
  isSignedInHomePath,
  PHONE_UNVERIFIED_AR,
  PHONE_UNVERIFIED_CODE,
  VERIFY_PHONE_PATH,
} from "@/lib/phoneOtp/phoneOtpRules";
// LIVE-01 (batch l18): a signed-in visitor of /login goes to a safe ?next=.
import { postLoginPath, signInReturnPath } from "@/lib/auth/postLoginPath";
// Owner item ١٧ (batch l24): a removed address redirects, never a 404.
import { LEGACY_CONSULT_PATH, deadPageRedirectFor, legacyConsultTarget } from "@/constants/navigation.deadRoutes";
import { accountDevicePageGate } from "@/lib/devices/accountDeviceProxy";
import {
  hasTokenPass,
  loadSignupPhoneOtpSetting,
  phoneGateVerdict,
  sessionTokenKey,
} from "@/lib/phoneOtp/phoneGateServer";

// ─── Rate limiting (owner item ١٧٢) ─────────────────────────────────────────
//
// Before this, the only rate limiting anywhere in the app was a private,
// best-effort per-IP throttle inside one route
// (src/app/api/v1/leads/business-assessment/route.ts) — every other write
// endpoint, auth-adjacent or not, had none. This section is the first step of
// `proxy()` (see the call inside the function body) and applies to matching
// requests only; see src/lib/rateLimit.ts for the limiter itself, what its
// storage guarantee actually is, and why.
//
// Two buckets, both per client IP:
//   • "strict" — 10 requests per 10 minutes — on four sensitive POST actions
//     that a script could otherwise hammer: redeeming a share/invite/invitation
//     token, or spamming the public contact form.
//   • "general" — 120 requests per minute — on every mutating request
//     (POST/PUT/PATCH/DELETE) under /api/v1, except /api/v1/cron/* (hit only
//     by this app's own scheduled job, never a browser) and /api/v1/n8n/*
//     (hit only by the n8n automation backend, likewise never a browser).
// A request matching the strict list is checked against BOTH buckets — the
// strict bucket protects it specifically, the general bucket still counts it
// toward that IP's overall write budget, exactly as any other mutating
// /api/v1 call would be.
const rateLimiter = new RateLimiter();

const STRICT_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 10 };
const GENERAL_RATE_LIMIT: RateLimitPolicy = { windowMs: 60 * 1000, max: 120 };
// Law reader GETs + search POSTs + autocomplete GETs (article text, service
// role). Search and autocomplete both fire on a debounced keystroke, so a fast
// researcher can reach ~2 a second while typing; 300 a minute per visitor is
// above a person and well below a scraper walking thousands of laws.
const LIBRARY_READ_RATE_LIMIT: RateLimitPolicy = { windowMs: 60 * 1000, max: 300 };
// The public case tracking page (N3.6, /track/[token]): a client opens it a
// few times a day; 30 a minute per visitor stops a script walking tokens.
// P7: coupon guesses. The real budget is per signed-in user, inside the
// route (src/lib/payments/couponAttempts.ts: 20 tries / 10 min, shared with
// checkout's coupon refusals). This is only the per-address ceiling in front
// of it, keyed on the proxy-resolved IP (X-Real-IP first) — never on
// CF-Connecting-IP, which anyone reaching the origin directly can forge. It
// is wide because X-Real-IP may be one Cloudflare edge shared by many buyers.
const COUPON_VALIDATE_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 200 };
// Owner item 18 (batch l7): staff backup codes, 5 tries per address per 15
// minutes (the database locks the ACCOUNT after 5 refusals as well).
const MFA_RECOVER_RATE_LIMIT: RateLimitPolicy = { windowMs: 15 * 60 * 1000, max: 5 };
const TRACKING_PAGE_RATE_LIMIT: RateLimitPolicy = { windowMs: 60 * 1000, max: 30 };
// The same page per proxy-resolved IP (X-Real-IP first, as every other bucket).
// CF-Connecting-IP is forgeable by anyone reaching the origin directly, so the
// visitor bucket alone could be dodged by sending a new value each request;
// this ceiling holds whatever that header says. It is wider because X-Real-IP
// may be one Cloudflare edge shared by many visitors.
const TRACKING_PAGE_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 60 * 1000, max: 300 };
// The tracking link's 4-digit check (D2, POST /api/v1/track/<token>/unlock):
// 10 tries per visitor per 10 minutes (the database also locks each link
// after 5 wrong tries), and a wider ceiling per proxy-resolved IP for the
// same reason as the page's.
const TRACKING_UNLOCK_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 10 };
const TRACKING_UNLOCK_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 200 };
// «تحميل الكل (ZIP)» (D3, GET /api/v1/attachments/zip): each request reads up
// to 200 files / 500 MB from Storage — 20 archives per visitor per 10 minutes,
// and a wider ceiling per proxy-resolved IP (an office behind one address).
const ATTACHMENTS_ZIP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 20 };
const ATTACHMENTS_ZIP_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 200 };
// «معاينة» (S2-B8, GET /api/v1/documents/<id>/preview) may unzip a Word file per
// request: 60 looks per visitor per 10 minutes, wider per proxy-resolved IP.
const DOCUMENT_PREVIEW_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 60 };
const DOCUMENT_PREVIEW_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 600 };
// Starting an AI run (POST /api/v1/ai/runs) may unzip a caller's files before any
// charge. Every run starts from one click or one chat message, and a chat waits for
// its answer, so 20 a minute is above any real screen. The key is the network address
// (CF-Connecting-IP), so an office behind one address shares the 20; the second number
// only helps a shared edge. A refusal comes before any charge.
const AI_RUN_START_RATE_LIMIT: RateLimitPolicy = { windowMs: 60 * 1000, max: 20 };
const AI_RUN_START_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 60 * 1000, max: 200 };
// N10 (l12-access): «معاينة المصدر» (GET /api/v1/ai/source-preview) — 60 looks
// per visitor per 10 minutes (a reader opens a handful per answer), wider per IP.
const SOURCE_PREVIEW_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 60 };
const SOURCE_PREVIEW_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 600 };
// l12-access (file 10 ب23): password sign-ins through POST /api/v1/auth/sign-in —
// 20 per visitor per 10 minutes (the per-account lock is in the database), wider per IP.
const AUTH_SIGN_IN_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 20 };
const AUTH_SIGN_IN_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 300 };
// Batch l17: the WhatsApp password reset (start + verify) — 10 per visitor per
// 10 minutes (a person asks once or twice and types the code once or twice),
// wider per proxy-resolved IP.
const PASSWORD_RESET_WHATSAPP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 10 };
const PASSWORD_RESET_WHATSAPP_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 10 * 60 * 1000, max: 100 };
// The printed QR's public card: the tracking page's numbers, for the same reason.
const LETTERHEAD_VERIFY_RATE_LIMIT: RateLimitPolicy = { windowMs: 60 * 1000, max: 30 };
const LETTERHEAD_VERIFY_IP_RATE_LIMIT: RateLimitPolicy = { windowMs: 60 * 1000, max: 300 };
// Owner note ١٣ C03 — every library and library-invitation route
// (src/lib/rateLimitRoutes.ts libraryBudgetBuckets). Per visitor (Cloudflare's
// CF-Connecting-IP, as library-read) and a ten-times-wider ceiling per
// proxy-resolved IP (an office, or a shared edge, behind one address). Human
// reading pace with room to spare; a script walking the corpus is not:
//   library-any   300 / min    — any library call (status polls once a minute);
//                                never tighter than library-read, which sits
//                                on the same search / autocomplete requests
//   library-doc   120 / min    — opening documents; a collection opens on one
//                                50-principle window and loads the next only
//                                as the reader scrolls (no whole-collection
//                                walk), a book in batches of 50 blocks
//   library-init   60 / 10 min — catalogue pages of up to 200 rows
// (The library AI is POST /api/v1/ai/runs, in the general and ai-run-start buckets.)
// The durable per-USER daily quota is separate (applyLibraryReadQuota below).
const LIBRARY_BUDGETS: Readonly<Record<LibraryBudgetBucket, { visitor: RateLimitPolicy; ip: RateLimitPolicy }>> = {
  "library-any": { visitor: { windowMs: 60 * 1000, max: 300 }, ip: { windowMs: 60 * 1000, max: 3000 } },
  "library-doc": { visitor: { windowMs: 60 * 1000, max: 120 }, ip: { windowMs: 60 * 1000, max: 1200 } },
  "library-init": { visitor: { windowMs: 10 * 60 * 1000, max: 60 }, ip: { windowMs: 10 * 60 * 1000, max: 600 } },
};

// The actual route tables (which paths/methods match which bucket) live in
// src/lib/rateLimitRoutes.ts, pure and tested on their own — see that file's
// header for why, same reasoning as src/lib/auth/routeAccess.ts above.

function rateLimitResponse(decision: RateLimitDecision): NextResponse {
  const response = NextResponse.json(
    { error: "طلبات كثيرة — حاول بعد قليل." },
    { status: 429 },
  );
  response.headers.set("Retry-After", String(decision.retryAfterSeconds));
  return response;
}

/**
 * Runs the rate limiter for `req` and returns a 429 response when a matching
 * bucket is exhausted, or `null` when the request should proceed unchanged —
 * whether because no bucket applies to it, or because every applicable
 * bucket still has room.
 *
 * FAILS OPEN. Any internal error here (a bug in this function, an unexpected
 * header shape) must never be the reason a real request is rejected — it is
 * caught and treated as "no bucket applies", identical to a path this limiter
 * was never meant to cover.
 */
function applyRateLimit(req: NextRequest, pathname: string): NextResponse | null {
  try {
    const method = req.method.toUpperCase();
    const isStrictMatch = isStrictRateLimitedRoute(method, pathname);
    const isGeneralMatch = isGeneralRateLimitedApiPath(method, pathname);
    const isLibraryReadMatch = isLibraryReadRateLimitedRoute(method, pathname);
    const isTrackingMatch = isTrackingPageRoute(method, pathname);
    const isCouponMatch = isCouponValidateRoute(method, pathname);
    const isTrackingUnlockMatch = isTrackingUnlockRoute(method, pathname);
    const isAttachmentsZipMatch = isAttachmentsZipRoute(method, pathname);
    const isDocumentPreviewMatch = isDocumentPreviewRoute(method, pathname);
    const isPointsStandingMatch = isPointsStandingRoute(method, pathname);
    const isAiRunProgressMatch = isAiRunProgressRoute(method, pathname);
    const isToolStatusMatch = isToolStatusRoute(method, pathname);
    const isAiRunStartMatch = isAiRunStartRoute(method, pathname);
    const isLetterheadVerifyMatch = isLetterheadVerifyRoute(method, pathname);
    const isMfaRecoverMatch = isMfaRecoverRoute(method, pathname);
    const isSourcePreviewMatch = isSourcePreviewRoute(method, pathname);
    const isAuthSignInMatch = isAuthSignInRoute(method, pathname);
    const isPasswordResetWhatsAppMatch = isPasswordResetWhatsAppRoute(method, pathname);
    const libraryBuckets = libraryBudgetBuckets(method, pathname);

    if (
      !isStrictMatch && !isGeneralMatch && !isLibraryReadMatch && !isTrackingMatch &&
      !isTrackingUnlockMatch && !isAttachmentsZipMatch && !isDocumentPreviewMatch && !isCouponMatch &&
      !isToolStatusMatch && !isAiRunStartMatch && !isLetterheadVerifyMatch && !isMfaRecoverMatch && !isPasswordResetWhatsAppMatch &&
      !isSourcePreviewMatch && !isAuthSignInMatch &&
      !isAiRunProgressMatch && !isPointsStandingMatch && libraryBuckets.length === 0
    ) return null;

    const ip = resolveClientIp((name) => req.headers.get(name));

    if (isStrictMatch) {
      const decision = rateLimiter.check("strict", ip, STRICT_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isGeneralMatch) {
      const decision = rateLimiter.check("general", ip, GENERAL_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isMfaRecoverMatch) {
      const decision = rateLimiter.check("mfa-recover", ip, MFA_RECOVER_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    // The banner's GET: the general policy, its own bucket (rateLimitRoutes.ts).
    if (isPointsStandingMatch) {
      const decision = rateLimiter.check("points-standing", ip, GENERAL_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    // The waiting screen's key poll: the same policy, its own bucket (rateLimitRoutes.ts).
    if (isAiRunProgressMatch) {
      const decision = rateLimiter.check("ai-run-progress", ip, GENERAL_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    // A screen's «may I show this tool?» read: the same policy, its own bucket (rateLimitRoutes.ts).
    if (isToolStatusMatch) {
      const decision = rateLimiter.check("tool-status", ip, GENERAL_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isCouponMatch) {
      const decision = rateLimiter.check("coupon-validate-ip", ip, COUPON_VALIDATE_IP_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isAiRunStartMatch) {
      const perIp = rateLimiter.check("ai-run-start-ip", ip, AI_RUN_START_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("ai-run-start", key, AI_RUN_START_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isLibraryReadMatch) {
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("library-read", key, LIBRARY_READ_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isTrackingMatch) {
      const perIp = rateLimiter.check("tracking-page-ip", ip, TRACKING_PAGE_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      // Same visitor key as the library bucket (Cloudflare's CF-Connecting-IP).
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("tracking-page", key, TRACKING_PAGE_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isLetterheadVerifyMatch) {
      const perIp = rateLimiter.check("letterhead-verify-ip", ip, LETTERHEAD_VERIFY_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("letterhead-verify", key, LETTERHEAD_VERIFY_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isTrackingUnlockMatch) {
      const perIp = rateLimiter.check("tracking-unlock-ip", ip, TRACKING_UNLOCK_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("tracking-unlock", key, TRACKING_UNLOCK_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isAttachmentsZipMatch) {
      const perIp = rateLimiter.check("attachments-zip-ip", ip, ATTACHMENTS_ZIP_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("attachments-zip", key, ATTACHMENTS_ZIP_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isSourcePreviewMatch) {
      const perIp = rateLimiter.check("source-preview-ip", ip, SOURCE_PREVIEW_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("source-preview", key, SOURCE_PREVIEW_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isAuthSignInMatch) {
      const perIp = rateLimiter.check("auth-sign-in-ip", ip, AUTH_SIGN_IN_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("auth-sign-in", key, AUTH_SIGN_IN_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isPasswordResetWhatsAppMatch) {
      const perIp = rateLimiter.check("password-reset-whatsapp-ip", ip, PASSWORD_RESET_WHATSAPP_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("password-reset-whatsapp", key, PASSWORD_RESET_WHATSAPP_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (isDocumentPreviewMatch) {
      const perIp = rateLimiter.check("document-preview-ip", ip, DOCUMENT_PREVIEW_IP_RATE_LIMIT);
      if (!perIp.allowed) return rateLimitResponse(perIp);
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      const decision = rateLimiter.check("document-preview", key, DOCUMENT_PREVIEW_RATE_LIMIT);
      if (!decision.allowed) return rateLimitResponse(decision);
    }

    if (libraryBuckets.length > 0) {
      const key = libraryReadClientKey((name) => req.headers.get(name), ip);
      for (const bucket of libraryBuckets) {
        const policy = LIBRARY_BUDGETS[bucket];
        const perIp = rateLimiter.check(`${bucket}-ip`, ip, policy.ip);
        if (!perIp.allowed) return rateLimitResponse(perIp);
        const decision = rateLimiter.check(bucket, key, policy.visitor);
        if (!decision.allowed) return rateLimitResponse(decision);
      }
    }

    return null;
  } catch {
    return null;
  }
}

// ─── Public-library guard (owner message 18 Nov, item 2; batch l8) ──────────
//
// The note-١٣ buckets above stop a flood; a patient script at one request a
// second never met them (the 18-Nov audit: ~90 requests, no 429). This step
// adds, on every counted library request (publicGuard.ts
// isLibraryGuardedRequest — reads, search, catalogue; not the challenge,
// status, devices or private folders), whoever the caller is — a forged
// session-cookie NAME must not buy a wider budget, and a crawler is a visitor:
//   • a HARD ceiling per session (429 + Retry-After; no challenge lifts it);
//   • three SOFT budgets — per session, per address, and paged requests
//     (offset > 0 / page > 1: the «consecutive pages» walk) — past which the
//     answer is 429 with `x-library-challenge: required`: the browser shows a
//     Turnstile box (LibraryChallengeHost), POST /api/library/challenge
//     verifies it and sets a signed pass cookie (HMAC, bound to the visitor's
//     address, passMinutes long) that opens a FRESH soft allowance.
// The session is the `nz_lib_sid` cookie (set below on the first library
// answer); a request without one is counted by its address. Every number is
// the admin setting platform_settings.library_public_protection (60-second
// memo; the owner's defaults when the row is missing or unreadable).
// Without a pass secret or a Turnstile site key no challenge can be passed,
// so a spent soft budget is then a plain 429 with Retry-After.
// Per process and in memory, like every bucket here. FAILS OPEN on any error.
const TEN_MINUTES_MS = 10 * 60 * 1000;

function libraryChallengeAvailable(): boolean {
  if (!libraryPassSecret(process.env)) return false;
  if (process.env.NODE_ENV === "production") return Boolean((process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim());
  return true;
}

async function applyLibraryPublicGuard(req: NextRequest, pathname: string): Promise<NextResponse | null> {
  if (!isLibraryGuardedRequest(req.method, pathname)) return null;
  try {
    const { protection } = await loadLibraryGuardSettings();
    const ip = resolveClientIp((name) => req.headers.get(name));
    const visitor = libraryReadClientKey((name) => req.headers.get(name), ip);
    const sid = librarySessionId(req.cookies.get(LIBRARY_SESSION_COOKIE)?.value);
    const sessionKey = sid ? `s:${sid}` : `v:${visitor}`;

    const hard = rateLimiter.check("library-guard-hard", sessionKey, { windowMs: TEN_MINUTES_MS, max: protection.sessionHardPer10Min });
    if (!hard.allowed) {
      const busy = NextResponse.json({ error: LIBRARY_BUSY_MESSAGE_AR, code: "library_busy" }, { status: 429 });
      busy.headers.set("Retry-After", String(hard.retryAfterSeconds));
      busy.headers.set("Cache-Control", "no-store");
      return busy;
    }

    const secret = libraryPassSecret(process.env);
    const passNonce = secret
      ? await verifyLibraryPass(secret, req.cookies.get(LIBRARY_PASS_COOKIE)?.value, await passBinding(visitor), Date.now())
      : null;
    const allowance = passNonce ? `|p:${passNonce}` : "";
    const soft = { windowMs: TEN_MINUTES_MS };
    const checks = [
      rateLimiter.check("library-guard-session", sessionKey + allowance, { ...soft, max: protection.sessionChallengeAfter }),
      rateLimiter.check("library-guard-ip", `v:${visitor}` + allowance, { ...soft, max: protection.ipChallengeAfter }),
    ];
    if (isPagedLibraryRequest(req.nextUrl.searchParams)) {
      checks.push(rateLimiter.check("library-guard-pages", sessionKey + allowance, { ...soft, max: protection.pagesChallengeAfter }));
    }
    const refused = checks.find((d) => !d.allowed);
    if (!refused) return null;

    if (libraryChallengeAvailable()) {
      const challenge = NextResponse.json(
        { error: LIBRARY_CHALLENGE_MESSAGE_AR, code: "library_challenge_required" },
        { status: 429 },
      );
      challenge.headers.set(LIBRARY_CHALLENGE_HEADER, "required");
      challenge.headers.set("Retry-After", String(refused.retryAfterSeconds));
      challenge.headers.set("Cache-Control", "no-store");
      return challenge;
    }
    const busy = NextResponse.json({ error: LIBRARY_BUSY_MESSAGE_AR, code: "library_busy" }, { status: 429 });
    busy.headers.set("Retry-After", String(refused.retryAfterSeconds));
    busy.headers.set("Cache-Control", "no-store");
    return busy;
  } catch {
    return null;
  }
}

/**
 * The library session cookie, on any answer to a counted library request
 * from a browser that has none yet. HttpOnly, path /api (the only place it is
 * read), a browser-session cookie. Never breaks the response.
 */
function withLibrarySessionCookie(req: NextRequest, response: NextResponse): NextResponse {
  try {
    if (!isLibraryGuardedRequest(req.method, req.nextUrl.pathname)) return response;
    if (librarySessionId(req.cookies.get(LIBRARY_SESSION_COOKIE)?.value)) return response;
    response.cookies.set(LIBRARY_SESSION_COOKIE, newLibraryId(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api",
    });
  } catch {
    // the session cookie is a nice-to-have: requests without it are counted by address
  }
  return response;
}

// ─── Checkout start / founder seat reservation (S5, owner package 17 Nov) ────
//
// «الحجز 3 كل 10 دقائق لكل مستخدم». The seat is reserved inside POST
// /api/v1/payments/checkout, a route this file must not change, so the limit
// sits here, on that one path (src/lib/rateLimitRoutes.ts isCheckoutStartRoute;
// it counts EVERY checkout start, since the proxy does not read the body to
// tell a founder item from another).
//
// The key is the user a verified getUser() returns — never the cookie's JWT
// decoded here: a forged `sub` would spend (and block) a real buyer's budget.
// That is one GoTrue round trip, paid only by a POST to this path. No session,
// or a session GoTrue cannot answer for, falls back to the proxy-resolved IP
// (the route answers 401/503 to those anyway). A token refresh during
// getUser() reaches both the route (request cookies) and the browser
// (response), exactly as applyLibraryReadQuota does; for this path the rest
// of proxy() would only have returned NextResponse.next().
//
// FAILS OPEN on any internal error. Per process, like every bucket above.
async function applyCheckoutStartLimit(req: NextRequest, pathname: string): Promise<NextResponse | null> {
  if (!isCheckoutStartRoute(req.method, pathname)) return null;
  try {
    const ip = resolveClientIp((name) => req.headers.get(name));
    let userId: string | null = null;
    let response: NextResponse | null = null;

    // Not for a path the rest of proxy() treats specially (none today): such a
    // path is counted per IP only, so no refreshed cookie can be lost.
    const special = Boolean(REDIRECTS[pathname]) || isProtectedApiPath(pathname);
    if (isSupabaseMode && !special) {
      const authHeader = req.headers.get("authorization");
      let bearerToken: string | null = null;
      if (authHeader && authHeader.trim().toLowerCase().startsWith("bearer ")) {
        const token = authHeader.trim().slice(7).trim();
        if (token.length > 0) bearerToken = token;
      }
      if (bearerToken || hasSupabaseAuthCookie(req.cookies.getAll().map((c) => c.name))) {
        const next = NextResponse.next({ request: req });
        const supabase = createServerClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          {
            cookies: {
              getAll() {
                return req.cookies.getAll();
              },
              setAll(cookiesToSet) {
                cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
                cookiesToSet.forEach(({ name, value, options }) => next.cookies.set(name, value, options));
              },
            },
            ...supabaseServerOptions(),
          },
        );
        const { data: { user } } = await (bearerToken
          ? supabase.auth.getUser(bearerToken)
          : supabase.auth.getUser());
        response = next;
        userId = user?.id ?? null;
      }
    }

    const decision = rateLimiter.check("checkout-start", checkoutStartKey(userId, ip), CHECKOUT_START_POLICY);
    if (decision.allowed) return response;

    const refused = NextResponse.json(
      { error: checkoutStartRefusalAr(decision.retryAfterSeconds), code: "rate_limited" },
      { status: 429 },
    );
    refused.headers.set("Retry-After", String(decision.retryAfterSeconds));
    refused.headers.set("Cache-Control", "no-store");
    response?.cookies.getAll().forEach((c) => refused.cookies.set(c));
    return refused;
  } catch {
    return null;
  }
}

// ─── The WhatsApp sign-up code (batch l15) — /api/v1 outside branch 1b ───────
//
// A held account (src/lib/phoneOtp/phoneGateServer.ts: created at/after the
// switch-on, not staff, not a test account, mobile not confirmed) is refused
// every /api/v1 route except its own code routes, sign-in/session, the terms
// acceptance and the server-to-server endpoints (phoneOtpRules.ts). Branch 1b
// (/api/v1/{lawyer,admin,firm}) asks with the user it already has; this
// helper covers every other /api/v1 path.
//
// Cost: nothing while the switch is off (one cached settings read every 30 s).
// While it is on, a request with a session pays one getUser() per session
// token per minute: a pass is kept 60 s per token and per user. Who the user
// is comes from that verified getUser() — never from decoding the cookie.
// A refresh during getUser() is carried exactly as the page branch carries it
// (request cookies re-forwarded, response cookies set), so the route never
// replays a spent refresh token. `upstream` is the pass-through response an
// earlier step already built (the checkout limit): its cookies are kept and no
// second pass-through is made.
//
// FAILS OPEN on an internal error or an unanswered getUser() (the route
// authenticates on its own); the gate read itself fails CLOSED for new
// accounts only (phoneGateVerdict).
async function applyPhoneGateApi(
  req: NextRequest,
  pathname: string,
  upstream: NextResponse | null = null,
): Promise<NextResponse | null> {
  if (!isSupabaseMode || !isPhoneGatedApiPath(pathname) || isProtectedApiPath(pathname)) return null;
  try {
    const setting = await loadSignupPhoneOtpSetting();
    if (!setting.enabled || !setting.enabledAt) return null;

    const authHeader = req.headers.get("authorization");
    let bearerToken: string | null = null;
    if (authHeader && authHeader.trim().toLowerCase().startsWith("bearer ")) {
      const token = authHeader.trim().slice(7).trim();
      if (token.length > 0) bearerToken = token;
    }
    const sessionCookies = req.cookies
      .getAll()
      .filter((c) => hasSupabaseAuthCookie([c.name]))
      .map((c) => `${c.name}=${c.value}`);
    if (!bearerToken && sessionCookies.length === 0) return null;

    const tokenKey = await sessionTokenKey([bearerToken ?? "", ...sessionCookies]);
    if (tokenKey && hasTokenPass(tokenKey)) return null;

    let refreshed = false;
    let response: NextResponse = upstream ?? NextResponse.next({ request: req });
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return req.cookies.getAll();
          },
          setAll(cookiesToSet) {
            refreshed = true;
            cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
            if (!upstream) response = NextResponse.next({ request: req });
            cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          },
        },
        ...supabaseServerOptions(),
      },
    );
    const {
      data: { user },
    } = await (bearerToken ? supabase.auth.getUser(bearerToken) : supabase.auth.getUser());
    const passThrough = refreshed && !upstream ? response : null;
    if (!user) return passThrough;

    if ((await phoneGateVerdict(user, tokenKey)) === "held") {
      const held = NextResponse.json({ error: PHONE_UNVERIFIED_AR, code: PHONE_UNVERIFIED_CODE }, { status: 403 });
      held.headers.set("Cache-Control", "no-store");
      response.cookies.getAll().forEach((c) => held.cookies.set(c));
      return held;
    }
    return passThrough;
  } catch {
    return null;
  }
}

// ─── LIVE-01 (batch l18): a signed-in visitor of a sign-up page goes home ────
//
// /register, /register/client, /register/provider and /login are public pages
// (not PROTECTED). A visitor who already has an account session and opens one
// of them in a fresh load — the back button after sign-up, a bookmark, a
// stale link — used to see step 1 of the form again. Now:
//   - no session cookie at all: nothing happens (a guest pays no getUser());
//   - a session the WhatsApp code still holds: /verify-phone (no ?next=, so
//     the account's home follows the code — never the form again);
//   - any other signed-in account: its dashboard (Gate 1, the firm landing,
//     the frozen and suspended pages act on that next request), or a safe
//     ?next= / ?from= on /login (postLoginPath refuses sign-in pages).
// Only a full page load reaches here: the sign-up pages run their own phone
// step without navigating (the lawyer's code and licence stay inline on
// step 5), so a sign-up in progress is never cut. /register/provider/verify
// (the licence page of a signed-in lawyer), /forgot-password and
// /reset-password are not on the list (isSignedInHomePath).
// FAILS OPEN: an unanswered getUser(), an unreadable profile or any error
// renders the page as before (the login page still has its own guard).
async function signedInSignupPageRedirect(req: NextRequest, pathname: string): Promise<NextResponse | null> {
  if (!isSupabaseMode || !isSignedInHomePath(pathname)) return null;
  if (!hasSupabaseAuthCookie(req.cookies.getAll().map((c) => c.name))) return null;
  try {
    let refreshed = false;
    let response = NextResponse.next({ request: req });
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return req.cookies.getAll();
          },
          setAll(cookiesToSet) {
            refreshed = true;
            cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
            response = NextResponse.next({ request: req });
            cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          },
        },
        ...supabaseServerOptions(),
      },
    );
    const {
      data: { user },
    } = await supabase.auth.getUser();
    // Signed out, or the check never completed: the page, as before.
    const passThrough = refreshed ? response : null;
    if (!user) return passThrough;

    let dest: string;
    if ((await phoneGateVerdict(user)) === "held") {
      dest = VERIFY_PHONE_PATH;
    } else {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("user_type")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) return passThrough;
      const homeType = (profile as { user_type?: string | null } | null)?.user_type ?? "";
      // Rule ح١٧ (owner v9): these two may be a firm's or a company's member; GET /dashboard decides.
      const home = homeType === "individual" || homeType === "lawyer" ? "/dashboard" : dashboardPathFor(homeType);
      const params = req.nextUrl.searchParams;
      dest = pathname.toLowerCase().startsWith("/login") ? postLoginPath(params.get("next") ?? params.get("from"), home) : home;
    }
    const redirect = NextResponse.redirect(new URL(dest, req.url));
    // l18 review: this answer depends on the session cookie, so no shared
    // cache in front of Next (nginx, Cloudflare) may keep it for a guest.
    redirect.headers.set("Cache-Control", "private, no-store");
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  } catch {
    return null;
  }
}

// ─── Library read quota + security lock (owner note ١٣ C07 / C09) ────────────
//
// The buckets above are per visitor and in memory: they reset with the
// process and treat an office NAT as one person. This step is the durable,
// per-USER layer: on the four document reads it tallies the activity, and the
// DISTINCT document (law / book / precedent collection / decree) is counted
// once per Riyadh day in Postgres by the document's own route, after its
// device check (spendLibraryDocument, src/lib/library/libraryDocQuota.ts; the
// numbers in src/lib/library/readQuota.ts); on search it checks the library
// lock. The in-document search spends its document in its route, and the
// library AI (/api/v1/ai/runs) checks the lock in its own route
// (isLibraryAiTool).
//
// Who the user is comes from a verified getUser() - never from decoding the
// cookie's JWT, which would let a forged `sub` spend (and lock) someone else's
// quota. The session is either the cookie or an `Authorization: Bearer`
// header (the native-app path src/lib/supabase/server.ts honours, so the
// library routes would serve a bearer caller as a subscriber); a request
// with neither is a guest and skips this step (guests keep only the
// per-visitor buckets). The Supabase client is
// built exactly as branch 1b builds it, so a token refresh during getUser()
// reaches both the route (the request cookies) and the browser (the
// response); for these paths the rest of proxy() would only have returned
// NextResponse.next(), so the cookie-carrying `next` is returned instead.
//
// FAILS OPEN: an auth transport error, a missing quota function (migration
// not applied), a timeout or any bug answers "go on". A refusal is 423 (the
// lock: an honest Arabic message, the SEC- reference and /contact) or 429
// with Retry-After (the daily / hourly cap).
async function applyLibraryReadQuota(req: NextRequest, pathname: string): Promise<NextResponse | null> {
  if (!isSupabaseMode) return null;
  const target = libraryQuotaTarget(req.method, pathname);
  if (!target) return null;
  // Not for a path the rest of proxy() treats specially (none today: the
  // targets live under /api/library).
  if (REDIRECTS[pathname] || isProtectedApiPath(pathname)) return null;
  try {
    const authHeader = req.headers.get("authorization");
    let bearerToken: string | null = null;
    if (authHeader && authHeader.trim().toLowerCase().startsWith("bearer ")) {
      const token = authHeader.trim().slice(7).trim();
      if (token.length > 0) bearerToken = token;
    }
    if (!bearerToken && !hasSupabaseAuthCookie(req.cookies.getAll().map((c) => c.name))) return null;

    const response = NextResponse.next({ request: req });
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return req.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options),
            );
          },
        },
        ...supabaseServerOptions(),
      },
    );
    const { data: { user }, error } = await (bearerToken
      ? supabase.auth.getUser(bearerToken)
      : supabase.auth.getUser());
    if (error || !user) return response;

    // Every request of a signed-in reader is tallied (refused ones too); the
    // tally never waits and never fails the request.
    recordLibraryActivity(user.id, libraryActivityKind(target));

    // A DOCUMENT is spent by its route, right after the route's device check
    // (src/lib/library/libraryDocQuota.ts — final review 2026-11-08, item 3):
    // counted here, before that check, a read refused for its device spent the
    // owner's quota and could open his lock. Only the lock-only targets
    // (search) are decided here.
    if (target.kind === "doc") return response;

    const row = await libraryReadQuotaHit(user.id, null, { memoLockCheck: true });
    const refusal = quotaRefusal(row, Date.now());
    if (!refusal) return response;

    const refused = NextResponse.json(refusal.body, { status: refusal.status });
    refused.headers.set("Cache-Control", "private, no-store");
    if (refusal.retryAfterSeconds !== null) refused.headers.set("Retry-After", String(refusal.retryAfterSeconds));
    response.cookies.getAll().forEach((c) => refused.cookies.set(c));
    return refused;
  } catch {
    return null;
  }
}

// ─── Protected route prefixes (require authentication) ─────────────────────────
const PROTECTED = [
  "/dashboard",
  "/ai/settings",
  // l28 (owner ٩): /ai/quick-answer is a 308 to /ai/assistant?mode=quick (next.config.ts, which runs first).
  "/ai/vault",
  "/ai/secretary",
  "/ai/legal-opinion",
  "/ai/fee-calculator",
  "/ai/report-generator",
  "/ai/tracker",
  "/ai/draft",
  "/ai/direction-support",
  "/ai/contracts",
  "/ai/wargaming",
  "/ai/runs",
  // Owner ٤١٧ (8 Nov 2026): the lawyer tools' pages — routeAccess.ts gives
  // each one a lawyer/firm rule, and a rule is read only for a PROTECTED path.
  // l28 (owner ٩): /ai/contract-negotiator is a 308 to /ai/contracts?mode=review (next.config.ts).
  "/ai/contract-drafter",
  // l12 simpledraft (owner ١٢٣): the individual's and the business's simplified
  // contract drafter needs an account; the page itself turns away other types.
  "/ai/simple-contract",
  // Owner v9 (16 Dec 2026), rule ح١٢: the company's official letter needs an account.
  "/ai/business-letter",
  // l28 (owner ٩): /ai/analyze-strength is a 308 to /ai/wargaming?path=strength (next.config.ts).
  "/ai/najiz-optimizer",
  // l28 (owner ٩): /ai/brief-check is a 308 to /ai/draft?tab=review (next.config.ts); /ai/draft is above.
  // l28 (owner ٩): /ai/communicate is a 308 to /ai/legal-opinion?type=letter (next.config.ts).
  "/ai/assistant",
  // N05-V2 (owner package 13 Nov): the company tools are for a signed-in
  // corporate account (routeAccess.ts rule), and the advisor is not a guest page.
  "/ai/corp",
  "/ai/consult",
  // N05-V2 / N05-M6 (owner package 17 Nov, file 04): the template library
  // needs an account, and so do the marketplace pages that act for one
  // (post a request, an order, a shared workspace, the collaboration board).
  // The public listing (/marketplace, /marketplace/<id>) and /pro/marketplace
  // stay open on purpose. Any signed-in type is admitted (no routeAccess rule).
  "/ai/templates",
  // D-73 (batch l16): five tool pages had no sign-in at the edge (their runs
  // were already gated in /api/v1/ai/runs). memo-studio re-exports the
  // simulator (wargaming) and takes its lawyer/firm rule; gov/* and ngo/* take
  // their sector's rule (routeAccess.ts); the other two need an account.
  "/ai/memo-studio",
  "/ai/debt-collection",
  "/ai/gov",
  "/ai/ngo",
  "/ai/smart-inspector",
  "/marketplace/post",
  "/marketplace/order",
  "/marketplace/workspace",
  "/marketplace/collaborate",
  "/settings",
  "/notifications",
  "/onboarding",
  // N05-A4 (owner package 13 Nov): personal academy pages — sign-in at the edge, not only client-side.
  "/academy/my-courses",
  "/academy/certificates",
  // Owner v10 (19 Dec 2026, A 2.16 + 2.27): a founder's own notes to the team.
  "/founder/notes",
];

// ─── Deprecated route redirects ────────────────────────────────────────────────
const REDIRECTS: Record<string, string> = {
  "/ai/share-history":   "/settings",
  // S3-02: the case brief lives on /ai/analyze now.
  "/ai/case-brief":      "/ai/analyze",
  // S3-03: was a page with a 2.2 s client timer.
  "/ai/research":        "/ai/legal-opinion",
  // S3-04: both were gated mocks. contracts-pro runs for corporate and ngo.
  "/ai/corp/contracts":  "/ai/contracts",
  "/ai/ngo/volunteer-contract": "/ai/contracts",
  // S3-15: a mock page. The real review runs in /ai/contracts' review mode.
  "/ai/contract-reviewer": "/ai/contracts",
  "/ai/corp/privacy":    "/ai/corp/compliance",
  "/dashboard/lawyer/ai/secretary": "/ai/secretary",
  "/law":                "/laws",
  "/law/":               "/laws",
  // l26: decree 173's old id — the library deleted that row; the decree lives on under its new id.
  "/laws/orders/e6b8a9e3-2a54-5af1-9fb1-e87f9d86c7bf": "/laws/orders/d7342e59-3160-50cd-8a2e-2a079c785cba",
};

// ─── Backend mode check ────────────────────────────────────────────────────────
// Was `process.env.NEXT_PUBLIC_NZAMY_WORKFLOW_BACKEND ?? "demo"` — one of five
// independent copies of that default. An unset variable therefore sent this
// file down the legacy cookie-name branch at the bottom, which looks for
// `nzamy_session` / `nzamy_demo_role`; a real Supabase login sets
// `sb-<ref>-auth-token*`, so every signed-in user was redirected to
// `/login?from=<path>` — the exact string in the UAT evidence. See
// docs/audits/2026-09-20-profiles-uat/02-auth-session-audit.md hypothesis H2.
// src/lib/runtimeMode.ts is now the only derivation: unset ⇒ "supabase",
// "demo" only outside production, anything else throws at module load.

// The edge runtime does not run src/instrumentation.ts (`register()` fires only
// where NEXT_RUNTIME === "nodejs"), so without this line a misconfigured
// production deploy would reach this file with no startup assertion having run
// at all. Module scope: it throws when the first request loads the proxy, not
// silently on the thousandth.
if (process.env.NODE_ENV === "production" && !isSupabaseMode) {
  throw new Error(
    '[proxy] NEXT_PUBLIC_NZAMY_WORKFLOW_BACKEND must resolve to "supabase" in production — ' +
      "refusing to serve the legacy cookie-name auth branch.",
  );
}

// F13 (owner package 17 Nov): the first-touch utm cookie. Every response of
// proxyRoutes below — whichever branch returned it — passes through here, so
// no early return can skip it. Cheap on purpose: a cookie lookup and a URL
// read; nothing else, never a DB read. Set only on a top-level GET page load
// whose URL carries a utm_* parameter, and only when the browser has none yet
// (src/lib/attribution/utmAttribution.ts says why, nginx cache included).
// POST /api/v1/payments/checkout copies it into the order's metadata.
function withAttributionCookie(req: NextRequest, response: NextResponse): NextResponse {
  try {
    if (
      !shouldCaptureAttribution({
        method: req.method,
        pathname: req.nextUrl.pathname,
        hasCookie: req.cookies.has(ATTRIBUTION_COOKIE),
        header: (name) => req.headers.get(name),
      })
    ) {
      return response;
    }
    const attribution = attributionFromUrl(req.nextUrl.searchParams, req.nextUrl.pathname, new Date());
    if (!attribution) return response;
    response.cookies.set(
      ATTRIBUTION_COOKIE,
      serializeAttribution(attribution),
      attributionCookieOptions(process.env.NODE_ENV === "production"),
    );
  } catch {
    // attribution is a nice-to-have: never let it break a page
  }
  return response;
}

export default async function proxy(req: NextRequest) {
  return withLibraryApiNoIndex(req, withLibrarySessionCookie(req, withAttributionCookie(req, await proxyRoutes(req))));
}

/**
 * O5 (l11): `X-Robots-Tag: noindex, noarchive` on every /api/library/*
 * response — the handlers' answers (the header passes through
 * NextResponse.next()) and the proxy's own refusals alike.
 */
function withLibraryApiNoIndex(req: NextRequest, response: NextResponse): NextResponse {
  try {
    if (isLibraryApiPath(req.nextUrl.pathname)) response.headers.set(LIBRARY_API_ROBOTS_HEADER, LIBRARY_API_ROBOTS_VALUE);
  } catch {
    // an immutable response: leave it as it is
  }
  return response;
}

/**
 * Owner item ١٧ (batch l24): a removed address goes to its built page with a
 * TEMPORARY redirect (302, not cached): when the old page is built again the
 * redirect is dropped and no browser still holds it. `fromSession` carries the
 * refreshed auth cookies, as every redirect after getUser() does.
 */
function temporaryRedirect(req: NextRequest, target: string, fromSession?: NextResponse): NextResponse {
  const url = req.nextUrl.clone();
  url.pathname = target;
  url.search = "";
  const response = NextResponse.redirect(url, 302);
  response.headers.set("Cache-Control", "private, no-store");
  fromSession?.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
  return response;
}

async function proxyRoutes(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // 0. Rate limiting — first step, before anything else below, and only for
  //    requests a bucket above actually matches (see applyRateLimit). Every
  //    other request is unaffected: it returns null immediately and every
  //    existing behaviour beneath this point runs exactly as it did before.
  const rateLimited = applyRateLimit(req, pathname);
  if (rateLimited) return rateLimited;

  // 0-l8. The public-library guard (per-session / per-address budgets, the
  //       Turnstile challenge, consecutive pages). null for every other request.
  const libraryGuarded = await applyLibraryPublicGuard(req, pathname);
  if (libraryGuarded) return libraryGuarded;

  // 0a. S5: checkout starts (the founder seat reservation), 3 per 10 minutes
  //     per signed-in user. null for every other request.
  const checkoutLimited = await applyCheckoutStartLimit(req, pathname);
  // Batch l15: a checkout pass-through (not a 429) still meets the WhatsApp
  // sign-up gate, keeping that response's cookies.
  const checkoutPhoneHeld =
    checkoutLimited && checkoutLimited.status !== 429 ? await applyPhoneGateApi(req, pathname, checkoutLimited) : null;
  if (checkoutPhoneHeld) return checkoutPhoneHeld;
  if (checkoutLimited) return checkoutLimited;

  // 0a. v9 OWN16-02: a team account without the app's code is refused every API
  //     but sign-in. The prefixes of branch 1b answer below with the live user,
  //     which also tells «فعّل التطبيق» from «أدخل الرمز».
  if (isSupabaseMode && pathname.startsWith("/api/") && !isProtectedApiPath(pathname)) {
    const bearer = /^\s*bearer\s+(\S+)/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
    if (teamApiHeld(pathname, [bearer, ...accessTokensFromCookies(req.cookies.getAll())])) {
      return NextResponse.json(
        { error: MFA_REQUIRED_AR, code: MFA_REQUIRED_CODE },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  // 0b. Owner note ١٣: the durable per-user library quota and the library
  //     lock - only for the library document reads, search and library AI
  //     (see applyLibraryReadQuota). null for every other request.
  const quotaResponse = await applyLibraryReadQuota(req, pathname);
  if (quotaResponse) return quotaResponse;

  // 0c. Batch l15: a new account whose mobile is not confirmed yet is refused
  //     /api/v1 (outside branch 1b, which asks below with its own user) —
  //     403 { code: "phone_unverified" }. null for every other request, and
  //     for everyone while the admin's switch is off.
  const phoneHeldApi = await applyPhoneGateApi(req, pathname);
  if (phoneHeldApi) return phoneHeldApi;

  // 1. Handle deprecated route redirects (permanent 301)
  if (REDIRECTS[pathname]) {
    const url = req.nextUrl.clone();
    url.pathname = REDIRECTS[pathname];
    return NextResponse.redirect(url, 301);
  }

  // 1b. Protect sensitive API prefixes with a middleware-level JSON 401 when the
  //     session is missing (defense-in-depth on top of the handler assertRole()).
  if (isSupabaseMode && isProtectedApiPath(pathname)) {
    const authHeader = req.headers.get("authorization");
    let bearerToken: string | null = null;
    if (authHeader && authHeader.trim().toLowerCase().startsWith("bearer ")) {
      const token = authHeader.trim().slice(7).trim();
      if (token.length > 0) {
        bearerToken = token;
      }
    }

    const apiResponse = NextResponse.next({ request: req });
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return req.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
            cookiesToSet.forEach(({ name, value, options }) =>
              apiResponse.cookies.set(name, value, options),
            );
          },
        },
        // the native app's bearer token, and the on-host route (serverRoute.ts)
        ...supabaseServerOptions(
          authHeader && bearerToken ? { Authorization: authHeader } : undefined,
        ),
      },
    );
    const {
      data: { user },
      error: authError,
    } = await (bearerToken
      ? supabase.auth.getUser(bearerToken)
      : supabase.auth.getUser());

    // getUser() is a network round trip. Collapsing its transport failures into
    // `!user` is what turned an egress/TLS fault into a 401 across the app
    // (UAT-LIVE-SESSION-001): 503 says "ask again", 401 says "you are signed
    // out", and only one of those is true here.
    if (resolveAuthOutcome(user, authError) === "unavailable") {
      console.error("[auth] getUser transport failure (API branch)", {
        pathname,
        name: authError?.name,
        status: authError?.status,
        message: authError?.message,
      });
      return NextResponse.json({ error: AUTH_UNAVAILABLE_AR }, { status: 503 });
    }
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    // D6: a frozen account (a pending deletion) is refused every gated API.
    if (freezeStateFromUser(user).frozen) {
      return NextResponse.json({ error: ACCOUNT_FROZEN_AR, code: "account_frozen" }, { status: 403 });
    }
    // TODO 3.5: a suspended account is refused every gated API.
    if (isSuspendedUser(user)) {
      return NextResponse.json({ error: ACCOUNT_SUSPENDED_AR, code: ACCOUNT_SUSPENDED_CODE }, { status: 403 });
    }
    // Batch l15: the WhatsApp sign-up code. Nothing while the switch is off;
    // an account older than the switch-on never asks (phoneGateServer.ts).
    if (isPhoneGatedApiPath(pathname) && (await phoneGateVerdict(user)) === "held") {
      const held = NextResponse.json({ error: PHONE_UNVERIFIED_AR, code: PHONE_UNVERIFIED_CODE }, { status: 403 });
      held.headers.set("Cache-Control", "no-store");
      apiResponse.cookies.getAll().forEach((c) => held.cookies.set(c));
      return held;
    }
    // Owner decision (22-23 Nov 2026): the independent legal consultant sees the
    // library only. /api/v1/lawyer/* is the lawyer's workspace API (cases,
    // clients, finance, the trust account, contracts, documents…), and no route
    // there checks practice_kind, so the one shared check is here. An ALLOWLIST:
    // a route not named in consultantScope.ts is closed to him. Only paths
    // outside the small allowed list ask (one RLS-scoped lawyer_profiles row,
    // plus a firm_members row for a confirmed consultant), and the answer is
    // kept for a minute per process, keyed by the verified user id; a failed
    // read is never kept. Only the exact value 'consultant' locks anyone; a
    // blank or unknown value is an advocate.
    if (isConsultantScopedApiPath(pathname) && !isConsultantAllowedApiPath(pathname)) {
      const standing = await readConsultantStandingCached(supabase, user.id);
      if (standing.readFailed) {
        // The kind could not be read, so who is asking is unknown: ask again
        // rather than guess, in either direction.
        return NextResponse.json({ error: AUTH_UNAVAILABLE_AR }, { status: 503 });
      }
      if (consultantApiVerdict(pathname, standing.scopeKind) === "forbid") {
        return NextResponse.json({ error: CONSULTANT_RESERVED_MESSAGE, code: "consultant_scope" }, { status: 403 });
      }
    }
    // Owner item 18 (batch l7): the admin API needs the two-step rule
    // (src/lib/auth/staffMfa.ts). No profiles read: a non-admin is refused by
    // every route here anyway, so the rule is applied to whoever calls. The
    // aal claim is read from the token getUser() just had GoTrue accept.
    // v9 OWN16-02: a linked team account (a lawyer of the team) meets it on every
    // path of this branch, its own workspace API included.
    if (isAdminApiPath(pathname) || isTeamAccount(user)) {
      const accessToken =
        bearerToken ?? (await supabase.auth.getSession()).data.session?.access_token ?? null;
      const mfa = staffMfaDecision({
        hasVerifiedFactor: hasVerifiedFactor(user),
        aal: aalFromAccessToken(accessToken),
        mode: twoStepModeFor(user, process.env),
      });
      if (!mfa.ok) {
        return NextResponse.json({ error: mfa.error, code: mfa.code }, { status: 403 });
      }
    }
    return apiResponse;
  }

  // 1c. /ai/orders redirect (owner item ١٠٠).
  //
  // This used to be a single permanent redirect in next.config.ts. It moved
  // here because next.config.ts's redirects() run BEFORE this file on every
  // request (Next's documented routing order: next.config headers → next.config
  // redirects → middleware/proxy → filesystem routes), so a rule left there
  // would answer every /ai/orders hit before the session-aware gates below
  // ever ran — this block would never run. See next.config.ts for the
  // Cache-Control header this split leaves in place and why.
  //
  // /ai/orders (bare) has no filesystem route any more — the list it
  // duplicated is «طلباتي» (/dashboard/client/requests) — so it always ends
  // in a redirect there, for every visitor, role included. This block is
  // deliberately role-AGNOSTIC: routeAccess.ts restricts that destination to
  // individual/corporate, but that is not this block's problem to solve —
  // Gate 2, a few dozen lines down in this same file, already answers "a
  // lawyer/firm/micro/provider/government/ngo account landed on a
  // /dashboard/* prefix it is not allowed on" by bouncing it to
  // `dashboardPathFor(that type)`, i.e. that role's OWN real dashboard home
  // (/dashboard/lawyer, /dashboard/firm, /dashboard/micro,
  // /dashboard/provider, /dashboard/government, /dashboard/ngo — all real,
  // built screens, not a «قريباً» template) rather than an error page. Two
  // redirects (browser: /ai/orders → /dashboard/client/requests → its own
  // dashboard) is the price of reusing that existing, already-tested
  // (routeAccess.test.ts) logic instead of duplicating a second role →
  // destination table here that could drift from it.
  //
  // An earlier version of this block looked up the caller's role directly
  // and sent lawyer/firm/micro/provider to a role-specific destination
  // instead of letting Gate 2 do it. That table is deleted: two of those four
  // destinations (`/dashboard/lawyer/marketplace`,
  // `/dashboard/firm/marketplace`) render nothing but a `DashboardComingSoon`
  // placeholder (src/components/marketplace/MyMarketplaceDashboard.tsx), and
  // the other two (`/dashboard/micro/requests`, `/dashboard/provider/requests`)
  // render hardcoded fixture rows unconditionally — routing a user AWAY from
  // their real, working dashboard home and INTO one of those would have been
  // a regression, not the fix owner item ١٠٠ asked for. No role has a real
  // "my AI orders" screen of its own yet; when one exists, point Gate 2's
  // `DASHBOARD_PATHS` (or a table here) at it instead.
  //
  // /ai/orders/[id] — the order-DETAIL screen, attachments and download link
  // included — is NEVER redirected by this block, for any role, and is not
  // in the PROTECTED list below either (unchanged from before this owner
  // item existed). It is not a stale link: legal-opinion, wargaming,
  // contracts and draft all send a signed-in user of ANY role straight to
  // `/ai/orders/${order.id}` the moment they submit a real order
  // (src/app/ai/legal-opinion/page.tsx:432,
  // src/app/ai/legal-opinion/_components/LetterWorkflow.tsx:198,
  // src/app/ai/wargaming/page.tsx:954, src/hooks/useContractsState.ts:228+285,
  // src/hooks/useDraftState.ts:169) — a live flow today for lawyer/firm
  // (navigation.sidebars.legal.ts:35-41) and micro/provider
  // (navigation.sidebars.business.ts:171-173), none of which routeAccess.ts
  // or PROTECTED restricts. Redirecting that path would drop the order id
  // and strand the user who just submitted a real order on a page with
  // nothing of theirs to show.
  if (pathname === "/ai/orders") {
    const url = req.nextUrl.clone();
    url.pathname = "/dashboard/client/requests";
    return NextResponse.redirect(url, 302);
  }

  // 1c-bis. Owner item ١٧ (1 Dec 2026, batch l24): an address taken out of
  //   every menu ends on a built page, never a 404 or a «قريباً» notice
  //   (src/constants/navigation.deadRoutes.ts). /ai/micro → /ai/assistant
  //   for everyone. /ai/consult: a visitor with no session cookie →
  //   /ai/assistant (which asks him to sign in and brings him back there);
  //   a signed-in account is sent after the onboarding gate below. l28 (owner
  //   ٩): the page picks the mode — chat for a lawyer or a firm, the quick
  //   question for everyone else.
  const deadPageTarget = deadPageRedirectFor(pathname);
  if (deadPageTarget) return temporaryRedirect(req, deadPageTarget);
  if (pathname === LEGACY_CONSULT_PATH && !hasSupabaseAuthCookie(req.cookies.getAll().map((c) => c.name))) {
    return temporaryRedirect(req, legacyConsultTarget(null));
  }

  // 1d. LIVE-01 (batch l18): a signed-in visitor of a sign-up / sign-in page
  //     goes home (or to /verify-phone while the WhatsApp code holds it).
  //     null for every other request and for every guest.
  const signedInPage = await signedInSignupPageRedirect(req, pathname);
  if (signedInPage) return signedInPage;

  // 2. Check if route requires authentication
  const isProtected = PROTECTED.some((p) => pathname.startsWith(p));
  if (!isProtected) return NextResponse.next();

  // ─── Supabase Mode: Real auth ──────────────────────────────────────────────
  if (isSupabaseMode) {
    // Next gives a server layout no way to ask which URL it is rendering, so
    // the pathname is stamped on the REQUEST here and read back with
    // `headers()` in src/components/auth/ServerSessionGate.tsx — that is how
    // /dashboard and /settings build `?from=<path>` when they redirect an
    // anonymous visitor to /login. Only PROTECTED pages reach this line, so no
    // public request carries it.
    //
    // `nextWithPathname()` replaces the bare `NextResponse.next({ request: req })`
    // this branch used at three points. It is the same forward: `{ request: req }`
    // reads `req.headers`, and `req.cookies.set()` in `setAll` below updates
    // that same Cookie header, so building `new Headers(req.headers)` at the
    // moment of the call captures exactly the cookies the old form did. The
    // @supabase/ssr double-write pattern itself is untouched.
    const nextWithPathname = () => {
      const requestHeaders = new Headers(req.headers);
      requestHeaders.set("x-nzamy-pathname", pathname);
      return NextResponse.next({ request: { headers: requestHeaders } });
    };

    let supabaseResponse = nextWithPathname();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return req.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) =>
              req.cookies.set(name, value),
            );
            supabaseResponse = nextWithPathname();
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options),
            );
          },
        },
        ...supabaseServerOptions(),
      },
    );

    // Refresh the session token
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    // The session check never completed — a TLS/DNS/egress fault, not a
    // statement about this visitor. Signing a real user out over a dropped
    // packet is the defect this branch exists to stop, and it is the same
    // fail-open choice already made for the `profiles` read below (see the
    // long note above `if (profileError) return supabaseResponse;`) — except
    // that this one is LOGGED, and it marks the response so a downstream
    // server component can say so rather than guess.
    //
    // What it does not weaken: nothing downstream trusts this pass-through.
    // The /dashboard and /settings server gates re-run getUser() on their own
    // request, assertRole()/requireAdmin() re-read `profiles` on theirs, and
    // RLS is what actually keeps one account's rows away from another.
    if (resolveAuthOutcome(user, authError) === "unavailable") {
      console.error("[auth] getUser transport failure (page branch)", {
        pathname,
        name: authError?.name,
        status: authError?.status,
        message: authError?.message,
      });
      const degraded = nextWithPathname();
      degraded.headers.set("x-nzamy-auth", "unavailable");
      return degraded;
    }

    // Not authenticated → redirect to login
    if (!user) {
      const loginUrl = req.nextUrl.clone();
      loginUrl.pathname = "/login";
      // l24 (owner ١٦): the page's query rides INSIDE `from` (…/cases/<id>?tab=graph
      // lands on the map after signing in) instead of beside it on /login's own address.
      loginUrl.search = "";
      loginUrl.searchParams.set("from", signInReturnPath(pathname, req.nextUrl.search));
      return NextResponse.redirect(loginUrl);
    }

    // ─── D6 (owner ٢٩٨): a frozen account sees only the frozen page ────────
    // Before the early return below, so no protected page skips it. The state
    // is app_metadata (service-role written), never user_metadata. The
    // refreshed sb-* cookies ride on the redirect.
    if (freezeStateFromUser(user).frozen) {
      const frozenUrl = req.nextUrl.clone();
      frozenUrl.pathname = ACCOUNT_FROZEN_PATH;
      frozenUrl.search = "";
      const frozenRedirect = NextResponse.redirect(frozenUrl);
      supabaseResponse.cookies.getAll().forEach((cookie) => frozenRedirect.cookies.set(cookie));
      return frozenRedirect;
    }

    /** The two-step rule for this session: the redirect to /auth/mfa, or null when it is met. */
    const twoStepRedirect = async (): Promise<NextResponse | null> => {
      const accessToken = (await supabase.auth.getSession()).data.session?.access_token ?? null;
      const mfa = staffMfaDecision({
        hasVerifiedFactor: hasVerifiedFactor(user),
        aal: aalFromAccessToken(accessToken),
        mode: twoStepModeFor(user, process.env),
      });
      if (mfa.ok) return null;
      const mfaUrl = new URL(staffMfaUrlFor(`${pathname}${req.nextUrl.search}`), req.url);
      const mfaRedirect = NextResponse.redirect(mfaUrl);
      supabaseResponse.cookies.getAll().forEach((cookie) => mfaRedirect.cookies.set(cookie));
      return mfaRedirect;
    };

    // ─── TODO 3.5: a suspended account sees only the suspended page ────────
    // Normally its sessions were ended with the ban (20261124_60), so it never
    // gets here; this holds when they could not be (the migration not run, a
    // token not yet expired). /account-suspended is not PROTECTED: no loop.
    if (isSuspendedUser(user)) {
      const suspendedUrl = req.nextUrl.clone();
      suspendedUrl.pathname = ACCOUNT_SUSPENDED_PATH;
      suspendedUrl.search = "";
      const suspendedRedirect = NextResponse.redirect(suspendedUrl);
      supabaseResponse.cookies.getAll().forEach((cookie) => suspendedRedirect.cookies.set(cookie));
      return suspendedRedirect;
    }

    // ─── Batch l15: a new account confirms its mobile first ────────────────
    // Created at/after the admin's switch-on, not staff, not a test account,
    // mobile not confirmed → /verify-phone (not PROTECTED: no loop). Before
    // the profiles read below so /onboarding and rule-less pages are held
    // too. Nothing while the switch is off; an older account never asks.
    if ((await phoneGateVerdict(user)) === "held") {
      const verifyUrl = req.nextUrl.clone();
      verifyUrl.pathname = VERIFY_PHONE_PATH;
      verifyUrl.search = "";
      // Back to the page asked for once the mobile is confirmed (same-origin
      // only: /verify-phone reads it through safePhoneNext).
      verifyUrl.searchParams.set("next", `${pathname}${req.nextUrl.search}`);
      const verifyRedirect = NextResponse.redirect(verifyUrl);
      supabaseResponse.cookies.getAll().forEach((cookie) => verifyRedirect.cookies.set(cookie));
      return verifyRedirect;
    }

    // ─── Owner package v9 (OWN16-02): the team always signs in with the app ─
    // A linked team account, the team's lawyers included, on an aal1 session or
    // with no authenticator yet → /auth/mfa (not PROTECTED: no loop), before
    // the onboarding wizard and every dashboard. An admin meets the same rule
    // further down.
    if (isTeamAccount(user)) {
      const mfaRedirect = await twoStepRedirect();
      if (mfaRedirect) return mfaRedirect;
    }

    // ─── Batch l19 (owner ٢٣٣): one mobile + one computer per account ──────
    // An extra device goes to /device-limit (not PROTECTED: no loop). Nothing
    // while the admin's switch is off; fails open (src/lib/devices/).
    const deviceRefused = await accountDevicePageGate(req, user, supabaseResponse);
    if (deviceRefused) return deviceRefused;

    // ─── One read of `profiles`, shared by both gates below ─────────────────
    // Both gates used to read `user.user_metadata`. An OAuth provider never
    // writes that object, so for anyone who signs in with Google every field
    // below was `undefined`: the onboarding gate could not fire and the RBAC
    // block was skipped outright. `profiles` is the source of truth for
    // user_type, phone and onboarding_completed — the same row assertRole()
    // (src/lib/auth/assertRole.ts:36-40) and requireAdmin() already read.
    //
    // Cost: this is one SELECT per protected page request, on the session the
    // request already carries (RLS policy "users read own profile",
    // supabase/migrations/20260603_phase1_001_profiles.sql:66-68). It is
    // skipped whenever neither gate could act on the answer — which is exactly
    // the /onboarding pages, i.e. the pages a gated user loads most often.
    const rbacRule = routeAccessRuleFor(pathname);
    const onboardingGateApplies =
      // The wizard itself is exempt, or the redirect below would loop on it.
      !pathname.startsWith("/onboarding") &&
      // No PROTECTED prefix matches /api today, so this arm never fires; it
      // stays so that adding one later cannot answer a JSON request with an
      // HTML redirect.
      !pathname.startsWith("/api");

    if (!rbacRule && !onboardingGateApplies) return supabaseResponse;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("user_type, phone, onboarding_completed")
      .eq("id", user.id)
      .maybeSingle();

    // The read itself failed — a network blip, PostgREST, RLS. That is not the
    // same as "this account has no profile row", and the difference decides the
    // behaviour: we know nothing, so this middleware decides nothing and lets
    // the request through. What that costs, and what it does not cost, is set
    // out below rather than asserted.
    //
    // What this branch does NOT weaken. Both re-read `profiles` on their own
    // request, so neither inherits the failure that got us here:
    //   - /api/v1/admin — requireAdmin() returns 403 whenever the row comes
    //     back missing or unreadable (src/lib/access-control.ts:109-117).
    //   - /api/v1/lawyer, /api/v1/firm — assertRole() reads an unreadable
    //     user_type as '' and returns 403 for any non-empty allowed list
    //     (src/lib/auth/assertRole.ts:36-56).
    //
    // What the PAGE path offers is weaker than "a UserTypeGuard is in the
    // layout", and the difference is the whole point of writing it down:
    //   - <UserTypeGuard> is PRESENT in all nine dashboard layouts — admin,
    //     firm, business, micro, provider, government, ngo, and (since the
    //     2026-09-05 role-guard batch) src/app/dashboard/lawyer/layout.tsx and
    //     src/app/dashboard/client/layout.tsx as well — so no dashboard shell
    //     is reached unguarded on this branch.
    //   - Where it is present it REFUSES only when its own profiles read
    //     succeeds. That read is useUser's (src/hooks/useUser.ts:533-553) — a
    //     separate request from the one that just failed here, so it frequently
    //     does succeed, and then the guard is a real backstop.
    //   - When that read fails too it yields `unavailable`; a previously
    //     resolved type is carried forward only for a user already on screen
    //     (src/hooks/useUser.ts:688-691), so on a fresh sign-in there is
    //     nothing to carry and mapSupabaseUser falls back to
    //     user_metadata.user_type (src/hooks/useUser.ts:605-610). That object
    //     is writable by the account itself: supabase.auth.updateUser is an
    //     ordinary call any signed-in browser can make with the anon key, so a
    //     hand-rolled one can put user_type: "admin" there. Not via this app's
    //     own UI — the wizard's closing metadata mirror in
    //     src/app/onboarding/page.tsx guards its write with
    //     `isAssignableUserType` (src/lib/auth/userTypes.ts), which returns
    //     false for "admin" — but the endpoint is Supabase's, not the wizard's,
    //     and refusing to write a value is not the same as preventing it.
    //     UserTypeGuard then admits userType === "admin" outright
    //     (src/components/dashboard/UserTypeGuard.tsx:32). On that path the
    //     guard admits rather than refuses.
    //
    // Residual exposure of this line, stated plainly: while the profiles read
    // is failing for BOTH the edge and the browser, a signed-in user who has
    // put user_type: "admin" into their own metadata renders any dashboard
    // shell. profiles.user_type is not forgeable, and it takes two facts to say
    // so rather than one:
    //   - trg_lock_user_type raises 42501 on a self-edit
    //     (supabase/migrations/20260716_security_hardening.sql:123-156 — the
    //     latest definition of both function and trigger; no migration after it
    //     touches either).
    //   - No migration grants a user an INSERT or a DELETE policy on
    //     `profiles`, so the row cannot be dropped and re-created around that
    //     BEFORE UPDATE trigger. Every policy the table has ever carried, in
    //     full: "users read own profile" and "users update own profile"
    //     (20260603_phase1_001_profiles.sql:66-68 and :79-82) plus an
    //     admin-only SELECT, last redefined at
    //     supabase/migrations/20260625_fix_rls_recursion.sql:31-36. The row
    //     exists at all because public.handle_new_user() — the AFTER INSERT ON
    //     auth.users trigger function, redefined by several migrations and so
    //     named rather than pinned to a line — is SECURITY DEFINER, and needs
    //     no INSERT policy of its own.
    // That trigger and those policies are on `profiles`. They cover nothing in
    // user_metadata, which is the object the paragraph above is about.
    // Closing this means making useUser and UserTypeGuard stop falling back to
    // metadata; neither is this file, and this file cannot do it for them.
    //
    // Failing closed instead was considered and rejected, and the trade is
    // real, not free. It WOULD close the exposure above for every /dashboard/*
    // prefix, because a request redirected here never reaches the layout at
    // all. Its price is that every signed-in user — the admin and every lawyer
    // included, none of whom Gate 1 gates at all — is thrown out of their
    // workspace for the whole duration of any database hiccup, on a branch that
    // by definition cannot tell a real intruder from a dropped packet. That is
    // a certain, total outage weighed against an exposure that needs two reads
    // to fail at once AND a user who has already gone out of their way to plant
    // "admin" in their own metadata. This line takes the first
    // side of that trade; changing sides is one line here. Either way the fix
    // that actually removes the exposure is in useUser and UserTypeGuard, which
    // is where the metadata fallback lives.
    if (profileError) return supabaseResponse;

    // A missing row means `null` here (maybeSingle, not single). needsOnboarding
    // treats that as unfinished, and the RBAC block below treats it as no
    // authorization at all.
    const claimedType = profile?.user_type ?? "";
    const knownType = isDbUserType(claimedType) ? claimedType : null;

    // ─── Gate 1: onboarding ────────────────────────────────────────────────
    // lawyer, firm and admin are exempt inside needsOnboarding — see
    // src/lib/auth/onboardingGate.ts for why each one is. Everyone else must
    // have finished the wizard AND have a phone number, because profiles.phone
    // is the only number the outbound WhatsApp payload can carry.
    if (
      onboardingGateApplies &&
      needsOnboarding({
        userType: profile?.user_type,
        onboardingCompleted: profile?.onboarding_completed,
        // Format-aware, not merely non-blank: "" and "   " are unreachable,
        // and so is `letters-and-email@example.test`, which is what the row
        // the UAT wrote actually held. UAT-REG-002 / appendix 03 §5.
        hasPhone: hasValidSaudiMobile(profile?.phone),
      })
    ) {
      const url = req.nextUrl.clone();
      url.pathname = "/onboarding";
      return NextResponse.redirect(url);
    }

    // ─── Owner item ١٧ (batch l24): /ai/consult by account type ───────────────
    // Every account → «المستشار القانوني الذكي» (legacyConsultTarget, l28), whose
    // default mode follows the account (chat for a lawyer or a firm). An
    // independent consultant then meets the consultant rule on /ai/assistant
    // like any other link. No profile row → the quick question.
    if (pathname === LEGACY_CONSULT_PATH) {
      return temporaryRedirect(req, legacyConsultTarget(knownType), supabaseResponse);
    }

    // ─── Owner decision (22-23 Nov 2026): the consultant sees the library only ──
    // A `lawyer` whose practice_kind is exactly 'consultant' and who belongs to
    // no firm is sent home from every lawyer-workspace page and AI tool page
    // that consultantScope.ts does not allow; his home (/dashboard/lawyer)
    // renders the library dashboard. Only a `lawyer` on a scoped path asks, and
    // the answer is kept for a minute per process (readConsultantStandingCached),
    // so a lawyer moving between pages does not pay a read each time. A read
    // that fails is closed like the API branch above: he is sent to his home,
    // which every lawyer may open, and the next request reads again.
    if (knownType === "lawyer" && isConsultantScopedPagePath(pathname) && !isConsultantAllowedPath(pathname)) {
      const standing = await readConsultantStandingCached(supabase, user.id);
      if (standing.readFailed || consultantPageVerdict(pathname, standing.scopeKind) === "redirect_home") {
        const home = req.nextUrl.clone();
        home.pathname = CONSULTANT_HOME_PATH;
        home.search = "";
        const homeRedirect = NextResponse.redirect(home);
        supabaseResponse.cookies.getAll().forEach((cookie) => homeRedirect.cookies.set(cookie));
        return homeRedirect;
      }
    }

    // ─── Gate 2: RBAC — is this user's own dashboard? ───────────────────────
    // This used to sit behind `if (userType)` with userType read from metadata,
    // so an account without that key skipped the check on every /dashboard/*
    // prefix. It now runs for every authenticated request that matches a rule.
    //
    // `admin` is answered BEFORE any rule is consulted. That is the convention
    // already in force everywhere else this codebase authorizes: assertRole()
    // makes `userType !== 'admin'` a precondition of every 403 it returns
    // (src/lib/auth/assertRole.ts:46), and in the browser UserTypeGuard admits
    // an admin past allowedTypes (src/components/dashboard/UserTypeGuard.tsx:32),
    // which is why six dashboard layouts already list "admin" in their own
    // allowedTypes (firm, business, micro, provider, government, ngo).
    // One short-circuit here rather than an "admin" entry in each of the eight
    // non-admin rules above: eight lists drift apart, one line cannot.
    //
    // Without it, running this block unconditionally would redirect the single
    // live admin account off every dashboard but its own, and two of the admin
    // console's own controls would stop working: the mode-switch button at
    // src/app/dashboard/admin/page.tsx:160 links to /dashboard/lawyer, and the
    // back-link at src/app/dashboard/admin/business/page.tsx:397 links to
    // /dashboard/business.
    //
    // Gate 2 only. admin's exemption from Gate 1 is not here and is not this
    // file's to state: it is ONBOARDING_EXEMPT_USER_TYPES,
    // src/lib/auth/onboardingGate.ts:68-72.
    //
    // What is compared is profiles.user_type, never metadata, and that column
    // rejects a self-edit (trg_lock_user_type,
    // supabase/migrations/20260716_security_hardening.sql:123-156), so this is
    // not a claim a user can make about themselves.
    const isAdmin = knownType === "admin";

    // ─── Owner item 18 (batch l7): two-step sign-in for staff ──────────────
    // Every PROTECTED page of an admin account, not only /dashboard/admin:
    // `isAdmin` opens every dashboard below. An enrolled admin on an aal1
    // session is sent to the code challenge; with ADMIN_MFA_ENFORCE=required
    // an unenrolled one is sent to enrol. /auth/mfa is not PROTECTED, so the
    // redirect cannot loop. The refreshed sb-* cookies ride on the redirect.
    if (isAdmin) {
      const mfaRedirect = await twoStepRedirect();
      if (mfaRedirect) return mfaRedirect;
    }

    const typeRefused =
      !!rbacRule &&
      !isAdmin &&
      (knownType === null || !(rbacRule.allowedTypes as readonly string[]).includes(knownType));

    // ─── The firm member's landing (owner 13-Nov, N01-25/26/27) ─────────────
    // A lawyer who is an ACTIVE member of a firm keeps user_type `lawyer`, so
    // every type-based "my dashboard" link — getDashboardRoute, the Google
    // callback's dashboardPathFor, HomeRedirectGuard — lands them on
    // /dashboard/lawyer. The owner's rule (spec 01 §3) is that a firm's
    // sub-account opens on /dashboard/firm. `isFirmLandingCheckPath` is true
    // ONLY for a `lawyer` on the exact /dashboard/lawyer root, so:
    //   - a lawyer passing the type check anywhere else pays nothing extra;
    //   - every /dashboard/lawyer/* sub-page stays reachable to the member
    //     (their own cases, clients and contracts live there);
    //   - this reuses the ONE membership read below rather than adding a
    //     second: the two conditions are exclusive (a lawyer on
    //     /dashboard/lawyer is never type-refused), so a request makes at
    //     most one membership round trip either way.
    // No loop: /dashboard/firm is not a landing-check path, refuses `lawyer`
    // by type, and is a firm-membership path, so the redirected request is
    // admitted by the branch below (pinned in src/lib/auth/firmLanding.test.ts).
    const firmLandingCheck = !typeRefused && isFirmLandingCheckPath(pathname, knownType);

    if (typeRefused || firmLandingCheck) {
      // ─── The second key: an ACCEPTED membership ──────────────────────────
      // Review 2026-09-21 B3 / F08.
      //
      // Reached only after the allowedTypes comparison above has already
      // failed — or, for the firm-landing check above, by a `lawyer` on the
      // exact /dashboard/lawyer root — so nobody else who belongs here by type
      // pays a round trip for it: an `individual` on /dashboard/client, a
      // `lawyer` on any /dashboard/lawyer/* sub-page, a `corporate` on
      // /dashboard/business never enter this branch at all.
      //
      // That includes every ENTITY OWNER, and it is worth deriving rather than
      // trusting, because an owner lookup here would otherwise be the obvious
      // missing half. A `business_profiles` row is created only for
      // `user_type = 'corporate'` and a `firm_profiles` row only for `'firm'`:
      // by `handle_new_user` at signup
      // (supabase/migrations/20260716_security_hardening.sql:58-75), and by
      // `sectorRowValuesFor` (src/lib/auth/accountTypeClaim.ts:435-446) when a
      // Google account claims its type afterwards. ROUTE_ACCESS gives
      // /dashboard/business exactly `["corporate"]` and /dashboard/firm exactly
      // `["firm"]` (src/lib/auth/routeAccess.ts:68, :78), so an owner is
      // admitted by the comparison above and never reaches this line. There is
      // a second, independent reason no owner branch is needed: every owner
      // ALSO holds an `active` row in the matching members table, written by a
      // trigger on the profiles row it belongs to —
      // `ensure_business_owner_membership`
      // (supabase/migrations/20260914_entity_memberships_and_business_requests.sql:21-41,
      // with a backfill of the rows that predate it at :43-48) and
      // `ensure_firm_owner_membership`
      // (supabase/migrations/20260903_phase2_clients_and_firm_membership.sql:249-266)
      // — so the read below would admit an owner even if the type check
      // somehow had not.
      //
      // WHAT THIS EXISTS TO FIX. A5/F03 turned an invitation into a real
      // consent decision: POST /api/v1/{business,firm}/members now writes
      // `status = 'invited'`, and the invited person accepts at POST
      // /api/v1/me/invitations/{kind}/{id}/accept. An `individual` or a
      // `lawyer` who accepts becomes an ACTIVE member of a company or a firm
      // while their own profiles.user_type stays exactly what it was —
      // membership is additive and nothing in this app rewrites that column
      // (it cannot: trg_lock_user_type). The browser already understood that:
      // UserTypeGuard asks `isAllowedByTypeOrMembership`
      // (src/components/dashboard/UserTypeGuard.tsx:68-75). The edge did not,
      // so it redirected the accepted member away BEFORE the page — and
      // therefore before that guard — ever rendered. The invitation could be
      // accepted and still lead nowhere, which is the whole of F08.
      //
      // WHICH PATHS. `entityMembershipKindForPath`
      // (src/lib/auth/entityMembership.ts:20-25) is the same table the browser
      // guard's membership arms read, which is why it is imported rather than
      // re-spelled here. /dashboard/firm → firm, /dashboard/business →
      // business, and the three shared client-intake prefixes → business,
      // because their rule admits `corporate` (routeAccess.ts:72-75) and
      // `isAllowedByTypeOrMembership` opens anything admitting `corporate` to a
      // business member. Every other prefix answers null and stays governed by
      // profiles.user_type alone, exactly as before. Pinned, path by path, in
      // src/proxy.membership.test.ts.
      //
      // HOW IT IS READ. One RLS-scoped read on the client already built above —
      // never a service client, which this file does not have and must not
      // acquire. The row is reached through the own-row disjunct
      // `user_id = auth.uid()` of "<x>_members: own row, co-member, owner or
      // admin can read"
      // (supabase/migrations/20260921_03_entity_rls_recursion_fix.sql:285,
      // :353) — the same arm GET /api/v1/me/invitations relies on. The
      // `status = 'active'` filter is what every other membership reader in the
      // repo applies (useUser, resolveActiveEntityIds, is_active_business_member),
      // so a row still parked at `invited` — an invitation NOT yet accepted —
      // opens nothing here either.
      //
      // This adds no redirect target, so the no-loop derivation below is
      // untouched: the block either passes the request through or falls into
      // exactly the redirect that was already there.
      //
      // On the landing check (above) the kind is always "firm": the question
      // is only whether this lawyer belongs to a firm.
      const membershipKind = typeRefused ? entityMembershipKindForPath(pathname) : "firm";
      if (membershipKind) {
        const { data: membership, error: membershipError } = await supabase
          .from(membershipKind === "firm" ? "firm_members" : "business_members")
          .select("id")
          .eq("user_id", user.id)
          .eq("status", "active")
          .limit(1)
          .maybeSingle();

        // The read itself failed — a blip, PostgREST, RLS. Same choice and the
        // same reason as `if (profileError) return supabaseResponse;` (:478):
        // we have learned nothing, so this middleware decides nothing. Stated
        // rather than assumed, because it is a fail-open on a branch that by
        // definition cannot tell a real member from a stranger while the read
        // is down. What stands behind it is not nothing: all three layouts this
        // block can pass into carry a <UserTypeGuard> that asks
        // `isAllowedByTypeOrMembership` on its OWN membership read — a separate
        // request from the one that just failed here, so it frequently does
        // succeed — and RLS is what actually keeps one entity's rows away from
        // another either way. Verified rather than inherited, because the note
        // above :478 has gone stale on exactly this point: it says the client
        // and lawyer layouts carry no guard, and both now do
        // (src/app/dashboard/client/layout.tsx:35 guards
        // ["individual","corporate","admin"], lawyer/layout.tsx:31 guards
        // ["lawyer","firm","provider","admin"]). Correcting that note is not
        // this block's job; leaning on its stale half would have been this
        // block's mistake.
        // Logged, unlike :478, because unlike that one this read has a table
        // and a kind worth naming in the log.
        if (membershipError) {
          console.error("[rbac] membership lookup failed (page branch)", {
            pathname,
            kind: membershipKind,
            code: membershipError.code,
            message: membershipError.message,
          });
          return supabaseResponse;
        }

        // The landing check: a member goes to the firm dashboard, everyone
        // else (a solo lawyer) stays exactly where they asked to be. The
        // refreshed sb-* cookies ride on the redirect, as on the frozen one.
        if (firmLandingCheck) {
          if (!membership) return supabaseResponse;
          const firmUrl = req.nextUrl.clone();
          firmUrl.pathname = FIRM_DASHBOARD_PATH;
          const firmRedirect = NextResponse.redirect(firmUrl);
          supabaseResponse.cookies.getAll().forEach((cookie) => firmRedirect.cookies.set(cookie));
          return firmRedirect;
        }

        // An accepted membership. Additive: it opens the entity dashboard the
        // path asked about and changes nothing else about this account.
        if (membership) return supabaseResponse;
      }

      const url = req.nextUrl.clone();
      // A type outside the CHECK-constraint vocabulary (or a missing row) is
      // not an authorization for anything, so it goes to the fallback rather
      // than to a guessed dashboard: the old code interpolated the unknown
      // value into "/dashboard/<value>" and served a 404.
      //
      // Neither branch can loop. FALLBACK_DASHBOARD_PATH is "/", which no
      // PROTECTED prefix matches, so none of this runs there; and for each of
      // the eight known types that can reach this line — admin was answered by
      // the short-circuit above — DASHBOARD_PATHS sends it to a prefix whose
      // rule admits that type.
      //
      // Note the wording: "a prefix whose rule admits it", not "the one prefix
      // reserved for it". Since 2026-08-27 three /dashboard/client/* intake
      // subtrees admit BOTH `individual` and `corporate`
      // (src/lib/auth/routeAccess.ts), so the table is no longer one-prefix-
      // per-type. The no-loop property is unaffected and is worth re-deriving
      // rather than assuming: a corporate account refused at, say,
      // /dashboard/client/cases is sent to /dashboard/business, whose rule
      // admits `corporate`, so the redirected request passes this gate. The
      // property that matters is that DASHBOARD_PATHS[t] always resolves to a
      // rule that admits `t` — which routeAccess.test.ts pins.
      url.pathname = knownType ? dashboardPathFor(knownType) : FALLBACK_DASHBOARD_PATH;
      return NextResponse.redirect(url);
    }

    return supabaseResponse;
  }

  // ─── Demo Mode: Cookie-based auth (legacy) ────────────────────────────────
  //
  // Reachable ONLY when runtimeMode resolved an explicit "demo" outside
  // production (isDemoMode). Before, it was the fall-through for "the env var
  // is not exactly 'supabase'", which an unset variable satisfied — and since
  // it recognises only `nzamy_session` / `nzamy_demo_role`, never the
  // `sb-<ref>-auth-token*` cookies a real login writes, it bounced genuinely
  // signed-in users to /login (UAT-LIVE-SESSION-001, hypothesis H2). The
  // Supabase path above is now the default and the only production path; the
  // guard below makes that structural rather than conventional.
  if (!isDemoMode) return NextResponse.next();

  const isAuthenticated =
    req.cookies.has("nzamy_session") || req.cookies.has("nzamy_demo_role");

  if (!isAuthenticated) {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all routes except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, sitemap.xml, robots.txt (metadata)
     * - Public assets
     * - word-addin/ (static Word add-in task pane, public/word-addin)
     */
    "/((?!_next/static|_next/image|word-addin/|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js)$).*)",
  ],
};
