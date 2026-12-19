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
  BANNER_REFETCH_GAP_MS,
  CONTACT_HREF,
  bannerRefetchDue,
  heldBackSentence,
  pendingBanner,
  internalTeamBanner,
  pendingBannerFromReply,
  pendingBannerStage,
  unreadableBanner,
  type PendingBannerInput,
} from "./pendingBanner.ts";
import { LICENCE_STILL_NEEDED_AR, LICENCE_VERIFY_PATH, REVIEW_BODY_AR, REVIEW_BODY_UPLOADED_AR, REVIEW_TITLE_AR } from "./afterVerify.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");

const base: PendingBannerInput = {
  verificationStatus: "pending",
  practiceKind: "advocate",
  decision: null,
  decisionReadFailed: false,
  licenceUploaded: false,
  lawyer30Open: true,
};

test("the stage, from what is stored", () => {
  const s = (o: Partial<PendingBannerInput>) => pendingBannerStage({ ...base, ...o });
  assert.equal(s({ verificationStatus: "verified" }), null, "verified → nothing");
  assert.equal(s({ verificationStatus: null }), "unreadable", "B-08: an unread profile says so — never a guess");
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
  // L-36 (owner v3): the lawyer's sign-up no longer asks the photo, so the strip says it is still needed
  assert.equal(upload.body, LICENCE_STILL_NEEDED_AR);
  assert.equal(LICENCE_STILL_NEEDED_AR, "ارفع صورة الترخيص لإكمال التوثيق؛ لا يُعتمد الحساب بدونها.");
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
  for (const b of [review, upload, steps, unreadableBanner()]) {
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

test("owner v10: a lawyer of the internal team sees «حساب من فريق نظامي», not «غير موثّق بعد»", () => {
  const b = internalTeamBanner();
  assert.equal(b.title, "حساب من فريق نظامي");
  assert.doesNotMatch(`${b.title}${b.body}`, /غير موثّق|ارفع|أكمل التوثيق/);
  assert.match(b.body ?? "", /العقود وبيانات الأتعاب والفواتير/, "what stays closed is said");
  assert.equal(b.heldBack, null);
  assert.deepEqual(pendingBannerFromReply(JSON.parse(JSON.stringify({ banner: b }))), b, "the browser accepts the new stage");
  const r = read("src/app/api/v1/lawyer/signup-verification/status/route.ts");
  assert.match(r, /if \(verificationStatus !== "suspended" && \(await readInternalTeam\(svc, user\.id\)\)\) \{\s*return NextResponse\.json\(\{ banner: internalTeamBanner\(\) \}/);
  assert.ok(r.indexOf('if (verificationStatus === "verified") return NONE();') < r.indexOf("await readInternalTeam("), "a verified lawyer is not asked");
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

// ── B-08 (owner package 12-11): the strip disagreed with the verify page ──

test("B-08: a failed read says so — «تعذّر التحقق», never «ارفع صورة الترخيص»", () => {
  const s = (o: Partial<PendingBannerInput>) => pendingBannerStage({ ...base, ...o });
  for (const licenceUploaded of [true, false, null]) {
    assert.equal(s({ decisionReadFailed: true, licenceUploaded }), "unreadable", `decision unread, photo ${licenceUploaded}`);
  }
  assert.equal(s({ verificationStatus: null }), "unreadable", "the profile row could not be read");
  assert.equal(s({ verificationStatus: "verified", decisionReadFailed: true }), null, "verified needs no decision");
  assert.equal(s({ verificationStatus: "rejected", decisionReadFailed: true }), "rejected", "a stored refusal does not wait on the decision read");
  assert.equal(s({ verificationStatus: "suspended", decisionReadFailed: true }), "suspended");
  assert.equal(s({ decision: null, decisionReadFailed: false, licenceUploaded: false }), "upload", "no row (nothing recorded yet) is not a failed read");

  const u = unreadableBanner();
  assert.equal(u.stage, "unreadable");
  assert.equal(u.title, "تعذّر التحقق من حالة التوثيق الآن");
  assert.equal(u.hrefLabel, "أعد المحاولة");
  assert.equal(u.heldBack, null, "the practice kind may be unknown: nothing named");
  assert.equal(u.tone, "amber");
  assert.equal(u.href, LICENCE_VERIFY_PATH, "one of the two links the browser accepts");
  assert.match(u.body ?? "", /لا يعني هذا أن صورة ترخيصك غير مرفوعة/, "owner item 4: not reading a document is not «no document»");
  assert.doesNotMatch([u.title, u.body, u.hrefLabel].join(" "), /ارفع|بانتظار رفع/);
  assert.deepEqual(pendingBanner({ ...base, decisionReadFailed: true, licenceUploaded: true }), u, "the photo on file no longer falls through to «steps»");
  assert.deepEqual(pendingBanner({ ...base, decisionReadFailed: true, licenceUploaded: false }), u, "nor to «upload»");
  assert.deepEqual(pendingBanner({ ...base, verificationStatus: null }), u);
  assert.deepEqual(pendingBannerFromReply(JSON.parse(JSON.stringify({ banner: u }))), u, "the browser accepts the new stage");
});

test("B-08: review stays ahead of upload — a stored «review» or «approved» always beats «no photo»", () => {
  const s = (o: Partial<PendingBannerInput>) => pendingBannerStage({ ...base, ...o });
  for (const decision of ["review", "approved"]) {
    for (const licenceUploaded of [true, false, null]) {
      assert.equal(s({ decision, licenceUploaded }), "review", `${decision}, photo ${licenceUploaded}`);
    }
  }
});

test("B-08: refetch spacing — about 15 s between focus refetches; a new page always reads again", () => {
  assert.equal(BANNER_REFETCH_GAP_MS, 15_000);
  assert.equal(bannerRefetchDue(null, 1_000), true, "never fetched");
  assert.equal(bannerRefetchDue(100_000, 114_999), false, "under 15 s: skipped");
  assert.equal(bannerRefetchDue(100_000, 115_000), true);
  assert.equal(bannerRefetchDue(100_000, 100_001, true), true, "the pathname changed");
});

test("B-08: the status route keeps «read failed» apart from «no row»", () => {
  const r = read("src/app/api/v1/lawyer/signup-verification/status/route.ts");
  const code = r.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.ok(code.includes("const UNREADABLE = () => NextResponse.json({ banner: unreadableBanner() }, { headers: NO_STORE });"));
  assert.ok(code.includes("if (lpError) return UNREADABLE();"), "the profile read failed");
  assert.ok(code.includes("if (!lp) return NONE();"), "no profile row: no strip");
  assert.ok(code.includes("const decisionReadFailed = Boolean(rowError);"), "the decision read failed");
  assert.ok(code.includes("pendingBanner({ verificationStatus, practiceKind, decision, decisionReadFailed, licenceUploaded, lawyer30Open })"));
  assert.doesNotMatch(code, /rowError \? null/, "a failed read is no longer folded into «no row»");
  assert.match(code, /catch \(err\) \{[\s\S]*?return UNREADABLE\(\);\s*\}/, "a thrown read: «تعذّر التحقق», not silence");
});

test("B-08: the strip refreshes whenever it could be stale; «أعد المحاولة» refetches in place", () => {
  const c = read("src/components/lawyerSignup/LicencePendingBanner.tsx");
  assert.ok(c.includes('import { usePathname } from "next/navigation";'));
  assert.ok(c.includes("const pathname = usePathname();"));
  assert.ok(c.includes('window.addEventListener("focus", again);'), "focus");
  assert.ok(c.includes('document.addEventListener("visibilitychange", again);'), "visible again");
  assert.ok(c.includes('window.removeEventListener("focus", again);'));
  assert.ok(c.includes('document.removeEventListener("visibilitychange", again);'));
  assert.ok(c.includes("bannerRefetchDue(lastAt.current, Date.now())"), "no request storm on focus");
  assert.match(c, /\}, \[loading, userType, pathname, load\]\);/, "a pathname change inside the dashboard reads again (the layout stays mounted)");
  assert.ok(c.includes('cache: "no-store"'));
  assert.ok(c.includes("if (mine === seq.current) setBanner(pendingBannerFromReply(b));"), "an older reply never overwrites a newer one");
  assert.match(c, /\.catch\(\(\) => \{\s*if \(mine === seq\.current\) setBanner\(null\);/, "a failed refetch clears the strip, never keeps a stale «ارفع»");
  assert.match(c, /banner\.stage === "unreadable" \? \(\s*<button type="button" onClick=\{load\}/, "the retry is a button that refetches, not a link");
});

test("B-08 (owner 12-11 item 3): under review with a photo on file, the strip says the photo is received — the verify page's words", () => {
  const base = { verificationStatus: "pending", practiceKind: "advocate" as const, decision: "review", decisionReadFailed: false, lawyer30Open: true };
  assert.equal(pendingBanner({ ...base, licenceUploaded: true })?.body, REVIEW_BODY_UPLOADED_AR);
  assert.equal(pendingBanner({ ...base, licenceUploaded: false })?.body, REVIEW_BODY_AR);
  assert.equal(pendingBanner({ ...base, licenceUploaded: null })?.body, REVIEW_BODY_AR, "an unread photo claims nothing");
});
