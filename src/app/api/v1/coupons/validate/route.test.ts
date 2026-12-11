/**
 * route.test.ts — POST /api/v1/coupons/validate, the code box's PREVIEW on
 * /checkout, for the exact case the owner re-tests (owner package 12-11, file
 * 06, first row; L-23): LAWYER30 on the «إدارة المكتب» (lawyer-pro) ANNUAL
 * checkout. On 11 Dec he saw the generic «كود الخصم لا ينطبق على هذا المنتج»
 * with no product and no link — before the Step-2 deploy.
 *
 * The route imports next/server and the Supabase server client, so it cannot
 * run under `node --test` (the neighbouring route tests read the source). Its
 * campaign branch is pinned here from source — the campaign is looked up
 * BEFORE the ordinary coupons, and its preview gets the route's own named
 * refusal — and then that branch is executed with the arguments the route
 * builds: parseCheckoutBody / normalizeCouponCode on the body, quote() for the
 * listed net, the buyer's user_type, trialWrongPlaceReply(row).body. The
 * literal reply is asserted, and that the client form shows its link
 * (MoyasarCheckout.safeLink) and a page answers it.
 * The START of the payment is in ../../payments/checkout/lawyer30WrongPlace.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseCheckoutBody } from "../../../../../lib/payments/checkoutRules.ts";
import { COUPON_NOT_FOR_ITEM_AR, normalizeCouponCode } from "../../../../../lib/payments/couponRules.ts";
import { quote, vatPercentFor } from "../../../../../lib/payments/catalog.ts";
import { trialWrongPlaceReply } from "../../../../../lib/payments/couponWrongPlace.ts";
import { libraryTrialPreview, type LibraryTrialCampaignRow } from "../../../../../lib/library/libraryTrialCore.ts";

const SRC = join(import.meta.dirname, "..", "..", "..", "..", "..");
const read = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8").replace(/\r\n/g, "\n");
/** Comment lines dropped, so prose never satisfies a rule about code. */
function codeOnly(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}
const route = codeOnly(read("app", "api", "v1", "coupons", "validate", "route.ts"));
const post = route.slice(route.indexOf("export async function POST("));

/** The owner's test day. */
const NOW = new Date("2026-12-11T09:00:00.000Z");

/** The live LAWYER30 row as the lead read it: lib-m1, 30 days, [1 Dec, 20 Dec) Riyadh. */
const LAWYER30: LibraryTrialCampaignRow = {
  id: "00000000-0000-0000-0000-0000000l3030",
  slug: "lawyer30",
  coupon_code: "LAWYER30",
  plan_ref: "lib-m1",
  trial_days: 30,
  fallback_ai_points: 25,
  starts_at: "2026-11-30T21:00:00.000Z",
  ends_at: "2026-12-19T21:00:00.000Z",
  max_redemptions: null,
  is_active: true,
};

/** What the code box must render: the literal strings. */
const EXPECTED = {
  error: "هذا الكود لا ينطبق على هذا المنتج، وهو مخصّص لـ«المكتبة القانونية — شهري». لم يُستهلك الكود، ويمكنك استخدامه هناك.",
  code: "coupon_wrong_place",
  href: "/checkout?item=lib-m1&billing=once&coupon=LAWYER30",
  hrefLabel: "اذهب إلى «المكتبة القانونية — شهري»",
};

test("L-23 wiring: the route answers a campaign code by the campaign's preview, BEFORE the ordinary coupons, with its own named refusal", () => {
  const lookup = post.indexOf("const trial = await findLibraryTrialCampaign(admin, code);");
  const ordinary = post.indexOf("validateCouponWith(");
  assert.ok(lookup > -1 && ordinary > lookup, "the campaign first");
  const branch = post.slice(lookup, ordinary);
  assert.match(branch, /if \(trial\.row\) \{/);
  assert.match(branch, /const q = quote\(parsed\.itemId, parsed\.billing, undefined, now, vatPercentFor\(vatRegistered\)\);/);
  assert.match(
    branch,
    /libraryTrialPreview\(trial\.row, \{\s*itemId: parsed\.itemId,\s*billing: parsed\.billing,\s*userType: typeof userType === "string" \? userType : null,\s*listNet: q\.ok \? q\.netHalalas : null,\s*now,\s*notForItem: trialWrongPlaceReply\(trial\.row\)\.body,\s*\}\);/,
  );
  assert.match(branch, /return reply\(preview\.body, preview\.status\);/, "the preview's body and status as they are");
  // the body: the normalised code, the parsed item and billing
  assert.match(post, /const code = normalizeCouponCode\(body\.code\);/);
  assert.match(post, /const parsed = parseCheckoutBody\(\{ itemId: body\.itemId, billing: body\.billing \}\);/);
});

test("L-23 (owner 12-11): LAWYER30 previewed on the «إدارة المكتب» annual checkout → 400 naming «المكتبة القانونية — شهري», a link to the lib-m1 checkout with the code kept, and its label", () => {
  for (const typed of ["LAWYER30", "lawyer30"]) {
    // what the route builds from the box's request
    const code = normalizeCouponCode(typed);
    assert.equal(code, "LAWYER30");
    const parsed = parseCheckoutBody({ itemId: "lawyer-pro", billing: "yearly" });
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    const q = quote(parsed.itemId, parsed.billing, undefined, NOW, vatPercentFor(true));
    for (const userType of ["lawyer", "individual", null]) {
      const preview = libraryTrialPreview(LAWYER30, {
        itemId: parsed.itemId,
        billing: parsed.billing,
        userType,
        listNet: q.ok ? q.netHalalas : null,
        now: NOW,
        notForItem: trialWrongPlaceReply(LAWYER30).body,
      });
      assert.deepEqual(preview, { status: 400, body: EXPECTED }, `${typed} / ${userType}`);
      assert.notEqual(preview.body.error, COUPON_NOT_FOR_ITEM_AR, "never the generic sentence");
    }
  }
});

test("L-23: the code box shows that link (MoyasarCheckout.safeLink accepts it) and /checkout answers it", () => {
  const form = read("components", "payments", "MoyasarCheckout.tsx");
  assert.match(form, /if \(!\/\^\\\/\[a-z0-9\/\?=&_-\]\*\$\/i\.test\(href\) \|\| href\.startsWith\("\/\/"\)\) return null;/, "the guard this test mirrors");
  assert.ok(/^\/[a-z0-9/?=&_-]*$/i.test(EXPECTED.href) && !EXPECTED.href.startsWith("//"));
  assert.match(form, /return \{ ok: false, message, link: safeLink\(body\) \};/, "a refused preview keeps the link");
  assert.ok(existsSync(join(SRC, "app", "checkout", "page.tsx")));
});
