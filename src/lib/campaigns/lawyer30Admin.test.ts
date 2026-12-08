/**
 * lawyer30Admin.ts — the LAWYER30 card on /dashboard/admin/offers (owner
 * package 2026-12-07 §١ item 7): how many activated and where the offer stands,
 * read from the campaign's own rows; no second code is ever created.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/campaigns/lawyer30Admin.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lawyer30PhaseView, lawyer30Stats, type Lawyer30RedemptionRow } from "./lawyer30Admin.ts";

const NOW = new Date("2026-12-15T12:00:00Z");
const HOUR = 3_600_000;
const ago = (h: number) => new Date(NOW.getTime() - h * HOUR).toISOString();
const ahead = (h: number) => new Date(NOW.getTime() + h * HOUR).toISOString();

const row = (over: Partial<Lawyer30RedemptionRow>): Lawyer30RedemptionRow => ({
  user_id: "u1",
  grant_id: "g1",
  granted_ends_at: ahead(24 * 20),
  redeemed_at: ago(2),
  followups_stopped_at: null,
  fallback_points: 0,
  ...over,
});

test("counts activations, the running passes, the ended and the revoked ones", () => {
  const s = lawyer30Stats({
    redemptions: [
      row({ user_id: "a", grant_id: "ga" }), // running
      row({ user_id: "b", grant_id: "gb", granted_ends_at: ago(1) }), // ran out
      row({ user_id: "c", grant_id: "gc" }), // revoked by an admin
      row({ user_id: "d", grant_id: null }), // grant row gone: not running
    ],
    revokedGrantIds: new Set(["gc"]),
    claims: [],
    testIds: new Set(),
    now: NOW,
  });
  assert.equal(s.activated, 4);
  assert.equal(s.activeNow, 1);
  assert.equal(s.ended, 2);
  assert.equal(s.revoked, 1);
});

test("the last 24 hours and 7 days, the fallback points and the stopped follow-ups", () => {
  const s = lawyer30Stats({
    redemptions: [
      row({ user_id: "a", redeemed_at: ago(3), fallback_points: 25 }),
      row({ user_id: "b", redeemed_at: ago(30), followups_stopped_at: ago(1) }),
      row({ user_id: "c", redeemed_at: ago(24 * 8) }),
    ],
    revokedGrantIds: new Set(),
    claims: [],
    testIds: new Set(),
    now: NOW,
  });
  assert.equal(s.last24h, 1);
  assert.equal(s.last7d, 2);
  assert.equal(s.withFallbackPoints, 1);
  assert.equal(s.followupsStopped, 1);
});

test("test accounts are left out of every count and counted apart", () => {
  const s = lawyer30Stats({
    redemptions: [row({ user_id: "t1" }), row({ user_id: "real" })],
    revokedGrantIds: new Set(),
    claims: [
      { user_id: "t1", stage: "free" },
      { user_id: "real", stage: "free" },
      { user_id: "buyer", stage: "paid150" },
      { user_id: "t1", stage: "paid300" },
    ],
    testIds: new Set(["t1"]),
    now: NOW,
  });
  assert.equal(s.activated, 1);
  assert.equal(s.activeNow, 1);
  assert.equal(s.testExcluded, 1);
  assert.deepEqual(s.claimsByStage, { legacy: 0, free: 1, paid150: 1, paid300: 0 });
});

test("an unknown claim stage and unreadable dates count nowhere they cannot be placed", () => {
  const s = lawyer30Stats({
    redemptions: [row({ redeemed_at: "not a date", granted_ends_at: "nope" })],
    revokedGrantIds: new Set(),
    claims: [{ user_id: "x", stage: "gold" }],
    testIds: new Set(),
    now: NOW,
  });
  assert.equal(s.activated, 1);
  assert.equal(s.activeNow, 0);
  assert.equal(s.ended, 1);
  assert.equal(s.last24h, 0);
  assert.equal(s.last7d, 0);
  assert.deepEqual(s.claimsByStage, { legacy: 0, free: 0, paid150: 0, paid300: 0 });
});

const CAMPAIGN = {
  slug: "library_30d_launch_v3",
  couponCode: "LAWYER30",
  startsAt: "2026-12-09T21:00:00Z",
  endsAt: "2026-12-19T21:00:00Z", // 20 Dec 00:00 Riyadh, exclusive
  trialDays: 30,
};

test("the code's availability is shown apart from the offer's stage; exclusive ends name the day before", () => {
  const v = lawyer30PhaseView(
    { ...CAMPAIGN, state: "live" },
    { stage: "free", startsAt: "2026-12-09T21:00:00Z", endsAt: "2026-12-19T21:00:00Z" },
  );
  assert.match(v.codeAr, /LAWYER30/);
  assert.match(v.codeAr, /متاح للتفعيل/);
  assert.match(v.codeAr, /١٩ ديسمبر ٢٠٢٦/);
  assert.doesNotMatch(v.codeAr, /٢٠ ديسمبر/);
  assert.match(v.stageAr, /مجانية/);
  assert.match(v.stageAr, /١٩ ديسمبر ٢٠٢٦/);
  assert.match(v.stageAr, /١٥٠/);
  assert.equal(v.codeOpen, true);
});

test("before the start, after the end, in the paid stages, and with no campaign row", () => {
  assert.match(
    lawyer30PhaseView({ ...CAMPAIGN, state: "pre" }, { stage: "free", startsAt: CAMPAIGN.startsAt, endsAt: CAMPAIGN.endsAt }).codeAr,
    /يبدأ/,
  );
  const paid = lawyer30PhaseView(
    { ...CAMPAIGN, state: "ended" },
    { stage: "paid150", startsAt: CAMPAIGN.startsAt, endsAt: "2027-01-18T21:00:00Z" },
  );
  assert.match(paid.codeAr, /لا يُقبل/);
  assert.equal(paid.codeOpen, false);
  assert.match(paid.stageAr, /١٥٠/);
  assert.match(paid.stageAr, /٣٠٠/);
  assert.match(paid.stageAr, /١٨ يناير ٢٠٢٧/);
  assert.match(lawyer30PhaseView(null, { stage: "paid300", startsAt: CAMPAIGN.startsAt, endsAt: null }).stageAr, /٣٠٠/);
  assert.match(lawyer30PhaseView(null, { stage: "legacy", startsAt: null, endsAt: null }).codeAr, /غير مُعدّة/);
  assert.match(lawyer30PhaseView(null, { stage: "legacy", startsAt: null, endsAt: null }).stageAr, /لم يُحدَّد/);
});
