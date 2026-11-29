/**
 * Owner 18 Nov, item 4.5: /llms.txt — plain UTF-8 text, public pages only,
 * and it says plainly what is for subscribers.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/publicSeo/llmsTxt.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLlmsTxt, LLMS_TOP_POSTS } from "./llmsTxt.ts";
import { EMPTY_REGISTRY } from "./platformRegistry.ts";
import { isPrivatePath } from "./privatePages.ts";
import { SERVICE_PAGES } from "./servicePages.ts";

const txt = buildLlmsTxt();
const links = [...txt.matchAll(/\]\((https:\/\/nezamy\.sa[^)]*)\)/g)].map((m) => m[1]);

test("llms.txt layout: one H1, a summary line, H2 sections, markdown links", () => {
  assert.match(txt, /^# نظامي \(Nezamy\)\n\n> /);
  assert.equal((txt.match(/^# /gm) ?? []).length, 1);
  assert.ok((txt.match(/^## /gm) ?? []).length >= 4);
  assert.ok(links.length >= 20, `${links.length} links`);
});

test("only public pages, every one on nezamy.sa", () => {
  for (const url of links) assert.ok(!isPrivatePath(url), url);
  assert.ok(!links.some((u) => /\/(login|register|dashboard|ai\/draft|ai\/legal-opinion)/.test(u)));
  for (const p of ["/about", "/pricing", "/founder", "/faq", "/blog", "/laws", "/precedents"]) {
    assert.ok(links.includes(`https://nezamy.sa${p}`), p);
  }
});

test("every public service page is listed; the vault is not", () => {
  for (const [path, s] of Object.entries(SERVICE_PAGES)) {
    assert.equal(links.includes(`https://nezamy.sa${path}`), !s.noIndex, path);
  }
});

test("it says what is for subscribers and is not shown to visitors", () => {
  assert.match(txt, /## المحتوى المدفوع\n.*للمشتركين/);
  // Owner ٢٥٧: the registered name and the consultation sentence, not the old LegalTech wording.
  assert.match(txt, /^> نظامي منصة قانونية تشغّلها شركة نيزامي للمحاماة والاستشارات القانونية/m);
  assert.match(txt, /تقدّم المنصة الاستشارات والخدمات القانونية بنفسها \(بصفتها شركة محاماة مهنية مرخّصة\) أو بواسطة المحامين المرخّصين المنضمين إليها\./);
  assert.doesNotMatch(txt, /LegalTech|نظامي للمحاماة|استشارات قانونية مباشرة/);
});

test("the route serves it as text/plain UTF-8, statically", () => {
  const src = readFileSync(new URL("../../app/llms.txt/route.ts", import.meta.url), "utf8");
  assert.match(src, /"Content-Type": "text\/plain; charset=utf-8"/);
  assert.match(src, /export const dynamic = "force-static";/);
  // seo1: the registry and the top posts are read together, then passed in.
  assert.match(src, /const \[registry, posts\] = await Promise\.all\(\[loadPlatformRegistry\(\), readTopPosts\(\)\]\);/);
  assert.match(src, /new Response\(buildLlmsTxt\(registry, posts\)/);
  assert.match(src, /export const revalidate = 300;/);
});

/* ── seo1: «أهم المقالات» (audit geo: 15–25 evergreen posts) ── */
// Negative control: on the base buildLlmsTxt (one parameter, no posts
// section) the three tests below fail.

test("seo1: the top posts are listed by title, each at /blog/<its own slug>", () => {
  const out = buildLlmsTxt(EMPTY_REGISTRY, [
    { slug: "saudi-labor-law-amendments-2026", title: "تعديلات نظام العمل السعودي 2026" },
    { slug: "company-incorporation-saudi-arabia", title: "شروط تأسيس شركة [دليل]" },
  ]);
  const section = [
    "## أهم المقالات",
    "- [تعديلات نظام العمل السعودي 2026](https://nezamy.sa/blog/saudi-labor-law-amendments-2026)",
    "- [شروط تأسيس شركة دليل](https://nezamy.sa/blog/company-incorporation-saudi-arabia)",
    "",
  ].join("\n");
  assert.ok(out.includes(`\n${section}`), out);
  // The section sits after the library and blog lines, before the paid-content note.
  assert.ok(out.indexOf("## أهم المقالات") > out.indexOf("(https://nezamy.sa/blog)"));
  assert.ok(out.indexOf("## أهم المقالات") < out.indexOf("## المحتوى المدفوع"));
});

test("seo1: at most LLMS_TOP_POSTS, no unsafe slug, and no section when the read gave nothing", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ slug: `post-${i}`, title: `مقال ${i}` }));
  const out = buildLlmsTxt(EMPTY_REGISTRY, many);
  assert.equal((out.match(/\(https:\/\/nezamy\.sa\/blog\/post-\d+\)/g) ?? []).length, LLMS_TOP_POSTS);
  assert.ok(LLMS_TOP_POSTS >= 15 && LLMS_TOP_POSTS <= 25);
  const bad = buildLlmsTxt(EMPTY_REGISTRY, [
    { slug: "https://evil.example/x", title: "x" },
    { slug: "../dashboard", title: "y" },
    { slug: "ok-slug", title: "   " },
  ]);
  assert.doesNotMatch(bad, /## أهم المقالات/);
  assert.equal(buildLlmsTxt(EMPTY_REGISTRY, []), buildLlmsTxt());
});

test("seo1: the route reads slug and title only — no article text — from published posts", () => {
  const src = readFileSync(new URL("../../app/llms.txt/route.ts", import.meta.url), "utf8");
  // canonical_url too (seo1 review): a post whose canonical is another post is left out.
  assert.match(src, /\.select\("slug, title, canonical_url"\)/);
  assert.match(src, /\.eq\("status", "published"\)/);
  assert.match(src, /\.limit\(LLMS_TOP_POSTS \* 2\)/);
  assert.match(src, /\.map\(\(\{ slug, title \}\) => \(\{ slug, title \}\)\)/, "only slug and title leave the route");
  assert.doesNotMatch(src, /"body|content|excerpt/);
});
