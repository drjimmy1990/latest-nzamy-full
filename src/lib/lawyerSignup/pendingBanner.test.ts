/**
 * pendingBanner.test.ts — batch l24 «licence», owner item ١٣ §2: the strip at
 * the top of /dashboard/lawyer while the licence is not verified.
 *
 * NEGATIVE CONTROLS (noted in the l24 report): an `.update(` in the status
 * route → "read-only" fails; LAWYER30 offered to a consultant → "only what the
 * code holds back" fails; the lawyer-only guard dropped from the component →
 * "lawyer sessions only" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyerSignup/pendingBanner.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CONTACT_HREF,
  heldBackSentence,
  pendingBanner,
  pendingBannerFromReply,
  pendingBannerStage,
  type PendingBannerInput,
} from "./pendingBanner.ts";
import { LICENCE_VERIFY_PATH, REVIEW_TITLE_AR } from "./afterVerify.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");

const base: PendingBannerInput = {
  verificationStatus: "pending",
  practiceKind: "advocate",
  decision: null,
  licenceUploaded: false,
  lawyer30Open: true,
};

test("the stage, from what is stored", () => {
  const s = (o: Partial<PendingBannerInput>) => pendingBannerStage({ ...base, ...o });
  assert.equal(s({ verificationStatus: "verified" }), null, "verified → nothing");
  assert.equal(s({ verificationStatus: null }), null, "unreadable profile → nothing, never a guess");
  assert.equal(s({ verificationStatus: "rejected", decision: "review" }), "rejected");
  assert.equal(s({ verificationStatus: "suspended" }), "suspended");
  assert.equal(s({ decision: "review", licenceUploaded: true }), "review");
  assert.equal(s({ decision: "review", licenceUploaded: false }), "review", "a held account is under review whatever else");
  assert.equal(s({ decision: "approved", licenceUploaded: true }), "review", "approved but not yet verified → still waiting");
  assert.equal(s({ decision: null, licenceUploaded: false }), "upload", "no row, no photo");
  assert.equal(s({ decision: "pending", licenceUploaded: false }), "upload");
  assert.equal(s({ decision: "pending", licenceUploaded: true }), "steps", "photo on file, a step left");
  assert.equal(s({ decision: null, licenceUploaded: null }), "steps", "a failed photo read never claims «no photo»");
});

test("only what the code holds back: LAWYER30 (advocate, while live), the market (everyone), the directory (advocate)", () => {
  assert.equal(
    heldBackSentence("advocate", true),
    "حتى يُعتمد التوثيق: لا يُفعَّل لك عرض الشهر المجاني للمكتبة (LAWYER30)، ولا يمكنك قبول طلبات العملاء في السوق، ولا يظهر ملفك في دليل المحامين.",
  );
  assert.equal(heldBackSentence("advocate", false), "حتى يُعتمد التوثيق: لا يمكنك قبول طلبات العملاء في السوق، ولا يظهر ملفك في دليل المحامين.");
  for (const open of [true, false]) {
    const c = heldBackSentence("consultant", open);
    assert.equal(c, "حتى يُعتمد التوثيق: لا يمكنك قبول طلبات العملاء في السوق.");
    assert.doesNotMatch(c, /LAWYER30|دليل/, "a consultant never gets LAWYER30 and is never listed");
  }
});

test("each benefit named is one the code really withholds until verified", () => {
  const market = read("supabase/migrations/20261202_70_market_open.sql");
  assert.ok(market.includes("'result', 'not_verified'"), "marketplace_request_accept");
  assert.doesNotMatch(market, /practice_kind/, "no practice-kind rule in the market: the consultant is held back too");
  assert.ok(read("supabase/migrations/20261208_90_l18_firm_open_requests.sql").includes("lp.verification_status = 'verified'"), "open requests list");
  const coupon = read("supabase/migrations/20261220_20_lawyer30_free_memo.sql");
  assert.ok(coupon.includes("'error', 'licence_not_verified'"), "LAWYER30");
  const dir = read("src/app/api/v1/lawyers/route.ts");
  assert.ok(dir.includes('.eq("lawyer_profiles.verification_status", "verified")'), "directory: verified only");
  assert.ok(dir.includes('.neq("lawyer_profiles.practice_kind", "consultant")'), "directory: never a consultant");
});

test("the strip: words, links and tone per stage; no internal word", () => {
  const review = pendingBanner({ ...base, decision: "review", licenceUploaded: true })!;
  assert.equal(review.title, REVIEW_TITLE_AR, "the same title as the waiting card on the verify page");
  assert.equal(review.href, LICENCE_VERIFY_PATH);
  assert.equal(review.tone, "amber");
  assert.ok(review.heldBack?.startsWith("حتى يُعتمد التوثيق"));
  const upload = pendingBanner(base)!;
  assert.equal(upload.title, "حسابك غير موثّق بعد — بانتظار رفع صورة الترخيص");
  assert.equal(upload.hrefLabel, "ارفع صورة الترخيص");
  const steps = pendingBanner({ ...base, licenceUploaded: true })!;
  assert.equal(steps.title, "حسابك غير موثّق بعد — بقيت خطوة لإكمال التوثيق");
  for (const st of ["rejected", "suspended"] as const) {
    const b = pendingBanner({ ...base, verificationStatus: st })!;
    assert.equal(b.href, CONTACT_HREF, `${st}: contact, not the verify page (it would show «قيد المراجعة»)`);
    assert.equal(b.tone, "rose");
    assert.equal(b.heldBack, null);
  }
  assert.equal(pendingBanner({ ...base, verificationStatus: "suspended" })!.title, "حسابك موقوف", "a suspension is not «لم يُعتمد»");
  assert.equal(pendingBanner({ ...base, verificationStatus: "verified" }), null);
  for (const b of [review, upload, steps]) {
    const text = [b.title, b.body, b.heldBack, b.hrefLabel].join(" ");
    assert.doesNotMatch(text, /gemini|vertex|google|يدوياً|الذكاء|آلي|n8n|registry|السجل/i, text);
  }
});

test("the browser reads the answer defensively", () => {
  const b = pendingBanner({ ...base, decision: "review", licenceUploaded: true });
  assert.deepEqual(pendingBannerFromReply(JSON.parse(JSON.stringify({ banner: b }))), b, "round trip");
  assert.equal(pendingBannerFromReply({ banner: null }), null);
  assert.equal(pendingBannerFromReply(null), null);
  assert.equal(pendingBannerFromReply("x"), null);
  assert.equal(pendingBannerFromReply({ banner: { ...b, href: "https://evil.example" } }), null, "only our two links");
  assert.equal(pendingBannerFromReply({ banner: { ...b, stage: "other" } }), null);
  assert.equal(pendingBannerFromReply({ banner: { ...b, title: "" } }), null);
});

test("the status route is read-only: no decision, no approval, no write", () => {
  const r = read("src/app/api/v1/lawyer/signup-verification/status/route.ts");
  const code = r.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  for (const banned of ["evaluate(", "approveLawyerInstantly", "registryCheck", "lawyer_signup_registry_check", ".update(", ".insert(", ".upsert(", ".delete(", ".rpc(", "revalidate"]) {
    assert.equal(code.includes(banned), false, banned);
  }
  assert.ok(code.includes('signupGate(request, "status"'), "the lawyer-only gate with its own limit bucket");
  assert.ok(code.includes("headers: NO_STORE"));
  assert.ok(code.includes('.select("verification_status, practice_kind")'));
});

test("lawyer sessions only, mounted under the expiry strip, no faint text", () => {
  const c = read("src/components/lawyerSignup/LicencePendingBanner.tsx");
  assert.ok(c.includes('if (!isSupabaseMode || loading || userType !== "lawyer") return;'), "no request for firm / provider / admin (/notifications reuses this layout)");
  assert.ok(c.includes('if (!banner || userType !== "lawyer") return null;'));
  assert.ok(c.includes("pendingBannerFromReply(b)"));
  assert.doesNotMatch(c, /text-gray-(100|200)\b/);
  const layout = read("src/app/dashboard/lawyer/layout.tsx");
  const expiry = layout.indexOf("<LicenceExpiryBanner />");
  const pending = layout.indexOf("<LicencePendingBanner />");
  assert.ok(expiry > 0 && pending > expiry && pending < layout.indexOf("<Day3FreeMemoPopup />"));
});
