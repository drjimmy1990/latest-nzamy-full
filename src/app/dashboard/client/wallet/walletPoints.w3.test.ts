/**
 * walletPoints.w3.test.ts — «محفظتي» (profile audit 2026-12-10, wave 3:
 * C-07, C-23).
 *
 *   - C-07: the wallet sells point packs, so it shows the points balance it
 *     read and links to /dashboard/billing for the details — never a number
 *     it did not read.
 *   - C-23: the coupons tab could only ever say «لا توجد كوبونات حالياً.»
 *     (the route sends no coupons). It is replaced by the code box that
 *     really activates a code, and a link to the offers page.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/client/wallet/walletPoints.w3.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRouteAllowedFor } from "../../../../lib/auth/routeAccess.ts";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync(join(import.meta.dirname, "page.tsx"), "utf8"));
const home = strip(readFileSync(join(import.meta.dirname, "..", "page.tsx"), "utf8"));

test("C-07: the wallet shows the points balance it read, and links to billing", () => {
  assert.match(page, /const \{ state: points, reload: reloadPoints \} = useBillingData\(\);/);
  // a number only from a "ready" read
  assert.match(page, /points\.status === "ready"/);
  assert.match(page, /pointsSummary\(points\.data\)/);
  assert.match(page, /\{arabicDigits\(summary\.balance\)\} <span/);
  // a failed read says so and can be retried — no ٠ in its place
  assert.match(page, /points\.status === "error"/);
  assert.match(page, /تعذّرت قراءة رصيد النقاط الآن\./);
  assert.match(page, /onClick=\{reloadPoints\}/);
  assert.match(page, /href="\/dashboard\/billing"/);
  assert.match(page, /تفاصيل النقاط والفوترة/);
  // the balance sits above the top-up card that fills it
  assert.ok(page.indexOf("<WalletPointsCard") < page.indexOf("<IndividualTopupCard"));
  // both wallet accounts may open the billing page (this page is also /dashboard/micro/wallet)
  for (const t of ["individual", "micro"]) assert.equal(isRouteAllowedFor("/dashboard/billing", t), true, t);
  // l26: still no link to the price page's packs on the wallet (PointsBalanceCard would bring one)
  assert.doesNotMatch(page, /PointsBalanceCard|TOPUP_HREF/);
});

test("C-23: a code box and the offers link replace the coupons tab that could never list one", () => {
  // C-13 (leftovers): the wallet's box reloads the points card after a redeem.
  assert.match(page, /<RedeemCodeBox onRedeemed=\{\(\) => setRedeemRound\(\(n\) => n \+ 1\)\} \/>/);
  assert.match(page, /<WalletPointsCard isDark=\{isDark\} refreshKey=\{redeemRound\} \/>/);
  assert.match(page, /href="\/dashboard\/offers"/);
  for (const t of ["individual", "micro"]) assert.equal(isRouteAllowedFor("/dashboard/offers", t), true, t);
  assert.match(page, /\{ id: "codes" as const, labelAr: "أكواد وعروض", icon: Tag \}/);
  // the fixture list, the copy button and the dead empty state are gone
  assert.doesNotMatch(page, /interface Coupon\b|const coupons: Coupon\[\]|liveCoupons|visibleCoupons|copyCode|SAUD-CONSULT-20/);
  assert.doesNotMatch(page, /لا توجد كوبونات حالياً/);
  assert.doesNotMatch(page, /أمّا الكوبونات فهي عروض عامة/);
  // the home card describes the page as it now is
  assert.doesNotMatch(home, /الرصيد والكوبونات وسجل المعاملات/);
  assert.match(home, /الرصيد والنقاط وأكواد التفعيل وسجل المعاملات — في صفحة المحفظة\./);
});
