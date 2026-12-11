/**
 * L-11 (owner package 12-10): /journal in sitemap.xml.
 *
 * Listed only while the switch legislative_journal_enabled is on — read by
 * journalEnabled(), the same gate the /journal page uses: off, the page is
 * the «قيد التفعيل» notice, and a placeholder stays out of the sitemap like
 * /academy and /media (the file's own rule, GSC-01). The issue pages are NOT
 * listed: /journal/issues/[id] answers `X-Robots-Tag: noindex` and a robots
 * meta on purpose (per-viewer, never cached; ec28cca7), and a sitemap that
 * names a noindex address is a Search Console error.
 *
 * Source-read for sitemap.ts (it imports Next and the Supabase server
 * client); journalSitemapEntries is run for real.
 *
 * Negative control (ac25579a): journalSitemap.ts did not exist (the file does
 * not load) and sitemap.ts named no journal address.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/sitemap-journal.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { journalSitemapEntries } from "../lib/journal/journalSitemap.ts";
import { renderIssueHtml } from "../lib/journal/journalRender.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

test("L-11: /journal while the switch is on; nothing while it is off", () => {
  assert.deepEqual(journalSitemapEntries(true, "https://nezamy.sa"), [{ url: "https://nezamy.sa/journal" }]);
  assert.deepEqual(journalSitemapEntries(false, "https://nezamy.sa"), []);
});

test("L-11: sitemap.ts reads the page's own gate and lists the journal entries", () => {
  const src = strip(read("./sitemap.ts"));
  assert.match(src, /import \{ journalEnabled \} from "@\/lib\/journal\/journalServer";/);
  assert.match(src, /import \{ journalSitemapEntries \} from "\.\.\/lib\/journal\/journalSitemap\.ts";/);
  assert.match(src, /journalSitemapEntries\(await journalEnabled\(\), BASE_URL\)/);
  const ret = src.slice(src.lastIndexOf("return [...staticEntries"));
  assert.match(ret, /\.\.\.journalEntries/);
  // not a fixed entry: it follows the switch
  assert.doesNotMatch(src, /\{ url: "\/journal" \}/);
  // the /journal page reads the same gate
  assert.match(read("./journal/page.tsx"), /journalPageAccess\(userId\)/);
  assert.match(read("../lib/journal/journalServer.ts"), /export async function journalPageAccess[\s\S]*?journalEnabled\(\)/);
});

test("L-11: no issue page in the sitemap while the issue page is noindex", () => {
  const src = strip(read("./sitemap.ts"));
  assert.doesNotMatch(src, /journal\/issues|journal_issues/);
  // Why: the issue page sends noindex in its header and its HTML. Drop both
  // (and this test) before listing the issues.
  assert.match(read("./journal/issues/[id]/route.ts"), /"X-Robots-Tag": "noindex"/);
  const html = renderIssueHtml({ title: "عدد", periodMonth: "2026-11-01", entries: [], viewer: "visitor" });
  assert.match(html, /<meta name="robots" content="noindex">/);
});
