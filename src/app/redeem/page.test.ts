/**
 * page.test.ts — source contract for /redeem (L-31 owner update, owner package
 * 12-11): the signed-in page a code given at sign-up with no plan lands on.
 * The page is a server component (`@/` imports), so `node --test` cannot load
 * it; the decision it renders is executed in
 * src/lib/payments/couponDestination.test.ts, and the wiring is pinned here.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/redeem/page.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (rel: string) => readFileSync(join(import.meta.dirname, rel), "utf8").replace(/\r\n/g, "\n");
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = codeOnly(read("page.tsx"));
const activate = codeOnly(read("../../components/payments/RedeemCodeActivate.tsx"));

test("/redeem: signed-in only, never indexed, a frozen account goes to its page", () => {
  assert.match(page, /export const dynamic = "force-dynamic";/);
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(page, /if \(!user\) redirect\(`\/login\?next=\$\{encodeURIComponent\(selfHref\)\}`\);/);
  assert.match(page, /if \(freezeStateFromUser\(user\)\.frozen\) redirect\(ACCOUNT_FROZEN_PATH\);/);
  assert.match(page, /normalizeCouponCode\(/);
});

test("/redeem: one coupon try per visit (it tells whether a code exists), before any read", () => {
  const check = page.indexOf("COUPON_ATTEMPTS.check(user.id)");
  const spend = page.indexOf("COUPON_ATTEMPTS.spend(user.id)");
  const firstRead = page.indexOf("findLibraryTrialCampaign(");
  assert.ok(check > 0 && spend > check && firstRead > spend);
  assert.match(page, /RATE_LIMITED_AR/);
});

test("/redeem: reads only — the campaign first, then the coupon row; the decision is couponDestination's", () => {
  assert.match(page, /findLibraryTrialCampaign\(admin, code\)/);
  assert.match(page, /campaignCodeDestination\(campaign\.row\)/);
  assert.match(page, /\.from\("coupons"\)\.select\(COUPON_COLUMNS\)\.eq\("code", code\)\.maybeSingle\(\)/);
  assert.match(page, /couponCodeDestination\(/);
  assert.match(page, /alreadyUsed\(admin, row\.id, user\.id\)/);
  assert.doesNotMatch(page, /\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(|fetch\(/, "nothing is written or spent here");
});

test("/redeem: «go» redirects, «activate» shows the code and a button, «pick» lists the products with the code", () => {
  assert.match(page, /if \(dest\.kind === "go"\) redirect\(dest\.href\);/);
  assert.match(page, /<RedeemCodeActivate code=\{dest\.code\} \/>/);
  assert.match(page, /dest\.options\.map\(/);
  assert.match(page, /PICK_PRICE_NOTE_AR/);
  assert.match(page, /<VatNoticeText /);
});

test("RedeemCodeActivate: the existing redeem route, on a click only", () => {
  assert.match(activate, /fetch\("\/api\/v1\/coupons\/redeem"/);
  assert.match(activate, /onClick=\{activate\}/);
  assert.doesNotMatch(activate, /useEffect/, "nothing is sent when the page opens");
  // a granted plan code changes the plan tier: the session is refreshed (as the gift box, C-13),
  // but the server page is NOT re-rendered — every render of /redeem spends a coupon try
  assert.match(activate, /void refreshUserSession\(\);/);
  assert.doesNotMatch(activate, /router\.refresh\(|useRouter/);
});
