/** The shared long result (OP-3, OP-4): one list of sections draws the screen, the copied text and the Word file. */
import test from "node:test";
import assert from "node:assert/strict";
import { blocksText, sectionBlocks, sectionHeading, unverifiedItems, type DocSection } from "./sectionDocument.ts";

const SECTIONS: DocSection[] = [
  { id: "a", title: "الوقائع", removable: true, items: [
    { kind: "text", label: "الجهة", text: "المحكمة التجارية [S1]\nوتختص بالعقود" },
    { kind: "table", head: ["الواقعة", "مصدرها"], rows: [["سُلّمت الكمية [S2]", "محضر"], ["لم يُدفع الثمن", "—"]] },
  ] },
  { id: "b", title: "التحليل", removable: true, items: [
    { kind: "heading", text: "المحور ١" }, { kind: "quote", text: "«نص المادة» [S1]", source: "نظام العمل — المادة 77" }, { kind: "list", label: "المخاطر", items: ["خطر أول [S1]", "خطر ثان"] },
    { kind: "judicial", text: "لا تطبيق قضائي" }, { kind: "unverified", text: "غير متحقق منه — بلا مصدر" },
  ] },
];

test("the sections are numbered by their place, so leaving one out renumbers the rest", () => {
  assert.equal(sectionHeading(0, "الوقائع"), "أولاً: الوقائع");
  assert.equal(sectionHeading(10, "الخاتمة"), "حادي عشر: الخاتمة");
  assert.equal(sectionHeading(30, "ملحق"), "ملحق");
  const text = blocksText(sectionBlocks("دراسة", SECTIONS.slice(1), []));
  assert.match(text, /أولاً: التحليل/);
});

test("the Word file: every item kind is written, no source marker is left, a table keeps its shape", () => {
  const blocks = sectionBlocks("دراسة قانونية", SECTIONS, [{ title: "الخطة العملية", why: "لا حاجة لها" }]);
  assert.deepEqual(blocks[0], { kind: "title", text: "دراسة قانونية" });
  assert.doesNotMatch(JSON.stringify(blocks), /\[S\d/);
  assert.deepEqual(blocks.find((b) => b.kind === "table"), { kind: "table", header: ["الواقعة", "مصدرها"], rows: [["سُلّمت الكمية", "محضر"], ["لم يُدفع الثمن", "—"]] });
  const text = JSON.stringify(blocks);
  for (const said of ["الجهة: المحكمة التجارية", "وتختص بالعقود", "«نص المادة» — نظام العمل — المادة 77", "خطر ثان", "لا تطبيق قضائي", "غير متحقق منه — بلا مصدر", "أقسام لم تُدرج", "الخطة العملية: لا حاجة لها"]) assert.ok(text.includes(said), said);
  assert.doesNotMatch(JSON.stringify(sectionBlocks("د", SECTIONS, [])), /أقسام لم تُدرج/);
});

test("the copied text is the same blocks; a table row is one line that names its columns", () => {
  const text = blocksText(sectionBlocks("دراسة", SECTIONS, []));
  assert.match(text, /^- سُلّمت الكمية · مصدرها: محضر$/m);
  assert.match(text, /^- خطر أول$/m);
});

test("what still needs a check is counted over the sections shown", () => {
  assert.equal(unverifiedItems(SECTIONS), 1);
  assert.equal(unverifiedItems(SECTIONS.slice(0, 1)), 0);
});
