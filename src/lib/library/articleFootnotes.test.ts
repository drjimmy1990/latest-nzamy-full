/**
 * articleFootnotes.test.ts — batch l21 (library delivery 30-Nov §2.2م): the
 * «حواشٍ» section from `unparsed_details`, fail-safe against internal notes.
 *
 * Negative controls (run by hand on 2026-12-01): with INTERNAL_NOTE_RE
 * emptied, «an internal note drops its whole block» failed (the OCR
 * correction note reached the reader); with the route's `!isLocked` guard
 * removed, the route contract test failed.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/library/articleFootnotes.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FOOTNOTES_HEADING, footnotesFromUnparsed, readFootnotes } from "./articleFootnotes.ts";

const DECISION_FOOTNOTE = [
  "<details>",
  "<summary>📎 حاشية: قرار مجلس الوزراء رقم (12)</summary>",
  "",
  "> صدر قرار مجلس الوزراء رقم (12) وتاريخ 1440/01/01هـ بالموافقة على الضوابط المرافقة.",
  "> <!-- PDF_PAGE_BREAK -->",
  "> **أولاً:** تسري الضوابط على جميع الجهات.",
  "</details>",
].join("\n");

// Shaped like the residency law art. 61 block: an editorial correction note.
const INTERNAL_NOTE = [
  "<details>",
  "<summary>📜 ملاحظة</summary>",
  "📝 **تصحيح جوهري (2026-08-28):** كان النص المخزَّن هنا محلياً يحتوي عبارة مبعثرة ناتجة عن تصحيف OCR.",
  "</details>",
].join("\n");

test("an official footnote becomes a «حواشٍ» item: its heading, its text, no HTML / comments / quote marks", () => {
  const items = footnotesFromUnparsed(DECISION_FOOTNOTE);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "حاشية: قرار مجلس الوزراء رقم (12)");
  assert.equal(items[0].text, "صدر قرار مجلس الوزراء رقم (12) وتاريخ 1440/01/01هـ بالموافقة على الضوابط المرافقة.\n\n**أولاً:** تسري الضوابط على جميع الجهات.");
  assert.equal(FOOTNOTES_HEADING, "حواشٍ");
});

test("an internal note drops its whole block — never trimmed, never shown", () => {
  assert.deepEqual(footnotesFromUnparsed(INTERNAL_NOTE), []);
  const both = footnotesFromUnparsed(`${INTERNAL_NOTE}\n\n${DECISION_FOOTNOTE}`);
  assert.equal(both.length, 1);
  assert.match(both[0].title, /قرار مجلس الوزراء/);
  for (const note of [
    "تم التحقق من النص من صورة المرسوم.",
    "انظر الملف `ncar.gov.sa/x.pdf`.",
    "تحقُّق بصري مباشر من الأصل.",
    "مسجّل في السجل المركزي (ب781).",
    "تصحيح 2026-08-14: أُعيدت الفقرة.",
  ]) {
    assert.deepEqual(footnotesFromUnparsed(`<details><summary>حاشية</summary>\n${note}\n</details>`), [], note);
  }
});

test("statutory words that look like note words are kept («تتحقق الدائرة»)", () => {
  const items = footnotesFromUnparsed("<details><summary>حاشية</summary>\nتتحقق الدائرة في الجلسة الأولى من المسائل الأولية.\n</details>");
  assert.equal(items.length, 1);
});

test("nothing stored → nothing; a bare text with no <details> is one «حاشية»; the client reader is defensive", () => {
  assert.deepEqual(footnotesFromUnparsed(null), []);
  assert.deepEqual(footnotesFromUnparsed("   "), []);
  assert.deepEqual(footnotesFromUnparsed("نص حاشية بلا وسم."), [{ title: "حاشية", text: "نص حاشية بلا وسم." }]);
  assert.deepEqual(readFootnotes([{ title: "", text: "نص" }, { text: "" }, null, "x"]), [{ title: "حاشية", text: "نص" }]);
  assert.deepEqual(readFootnotes(undefined), []);
});

test("the law route sends «حواشٍ» for UNLOCKED articles only; the reader shows them under their own heading", () => {
  const route = fs.readFileSync(new URL("../../app/api/library/laws/[slug]/route.ts", import.meta.url), "utf8");
  assert.match(route, /unparsed_details,/, "the column is read");
  assert.match(route, /if \(!isLocked\) \{\s*const footnotes = footnotesFromUnparsed\(article\.unparsed_details\);/);
  const page = fs.readFileSync(new URL("../../app/laws/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /footnotes: readFootnotes\(a\.footnotes\)/);
  const card = fs.readFileSync(new URL("../../app/laws/[slug]/_article-components.tsx", import.meta.url), "utf8");
  assert.match(card, /FOOTNOTES_HEADING/);
  assert.match(card, /!isLocked && \(article\.footnotes\?\.length \?\? 0\) > 0/);
});
