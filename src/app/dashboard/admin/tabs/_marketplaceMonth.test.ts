/**
 * _marketplaceMonth.test.ts — «عمولات الشهر» and the ERP badge on the admin
 * overview tabs (profile audit 2026-12-10, F-16, F-17). Run with:
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/tabs/_marketplaceMonth.test.ts
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { monthCommission, riyadhMonthKey } from "./_marketplaceMonth.ts";

test("the month is Riyadh's: 21:30 UTC on the last day is already next month", () => {
  assert.equal(riyadhMonthKey("2026-11-30T21:30:00Z"), "2026-12");
  assert.equal(riyadhMonthKey("2026-11-30T20:59:59Z"), "2026-11");
  assert.equal(riyadhMonthKey(new Date("2026-12-10T08:00:00Z")), "2026-12");
  assert.equal(riyadhMonthKey(null), null);
  assert.equal(riyadhMonthKey("not a date"), null);
});

test("only deals completed this month count; active ones and other months do not", () => {
  const now = new Date("2026-12-10T08:00:00Z");
  const rows = [
    { status: "completed", completedAt: "2026-12-02T10:00:00Z", commission: 150 },
    { status: "completed", completedAt: "2026-11-30T21:30:00Z", commission: 45.5 }, // 1 Dec in Riyadh
    { status: "completed", completedAt: "2026-11-15T10:00:00Z", commission: 900 }, // last month
    { status: "active", completedAt: null, commission: 300 },
    { status: "completed", completedAt: null, commission: 70 }, // no date: not counted
    { status: "completed", completedAt: "2026-12-03T10:00:00Z", commission: null }, // unknown commission
  ];
  assert.equal(monthCommission(rows, now), 195.5);
});

test("no completed deal this month → null («—»), not 0", () => {
  const now = new Date("2026-12-10T08:00:00Z");
  assert.equal(monthCommission([], now), null);
  assert.equal(monthCommission([{ status: "active", commission: 10 }], now), null);
  assert.equal(monthCommission([{ status: "completed", completedAt: "2026-12-01T10:00:00Z", commission: 0 }], now), 0);
});

test("the route keeps a stored 0% commission and reads completed_at", () => {
  const route = readFileSync(join(import.meta.dirname, "../../../api/v1/admin/marketplace/route.ts"), "utf8");
  assert.doesNotMatch(route, /commission_pct \|\| 15/);
  assert.match(route, /select\("listing_id, offer_id, status, completed_at"\)/);
  assert.match(route, /completedAt:/);
});

test("the Marketplace tab shows this month's completed-deal commission, «—» when none", () => {
  const tab = readFileSync(join(import.meta.dirname, "MarketplaceTab.tsx"), "utf8");
  assert.match(tab, /monthCommission\(requests, loadedAt\)/);
  assert.doesNotMatch(tab, /r\.status === "completed" \|\| r\.status === "active"/);
  assert.match(tab, /ليس مبلغاً محصَّلاً/);
});

test("F-17 the ERP badge is the firm's verification status, never a grade from its size", () => {
  const route = readFileSync(join(import.meta.dirname, "../../../api/v1/admin/erp/route.ts"), "utf8");
  assert.doesNotMatch(route, /size === "solo"/);
  assert.match(route, /verificationStatus/);
  const tab = readFileSync(join(import.meta.dirname, "ERPTab.tsx"), "utf8");
  for (const word of ["ممتاز", "متوسط", "تحذير", '|| "نشط"']) assert.ok(!tab.includes(word), `no «${word}»`);
  for (const word of ["موثّق", "بانتظار التوثيق", "مرفوض", "موقوف"]) assert.ok(tab.includes(word), `«${word}»`);
});
