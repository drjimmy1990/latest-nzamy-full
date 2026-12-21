/**
 * contractReviewRun.test.ts — what /ai/contracts sends to the AI contract review,
 * how it reads the report back, and the screens' promises about the price (R31, q296).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/contracts/contractReviewRun.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  asContractMap,
  asContractReview,
  basisLine,
  contractReviewInput,
  contractReviewSource,
  contractReviewText,
  REVIEW_FALLBACK_AR,
  REVIEW_STANCE_AR,
  REVIEW_STANCES_TITLE_AR,
  REVIEW_MODE_AR,
  reviewLevelMatrix,
  reviewRiskCounts,
  reviewRiskMatrix,
  reviewScopeInput,
  type ContractReview,
} from "./contractReviewRun.ts";
import { CONTRACT_REVIEW_PASTE_MAX, CONTRACT_REVIEW_PASTE_MIN, REVIEW_CATEGORIES } from "../../lib/ai/tools.ts";
import { AI_DOC_FILE_COPY } from "../ai/aiReadable.ts";

const FIXTURE: Record<string, unknown> = {
  summary: "s",
  overall_risk: "high",
  clauses: [
    { ref: "البند ١", quote: "يلتزم", category: "payment", risk: "high", issue: "مشكلة أولى", defensive_edit: "دفاعي أول", negotiating_edit: "تفاوضي أول" },
    { ref: "البند ٢", quote: "يحق", category: "payment", risk: "medium", issue: "مشكلة ثانية", defensive_edit: "دفاعي ثان", negotiating_edit: "تفاوضي ثان" },
  ],
  missing: [{ title: "القوة القاهرة", why: "غير منظمة" }],
  citation_check: [{ cited: "المادة ٥", law: "نظام", article: 5, status: "not_found", missing: "article" }],
};
const review = asContractReview(FIXTURE) as ContractReview;
const SRC = join(process.cwd(), "src");
const code = (rel: string) =>
  readFileSync(join(SRC, rel), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

test("contractReviewInput: the wizard's fields under the validator's names; the type by the name the model reads", () => {
  const i = contractReviewInput({ rPartyFocus: " المستأجر ", rFears: " الغرامات ", rOtherParty: "", contractType: "rent" });
  assert.deepEqual(i, { represented_party: "المستأجر", concerns: "الغرامات", other_party: null, contract_type: "عقد إيجار" });
  assert.equal(contractReviewInput({ rPartyFocus: "x", rFears: "", rOtherParty: "", contractType: "" }).contract_type, null);
  assert.equal(contractReviewInput({ rPartyFocus: "x", rFears: "", rOtherParty: "", contractType: "unknown" }).contract_type, null);
});

test("asContractReview: reads citation_check (the library's verdict), and refuses what is not a report", () => {
  assert.equal(review.clauses.length, 2);
  assert.equal(review.citation_check.length, 1);
  assert.equal(review.citation_check[0].status, "not_found");
  assert.equal(asContractReview({}), null);
  assert.equal(asContractReview(null), null);
  assert.equal(asContractReview({ ...FIXTURE, clauses: [] }), null);
  assert.equal(asContractReview({ ...FIXTURE, overall_risk: "x" }), null);
});

test("reviewRiskCounts and the matrix: counts of clauses by a risk word, only the categories that have any", () => {
  assert.deepEqual(reviewRiskCounts(review), { high: 1, medium: 1, low: 0 });
  assert.deepEqual(reviewRiskMatrix(review), [{ category: "payment", high: 1, medium: 1, low: 0 }]);
  const mixed = asContractReview({
    ...FIXTURE,
    clauses: [
      { category: "other", risk: "low", issue: "س" },
      { category: "payment", risk: "low", issue: "س" },
      { category: "لا يوجد", risk: "low", issue: "س" },
    ],
  }) as ContractReview;
  assert.deepEqual(reviewRiskMatrix(mixed).map((r) => r.category), ["payment", "other"]);
  assert.equal(reviewRiskMatrix(mixed)[1].low, 2, "an unknown category counts under other");
  assert.ok(REVIEW_CATEGORIES.includes("other"));
});

test("contractReviewText: a manual edit replaces the suggestions of that clause only; a blank one replaces nothing", () => {
  const t = contractReviewText(review, { 0: "نصي" });
  assert.ok(t.includes("نصي"));
  assert.ok(!t.includes("دفاعي أول"));
  assert.ok(!t.includes("تفاوضي أول"));
  assert.ok(t.includes("دفاعي ثان"));
  assert.ok(t.includes("القوة القاهرة"));
  assert.ok(t.includes("المادة ٥"), "the citations and their verdict go with the copy");
  assert.ok(contractReviewText(review, { 0: "   " }).includes("دفاعي أول"));
  assert.doesNotMatch(t, /[%٪]/);
});

// ── l28 item D (owner ٩): the negotiation stances beside «تعديل تفاوضي» ────────

const WITH_STANCES: Record<string, unknown> = {
  ...FIXTURE,
  clauses: [
    {
      ...(FIXTURE.clauses as Array<Record<string, unknown>>)[0],
      stances: { firm: "موقف حازم أول", balanced: "موقف متوازن أول", flexible: "موقف مرن أول" },
      fallback: "احتياطي أول",
    },
    { ...(FIXTURE.clauses as Array<Record<string, unknown>>)[1], stances: { balanced: "موقف متوازن ثان", firm: 7, extra: "x" } },
  ],
};

test("l28 D: the labels, in the owner's words", () => {
  assert.equal(REVIEW_STANCES_TITLE_AR, "مواقف التفاوض");
  assert.deepEqual(REVIEW_STANCE_AR, { firm: "حازم", balanced: "متوازن", flexible: "مرن" });
  assert.equal(REVIEW_FALLBACK_AR, "الموقف الاحتياطي");
});

test("l28 D: asContractReview reads the stances and the fallback when there are any, and nothing when there are none", () => {
  const r = asContractReview(WITH_STANCES) as ContractReview;
  assert.deepEqual(r.clauses[0].stances, { firm: "موقف حازم أول", balanced: "موقف متوازن أول", flexible: "موقف مرن أول" });
  assert.equal(r.clauses[0].fallback, "احتياطي أول");
  assert.deepEqual(r.clauses[1].stances, { balanced: "موقف متوازن ثان" }, "what is not a string, or not a stance, is left out");
  assert.equal(r.clauses[1].fallback, undefined);
  // An older run (stored before l28) reads exactly as before.
  for (const c of review.clauses) {
    assert.equal(c.stances, undefined);
    assert.equal(c.fallback, undefined);
  }
  const empty = asContractReview({ ...FIXTURE, clauses: [{ ...(FIXTURE.clauses as Array<Record<string, unknown>>)[0], stances: { firm: " " }, fallback: "" }] }) as ContractReview;
  assert.equal(empty.clauses[0].stances, undefined);
  assert.equal(empty.clauses[0].fallback, undefined);
});

test("l28 D: the copied text (and the Word file made from it) carries the stances only when present, after the edits", () => {
  const t = contractReviewText(asContractReview(WITH_STANCES) as ContractReview, {});
  assert.ok(t.includes("مواقف التفاوض: حازم: موقف حازم أول | متوازن: موقف متوازن أول | مرن: موقف مرن أول"));
  assert.ok(t.includes("الموقف الاحتياطي: احتياطي أول"));
  assert.ok(t.includes("مواقف التفاوض: متوازن: موقف متوازن ثان"));
  assert.ok(t.indexOf("تعديل تفاوضي: تفاوضي أول") < t.indexOf("مواقف التفاوض: حازم"));
  // A manual edit replaces the two edits only («تحل محل الاقتراحين»): the stances stay.
  const own = contractReviewText(asContractReview(WITH_STANCES) as ContractReview, { 0: "نصي" });
  assert.ok(!own.includes("تفاوضي أول"));
  assert.ok(own.includes("مواقف التفاوض: حازم: موقف حازم أول"));
  // Without stances the text is what it was.
  assert.doesNotMatch(contractReviewText(review, {}), /مواقف التفاوض|الموقف الاحتياطي/);
});

// ── C1 (owner v10 contracts.html, Q9): the levels, the card and the user's decisions ──────────

const LAW = "نظام المعاملات المدنية";
const V2: Record<string, unknown> = {
  summary: "ملخص العقد",
  overall_risk: "high",
  clauses: [
    { ref: "البند ٤", quote: "لا يتحمل", category: "liability", risk: "high", level: "critical", issue: "إعفاء مطلق", defensive_edit: "دفاعي", negotiating_edit: "تفاوضي", mandatory: { status: "breach", basis: `المادة 173 من ${LAW}`, note: "شرط باطل" }, quote_in_text: false },
    { ref: "البند ٥", quote: "", category: "payment", risk: "medium", level: "medium", issue: "مهلة قصيرة", defensive_edit: "دفاعي ثان", negotiating_edit: "تفاوضي ثان", quote_in_text: true },
    { ref: "البند ٩", quote: "", category: "payment", risk: "low", level: "favourable", issue: "مدة سداد مناسبة", defensive_edit: "", negotiating_edit: "" },
  ],
  missing: [{ title: "حماية البيانات", why: "لا تنظيم", basis: "المادة 5 من نظام حماية البيانات الشخصية", wording: "يلتزم المورد بحماية البيانات" }],
  citation_check: [{ cited: `المادة 173 من ${LAW}`, law: LAW, article: 173, status: "ok", law_title: LAW }],
};
const v2 = asContractReview(V2) as ContractReview;

test("C1: asContractReview reads the level, the flag, the quote's match and the missing clause's wording; an older run has none", () => {
  assert.deepEqual(v2.clauses.map((c) => c.level), ["critical", "medium", "favourable"]);
  assert.deepEqual(v2.clauses[0].mandatory, { status: "breach", basis: `المادة 173 من ${LAW}`, note: "شرط باطل" });
  assert.deepEqual(v2.clauses.map((c) => c.quote_in_text), [false, true, undefined]);
  assert.equal(v2.missing[0].wording, "يلتزم المورد بحماية البيانات");
  for (const c of review.clauses) assert.deepEqual(Object.keys(c).filter((k) => ["level", "mandatory", "quote_in_text"].includes(k)), []);
  assert.deepEqual(Object.keys(review.missing[0]), ["title", "why"]);
});

test("C1: the matrix by level counts every clause once", () => {
  assert.deepEqual(reviewLevelMatrix(v2), [
    { category: "payment", counts: { critical: 0, high: 0, medium: 1, low: 0, neutral: 0, favourable: 1 } },
    { category: "liability", counts: { critical: 1, high: 0, medium: 0, low: 0, neutral: 0, favourable: 0 } },
  ]);
});

test("C1: the copied report opens with the card, the score and the two lists, as they stand after the user's decisions", () => {
  const open = contractReviewText(v2, {});
  assert.ok(open.includes("التوصية: لا توقّع قبل التعديل"));
  assert.ok(open.includes("درجة المخاطر: ١١"));
  assert.ok(open.includes("القرار للمحامي"));
  assert.ok(open.includes("يجب تعديله:\n- البند ٤ — حرج — مخالف"));
  assert.ok(open.includes("يُنصح بتعديله:\n- البند ٥ — متوسط"));
  assert.ok(open.includes("قاعدة آمرة: مخالف — المادة 173 من نظام المعاملات المدنية — شرط باطل"));
  assert.doesNotMatch(open, /الخطورة العامة/, "the model's word on the whole contract gives way to the computed card");
  assert.ok(open.includes("صياغة مقترحة: يلتزم المورد بحماية البيانات"));

  const decided = contractReviewText(v2, { 1: "صياغتي" }, { 0: "defensive", 1: "manual" }, { 0: "approved" });
  assert.ok(decided.includes("التوصية: وقّع\n"));
  assert.ok(decided.includes("- البند ٤ — حرج — مخالف (اعتُمد التعديل)"));
  assert.ok(decided.includes("التعديل المعتمد: دفاعي"));
  assert.ok(!decided.includes("تفاوضي\n"), "the edit not chosen stays out");
  assert.ok(decided.includes("التعديل المعتمد: صياغتي"));
  assert.ok(decided.includes("الصياغة المعتمدة: يلتزم المورد بحماية البيانات"));

  const ignored = contractReviewText(v2, {}, { 0: "ignored" }, { 0: "ignored" });
  assert.ok(ignored.includes("- البند ٤ — حرج — مخالف (تجاهلتَه)"));
  assert.ok(ignored.includes("قرارك: تجاهل هذا البند"));
  assert.ok(!ignored.includes("تعديل دفاعي: دفاعي\n"));
  for (const t of [open, decided, ignored]) assert.doesNotMatch(t, /[%٪]/);
});

test("C1: an approved edit of the user's own that he then erased is no decision", () => {
  assert.ok(contractReviewText(v2, { 0: "  " }, { 0: "manual" }).includes("التوصية: لا توقّع قبل التعديل"));
});

test("C1: a review made before the levels is copied as it was, with no card", () => {
  const t = contractReviewText(review, {});
  assert.ok(t.startsWith("مراجعة العقد — الخطورة العامة: مرتفعة"));
  assert.doesNotMatch(t, /التوصية|درجة المخاطر|يجب تعديله/);
});

// ── what a run sends ─────────────────────────────────────────────────────────

const file = (documentId: string, name: string) => ({ documentId, name, size: 1 });
const LONG_ENOUGH = "نص".repeat(CONTRACT_REVIEW_PASTE_MIN);

test("contractReviewSource: the first readable file; the rest are named as left out", () => {
  const s = contractReviewSource([file("1", "عقد.pdf"), file("2", "ملحق.pdf"), file("3", "قديم.docx")], "", false);
  assert.equal(s.kind, "file");
  assert.deepEqual(s.kind === "file" && s.fileIds, ["1"]);
  assert.deepEqual(s.kind === "file" && s.left, ["ملحق.pdf", "قديم.docx"]);
});

test("contractReviewSource: with the flag off a Word file says PDF or an image, before any charge", () => {
  const s = contractReviewSource([file("1", "عقد.docx")], "", false);
  assert.equal(s.kind, "none");
  assert.match(s.kind === "none" ? s.reason : "", /PDF أو صورة/);
  const on = contractReviewSource([file("1", "عقد.docx")], "", true);
  assert.equal(on.kind, "file", "with the flag on the server reads it as text");
  const legacy = contractReviewSource([file("1", "عقد.doc")], "", true);
  assert.equal(legacy.kind, "none");
  assert.ok((legacy.kind === "none" ? legacy.reason : "").includes(AI_DOC_FILE_COPY));
});

test("contractReviewSource: a paste goes only with the flag on and within its limits; a file wins over a paste", () => {
  assert.equal(contractReviewSource([], LONG_ENOUGH, false).kind, "none");
  assert.match((contractReviewSource([], LONG_ENOUGH, false) as { reason: string }).reason, /طلب الفريق/);
  const pasted = contractReviewSource([], `  ${LONG_ENOUGH}  `, true);
  assert.equal(pasted.kind, "paste");
  assert.equal(pasted.kind === "paste" && pasted.text, LONG_ENOUGH);
  assert.equal(contractReviewSource([], "قصير", true).kind, "none");
  assert.equal(contractReviewSource([], "x".repeat(CONTRACT_REVIEW_PASTE_MAX + 1), true).kind, "none");
  const both = contractReviewSource([file("1", "عقد.pdf")], LONG_ENOUGH, true);
  assert.equal(both.kind, "file");
  assert.equal(both.kind === "file" && both.pasteIgnored, true);
  assert.equal(contractReviewSource([], "", true).kind, "none");
});

// ── C2: the review in stages ─────────────────────────────────────────────────

const CIVIL_173 = { cited: "المادة ١٧٣", law: "نظام المعاملات المدنية", article: 173, status: "ok" };
const MAP: Record<string, unknown> = {
  stage: "map", mode: "focused", focus: ["liability", "لا يوجد"], contract_type: "عقد خدمات", summary: "عقد بين طرفين",
  map: [
    { ref: "البند ٤", title: "المسؤولية", category: "liability", mandatory: { status: "breach", basis: "المادة ١٧٣ من نظام المعاملات المدنية" } },
    { ref: "البند ٩", title: "الإنهاء", category: "مجال مجهول" },
  ],
  citation_check: [CIVIL_173],
};
const STAGED: Record<string, unknown> = {
  ...FIXTURE, stage: "clauses", skipped: ["البند ١٢ — الإشعارات"], unmentioned: ["البند ١ — التعريفات"], citation_check: [CIVIL_173],
  clauses: [
    { ref: "البند ٤", category: "liability", risk: "high", level: "high", issue: "أ", basis: "المادة ١٧٣ من نظام المعاملات المدنية" },
    { ref: "البند ٥", category: "payment", risk: "low", level: "low", issue: "ب", basis: "المادة ٩٩ من نظام العمل" },
    { ref: "البند ٦", category: "payment", risk: "low", level: "low", issue: "ج" },
    { ref: "البند ٧", category: "payment", risk: "high", level: "high", issue: "د", mandatory: { status: "breach", basis: "المادة ١٧٣ من نظام المعاملات المدنية" } },
  ],
};

test("C2: the first run is started for the map, with the axes only in «الفحص البؤري»", () => {
  assert.deepEqual(reviewScopeInput({ mode: "full", focus: ["ip"] }), { stage: "map", mode: "full" });
  assert.deepEqual(reviewScopeInput({ mode: "focused", focus: ["ip"] }), { stage: "map", mode: "focused", focus: ["ip"] });
  assert.deepEqual(REVIEW_MODE_AR, { quick: "التصفية السريعة", focused: "الفحص البؤري", full: "التدقيق الشامل" }, "his words");
});

test("C2: asContractMap reads a stored map, and nothing else; a map is not a report and a report is not a map", () => {
  const m = asContractMap(MAP)!;
  assert.equal(m.contractType, "عقد خدمات");
  assert.deepEqual([m.mode, m.focus], ["focused", ["liability"]], "an unknown axis is dropped");
  assert.deepEqual(m.clauses.map((c) => [c.ref, c.title, c.category, c.mandatory?.status]), [["البند ٤", "المسؤولية", "liability", "breach"], ["البند ٩", "الإنهاء", "other", undefined]]);
  assert.equal(m.citation_check.length, 1);
  assert.equal(asContractReview(MAP), null);
  for (const other of [null, {}, FIXTURE, STAGED, { ...MAP, map: [] }, { ...MAP, summary: 1 }]) assert.equal(asContractMap(other), null);
  assert.equal(asContractMap({ ...MAP, mode: "x", focus: "x" })!.mode, "full");
});

test("C2: a clause left out by the reader keeps the others' numbers — the second run is told clauses by number", () => {
  const m = asContractMap({ ...MAP, map: [null, ...(MAP.map as unknown[])] })!;
  assert.equal(m.clauses.length, 3);
  assert.equal(m.clauses[1].ref, "البند ٤");
});

test("C2: the report of two stages says what was left out and what each remark rests on; an older one is unchanged", () => {
  const r = asContractReview(STAGED)!;
  assert.deepEqual([r.staged, r.skipped, r.unmentioned], [true, ["البند ١٢ — الإشعارات"], ["البند ١ — التعريفات"]]);
  assert.equal(basisLine(r, r.clauses[0]), "المادة ١٧٣ من نظام المعاملات المدنية — سارية في مكتبة نظامي");
  assert.equal(basisLine(r, r.clauses[1]), "المادة ٩٩ من نظام العمل — غير متحقق منه");
  assert.equal(basisLine(r, r.clauses[2]), "غير متحقق منه — لم تُربط هذه الملاحظة بمادة من مكتبة نظامي");
  assert.equal(basisLine(r, r.clauses[3]), null, "its mandatory rule is its basis, on its own line");
  assert.equal(review.staged, undefined);
  assert.equal(basisLine(review, review.clauses[0]), null);
  const t = contractReviewText(r, {});
  assert.ok(t.includes("السند: المادة ٩٩ من نظام العمل — غير متحقق منه"));
  assert.ok(t.includes("بنود استبعدتَها من المراجعة:\n- البند ١٢ — الإشعارات"));
  assert.ok(t.includes("بنود لم يذكر التقرير عنها شيئاً، ولا يعني ذلك خلوها من الخطر:\n- البند ١ — التعريفات"));
  assert.doesNotMatch(contractReviewText(review, {}), /السند:|استبعدتَها|لم يذكر التقرير/);
});

test("C2: an amended article is not called simply confirmed", () => {
  const r = asContractReview({ ...STAGED, citation_check: [{ ...CIVIL_173, status: "amended" }] })!;
  assert.equal(basisLine(r, r.clauses[0]), "المادة ١٧٣ من نظام المعاملات المدنية — معدّلة، راجع نصها الحالي في المكتبة");
  const repealed = asContractReview({ ...STAGED, citation_check: [{ ...CIVIL_173, status: "repealed" }] })!;
  assert.equal(basisLine(repealed, repealed.clauses[0]), "المادة ١٧٣ من نظام المعاملات المدنية — غير متحقق منه");
});

// ── the screens ──────────────────────────────────────────────────────────────

const STEP = "components/contracts/steps/review/StepRAiReview.tsx";
const REPORT = "components/contracts/ContractReviewReport.tsx";

test("the page renders the AI review in the review submit step, from one tool-status read", () => {
  const page = code("app/ai/contracts/page.tsx");
  assert.match(page, /s\.step === "submit" && s\.contractMode === "review" && \(\s*<StepRAiReview/);
  assert.equal((page.match(/useToolUsable\("contract-review"\)/g) ?? []).length, 1);
  assert.match(page, /<StepRAiReview[\s\S]{0,300}usable=\{reviewUsable\}/);
  assert.match(page, /const reviewRun = useAiRun\(\)/, "the run lives in the page: leaving the step must not lose a charged run");
  assert.match(page, /disabled=\{s\.currentStepIndex === 0 \|\| run\.busy \|\| reviewBusy\}/);
  assert.match(page, /reviewRun\.start\("contract-review"/);
});

test("the page's copy says «not available» only when tool-status said so", () => {
  const page = code("app/ai/contracts/page.tsx");
  const notYet = /reviewUsable === false\s*\?\s*"ارفع عقدك الحالي — يراجعه فريق نظامي ويرسل لك تقرير المخاطر والملاحظات \(المراجعة الآلية بالذكاء الاصطناعي لم تُتح بعد\)"/;
  assert.match(page, notYet);
  assert.equal((page.match(/لم تُتح بعد/g) ?? []).length, 1, "the step's own copy moved to StepRAiReview");
});

test("not usable: exactly today's human-order step, and no price anywhere before the usable branch", () => {
  const step = code(STEP);
  const notUsable = step.slice(step.indexOf("export function StepRAiReview"), step.indexOf("function UsableReview"));
  assert.ok(notUsable.length > 100, "the two branches were not found");
  assert.ok(notUsable.includes("usable === null"));
  assert.ok(notUsable.includes("<StepSubmit"));
  assert.ok(step.includes("مراجعة العقد بالذكاء الاصطناعي (تقسيم البنود وتقدير مخاطر كل بند) لم تُتح بعد؛ هذا طلب بشري يراجع فيه فريق نظامي العقد المرفوع ويرسل لك تقرير المراجعة، وسيصلك إشعار عند جهوزيته."));
  assert.ok(step.includes("أقر بأن البيانات المدخلة صحيحة، وأوافق على إرسال العقد المرفوع لفريق نظامي لمراجعته."));
  assert.doesNotMatch(notUsable, /CONTRACT_REVIEW_PRICE|نقطة|points/);
  const usable = step.slice(step.indexOf("function UsableReview"));
  assert.ok(usable.includes('CONTRACT_REVIEW_PRICE.toLocaleString("ar-SA")'));
  assert.ok(usable.includes("مراجعة العقد بالذكاء الاصطناعي — "));
});

test("no screen of this tool reads points-standing or a paywall (their replies carry the price)", () => {
  for (const f of [STEP, REPORT, "app/ai/contracts/page.tsx"]) assert.doesNotMatch(code(f), /usePointsShortfall|PaywallGate|points-standing/, f);
});

test("the report: real results, words not numbers about the outcome, no percent sign anywhere in the file", () => {
  const raw = readFileSync(join(SRC, REPORT), "utf8");
  assert.doesNotMatch(raw, /[%٪]/);
  assert.doesNotMatch(raw, /MOCK|setTimeout|Math\.random/);
  for (const needle of ["تعديل دفاعي", "تعديل تفاوضي", "تعديلي اليدوي", "<CitationCheckList", "<AiResultActions", "contractReviewText("]) {
    assert.ok(raw.includes(needle), needle);
  }
  assert.ok(!/text-gray-(100|200)/.test(raw));
});

test("l28 D: the report draws the stances beside the two edits, only for a clause that has them", () => {
  const raw = code(REPORT);
  assert.ok(raw.includes("<NegotiationStances clause={clause} isDark={isDark} />"));
  assert.ok(raw.includes("if (!clause.stances && !clause.fallback) return null;"));
  assert.ok(raw.includes("{REVIEW_STANCES_TITLE_AR}"));
  assert.ok(raw.includes("REVIEW_STANCE_AR[stance]"));
  assert.ok(raw.includes("{REVIEW_FALLBACK_AR}"));
  assert.ok(raw.indexOf('title="تعديل تفاوضي"') < raw.indexOf("<NegotiationStances "), "after «تعديل تفاوضي»");
});

test("C1: the report shows the computed card first, for a review with levels only, and every decision goes to the copy", () => {
  const raw = code(REPORT);
  assert.match(raw, /const levels = hasLevels\(review\.clauses\);/);
  assert.match(raw, /\{levels \? \(\s*<ContractReviewVerdict[\s\S]{0,400}\) : \(\s*<p[^>]*>\{NO_VERDICT_AR\}<\/p>/);
  assert.ok(raw.includes("contractReviewText(review, manual, decisions, gaps)"));
  assert.match(raw, /const decisions = standingDecisions\(review, chosen, manual\);/, "an own edit he erased is not an approval");
  const verdict = code("components/contracts/ContractReviewVerdict.tsx");
  for (const needle of ["RECOMMENDATION_AR[", "riskScore(", "SCORE_LEGEND_AR", "VERDICT_NOTE_AR", "worstOpenClause(", "changeLists(", "MANDATORY_AR["]) assert.ok(verdict.includes(needle), needle);
  assert.doesNotMatch(verdict, /review\.overall_risk/, "the model's word never sits beside the computed card");
  assert.doesNotMatch(readFileSync(join(SRC, "components/contracts/ContractReviewVerdict.tsx"), "utf8"), /[%٪]/);
});

test("C1: the wording is ours until the owner's arrives, and only the super admin is told", () => {
  const raw = code(REPORT);
  assert.match(raw, /user\.userType === "admin" && user\.staffRole === "super_admin"/);
});

test("C1: a stored review reopens in its own report on /ai/runs/<id>, not as raw words like «critical»", () => {
  const page = code("app/ai/runs/[id]/page.tsx");
  assert.match(page, /const contractReview = view\.kind === "output" && run\.tool === "contract-review" && !isPracticalOutput\(run\.output\) \? asContractReview\(outObj\) : null;/);
  assert.match(page, /const ownView = [^;]*contractReview !== null/);
  assert.match(page, /<ContractReviewReport review=\{contractReview\} isDark=\{isDark\} chargedPoints=\{charged\} runId=\{run\.id\} onRestart=/);
});

const STAGES = "components/contracts/ContractReviewStages.tsx";

test("C2: the page keeps a second run for the clauses, holds its buttons for both, and resets both", () => {
  const page = code("app/ai/contracts/page.tsx");
  assert.match(page, /const clausesRun = useAiRun\(\)/);
  assert.match(page, /\.\.\.contractReviewInput\([\s\S]{0,200}\.\.\.reviewScopeInput\(reviewScope\)/);
  assert.match(page, /const reviewBusy = reviewRun\.busy \|\| clausesRun\.busy;/);
  assert.equal((page.match(/reviewRun\.reset\(\)/g) ?? []).length, 1, "one reset, for the two runs");
  assert.match(page, /reviewRun\.reset\(\);\s*clausesRun\.reset\(\);/);
  assert.match(page, /const contractMap = reviewRun\.phase === "done" \? asContractMap\(reviewRun\.output\) : null;/);
});

test("C2: the clauses start from the map's conversation with the user's decisions alone, at no points", () => {
  const raw = code(STAGES);
  assert.match(raw, /run\.start\("contract-review", \{ stage: "clauses", skip: \[\.\.\.skip\], note: note\.trim\(\) \|\| null \}, \{ conversationId, expectedPrice: 0 \}\)/);
  assert.ok(raw.includes("disabled={!!c.mandatory}"), "a flagged clause cannot be taken out");
  assert.ok(raw.includes("بلا نقاط إضافية"));
  assert.ok(raw.includes("startingSkip("));
  assert.ok(raw.includes("أعد المحاولة من الزر أدناه بلا نقاط إضافية."), "a failed second stage took nothing, and its retry is free");
  assert.match(raw, /if \(run\.busy \|\| stillRunning\)/, "a run that may still be going offers its page, not a second start");
  assert.doesNotMatch(readFileSync(join(SRC, STAGES), "utf8"), /[%٪]|MOCK|setTimeout/);
});

test("C2: his five steps, in his words", () => {
  assert.ok(code("components/contracts/ContractStageBar.tsx").includes('["بيانات العقد", "خريطة المراجع", "القواعد الآمرة", "البنود", "التقرير"]'));
});

test("C2: a map paid for and left is found in the record and goes on from there", () => {
  const page = code("app/ai/runs/[id]/page.tsx");
  assert.match(page, /const contractMap = view\.kind === "output" && run\.tool === "contract-review" \? asContractMap\(outObj\) : null;/);
  assert.match(page, /const ownView = [^;]*contractMap !== null;/);
  assert.match(page, /<ContractReviewStages[\s\S]{0,200}conversationId=\{run\.conversation_id\}/);
});

test("the old mock page is gone and nothing leaves a dead file behind", () => {
  assert.equal(existsSync(join(SRC, "app/ai/contract-reviewer/page.tsx")), false);
  // Owner decision ٤: the old review steps stay on disk, unreferenced.
  for (const f of ["StepRAnalysis", "StepRDecisions", "StepRReport"]) {
    assert.ok(existsSync(join(SRC, `components/contracts/steps/review/${f}.tsx`)), f);
    assert.doesNotMatch(code("app/ai/contracts/page.tsx"), new RegExp(`<${f}\\b`), f);
    assert.doesNotMatch(code(STEP), new RegExp(`<${f}\\b`), f);
  }
});
