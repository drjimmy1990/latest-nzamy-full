/**
 * C1 «مراجعة العقود»: the levels, the card and the score, computed by the app
 * by the owner's rule (Q9, 20 Dec 2026; his preview contracts.html).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/contracts/reviewVerdict.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { REVIEW_LEVEL_AR, REVIEW_LEVEL_WEIGHT, REVIEW_LEVELS, reviewLevel } from "./reviewLevels.ts";
import {
  canDecide, changeLists, confirmedArticle, hasLevels, mandatoryResult, recommendation, RECOMMENDATION_AR,
  riskScore, SCORE_LEGEND_AR, VERDICT_NOTE_AR, worstOpenClause, type VerdictClause,
} from "./reviewVerdict.ts";
import type { CitationResult } from "../ai/citationCheck.ts";

const LAW = "نظام المعاملات المدنية";
const checks: CitationResult[] = [
  { cited: "المادة 173 من نظام المعاملات المدنية", law: LAW, article: 173, status: "ok", law_title: LAW },
  { cited: "المادة 9 من نظام العمل", law: "نظام العمل", article: 9, status: "not_found" },
];
const confirmed = "المادة 173 من نظام المعاملات المدنية";

/** The preview's sample contract, in its order: two critical, two high, two medium, a neutral and a favourable one. */
const sample: VerdictClause[] = [
  { level: "critical", risk: "high", mandatory: { status: "breach", basis: confirmed } },
  { level: "critical", risk: "high", mandatory: { status: "check" } },
  { level: "high", risk: "high" },
  { level: "high", risk: "high" },
  { level: "medium", risk: "medium", mandatory: { status: "check" } },
  { level: "medium", risk: "medium" },
  { level: "neutral", risk: "low" },
  { level: "favourable", risk: "low" },
];

test("the owner's six levels and weights", () => {
  assert.deepEqual([...REVIEW_LEVELS], ["critical", "high", "medium", "low", "neutral", "favourable"]);
  assert.deepEqual(REVIEW_LEVEL_WEIGHT, { critical: 10, high: 5, medium: 3, low: 1, neutral: 0, favourable: -2 });
  assert.deepEqual(REVIEW_LEVEL_AR, { critical: "حرج", high: "مرتفع", medium: "متوسط", low: "منخفض", neutral: "محايد", favourable: "لصالح الموكل" });
  assert.equal(reviewLevel(" Critical "), "critical");
  assert.equal(reviewLevel("لصالح الموكل"), "favourable");
  assert.equal(reviewLevel("favorable"), "favourable");
  for (const bad of ["severe", "", null, 10, "high|medium"]) assert.equal(reviewLevel(bad), null, String(bad));
});

test("the preview's example: score 34 and «لا توقّع قبل التعديل», then step by step as he approves", () => {
  assert.equal(riskScore(sample, {}), 34);
  assert.equal(recommendation(sample, checks, {}), "dont_sign");
  assert.equal(worstOpenClause(sample, checks, {}), 0);
  // the breach's alternative approved: the second critical clause still holds the card at «بشروط»
  assert.equal(recommendation(sample, checks, { 0: "defensive" }), "conditional");
  assert.equal(riskScore(sample, { 0: "defensive" }), 24);
  // ignoring a clause takes it out too, and «يحتاج تحقق» alone does not stop signing
  assert.equal(recommendation(sample, checks, { 0: "manual", 1: "ignored" }), "sign");
  assert.equal(riskScore(sample, { 0: "manual", 1: "ignored" }), 14);
  assert.equal(worstOpenClause(sample, checks, { 0: "manual", 1: "ignored" }), null);
});

test("a «مخالف» with no article the library confirms is «يحتاج تحقق», and the card stops at «بشروط»", () => {
  for (const basis of [undefined, "المادة 9 من نظام العمل", "قاعدة آمرة معروفة", "المادة 200 من نظام المعاملات المدنية"]) {
    const c: VerdictClause[] = [{ level: "low", risk: "low", mandatory: { status: "breach", basis } }];
    assert.deepEqual(mandatoryResult(c[0], checks), { result: "check", article: null, unproven: true }, String(basis));
    assert.equal(recommendation(c, checks, {}), "conditional", String(basis));
  }
  assert.equal(confirmedArticle(confirmed, checks)?.article, 173);
  assert.equal(confirmedArticle("المادة ١٧٣ من نظام المعاملات المدنية", checks)?.article, 173, "Arabic digits");
  assert.equal(confirmedArticle(confirmed, checks.map((k) => ({ ...k, status: "repealed" as const }))), null, "a repealed article proves nothing");
  // A bylaw's rule «1/8» is proved by that rule alone, not by «1/15».
  const reg = "اللائحة التنفيذية لنظام المرافعات أمام ديوان المظالم";
  const rule: CitationResult[] = [{ cited: `المادة 1/8 من ${reg}`, law: reg, article: 1, item: "1/8", status: "ok", library_id: "r" }];
  assert.equal(confirmedArticle(`المادة (1/8) من ${reg}`, rule)?.item, "1/8");
  assert.equal(confirmedArticle(`المادة (1/15) من ${reg}`, rule), null);
});

test("«يجب تعديله» and «يُنصح بتعديله», and which clauses the user decides on", () => {
  assert.deepEqual(changeLists(sample, checks), { must: [0, 1], should: [2, 3, 4, 5] });
  assert.deepEqual(changeLists([{ level: "low", risk: "low", mandatory: { status: "breach" } }], checks), { must: [], should: [0] });
  assert.deepEqual(sample.map(canDecide), [true, true, true, true, true, true, false, false]);
  // A favourable clause that breaks a mandatory rule is void: the user must be able to settle it, or the card is stuck.
  const voidFavour: VerdictClause[] = [{ level: "favourable", risk: "low", mandatory: { status: "breach", basis: confirmed } }];
  assert.equal(canDecide(voidFavour[0]), true);
  assert.equal(recommendation(voidFavour, checks, {}), "dont_sign");
  assert.equal(recommendation(voidFavour, checks, { 0: "ignored" }), "sign");
});

test("a run made before the levels keeps its three-word risk and gets no card", () => {
  const old: VerdictClause[] = [{ risk: "high" }, { risk: "low" }];
  assert.equal(hasLevels(old), false);
  assert.equal(hasLevels(sample), true);
  assert.equal(riskScore(old, {}), 6, "its risk still has a weight, should a screen ask");
});

test("the words: his labels, the lawyer decides, and a sum, never a percentage", () => {
  assert.deepEqual(RECOMMENDATION_AR, { dont_sign: "لا توقّع قبل التعديل", conditional: "وقّع بشروط", sign: "وقّع" });
  assert.match(VERDICT_NOTE_AR, /القرار للمحامي/);
  assert.match(VERDICT_NOTE_AR, /أُدخل في العقد قبل التوقيع/, "approving an edit here does not change the contract");
  assert.match(SCORE_LEGEND_AR, /لا نسبة/);
  assert.doesNotMatch(VERDICT_NOTE_AR + SCORE_LEGEND_AR, /[%٪]/);
});
