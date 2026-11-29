/**
 * robots.txt — owner note ١٤ §٢ item ١٠ (the build's static files open, the
 * API and the other /_next/ paths closed, the library sitemaps listed) and
 * batch l9 (owner register 57 / 58 / 60): his legal notice and TDM
 * reservation. Owner decision ٢٥٦ option (a), batch seo2: the training
 * crawlers are closed to the whole site; the search and answer crawlers keep
 * the public pages (library documents and hubs included) with /api/,
 * /dashboard/, the other private paths and /precedents/judgment/ closed; the
 * /library/ line (no such page) is gone; bulk collectors stay closed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { buildRobotsTxt, BULK_AGENTS, SEARCH_AGENTS, TRAINING_AGENTS } from "../lib/publicSeo/robotsTxt.ts";

const txt = buildRobotsTxt();

interface Group { agents: string[]; allow: string[]; disallow: string[] }

/** The groups of the file, as a crawler reads them (comments skipped). */
function groups(text: string): Group[] {
  const out: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const [field, ...rest] = line.split(":");
    const value = rest.join(":").trim();
    const key = field.trim().toLowerCase();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        out.push(current);
      }
      current.agents.push(value);
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow") current.allow.push(value);
    if (key === "disallow") current.disallow.push(value);
  }
  return out;
}

const all = groups(txt);
const groupOf = (agent: string) => {
  const g = all.find((x) => x.agents.some((a) => a.toLowerCase() === agent.toLowerCase()));
  return g ?? all.find((x) => x.agents.includes("*"))!;
};

/** Google's rule: the longest matching path wins; on a tie, allow. */
function allowed(agent: string, path: string): boolean {
  const g = groupOf(agent);
  const best = (paths: string[]) => Math.max(-1, ...paths.filter((p) => path.startsWith(p)).map((p) => p.length));
  return best(g.allow) >= best(g.disallow);
}

/** The groups that may crawl at all (search and answers, and everyone else). */
const EVERY_GROUP = ["Googlebot", "*", "SomeNewBot"];

test("every group that may crawl: /_next/static/ and /_next/image open, the rest of /_next/ and /api/ closed (a named group does not inherit *)", () => {
  for (const agent of ["Googlebot", "Bingbot", "OAI-SearchBot", "Claude-SearchBot", "SomeNewBot"]) {
    assert.ok(allowed(agent, "/_next/static/chunks/app/laws/page.js"), agent);
    assert.ok(allowed(agent, "/_next/static/css/app.css"), agent);
    assert.ok(allowed(agent, "/_next/image?url=%2Fog-image.png&w=640&q=75"), agent);
    assert.ok(!allowed(agent, "/_next/data/build/laws.json"), agent);
    assert.ok(!allowed(agent, "/api/library/laws/x"), agent);
    assert.ok(!allowed(agent, "/api/v1/library/status"), agent);
  }
});

test("the private disallows are kept in every group that may crawl", () => {
  for (const agent of EVERY_GROUP) {
    const g = groupOf(agent);
    for (const p of ["/dashboard/", "/api/", "/ai/settings", "/ai/vault", "/ai/share-history", "/track/", "/_next/",
      // owner package 25-Nov, annex 09 GSC-05
      "/review/", "/cases/", "/ai/gov/", "/ai/ngo/", "/ai/debt-collection", "/ai/memo-studio"]) {
      assert.ok(g.disallow.includes(p), `${agent}: ${p}`);
    }
  }
});

test("٢٥٦: the owner's crawler lists, exactly", () => {
  assert.deepEqual([...SEARCH_AGENTS].sort(), [
    "Amazonbot", "Applebot", "Bingbot", "ChatGPT-User", "Claude-SearchBot", "Claude-User",
    "Googlebot", "OAI-SearchBot", "Perplexity-User", "PerplexityBot",
  ]);
  assert.deepEqual([...TRAINING_AGENTS].sort(), ["Applebot-Extended", "ClaudeBot", "GPTBot", "Google-Extended"]);
});

test("٢٥٦ tier 1 (search and answers) and everyone else: public pages, library documents and hubs crawlable; the judgment page closed", () => {
  for (const agent of [...SEARCH_AGENTS, "SomeNewBot"]) {
    for (const p of ["/", "/laws", "/laws/x", "/laws/orders", "/laws/orders/x", "/laws/books", "/precedents", "/precedents/x", "/book/x", "/blog", "/blog/x", "/services/labor", "/about"]) {
      assert.ok(allowed(agent, p), `${agent} ${p}`);
    }
    assert.ok(!allowed(agent, "/precedents/judgment/x"), `${agent} /precedents/judgment/x`);
    assert.ok(!allowed(agent, "/api/library/laws/x"), `${agent} /api/`);
    assert.ok(!allowed(agent, "/dashboard/lawyer"), `${agent} /dashboard/`);
  }
  for (const a of SEARCH_AGENTS) assert.equal(groupOf(a), groupOf("Googlebot"), a);
});

test("٢٥٦ tier 2 (training crawlers): the whole site is closed", () => {
  for (const agent of TRAINING_AGENTS) {
    const g = groupOf(agent);
    assert.notEqual(g, groupOf("Googlebot"), agent);
    assert.deepEqual(g.allow, [], `${agent}: no Allow line`);
    assert.deepEqual(g.disallow, ["/"], `${agent}: Disallow: / only`);
    for (const p of ["/", "/laws/x", "/laws", "/blog/x", "/precedents/x", "/_next/static/x.js"]) {
      assert.ok(!allowed(agent, p), `${agent} ${p}`);
    }
  }
});

test("٢٥٦: no /library/ rule is left in any group (the site has no such page)", () => {
  for (const g of all) {
    for (const p of [...g.allow, ...g.disallow]) assert.ok(!p.startsWith("/library"), `${g.agents.join(",")}: ${p}`);
  }
  assert.doesNotMatch(txt.split("\n").filter((l) => !l.startsWith("#")).join("\n"), /\/library\//);
});

test("٢٥٦: the legal notice is published unchanged", () => {
  // Anchors from the start, the middle and the end of his notice.
  assert.match(txt, /# أي محاولة التفاف على القيود التقنية ممنوعة منعاً باتاً\./);
  assert.match(txt, /# {2}3\) بناء قواعد بيانات أو مجموعات بيانات، أو تدريب النماذج أو تحسينها أو/);
  assert.match(txt, /# human verification, device limit and logging\./);
});

test("tier 3 (bulk collection): the whole site is closed", () => {
  for (const agent of BULK_AGENTS) {
    for (const p of ["/", "/laws/x", "/blog/x", "/_next/static/x.js"]) assert.ok(!allowed(agent, p), `${agent} ${p}`);
  }
});

test("a noindex private page is NOT disallowed (its noindex must be read)", () => {
  for (const agent of EVERY_GROUP) {
    for (const p of ["/login", "/register", "/checkout", "/settings", "/onboarding"]) {
      assert.ok(allowed(agent, p), `${agent} ${p}`);
    }
  }
});

test("his legal notice and TDM reservation are published as comments; his drafting notes are not", () => {
  assert.match(txt, /^# إشعار قانوني$/m);
  assert.match(txt, /^# LEGAL NOTICE$/m);
  assert.match(txt, /يُمنع منعاً باتاً الهندسة العكسية لمنصة نظامي/);
  assert.match(txt, /TDM \/ AI-USE RESERVATION/);
  assert.match(txt, /construed narrowly/);
  assert.doesNotMatch(txt, /قرار المالك|على المبرمج|DRAFT|probation|legal@/i);
  // every non-rule line is a comment
  for (const line of txt.split("\n")) {
    if (!line.trim()) continue;
    assert.match(line, /^(#|User-agent: |Allow: |Disallow: |Host: |Sitemap: )/, line);
  }
});

test("robots lists the site map and the four library document maps", () => {
  const maps = txt.split("\n").filter((l) => l.startsWith("Sitemap: ")).map((l) => l.slice(9));
  assert.deepEqual(maps, [
    "https://nezamy.sa/sitemap.xml",
    "https://nezamy.sa/library-sitemaps/sitemap/laws.xml",
    "https://nezamy.sa/library-sitemaps/sitemap/orders.xml",
    "https://nezamy.sa/library-sitemaps/sitemap/collections.xml",
    "https://nezamy.sa/library-sitemaps/sitemap/books.xml",
  ]);
  assert.match(txt, /^Host: https:\/\/nezamy\.sa$/m);
});

test("served by a route handler as text/plain UTF-8 (app/robots.ts cannot print comments, and both would clash)", () => {
  const route = readFileSync(new URL("./robots.txt/route.ts", import.meta.url), "utf8");
  assert.match(route, /"Content-Type": "text\/plain; charset=utf-8"/);
  assert.match(route, /new Response\(buildRobotsTxt\(\)/);
  assert.equal(existsSync(new URL("./robots.ts", import.meta.url)), false);
});

test("owner package 25-Nov (GSC-05): the 404 routes and the gov/NGO/studio tools are closed to every group that may crawl", () => {
  for (const agent of EVERY_GROUP) {
    for (const p of ["/review/abc123", "/cases/new", "/cases/x", "/ai/gov/arrest-forms", "/ai/ngo/donation-analyzer", "/ai/debt-collection", "/ai/memo-studio"]) {
      assert.ok(!allowed(agent, p), `${agent} ${p}`);
    }
    // /services/cases is a public page: only a path that STARTS with /cases/ is closed.
    assert.ok(allowed(agent, "/services/cases"), `${agent} /services/cases`);
  }
});

test("every static URL of the sitemap is open to Googlebot (a listed URL robots closes is a Search Console error)", () => {
  const sitemap = readFileSync(new URL("./sitemap.ts", import.meta.url), "utf8");
  const urls = [...sitemap.matchAll(/\{ url: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(urls.length > 40, `only ${urls.length} urls read`);
  for (const u of urls) assert.ok(allowed("Googlebot", u), u);
});
