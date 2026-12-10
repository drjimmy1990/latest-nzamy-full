/**
 * sidebarActive.test.ts — profile review 2026-12-10, item E-08.
 *
 * A sidebar row whose address carries a query (/ai/draft?mode=notary,
 * /settings?tab=entity) is lit only when the current address carries the same
 * values; a row without a query keeps the path rule it always had. Before, the
 * query was cut off, so every /ai/draft?mode= row lit up at once.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/sidebarActive.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sidebarItemActive, sidebarPathActive } from "./sidebarActive.ts";

test("the path rule is unchanged: exact, or a sub-page of a non-root row", () => {
  assert.equal(sidebarPathActive("/dashboard/provider", "/dashboard/provider"), true);
  assert.equal(sidebarPathActive("/dashboard/provider", "/dashboard/provider/notary"), false, "root rows match exactly");
  assert.equal(sidebarPathActive("/dashboard/provider/notary", "/dashboard/provider/notary/requests"), true);
  assert.equal(sidebarPathActive("/dashboard/provider/notary", "/dashboard/provider/notaryx"), false);
  assert.equal(sidebarPathActive("/ai", "/ai/draft"), false);
  assert.equal(sidebarPathActive("#recent", "/x"), false);
  assert.equal(sidebarPathActive("/ai/draft?mode=notary", "/ai/draft"), true, "the path part only");
});

test("E-08: on /ai/draft?mode=notary only the notary row is lit", () => {
  const rows = ["report", "minutes", "reply", "notary", "arbitration"].map((m) => `/ai/draft?mode=${m}`);
  const lit = rows.filter((href) => sidebarItemActive(href, "/ai/draft", "mode=notary"));
  assert.deepEqual(lit, ["/ai/draft?mode=notary"]);
  assert.deepEqual(rows.filter((href) => sidebarItemActive(href, "/ai/draft", "")), [], "no mode: none of them");
  assert.equal(sidebarItemActive("/ai/draft?mode=notary", "/ai/draft", "mode=notary&tab=review"), true, "extra values do not matter");
  assert.equal(sidebarItemActive("/ai/draft?mode=notary", "/ai/analyze", "mode=notary"), false, "the path still has to match");
});

test("a row without a query keeps the path rule; an unknown query lights no query row", () => {
  assert.equal(sidebarItemActive("/ai/draft", "/ai/draft", "mode=notary"), true);
  assert.equal(sidebarItemActive("/settings", "/settings", "tab=entity"), true);
  assert.equal(sidebarItemActive("/settings?tab=entity", "/settings", "tab=entity"), true);
  assert.equal(sidebarItemActive("/settings?tab=entity", "/settings", "tab=profile"), false);
  assert.equal(sidebarItemActive("/settings?tab=entity", "/settings", null), false, "query not read yet");
  assert.equal(sidebarItemActive("/dashboard/firm/team", "/dashboard/firm/team/roles", null), true);
});

test("E-08: SidebarSection reads the query inside a Suspense boundary and uses the helper", () => {
  const src = readFileSync(new URL("../../components/dashboard/SidebarComponents.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /import \{ sidebarItemActive \} from "@\/lib\/nav\/sidebarActive";/);
  assert.doesNotMatch(src, /item\.href\.split\("\?"\)\[0\]/, "the query is no longer cut off in the component");
  // The one component that calls useSearchParams is rendered only inside <Suspense>.
  assert.match(src, /function QueryAwareSidebarLink\([\s\S]*?useSearchParams\(\)/);
  assert.equal((src.match(/useSearchParams\(\)/g) ?? []).length, 1);
  assert.match(src, /<Suspense\s+key=\{item\.href\}\s+fallback=\{[\s\S]*?\}>\s*<QueryAwareSidebarLink/);
});
