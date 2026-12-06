/**
 * microServices.l27.test.ts — owner q٦٤ (batch l27, 6 Dec 2026): «تعامل
 * المنشأة الصغيرة (micro) في طلب الخدمات كالفرد العادي تماماً».
 *
 *   - «صائغ العقود المبسّط» (/ai/simple-contract) opens to micro like the
 *     individual (registry roles, page audience, hub card, sidebar —
 *     simpleContract.test.ts / toolRoles.test.ts pin those);
 *   - the micro home's contract buttons take the working request path
 *     (/dashboard/client/services?cat=contracts), never /services/contracts,
 *     whose buttons send a signed-in user to the sign-up form and home again;
 *   - «ابحث عن محامي» opens micro's own finder (/dashboard/micro/find-lawyer),
 *     not the individual's /dashboard/client/find-lawyer (closed by q٦٥ and
 *     never open to micro: routeAccess).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/micro/microServices.l27.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRouteAllowedFor } from "../../../lib/auth/routeAccess.ts";

const root = join(import.meta.dirname, "..", "..", "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");

const CONTRACTS_REQUEST = "/dashboard/client/services?cat=contracts";
const MICRO_FINDER = "/dashboard/micro/find-lawyer";

test("every target the micro home now uses is open to a micro account", () => {
  for (const href of ["/dashboard/client/services", MICRO_FINDER, "/ai/simple-contract"]) {
    assert.equal(isRouteAllowedFor(href, "micro"), true, href);
  }
  assert.equal(isRouteAllowedFor("/dashboard/client/find-lawyer", "micro"), false, "the reason the old link sent micro home");
});

test("the micro home: contract buttons → the request path; «ابحث عن محامي» → micro's own finder", () => {
  const page = read("src/app/dashboard/micro/page.tsx");
  assert.doesNotMatch(page, /"\/services\/contracts"/, "no dead-end contracts link left");
  assert.match(page, /labelAr: "صياغة عقود",\s+labelEn: "Contracts",\s+href: "\/dashboard\/client\/services\?cat=contracts",/);
  assert.match(page, /<Link key=\{tpl\.labelAr\} href="\/dashboard\/client\/services\?cat=contracts" className="block">/, "the four template tiles");
  const finder = page.slice(page.indexOf("{/* ── Find a Lawyer ── */}"), page.indexOf("{/* ── Nav Links ── */}"));
  assert.match(finder, new RegExp(`<Link href="${MICRO_FINDER}"`));
  assert.doesNotMatch(page, /\/dashboard\/client\/find-lawyer/);
  assert.ok(CONTRACTS_REQUEST.startsWith("/dashboard/client/services"));
});

test("the services page opens the contracts family from ?cat=contracts", () => {
  const catalogue = read("src/constants/clientServiceCatalog.ts");
  assert.match(catalogue, /categoryId: "contracts"/);
  const param = read("src/app/dashboard/client/services/_category-param.ts");
  assert.match(param, /new URLSearchParams\(search\)\.get\("cat"\)/);
});
