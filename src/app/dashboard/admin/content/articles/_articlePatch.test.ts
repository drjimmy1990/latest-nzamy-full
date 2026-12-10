/**
 * _articlePatch.test.ts — what the admin article editor may send on save.
 * Run with:
 *   node --test src/app/dashboard/admin/content/articles/_articlePatch.test.ts
 *
 * Audit 2026-12-10 F-01: the editor opened with EMPTY content, fetched the full
 * row, and on a failed fetch (or a save before it returned) PATCHed
 * `body/cover/excerpt/category: null` — erasing the stored article. Now an
 * existing article is saved only once its content loaded, and only the
 * content fields the admin changed are sent.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canSaveArticle, changedContentPatch, EMPTY_ARTICLE_CONTENT } from "./_articlePatch.ts";

const stored = {
  slug: "labor-law-guide",
  cover: "/blog/images/labor.webp",
  excerpt: "مقتطف",
  category: "قانون العمل",
  body: "# نص المقال",
};

test("nothing changed → no content field is sent", () => {
  assert.deepEqual(changedContentPatch(stored, { ...stored }), {});
});

test("only the changed field is sent", () => {
  assert.deepEqual(changedContentPatch(stored, { ...stored, excerpt: "مقتطف جديد" }), { excerpt: "مقتطف جديد" });
});

test("a field the admin deliberately cleared is sent as null", () => {
  assert.deepEqual(changedContentPatch(stored, { ...stored, cover: "" }), { cover: null });
  assert.deepEqual(changedContentPatch(stored, { ...stored, body: "   " }), { body: null });
});

test("the slug is never sent on an edit (it is the article's published address)", () => {
  assert.deepEqual(changedContentPatch(stored, { ...stored, slug: "" }), {});
  assert.deepEqual(changedContentPatch(stored, { ...stored, slug: " new-slug " }), {});
});

test("the old data-loss path: an empty form against a stored article sends no body", () => {
  // Even if a caller got here with EMPTY content, the diff is against the
  // loaded baseline — and canSaveArticle refuses before that anyway.
  assert.equal(canSaveArticle({ isNew: false, load: "loading" }), false);
  assert.equal(canSaveArticle({ isNew: false, load: "failed" }), false);
  assert.equal(canSaveArticle({ isNew: false, load: "ready" }), true);
  assert.equal(canSaveArticle({ isNew: true, load: "ready" }), true);
});

test("the empty content constant is empty", () => {
  assert.deepEqual(EMPTY_ARTICLE_CONTENT, { slug: "", cover: "", excerpt: "", category: "", body: "" });
});

// ── the page ─────────────────────────────────────────────────────────────────
const pageSrc = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");

test("the PATCH body is built from changedContentPatch, not the whole form", () => {
  const patchCall = pageSrc.slice(pageSrc.indexOf('method: "PATCH"'));
  const body = patchCall.slice(0, patchCall.indexOf("});"));
  assert.match(body, /changedContentPatch\(/);
  assert.doesNotMatch(body, /body: currentContent\.body \|\| null/);
});

test("Save is disabled until the article's content has loaded", () => {
  assert.match(pageSrc, /disabled=\{!canSaveArticle\(/);
  assert.match(pageSrc, /if \(!canSaveArticle\(/);
});

test("an existing article's slug field is read-only", () => {
  assert.ok(pageSrc.includes("readOnly={!isNewDraft(draft.id)}"), "the slug input must be read-only for an existing article");
});

test("a failed content load is said on screen, with a retry", () => {
  assert.match(pageSrc, /تعذّر تحميل نص المقال/);
});
