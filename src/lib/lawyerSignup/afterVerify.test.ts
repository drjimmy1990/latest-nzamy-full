/**
 * afterVerify.test.ts — batch l24 «licence», owner item ١٣ §2: one waiting
 * card, the secondary button «الدخول للوحة مؤقتاً بانتظار اعتماد التوثيق»
 * under it, and a verified lawyer taken to `?next=` (the library-trial
 * register link sends /laws-offer) or /dashboard/lawyer.
 *
 * NEGATIVE CONTROLS (noted in the l24 report): drop the loop guard in
 * signupNextFrom → "never a sign-up / sign-in page" fails; put the old green
 * «وستراجعها الإدارة» line back in the panel → "one waiting card" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyerSignup/afterVerify.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  ENTER_DASHBOARD_WHILE_PENDING_AR,
  emailCardShown,
  REVIEW_BODY_AR,
  REVIEW_BODY_UPLOADED_AR,
  REVIEW_TITLE_AR,
  afterVerifiedHref,
  licenceUploadReply,
  signupNextFrom,
  verifyHrefWithNext,
  verifyLoginHref,
} from "./afterVerify.ts";
import { LIBRARY_TRIAL_REGISTER_HREF, LICENCE_VERIFY_HREF } from "../campaigns/libraryTrialOffer.ts";
import { HOLD_MESSAGE_AR } from "./decision.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");

test("next: a path on this site only; never another host, never a sign-up / sign-in page", () => {
  assert.equal(signupNextFrom("?type=lawyer&next=/laws-offer"), "/laws-offer");
  assert.equal(signupNextFrom("?next=%2Flaws-offer%3Fref%3Dx"), "/laws-offer?ref=x");
  for (const bad of [
    "?next=//evil.example",
    "?next=https://evil.example/x",
    "?next=/%5Cevil.example",
    "?next=/\tevil",
    "?next=laws-offer",
    "?next=",
    "",
    "?type=lawyer",
    "?next=/register/provider/verify",
    "?next=/Register/provider",
    "?next=/login?next=/x",
    "?next=/verify-phone",
    "?next=/auth/callback",
  ]) {
    assert.equal(signupNextFrom(bad), null, bad);
  }
  assert.equal(signupNextFrom(null), null);
});

test("where a verified lawyer goes, and the verify / sign-in links that carry next", () => {
  assert.equal(afterVerifiedHref(null), "/dashboard/lawyer");
  assert.equal(afterVerifiedHref("/laws-offer"), "/laws-offer");
  assert.equal(verifyHrefWithNext(null), "/register/provider/verify");
  assert.equal(verifyHrefWithNext("/laws-offer"), "/register/provider/verify?next=%2Flaws-offer");
  assert.equal(verifyLoginHref(null), "/login?next=/register/provider/verify", "unchanged without next");
  const login = new URL(verifyLoginHref("/laws-offer"), "https://x.invalid");
  assert.equal(login.searchParams.get("next"), "/register/provider/verify?next=%2Flaws-offer");
  assert.equal(signupNextFrom(new URL(login.searchParams.get("next")!, "https://x.invalid").search), "/laws-offer", "round trip");
});

test("the library-trial register and verify links come back to /laws-offer", () => {
  const u = new URL(LIBRARY_TRIAL_REGISTER_HREF, "https://x.invalid");
  assert.equal(u.pathname, "/register/provider");
  assert.equal(u.searchParams.get("type"), "lawyer");
  assert.equal(signupNextFrom(u.search), "/laws-offer");
  // the offer page's own «ارفع صورة الرخصة الآن» link: verified → back to the offer
  const v = new URL(LICENCE_VERIFY_HREF, "https://x.invalid");
  assert.equal(v.pathname, "/register/provider/verify");
  assert.equal(signupNextFrom(v.search), "/laws-offer");
  assert.equal(LICENCE_VERIFY_HREF, verifyHrefWithNext("/laws-offer"));
});

test("the owner's words: the button, one waiting card that keeps the hold sentence, no internal word", () => {
  assert.equal(ENTER_DASHBOARD_WHILE_PENDING_AR, "الدخول للوحة مؤقتاً بانتظار اعتماد التوثيق");
  assert.ok(REVIEW_BODY_UPLOADED_AR.includes("تم رفع صورة الترخيص"));
  for (const t of [REVIEW_BODY_AR, REVIEW_BODY_UPLOADED_AR]) assert.ok(t.includes(HOLD_MESSAGE_AR), "decision ٢١'s hold sentence kept");
  for (const t of [REVIEW_TITLE_AR, REVIEW_BODY_AR, REVIEW_BODY_UPLOADED_AR, ENTER_DASHBOARD_WHILE_PENDING_AR]) {
    assert.doesNotMatch(t, /gemini|vertex|google|يدوياً|الذكاء|آلي|n8n/i, t);
  }
});

test("panel: one waiting card, the secondary button under the cards, a redirect once verified, no Suspense hook", () => {
  const p = read("src/components/lawyerSignup/LawyerVerificationPanel.tsx");
  assert.equal(p.includes("وستراجعها الإدارة"), false, "the green «ستراجعها الإدارة» line is gone");
  assert.ok(p.includes("{held && ("), "the held state renders its one card");
  assert.ok(p.includes("{!done && !held && state.licenceUploaded && ("), "the upload line only outside the held card");
  assert.doesNotMatch(p, /state\.status === "review" && \(\s*<p[^>]*>\s*<Info/, "no second hold line");
  // the secondary button: after the e-mail card, i.e. under every card
  const email = p.indexOf("{showEmail && (");
  const enter = p.lastIndexOf("{!done && enterWhilePending}");
  assert.ok(email > 0 && enter > email, "under the cards");
  assert.ok(p.includes("ENTER_DASHBOARD_WHILE_PENDING_AR"));
  // verified → next or the dashboard, not while a paid plan waits
  assert.ok(p.includes('const verifiedNow = state?.status === "verified" || state?.status === "approved";'));
  assert.ok(p.includes("if (!verifiedNow || !autoRedirect) return;"));
  assert.ok(p.includes("window.location.assign(afterVerifiedHref(next))"));
  assert.ok(p.includes("signupNextFrom(window.location.search)"));
  assert.doesNotMatch(p, /useSearchParams/, "no Suspense-bound hook (the verify page has no Suspense)");
  assert.ok(p.includes("href={verifyLoginHref(next)}"));
  assert.doesNotMatch(p, /text-gray-(100|200)\b/);
});

test("sign-up step 5: the old primary button only when the panel does not own the status; no redirect while a paid plan waits", () => {
  const s = read("src/app/register/provider/components/Steps.tsx");
  const guard = s.indexOf("{!verificationOwnsStatus && (\n      <motion.a href={href}");
  assert.ok(guard > 0 && guard < s.indexOf('"انتقل للوحة التحكم"'), "firm / notary / … keep theirs; the lawyer's moves under the panel");
  const page = read("src/app/register/provider/page.tsx");
  assert.ok(page.includes("autoRedirect={!selectedBilling}"));
  assert.ok(page.includes("href={verifyHrefWithNext(signupNext)}"));
});

// ── l26 task 13: a failed licence upload never ends in the hold card ──────────
// The case: a lawyer with a profile and a sign-up verification row but no
// licence image. The licence POST answers 503 when the photo could not be
// stored (service.ts storeLicenceImage), and the panel used to send that 503
// to the shared reply handler, which shows «سجّلنا بياناتك وسنتواصل معك» with
// no upload step left: the lawyer was told he was recorded while no file was.
test("licence upload reply: only a stored photo (2xx) or a sign-in / phone hand-back leaves the upload step", () => {
  for (const ok of [200, 201]) assert.equal(licenceUploadReply(ok), "apply", String(ok));
  assert.equal(licenceUploadReply(401), "apply", "sign in first");
  assert.equal(licenceUploadReply(403), "apply", "the phone_unverified hand-back");
  for (const failed of [400, 411, 413, 415, 429, 500, 502, 503, 504]) {
    assert.equal(licenceUploadReply(failed), "error", `${failed}: nothing was stored, so the upload step stays with the error`);
  }
});

test("panel: the upload maps its reply with licenceUploadReply, and a failed auto-upload keeps the picked photo for a retry", () => {
  const p = read("src/components/lawyerSignup/LawyerVerificationPanel.tsx");
  assert.equal(/res\.status !== 503/.test(p), false, "a 503 upload is not exempt from the error branch");
  const at = p.indexOf("const upload = useCallback(");
  assert.ok(at > 0, "the upload callback moved");
  const fn = p.slice(at, p.indexOf("\n  );\n", at));
  assert.ok(/if \(licenceUploadReply\(res\.status\) === "error"\) \{[\s\S]*?setError\([\s\S]*?return;\s*\}\s*await applyResponse\(res\);/.test(fn), "a failed upload shows its error and returns before the shared reply handler");
  // the auto-upload keeps the File in the form, so «رفع الصورة» retries without a re-pick
  assert.ok(/autoUploaded\.current = true;\s*setFile\(initialFile\);\s*void upload\(initialFile\);/.test(p), "the auto-upload seeds the form with the picked photo");
});

// ── L-19 (owner package 12-10): a confirmed mobile is not asked for an e-mail code ──
// decision.ts never answers next="email_otp" once profiles.phone_verified_at is
// set, but the panel offered the e-mail card («أرسل الرمز») to EVERY account
// that was not verified yet whenever the e-mail channel was on — a held
// lawyer whose mobile WhatsApp had confirmed was still asked for the code.
test("e-mail card: never offered to a confirmed mobile unless the server asks for the code", () => {
  const email = { verified: false, available: true, throwaway: false };
  // the case of L-19: held (review) or still uploading, mobile confirmed → no card
  for (const next of [null, "upload_licence"] as const) {
    assert.equal(emailCardShown({ done: false, next, phoneVerified: true, email }), false, String(next));
  }
  // the mobile not confirmed (an account older than the WhatsApp code): offered as before
  assert.equal(emailCardShown({ done: false, next: null, phoneVerified: false, email }), true);
  assert.equal(emailCardShown({ done: false, next: null, email }), true, "an older reply without the field reads as not confirmed");
  // the server asks for it → always shown
  assert.equal(emailCardShown({ done: false, next: "email_otp", phoneVerified: true, email }), true);
  // facts, not requests: a confirmed address, a throwaway domain
  assert.equal(emailCardShown({ done: false, next: null, phoneVerified: true, email: { ...email, verified: true } }), true);
  assert.equal(emailCardShown({ done: false, next: null, phoneVerified: true, email: { ...email, throwaway: true } }), true);
  // the channel off and nothing to say, or the account verified → nothing
  assert.equal(emailCardShown({ done: false, next: null, phoneVerified: false, email: { ...email, available: false } }), false);
  assert.equal(emailCardShown({ done: true, next: "email_otp", phoneVerified: false, email }), false);
});

test("L-19: the state carries phoneVerified (the field decision.ts reads) and the panel decides the card with emailCardShown", () => {
  const svc = read("src/lib/lawyerSignup/service.ts");
  assert.ok(svc.includes("phoneVerified: boolean;"), "PublicState.phoneVerified");
  assert.match(svc, /phoneOtpVerified: phoneVerified,/);
  assert.match(svc, /\n    phoneVerified,\n/, "returned to the browser");
  const p = read("src/components/lawyerSignup/LawyerVerificationPanel.tsx");
  assert.match(p, /const showEmail = emailCardShown\(\{ done, next: state\.next, phoneVerified: state\.phoneVerified, email: state\.email \}\);/);
  assert.ok(p.includes("{showEmail && ("));
});
