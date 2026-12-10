/**
 * _articleEditor.w3.test.ts — the articles admin after Wave 3 (profile audit
 * 2026-12-10, Wave 2 leftovers on content/articles).
 * Run with:
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/content/articles/_articleEditor.w3.test.ts
 *
 *   1. Save closes the editor only when the server accepted the article; a
 *      refused save keeps the editor open with the reason, and nothing is
 *      added to the list before the server answers.
 *   2. The byline is not sent: neither admin article route writes
 *      author_name, so the field is shown read-only instead of being typed
 *      into and silently dropped.
 *   3. No «قريباً» badge on an editor that works.
 *   4. No AI-generate button that only showed a notice.
 *   5. No «قيد المراجعة» counter, filter or status choice: the articles table
 *      has no review status (a «review» choice was saved as a draft).
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const page = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");
const saveFn = page.slice(page.indexOf("async function saveDraft"), page.indexOf("async function setArticleStatus"));

test("1. the editor closes only after the server accepted the save", () => {
  assert.ok(saveFn.length > 0, "fixture: saveDraft found");
  const firstFetch = saveFn.indexOf("await fetch(");
  const close = saveFn.indexOf("closeEditor()");
  assert.ok(firstFetch > 0 && close > firstFetch, "closeEditor() runs after the request, never before it");
  assert.match(saveFn, /if \(!res\.ok\)/, "a refused save is detected");
  assert.match(saveFn, /setSaveError\(/, "a refused save is said inside the open editor");
});

test("1. nothing is added to the list before the server answers, and a double click cannot save twice", () => {
  assert.doesNotMatch(saveFn, /Optimistic local update/);
  assert.doesNotMatch(saveFn, /\[normalized, \.\.\.list\]/);
  assert.match(saveFn, /if \(saving\) return;/);
  assert.match(page, /disabled=\{!canSaveArticle\(\{[^}]*\}\) \|\| saving\}/);
});

test("2. the byline is not sent (the routes do not write it) and is shown read-only", () => {
  assert.doesNotMatch(page, /author_name:/);
  const authorField = page.slice(page.indexOf('<Field label="الكاتب">'), page.indexOf('<Field label="الحالة">'));
  assert.match(authorField, /readOnly/);
  assert.doesNotMatch(authorField, /onChange=/);
});

test("2. an article with no byline shows the public blog's fallback name", () => {
  const list = readFileSync(join(import.meta.dirname, "_articleList.ts"), "utf8");
  const pub = readFileSync(join(import.meta.dirname, "../../../../../constants/platformContent.ts"), "utf8");
  const shown = /export const DEFAULT_ARTICLE_AUTHOR = "([^"]+)";/.exec(list)?.[1];
  const blog = /export const BLOG_FALLBACK_AUTHOR = "([^"]+)";/.exec(pub)?.[1];
  assert.ok(shown && blog, "fixture: both constants found");
  assert.equal(shown, blog);
});

test("3. no «قريباً» badge on the working editor", () => {
  assert.doesNotMatch(page, /قريباً/);
});

test("4. no AI-generate button that only showed a notice", () => {
  assert.doesNotMatch(page, /توليد بالذكاء الاصطناعي/);
  assert.doesNotMatch(page, /توليد AI جاهز كمدخل واجهة فقط/);
});

test("5. no review counter, filter or status choice", () => {
  assert.doesNotMatch(page, /قيد المراجعة/);
  assert.doesNotMatch(page, /\["all", "published", "review", "draft", "archived"\]/);
  assert.doesNotMatch(page, /Object\.entries\(STATUS_LABEL\)\.map/);
  assert.doesNotMatch(page, /stats\.review/);
});
