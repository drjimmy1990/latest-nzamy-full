/**
 * Owner v10 (19 Dec 2026, A 6.7): /dashboard/admin/payments, an address people
 * type by hand, opens the payments log instead of a 404. next.config.ts's
 * redirects() run before the pages and the API, so the rule names that one
 * path exactly and can answer for nothing else.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/adminPaymentsRedirect.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const config = readFileSync("next.config.ts", "utf8").replace(/\r\n/g, "\n");
const SOURCE = "/dashboard/admin/payments";
const TARGET = "/dashboard/admin/subscriptions/payments";

test("/dashboard/admin/payments → the payments log, a temporary redirect, named once", () => {
  assert.ok(config.includes(`{ source: "${SOURCE}", destination: "${TARGET}", permanent: false }`));
  assert.equal(config.split(`source: "${SOURCE}`).length - 1, 1, "no second rule, and no rule under that path");
});

test("the target is a page; the source is not, so no page is shadowed", () => {
  assert.ok(existsSync(`src/app${TARGET}/page.tsx`));
  assert.equal(existsSync(`src/app${SOURCE}`), false);
});

test("the rule has no pattern: the payments API, the payment links and deeper addresses are untouched", () => {
  assert.doesNotMatch(SOURCE, /[:*()?+]/);
  assert.ok(existsSync("src/app/api/v1/admin/payments/route.ts"));
  assert.ok(existsSync("src/app/dashboard/admin/payment-links/page.tsx"));
  assert.doesNotMatch(config, /source: "\/api\/v1\/admin|source: "\/dashboard\/admin\/(payment-links|subscriptions)/);
  // proxy.ts keeps its own map; the same address there would be a second, different answer
  assert.ok(!readFileSync("src/proxy.ts", "utf8").includes(`"${SOURCE}"`));
});
