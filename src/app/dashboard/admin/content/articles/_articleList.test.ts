/**
 * _articleList.test.ts — the admin articles list shows only what the database
 * holds (profile audit 2026-12-10, F-05 and F-20).
 *
 *   - F-05: no SEO score or version number the database does not store; a
 *     failed read is said on screen with a retry, an empty table says it is
 *     empty, and the static blog catalogue is never shown in their place.
 *   - F-20: a status change or a delete that the server refuses is undone on
 *     screen, and the success message waits for the server's answer.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/content/articles/_articleList.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  articleListView,
  restoreArticle,
  rowToListItem,
  statusOf,
  withoutArticle,
  withStatus,
  type ArticleListItem,
} from "./_articleList.ts";

const a = (id: string, status: ArticleListItem["status"] = "draft"): ArticleListItem => ({
  id,
  slug: `slug-${id}`,
  title: `t-${id}`,
  status,
  author: "فريق نظامي القانوني",
});

test("a database row maps to a list item with no invented SEO score or version", () => {
  const item = rowToListItem({ id: "u1", slug: "s1", title: "عنوان", status: "published", author_name: null, published_at: "2026-12-01" });
  assert.deepEqual(item, { id: "u1", slug: "s1", title: "عنوان", status: "published", author: "فريق نظامي القانوني", publishedAt: "2026-12-01" });
  assert.equal("seoScore" in item, false);
  assert.equal("revision" in item, false);
  // an unknown status reads as a draft, as before
  assert.equal(rowToListItem({ id: "u2", title: "x", status: "weird" }).status, "draft");
});

test("four distinct list states: loading, could not load, truly empty, no search match", () => {
  assert.equal(articleListView("loading", 0, 0), "loading");
  assert.equal(articleListView("failed", 0, 0), "failed");
  assert.equal(articleListView("failed", 5, 5), "failed", "a failed read never shows rows as if current");
  assert.equal(articleListView("ready", 0, 0), "empty");
  assert.equal(articleListView("ready", 4, 0), "no-match");
  assert.equal(articleListView("ready", 4, 2), "rows");
});

test("a refused status change is undone for that article only", () => {
  const list = [a("1", "published"), a("2", "draft")];
  const previous = statusOf(list, "1");
  assert.equal(previous, "published");
  const optimistic = withStatus(list, "1", "archived");
  assert.equal(statusOf(optimistic, "1"), "archived");
  assert.equal(statusOf(list, "1"), "published", "the input list is not changed");
  const undone = withStatus(optimistic, "1", previous!);
  assert.deepEqual(undone, list);
  assert.equal(statusOf(list, "missing"), undefined);
});

test("a refused delete puts the article back where it was", () => {
  const list = [a("1"), a("2"), a("3")];
  const { list: without, removed } = withoutArticle(list, "2");
  assert.deepEqual(without.map((x) => x.id), ["1", "3"]);
  assert.deepEqual(removed, { item: list[1], index: 1 });
  assert.deepEqual(restoreArticle(without, removed).map((x) => x.id), ["1", "2", "3"]);
  // never twice, and nothing to restore when nothing was removed
  assert.deepEqual(restoreArticle(list, removed).map((x) => x.id), ["1", "2", "3"]);
  assert.deepEqual(withoutArticle(list, "9"), { list, removed: null });
  assert.deepEqual(restoreArticle(list, null), list);
  // an index past the end (the list shrank meanwhile) appends
  assert.deepEqual(restoreArticle([a("1")], { item: a("7"), index: 5 }).map((x) => x.id), ["1", "7"]);
});

// ── the page ─────────────────────────────────────────────────────────────────
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync(join(import.meta.dirname, "page.tsx"), "utf8"));

const fnBody = (name: string) => {
  const start = page.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const next = page.indexOf("\n  async function ", start + 10);
  const end = next > 0 ? next : page.indexOf("\n  return (", start);
  return page.slice(start, end);
};

test("F-05: no SEO score, version number or static catalogue on the page", () => {
  assert.doesNotMatch(page, /seoScore|revision|Revision/);
  assert.doesNotMatch(page, /SEO/);
  assert.doesNotMatch(page, /PLATFORM_BLOG_ARTICLES|INITIAL_ARTICLES/);
  assert.doesNotMatch(page, /CMS API|PlatformContentItem/);
  assert.match(page, /rowToListItem/);
});

test("F-05: a failed read is said with a retry, and an empty table says it is empty", () => {
  assert.match(page, /تعذّر تحميل المقالات/);
  assert.match(page, /onClick=\{retryArticles\}/);
  assert.match(page, /لا توجد مقالات في قاعدة البيانات بعد/);
  assert.match(page, /لا توجد نتائج مطابقة للبحث/);
  assert.match(page, /articleListView\(/);
  const start = page.indexOf("const fetchArticles = useCallback(");
  assert.ok(start >= 0);
  const load = page.slice(start, page.indexOf("}, []);", start));
  assert.match(load, /setListLoad\("failed"\)/);
  assert.match(load, /if \(!res\.ok\) throw/);
  // the KPIs say «—» rather than a number when nothing was read
  assert.match(page, /const statValue = \(n: number\) => \(listLoad === "ready" \? n : "—"\)/);
});

test("F-20: a status change is confirmed only after the server answers, and undone when refused", () => {
  const body = fnBody("setArticleStatus");
  const ok = body.indexOf("if (!res.ok)");
  assert.ok(ok > 0);
  assert.ok(body.indexOf("تم تغيير حالة المقال") > ok, "the success message waits for res.ok");
  assert.match(body, /const previous = statusOf\(articles, id\)/);
  assert.match(body, /withStatus\(list, id, previous\)/);
  assert.doesNotMatch(body, /محلي فقط/);
});

test("F-20: a delete is confirmed only after the server answers, and the article returns when refused", () => {
  const body = fnBody("removeArticle");
  const ok = body.indexOf("if (!res.ok)");
  assert.ok(ok > 0);
  assert.ok(body.indexOf("تم حذف المقال") > ok, "the success message waits for res.ok");
  assert.match(body, /withoutArticle\(articles, id\)/);
  assert.match(body, /restoreArticle\(list, removed\)/);
  assert.doesNotMatch(body, /أُزيل من الواجهة فقط/);
  assert.doesNotMatch(page, /title="حذف محلي"/);
});
