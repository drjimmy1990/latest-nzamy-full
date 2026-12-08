/**
 * couponAdminLawyerScope.test.ts — D4 (owner emergency package 2026-12-07):
 * the new-coupon form offered «المحامون المرخّصون الممارسون» (and
 * «المستشارون القانونيون») for every coupon type, while POST
 * /api/v1/admin/coupons refuses that audience for everything but library-days
 * and bundle codes (accountAudienceRules → lawyerScopeIssue). The form now
 * asks the same rule, with the same type mapping as the route: the chips are
 * off for the refused types, the server's reason beside them, and a save that
 * the server would refuse is stopped first. The server's sentence also said
 * points codes accept it — they do not; corrected.
 *
 * Supporting the lawyer audience on free-plan / discount codes is NEW (listed
 * in the report, not built).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  LAWYER_SCOPE_DISCOUNT_AR,
  adminCouponDbType,
  draftAudienceIssue,
  lawyerScopeRoleOff,
} from "./couponAdminRules.ts";
import { accountAudienceRules } from "./accountCouponAdmin.ts";

const PAGE_TYPES = [
  ["discount", "percentage"],
  ["discount", "fixed"],
  ["points", "percentage"],
  ["free_plan", "percentage"],
  ["library_days", "percentage"],
  ["bundle", "percentage"],
] as const;

test("D4: the page's type → the route's discount_type", () => {
  assert.equal(adminCouponDbType("discount", "percentage"), "percentage");
  assert.equal(adminCouponDbType("discount", "fixed"), "fixed");
  assert.equal(adminCouponDbType("points", "fixed"), "points_grant");
  assert.equal(adminCouponDbType("free_plan", "fixed"), "plan_upgrade");
  assert.equal(adminCouponDbType("library_days", "fixed"), "library_days");
  assert.equal(adminCouponDbType("bundle", "fixed"), "bundle_grant");
  assert.equal(adminCouponDbType(undefined, undefined), "percentage", "the route's defaults");
});

test("D4: form and server agree for every type and audience", () => {
  const audiences: string[][] = [["advocate"], ["consultant"], ["advocate", "consultant"], ["lawyer"], ["lawyer", "advocate"], ["advocate", "client"], ["client"], []];
  for (const [couponType, discountType] of PAGE_TYPES) {
    const dbType = adminCouponDbType(couponType, discountType);
    for (const roles of audiences) {
      const server = accountAudienceRules(dbType, { eligibleRoles: roles });
      const form = draftAudienceIssue(dbType, roles);
      assert.equal(form, server.ok ? null : server.error, `${couponType}/${discountType} ${JSON.stringify(roles)}`);
    }
    // the chips are off exactly where the server refuses «advocate» alone
    const refusesAdvocate = !accountAudienceRules(dbType, { eligibleRoles: ["advocate"] }).ok;
    assert.equal(lawyerScopeRoleOff(dbType) !== null, refusesAdvocate, couponType);
  }
  // free_plan and discount are the live complaint
  assert.equal(lawyerScopeRoleOff("plan_upgrade"), LAWYER_SCOPE_DISCOUNT_AR);
  assert.equal(lawyerScopeRoleOff("percentage"), LAWYER_SCOPE_DISCOUNT_AR);
  assert.equal(lawyerScopeRoleOff("library_days"), null);
  assert.equal(lawyerScopeRoleOff("bundle_grant"), null);
});

test("D4: the server's reason no longer claims points codes take the lawyer audience", () => {
  assert.equal(lawyerScopeRoleOff("points_grant"), LAWYER_SCOPE_DISCOUNT_AR, "points codes are refused");
  const offered = LAWYER_SCOPE_DISCOUNT_AR.split(".")[0];
  assert.ok(!offered.includes("النقاط"), offered);
  assert.match(offered, /أيام المكتبة والحزمة/);
  assert.match(LAWYER_SCOPE_DISCOUNT_AR, /«المحامون والمستشارون القانونيون»/, "the chip's real label");
});

// ── wiring (source pins: a client page and a route do not load under node --test) ──

function codeOnly(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}
const root = join(import.meta.dirname, "..", "..");
const page = codeOnly(readFileSync(join(root, "app", "dashboard", "admin", "subscriptions", "coupons", "page.tsx"), "utf8"));
const route = codeOnly(readFileSync(join(root, "app", "api", "v1", "admin", "coupons", "route.ts"), "utf8"));

test("D4 wiring: the route and the page map the type with the same function", () => {
  assert.match(route, /const dbDiscountType = adminCouponDbType\(couponType, discountType\);/);
  assert.match(page, /adminCouponDbType\(/);
});

test("D4 wiring: the lawyer chips are off for a refused type, with the reason beside them; a refused save is stopped first", () => {
  assert.match(page, /const scopeOff = draft\s*\?\s*lawyerScopeRoleOff\(/);
  // a chip already chosen stays clickable (to untick it); an unchosen one is disabled
  assert.match(page, /disabled=\{lawyerChipOff\(role\)\}/);
  assert.match(page, /\{scopeOff \? \(/);
  const save = page.slice(page.indexOf("async function saveDraft"), page.indexOf("function toggleRole"));
  assert.match(save, /const audienceIssue = draftAudienceIssue\(/);
  assert.match(save, /if \(audienceIssue\) \{\s*setToast\(audienceIssue\);\s*return;\s*\}/);
  assert.ok(save.indexOf("draftAudienceIssue(") < save.indexOf("fetch("), "before any request");
});
