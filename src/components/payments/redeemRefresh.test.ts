/**
 * redeemRefresh.test.ts — profile review 2026-12-10, C-13 (leftovers): a code
 * that activated something refreshes what shows it; a discount code does not.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/payments/redeemRefresh.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("C-13: an activated code refreshes the session, the page and the host's own card", () => {
  const box = read("./RedeemCodeBox.tsx");
  assert.match(box, /export function RedeemCodeBox\(\{ className = "", onRedeemed \}: \{ className\?: string; onRedeemed\?: \(\) => void \}\)/);
  assert.match(box, /import \{ refreshUserSession \} from "@\/hooks\/useUser";/);

  // the refresh sits in the activated branch only — after the discount branch, next to setCode("")
  const discount = box.indexOf('} else if (body.kind === "discount") {');
  const activated = box.indexOf('setCode("");');
  const refresh = box.indexOf("void refreshUserSession();");
  assert.ok(discount > 0 && activated > discount, "branches in place");
  assert.ok(refresh > activated, "refresh after an activated code");
  assert.match(box.slice(activated, activated + 200), /setCode\(""\);\s*void refreshUserSession\(\);\s*router\.refresh\(\);\s*onRedeemed\?\.\(\);/);
  // a refused code and a discount code refresh nothing
  assert.equal(box.split("router.refresh()").length - 1, 1);
  assert.equal(box.split("onRedeemed?.()").length - 1, 1);
});

test("C-13: billing keeps the plain box (router.refresh re-renders that server page)", () => {
  assert.match(read("../../app/dashboard/billing/page.tsx"), /<RedeemCodeBox \/>/);
});

// R6-1 (our 12-11 notes): the settings tab's three cards read their own data —
// the plan card (the founder read), the library subscription card and the
// points balance. An activated code re-reads all three, as the wallet does.
test("R6-1: a code activated in settings re-reads the plan, library and points cards", () => {
  const tab = read("../../app/settings/components/tabs/SubscriptionTab.tsx").replace(/\r\n/g, "\n");
  assert.match(tab, /const \{ state: billingRead, reload: reloadBilling \} = useBillingData\(\);/);
  assert.match(tab, /const \[redeemRound, setRedeemRound\] = useState\(0\);/);
  assert.match(tab, /<CurrentPlanCard key=\{`plan-\$\{redeemRound\}`\} /);
  assert.match(tab, /<LibraryGrantStatusCard key=\{`grant-\$\{redeemRound\}`\} /);
  assert.match(tab, /<RedeemCodeBox onRedeemed=\{\(\) => \{ setRedeemRound\(\(n\) => n \+ 1\); reloadBilling\(\); \}\} \/>/);
  assert.doesNotMatch(tab, /<RedeemCodeBox \/>/);
});
