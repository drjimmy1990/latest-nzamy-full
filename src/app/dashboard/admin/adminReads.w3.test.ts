/**
 * adminReads.w3.test.ts — a failed read on an admin screen is said, never
 * shown as an empty list or zero figures (profile audit 2026-12-10, Wave 3:
 * F-10, F-13, F-15).
 * Run with:
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/adminReads.w3.test.ts
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), "utf8");
const between = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `fixture: «${from}» found`);
  const b = src.indexOf(to, a + from.length);
  return src.slice(a, b < 0 ? undefined : b);
};

// ── F-15 ─────────────────────────────────────────────────────────────────────
test("F-15 entitlements: a refused user search is said, not «ابحث عن مستخدم»", () => {
  const src = read("entitlements/page.tsx");
  const search = between(src, "async function runSearch", "async function refreshSelected");
  assert.match(search, /if \(!res\.ok\)/);
  assert.match(search, /setSearchFailed\(true\)/);
  assert.match(src, /searchFailed && \(/);
  assert.match(src, /!loading && !searchFailed && results\.length === 0/);
  const refresh = between(src, "async function refreshSelected", "async function grant");
  assert.match(refresh, /if \(!res\.ok\) return null;/);
});

test("F-15 entitlement requests: a refused read is not «لا توجد طلبات في هذه الحالة»", () => {
  const src = read("entitlements/requests/page.tsx");
  const load = between(src, "const load = useCallback", "}, [status]);");
  assert.match(load, /if \(!res\.ok \|\| !Array\.isArray\(json\?\.data\)\)/);
  assert.match(load, /setLoadFailed\(true\)/);
  assert.match(src, /!loading && loadFailed && \(/);
  assert.match(src, /!loading && !loadFailed && rows\.length === 0/);
  assert.match(src, /إعادة المحاولة/);
});

test("F-15 marketplace orders: a failed lawyer search is not «لا محامٍ موثَّقاً بهذا الاسم»", () => {
  const src = read("marketplace/orders/page.tsx");
  const search = between(src, "/api/v1/admin/marketplace/lawyers", "}, [assignFor, lawyerQuery]);");
  assert.match(search, /if \(!res\.ok \|\| !Array\.isArray\(body\.data\)\)/);
  assert.match(search, /setLawyersFailed\(true\)/);
  assert.match(src, /lawyersFailed \? \(/);
});

// ── F-13 ─────────────────────────────────────────────────────────────────────
for (const tab of ["MarketplaceTab", "ERPTab", "TeamTab", "CommunityTab", "CorporateTab"]) {
  test(`F-13 ${tab}: a failed read is said in Arabic with a retry, and no empty state or zero figure under it`, () => {
    const src = read(`tabs/${tab}.tsx`);
    assert.doesNotMatch(src, /new Error\("Failed to/, "no English error text");
    assert.doesNotMatch(src, /err\.message \|\|/, "the shown text is the tab's own Arabic sentence");
    assert.match(src, /role="alert"/);
    assert.match(src, /إعادة المحاولة/);
    assert.doesNotMatch(src, /\{!loading && (filtered|verifications)\.length === 0 &&/, "the empty state waits for a good read");
  });
}

test("F-13 KPIs read «—» while loading or after a failed read", () => {
  for (const tab of ["MarketplaceTab", "ERPTab", "TeamTab", "CommunityTab", "CorporateTab"]) {
    const src = read(`tabs/${tab}.tsx`);
    assert.match(src, /const shown = /, `${tab}: one rule for the KPI values`);
  }
});

// ── F-10 ─────────────────────────────────────────────────────────────────────
test("F-10 Corporate tab: the feature switches are for a role that may grant, and a refusal is said", () => {
  const src = read("tabs/CorporateTab.tsx");
  assert.match(src, /const canGrant = staffMaySee\(staffAccess, "entitlements\.grant"\);/);
  assert.match(src, /disabled=\{!canGrant/);
  const toggle = between(src, "const toggleFeature", "const filtered");
  assert.match(toggle, /if \(!canGrant\) return;/);
  assert.match(toggle, /adminToast\(/, "the server's reason reaches the admin");
  assert.doesNotMatch(toggle, /Failed to update features/);
});
