/**
 * SIM-3 / OP-5: the review a finished AI result goes through — «اعتمد وتابع»
 * on each part, the verify step, and the readiness the export carries.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/reviewStages.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  currentReviewStep,
  readinessLine,
  readinessOf,
  REVIEW_HONESTY_AR,
  unverifiedCount,
  withReadinessBlocks,
  withReadinessText,
} from "./reviewStages.ts";
import { consultSectionsWithoutSource } from "../../app/ai/legal-opinion/_components/aiOpinion.ts";

const s = (parts: number, approved: number, unverified = 0, verified = false) => ({ parts, approved, unverified, verified });

test("the steps: review until every part is approved, then verify, then deliver", () => {
  assert.equal(currentReviewStep(s(3, 0)), "review");
  assert.equal(currentReviewStep(s(3, 2)), "review");
  assert.equal(currentReviewStep(s(3, 3)), "verify");
  assert.equal(currentReviewStep(s(3, 3, 0, true)), "deliver");
  assert.equal(currentReviewStep(s(0, 0)), "verify", "a result with no parts goes straight to the verify step");
});

test("readiness: unreviewed until approved and verified; then it says whether the library confirmed everything", () => {
  assert.equal(readinessOf(s(3, 2, 0, true)), "unreviewed");
  assert.equal(readinessOf(s(3, 3, 0, false)), "unreviewed");
  assert.equal(readinessOf(s(3, 3, 1, true)), "needs_check");
  assert.equal(readinessOf(s(3, 3, 0, true)), "ready");
  assert.equal(readinessLine("needs_check"), "حالة الجاهزية: مسودة تحتاج استيفاء", "the owner's preview wording");
  assert.equal(readinessLine("unreviewed"), "حالة الجاهزية: مسودة لم تكتمل مراجعتها");
});

test("unconfirmed articles: not found, repealed or not checked; an amended or confirmed one is not", () => {
  assert.equal(unverifiedCount([{ status: "ok" }, { status: "amended" }, { status: "not_found" }, { status: "repealed" }, { status: "unchecked" }, null, "x"]), 3);
  assert.equal(unverifiedCount([]), 0);
});

test("the export carries the readiness last; an empty text stays empty", () => {
  assert.deepEqual(withReadinessBlocks([{ kind: "title", text: "ع" }], "ready").at(-1), { kind: "para", text: readinessLine("ready") });
  assert.equal(withReadinessText("نص", "needs_check"), `نص\n\n${readinessLine("needs_check")}`);
  assert.equal(withReadinessText("", "ready"), "");
});

test("honest about what the review is: the user's own, no server pause, no Nezamy lawyer", () => {
  assert.match(REVIEW_HONESTY_AR, /مراجعتك أنت/);
  assert.match(REVIEW_HONESTY_AR, /لا يتوقف الخادم/);
  assert.match(REVIEW_HONESTY_AR, /لا يراجعها محامٍ من فريق نظامي/);
});

test("a consultation section with no library marker is unconfirmed", () => {
  assert.deepEqual(consultSectionsWithoutSource({ summary: "خ [S1]", sections: [{ heading: "أ", body: "نص [S2]" }, { heading: "ب", body: "بلا مصدر" }] }), [1]);
});

test("the practical sections of a consultation need no library source; its legal ones do (owner's preview)", () => {
  const body = "بلا مصدر";
  const sections = ["التكييف النظامي للمسألة", "ما تقوله النصوص فيها", "التوصية العملية", "ما يحتاج إلى تحقق أو مستند"].map((heading) => ({ heading, body }));
  assert.deepEqual(consultSectionsWithoutSource({ summary: "خ", sections }), [0, 1]);
});

// ── The screens (source-read: .tsx cannot load under node --test; comments stripped) ──
const strip = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
const read = (rel: string) => strip(readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));

test("the simulator: the stage bar, «اعتمد وتابع» on each axis and on the plea script, the verify step, and the readiness in the export", () => {
  const v = read("app/ai/wargaming/_SimResultView.tsx");
  assert.match(v, /<ReviewStagesBar done=\{SIM_DONE_STEPS\} state=\{review\} isDark=\{isDark\} \/>/);
  assert.equal((v.match(/<ApprovePartButton /g) ?? []).length, 2, "one per axis (in the map) and one for the plea script");
  assert.match(v, /<VerifyStepButton state=\{review\}/);
  assert.match(v, /text=\{withReadinessText\(simResultText\(result\), readiness\)\}/);
  assert.match(v, /blocks: withReadinessBlocks\(simResultBlocks\(result\), readiness\)/);
});

test("the consultation and the letter: the same shell inside the AI panel", () => {
  const p = read("app/ai/legal-opinion/_components/AiOpinionPanel.tsx");
  assert.match(p, /<ReviewStagesBar done=\{OPINION_DONE_STEPS\[answer \? "consult" : "letter"\]\} state=\{review\} isDark=\{isDark\} \/>/);
  assert.match(p, /<ApprovePartButton /);
  assert.match(p, /<VerifyStepButton state=\{review\}/);
  assert.match(p, /غير متحقق منه — لا سند مقروء في المكتبة لهذه الفقرة\./, "the owner's per-paragraph line");
  assert.match(p, /withReadinessBlocks\(/);
  assert.match(p, /withReadinessText\(/);
});
