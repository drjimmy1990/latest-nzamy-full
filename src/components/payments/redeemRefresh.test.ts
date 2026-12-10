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

test("C-13: the other hosts keep the plain box", () => {
  for (const rel of ["../../app/dashboard/billing/page.tsx", "../../app/settings/components/tabs/SubscriptionTab.tsx"]) {
    assert.match(read(rel), /<RedeemCodeBox \/>/, rel);
  }
});
