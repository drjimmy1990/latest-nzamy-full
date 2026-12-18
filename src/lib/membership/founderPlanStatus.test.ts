/**
 * founderPlanStatus.test.ts — release 30 track A, item 6: «عميل مؤسس» /
 * «شركة مؤسسة» comes from the server's seat row only, while the status runs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { founderPlanStatusFromApi, founderPlanStatusOf } from "./founderPlanStatus.ts";
import { individualTopupButtons } from "../payments/individualTopup.ts";

const NOW = new Date("2027-12-20T00:00:00Z");
const seat = (over: Record<string, unknown> = {}) => ({ campaign_id: "client-founder-2026", status: "active", ends_at: "2027-12-31T00:00:00Z", ...over });
const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the badge: an active seat until its year and the grace end; never the lawyer's seat, a held or a lapsed one", () => {
  assert.deepEqual(founderPlanStatusOf([seat()], NOW), { campaignId: "client-founder-2026", labelAr: "عميل مؤسس", labelEn: "Founding client", endsAt: "2027-12-31T00:00:00Z" });
  assert.equal(founderPlanStatusOf([seat({ campaign_id: "business-founder-2026" })], NOW)?.labelAr, "شركة مؤسسة");
  assert.ok(founderPlanStatusOf([seat({ ends_at: "2027-12-14T00:00:00Z" })], NOW), "inside the grace");
  assert.equal(founderPlanStatusOf([seat({ ends_at: "2027-12-13T00:00:00Z" })], NOW), null, "the grace ended, even before the daily job ran");
  for (const s of ["reserved", "lapsed", "released", "revoked", "pending_verification"]) assert.equal(founderPlanStatusOf([seat({ status: s })], NOW), null, s);
  assert.equal(founderPlanStatusOf([seat({ campaign_id: "founder-2026" })], NOW), null);
  for (const v of [null, undefined, {}, [null], []]) assert.equal(founderPlanStatusOf(v, NOW), null);
});

test("the browser shows only what the server named; a label it does not know is not a badge", () => {
  const body = { status: { campaignId: "client-founder-2026", labelAr: "x", endsAt: "2027-12-31T00:00:00Z" }, discountBps: 1500 };
  assert.deepEqual(founderPlanStatusFromApi(body), {
    status: { campaignId: "client-founder-2026", labelAr: "عميل مؤسس", labelEn: "Founding client", endsAt: "2027-12-31T00:00:00Z" },
    discountBps: 1500,
  });
  for (const bad of [null, {}, { status: "client-founder-2026" }, { status: { campaignId: "founder-2026" } }, { error: "x" }]) {
    assert.deepEqual(founderPlanStatusFromApi(bad), { status: null, discountBps: 0 });
  }
  assert.equal(founderPlanStatusFromApi({ ...body, discountBps: 20000 }).discountBps, 0);
});

test("the route: the session's own rows, its own id, never cached, a failed read is a 503 and not «not a founder»", () => {
  const route = src("app/api/v1/membership/founder/plan/route.ts");
  assert.match(route, /requireApiUser\(supabase/);
  assert.match(route, /\.eq\("user_id", auth\.user\.id\)/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(route, /status: 503/);
  assert.doesNotMatch(route, /request\.|searchParams|req\.json/, "nothing is taken from the browser");
});

test("the badge stands beside the name on the client home, the company home and the current plan", () => {
  for (const p of ["app/dashboard/client/page.tsx", "app/dashboard/business/page.tsx", "components/payments/CurrentPlanCard.tsx"]) {
    assert.match(src(p), /<FounderStatusBadge/, p);
  }
  assert.doesNotMatch(src("components/membership/FounderStatusBadge.tsx"), /user_metadata|localStorage|searchParams/);
});

test("the wallet names the discount checkout really takes: the founder's when it is the bigger one", () => {
  const payments = { disabled: false, provider: "moyasar", loading: false };
  const offers = { bonus: {}, annual: { "ind-ai": { "topup-100": 5, "topup-250": 15 } } } as unknown as Parameters<typeof individualTopupButtons>[2];
  const line = (yearly: boolean, bps: number) => individualTopupButtons(payments, true, offers, yearly, bps).map((b) => b.discountAr);
  assert.deepEqual(line(true, 0), ["خصم ٥٪ لاشتراكك السنوي", "خصم ١٥٪ لاشتراكك السنوي"]);
  assert.deepEqual(line(true, 1500), ["خصم ١٥٪ بصفتك عميلاً مؤسساً", "خصم ١٥٪ لاشتراكك السنوي"], "a tie is the subscriber's, as at checkout");
  assert.deepEqual(line(false, 0), [null, null]);
});

test("review L1: the wallet never shows a founder discount that the bonus takes away at checkout", () => {
  const payments = { disabled: false, provider: "moyasar", loading: false };
  const offers = { bonus: { "topup-100": 20, "topup-250": 20 }, annual: { "ind-ai": { "topup-100": 5, "topup-250": 10 } } } as unknown as Parameters<typeof individualTopupButtons>[2];
  const cards = individualTopupButtons(payments, true, offers, true, 1500).map((b) => [b.discountAr, b.pointsAr.split(" · ")[0]]);
  // 15 % of 250 (37.50) is worth less than the 50 bonus points: the bonus stands, with the subscriber's 10 %
  // 15 % of 100 (15) is worth less than the 20 bonus points: the bonus stands, with the subscriber's 5 %
  assert.deepEqual(cards, [
    ["خصم ٥٪ لاشتراكك السنوي", "١٢٠ نقطة (منها ٢٠ نقطة مكافأة)"],
    ["خصم ١٠٪ لاشتراكك السنوي", "٣٠٠ نقطة (منها ٥٠ نقطة مكافأة)"],
  ]);
  // no bonus: the founder's 15 % stands alone, and the points line has no bonus in it
  const plain = { bonus: {}, annual: { "ind-ai": { "topup-100": 5, "topup-250": 10 } } } as unknown as Parameters<typeof individualTopupButtons>[2];
  assert.deepEqual(individualTopupButtons(payments, true, plain, true, 1500).map((b) => [b.discountAr, b.pointsAr.split(" · ")[0]]), [
    ["خصم ١٥٪ بصفتك عميلاً مؤسساً", "١٠٠ نقطة"],
    ["خصم ١٥٪ بصفتك عميلاً مؤسساً", "٢٥٠ نقطة"],
  ]);
  // a small bonus loses to the founder's 15 %: the card drops the bonus points it would not give
  const small = { bonus: { "topup-250": 4 }, annual: {} } as unknown as Parameters<typeof individualTopupButtons>[2];
  assert.deepEqual(individualTopupButtons(payments, true, small, false, 1500).map((b) => [b.discountAr, b.pointsAr.split(" · ")[0]])[1], ["خصم ١٥٪ بصفتك عميلاً مؤسساً", "٢٥٠ نقطة"]);
});

test("every reader of founder_seats names its campaign, or an order: a client's seat never counts as a lawyer founder's", () => {
  const readers = [
    "app/api/ai/_founderToolMember.ts", "app/api/v1/admin/founder/overview/route.ts", "app/api/v1/admin/founder/test-seats/route.ts",
    "app/api/v1/admin/memo-usage/route.ts", "app/api/v1/cron/founder-renewal-notice/route.ts", "app/api/v1/cron/library-trial-followups/route.ts",
    "app/api/v1/library/trial/route.ts", "app/api/v1/membership/founder/route.ts", "lib/campaigns/campaignLadderServer.ts",
    "lib/founder/founderInvitesServer.ts", "lib/membership/founderVerification.ts", "lib/offers/offersServer.ts", "lib/payments/founderDiscount.ts",
    "lib/payments/grantPurchase.ts", "lib/payments/refundEvidence.ts",
  ];
  for (const p of readers) {
    const parts = src(p).split(/from\(["']founder_seats["']\)/).slice(1);
    assert.ok(parts.length > 0, p);
    for (const q of parts) assert.match(q.split(";")[0], /campaign_id["'],|["']order_id["'],/, p);
  }
});
