/**
 * reviewAutoModeration.test.ts — owner replies of 1 Dec 2026 §٧ «س٢٦م»
 * (batch l23 reviews): the fixed rules (phones incl. Arabic / Persian digits,
 * links, e-mails, @handles, promotion, repetition, abuse) with their
 * false-positive guards, the decision order (rules → switch → key → one AI
 * call; fail closed), the Arabic reason names and the admins' notice.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/reviews/reviewAutoModeration.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REVIEW_REASON_AR,
  asciiDigits,
  decideReviewModeration,
  normalizeReviewText,
  reviewAdminHref,
  reviewBellNotice,
  reviewReasonsAr,
  reviewRuleHits,
  reviewRuleHitsFor,
  type ReviewAiOutcome,
} from "./reviewAutoModeration.ts";

const CLEAN = "المكتبة مرتبة والبحث فيها سريع، ووفّرت عليّ وقتاً كبيراً في إعداد المذكرات.";

test("normalisation: Arabic / Persian digits, tatweel, diacritics, zero-width marks, alef forms", () => {
  assert.equal(asciiDigits("٠٥٥١٢٣٤٥٦٧ ۰۵۵"), "0551234567 055");
  assert.equal(normalizeReviewText("رائـــــع"), "رائع");
  assert.equal(normalizeReviewText("أَحْمَد​إسلام"), "احمداسلام");
  assert.equal(normalizeReviewText("مكتبة"), "مكتبه");
});

test("phones: Saudi mobiles in Latin, Arabic and Persian digits, spaced, +966 / 00966 → phone", () => {
  for (const t of [
    "تواصلوا 0551234567",
    "رقمي ٠٥٥١٢٣٤٥٦٧",
    "رقمي ۰۵۵۱۲۳۴۵۶۷",
    "على 055 123 4567 دائماً",
    "على 055-123-4567",
    "+966551234567",
    "00966 55 123 4567",
    "الرقم الموحد 920012345",
    "٠٥٥​١٢٣​٤٥٦٧",
  ]) {
    assert.ok(reviewRuleHits(t).includes("phone"), t);
  }
});

test("phones: short numbers in a normal review are NOT phones (م/237, ١٤٤٧هـ, years, a Hijri date, 5 points)", () => {
  for (const t of [
    "المادة م/237 من نظام التنفيذ ١٤٤٧هـ واضحة في المكتبة",
    "استخدمتها في 2025 و2026 وكانت ممتازة",
    "منذ 2025 2026 وأنا أستخدمها",
    "تاريخ 1447/05/12 - 1447/06/01 في الإشعار",
    "السؤال بـ ٥ نقاط والمذكرة بـ ٣٠ نقطة",
  ]) {
    assert.deepEqual(reviewRuleHits(t).filter((h) => h === "phone"), [], t);
  }
});

test("links and domains: scheme, www, a domain, an obfuscated dot, «دوت كوم» → url; an English sentence break is not", () => {
  for (const t of ["زوروا https://x.example", "www.example.org", "موقعي lawyer-office.sa", "nezamy.sa", "wa.me/966", "site [.] com", "site (.) net", "موقعنا مكتبي دوت كوم", "office dot com"]) {
    assert.ok(reviewRuleHits(t).includes("url"), t);
  }
  for (const t of ["Great tool. To be honest it saves time", "The search is good. Me and my team use it daily", CLEAN]) {
    assert.ok(!reviewRuleHits(t).includes("url"), t);
  }
});

test("e-mails and @handles", () => {
  assert.ok(reviewRuleHits("راسلني name.x@mail.example.com").includes("email"));
  assert.ok(reviewRuleHits("راسلني name @ mail.example.com").includes("email"));
  assert.ok(reviewRuleHits("تابعوني @lawyer_office").includes("handle"));
  assert.ok(reviewRuleHits("حسابي @مكتب_المحاماة").includes("handle"));
  assert.ok(!reviewRuleHits("راسلني a@b.example.com").includes("handle"), "an e-mail is not also a handle");
});

test("promotion cues: promo / discount code, «contact me»; Arabic contact verbs (also the past tense) and «التواصل معنا» are not", () => {
  assert.ok(reviewRuleHits("استخدموا كود خصم LAW10").includes("solicit"));
  assert.ok(reviewRuleHits("great platform, contact me for cases").includes("solicit"));
  for (const t of ["اتصل بي فريق الدعم وحلّ المشكلة بسرعة ممتازة", "كلمني الدعم الفني بعد دقائق", "خدمة العملاء سريعة عند التواصل معنا"]) {
    assert.ok(!reviewRuleHits(t).includes("solicit"), t);
  }
});

test("repetition: 6 identical characters or the same word 4 times → repeated; elongation by tatweel / 5 letters is not", () => {
  assert.ok(reviewRuleHits("ممتاااااااز جداً").includes("repeated"));
  assert.ok(reviewRuleHits("!!!!!! رائعة").includes("repeated"));
  assert.ok(reviewRuleHits("ممتاز ممتاز ممتاز ممتاز").includes("repeated"));
  assert.ok(!reviewRuleHits("رائـــــــــع والمكتبة ممتازة ممتازة").includes("repeated"));
  assert.ok(!reviewRuleHits(`ر${"ا".repeat(5)}ئع`).includes("repeated"), "5 identical letters only");
  assert.ok(reviewRuleHits(`ر${"ا".repeat(6)}ئع`).includes("repeated"), "6 identical letters");
});

test("abuse: whole words after normalisation, with attached prefixes; innocent words that contain one are not", () => {
  for (const t of ["المنصة زبالة", "الفريق حرامية", "يا حمار", "والكلاب", "خدمة تافهة", "this is bullshit", "STUPID app"]) {
    assert.ok(reviewRuleHits(t).includes("abuse"), t);
  }
  for (const t of [CLEAN, "أقولها فخراً: المكتبة ممتازة", "حاسبة نصاب الزكاة مفيدة", "عكس ما توقعت، الكسب كبير", "قضايا السرقة والنصب موثقة جيداً"]) {
    assert.ok(!reviewRuleHits(t).includes("abuse"), t);
  }
});

test("the public display name is checked too (it is printed on the card)", () => {
  assert.deepEqual(reviewRuleHitsFor(CLEAN, null), []);
  assert.deepEqual(reviewRuleHitsFor(CLEAN, "أ. خالد"), []);
  assert.deepEqual(reviewRuleHitsFor(CLEAN, "خالد 0551234567"), ["phone"]);
  assert.deepEqual(reviewRuleHitsFor(CLEAN, "مكتب.sa"), [], "Arabic letters before .sa are not a Latin domain");
  assert.deepEqual(reviewRuleHitsFor(CLEAN, "office.sa"), ["url"]);
});

function classifier(outcome: ReviewAiOutcome | Error) {
  const calls: number[] = [];
  return {
    calls,
    classify: async () => {
      calls.push(1);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
}

test("decision: a rule hit is held with its codes and the text NEVER reaches the AI", async () => {
  const c = classifier({ kind: "verdict", verdict: "clean" });
  const d = await decideReviewModeration({ body: "ممتازة 0551234567 و www.example.org", displayName: null, autoOn: true, aiConfigured: true, classify: c.classify });
  assert.deepEqual(d, { decision: "hold", reason: "phone,url" });
  assert.equal(c.calls.length, 0);
});

test("decision: switch off → held «switch_off»; no key → held «ai_unavailable»; neither calls the AI", async () => {
  const c = classifier({ kind: "verdict", verdict: "clean" });
  assert.deepEqual(await decideReviewModeration({ body: CLEAN, displayName: null, autoOn: false, aiConfigured: true, classify: c.classify }), {
    decision: "hold",
    reason: "switch_off",
  });
  assert.deepEqual(await decideReviewModeration({ body: CLEAN, displayName: null, autoOn: true, aiConfigured: false, classify: c.classify }), {
    decision: "hold",
    reason: "ai_unavailable",
  });
  assert.equal(c.calls.length, 0);
});

test("decision: ONLY an exact «clean» approves; every other verdict, a block, an error, a timeout or a throw is held", async () => {
  const run = (o: ReviewAiOutcome | Error) => {
    const c = classifier(o);
    return decideReviewModeration({ body: CLEAN, displayName: null, autoOn: true, aiConfigured: true, classify: c.classify }).then((d) => ({ d, calls: c.calls.length }));
  };
  const clean = await run({ kind: "verdict", verdict: "clean" });
  assert.deepEqual(clean.d, { decision: "approve", reason: "ai_clean" });
  assert.equal(clean.calls, 1, "one AI call");
  for (const v of ["abusive", "spam", "off_topic", "personal_data"] as const) {
    assert.deepEqual((await run({ kind: "verdict", verdict: v })).d, { decision: "hold", reason: `ai_${v}` });
  }
  assert.deepEqual((await run({ kind: "blocked" })).d, { decision: "hold", reason: "ai_blocked" });
  assert.deepEqual((await run({ kind: "error", detail: "timeout" })).d, { decision: "hold", reason: "ai_timeout" });
  assert.deepEqual((await run({ kind: "error", detail: "http_500" })).d, { decision: "hold", reason: "ai_error" });
  assert.deepEqual((await run(new Error("boom"))).d, { decision: "hold", reason: "ai_error" });
});

test("reasons: every stored code has an Arabic name (no provider name), unknown codes dropped", () => {
  assert.deepEqual(reviewReasonsAr("phone,url"), ["رقم هاتف", "رابط أو اسم موقع"]);
  assert.deepEqual(reviewReasonsAr("phone,nonsense"), ["رقم هاتف"]);
  assert.deepEqual(reviewReasonsAr(null), []);
  for (const name of Object.values(REVIEW_REASON_AR)) assert.doesNotMatch(name, /gemini|google|n8n|[A-Za-z]{3,}/i);
});

test("admins' notice: the link opens the review; published / held wording; the reason named in Arabic", () => {
  assert.equal(reviewAdminHref("abc"), "/dashboard/admin/reviews?review=abc");
  const pub = reviewBellNotice("approved", "نص", "ai_clean");
  assert.match(pub.title, /نُشر/);
  assert.match(pub.body, /إخفائه بضغطة/);
  const held = reviewBellNotice("pending", "نص", "phone");
  assert.match(held.title, /بانتظار المراجعة/);
  assert.match(held.body, /رقم هاتف/);
  assert.doesNotMatch(pub.body + held.body, /gemini|google|n8n/i);
});
