/**
 * runOutputBlocks.test.ts — a stored run's output as headed blocks, whatever
 * the tool's shape: nothing the tool produced is dropped for an unknown key.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/runOutputBlocks.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { runOutputBlocks } from "./runOutputBlocks.ts";

test("runOutputBlocks: summary, findings and an unknown key", () => {
  assert.deepEqual(
    runOutputBlocks({ summary: "س", findings: [{ severity: "high", issue: "ع", fix: "ح" }], zzz: "ب" }),
    [
      { heading: "الخلاصة", paragraphs: ["س"], items: [] },
      { heading: "الملاحظات", paragraphs: [], items: ["عالية — ع — ح"] }, // l21: the severity in Arabic
      { heading: null, paragraphs: ["ب"], items: [] },
    ],
  );
});

test("runOutputBlocks: non-object → []", () => {
  for (const bad of [null, undefined, "نص", 3, true, [], ["أ"]]) assert.deepEqual(runOutputBlocks(bad), []);
});

test("runOutputBlocks: an array of strings becomes items; blanks are left out", () => {
  assert.deepEqual(runOutputBlocks({ questions: ["أ", "  ", "ب"], empty: [], blank: "  ", nothing: null }), [
    { heading: "أسئلة", paragraphs: [], items: ["أ", "ب"] },
  ]);
});

test("runOutputBlocks: a number inside an item is kept (a cited article's number)", () => {
  assert.deepEqual(runOutputBlocks({ cited: [{ law: "نظام العمل", article: 77 }] }), [
    { heading: null, paragraphs: [], items: ["نظام العمل — 77"] },
  ]);
});

test("runOutputBlocks: a nested object's keys become blocks of their own, labelled the same way", () => {
  assert.deepEqual(runOutputBlocks({ wrap: { conclusion: "خ", other: "ز" } }), [
    { heading: "الخلاصة", paragraphs: ["خ"], items: [] },
    { heading: null, paragraphs: ["ز"], items: [] },
  ]);
});

test("runOutputBlocks: three levels are shown, a fourth is ignored", () => {
  assert.deepEqual(runOutputBlocks({ a: { b: { c: { text: "ن" } } } }), [{ heading: "النص", paragraphs: ["ن"], items: [] }]);
  assert.deepEqual(runOutputBlocks({ a: { b: { c: { d: { text: "ن" } } } } }), []);
  assert.deepEqual(runOutputBlocks({ sections: [{ heading: "ف", points: ["أ", "ب"] }] }), [
    { heading: "الأقسام", paragraphs: [], items: ["ف — أ — ب"] },
  ]);
});

test("runOutputBlocks: at most 200 blocks", () => {
  const big: Record<string, string> = {};
  for (let i = 0; i < 500; i++) big[`k${i}`] = "س";
  assert.equal(runOutputBlocks(big).length, 200);
});

test("runOutputBlocks: an inherited key is not taken for a heading", () => {
  assert.deepEqual(runOutputBlocks({ constructor: "س" }), [{ heading: null, paragraphs: ["س"], items: [] }]);
});

test("l21 TC-29: a Sayegh v2 output on /ai/runs/<id> shows no internal word (v2, stage ids, blank markers, English severity)", async () => {
  const { AI_TOOLS } = await import("./tools.ts");
  const stored = AI_TOOLS["sayegh-v2"].validateOutput!({
    title: "لائحة اعتراض",
    sections: [{ heading: "الوقائع", body: "في [....]" }, { heading: "الأسانيد", body: "نص [S1]" }],
    requests: ["إلغاء الحكم"],
    cited: [],
    lawyer_notes: {
      extraction: { items: [{ sid: "S1", law: "نظام المرافعات", article: 1, verbatim: "نص", supports: "الوقائع", verified: true }], gaps: [], conflicts: [], dropped: 0 },
      adversary: { verdict: "متوسط", findings: [{ severity: "high", where: "الأسانيد", issue: "ثغرة", suggestion: "عالجها" }] },
      skipped: [{ stage: "refine", reason: "deadline" }],
      engine: { models: ["models/gemini-3.5-flash-lite"] },
    },
    najiz: { text: "نسخة ناجز", chars: 9, over_limit: false, markers_kept: true },
  }, {})!;
  assert.equal(stored.court_ready, false, "the stored data keeps the flag");
  const shown = JSON.stringify(runOutputBlocks({ ...stored, citation_check: [] }));
  for (const word of ["v2", "pipeline", "court_ready", "request:", "\"blank\"", "needs_check", "refine", "deadline", "high", "gemini", "draft", "S1 —"]) {
    assert.ok(!shown.includes(word), `«${word}» shown`);
  }
  assert.ok(shown.includes("لائحة اعتراض") && shown.includes("نسخة ناجز") && shown.includes("متوسط"), "the content is still there");
  // NEGATIVE CONTROL: with INTERNAL_KEYS empty, «v2», «draft» and «request:» are shown.
});
