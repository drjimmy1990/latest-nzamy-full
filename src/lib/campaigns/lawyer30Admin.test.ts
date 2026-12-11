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
  fallback_points: 0,
  ...over,
});

const live = { endsAt: ahead(24 * 20), revoked: false };

test("counts activations, the running passes, the ended and the revoked ones", () => {
  const s = lawyer30Stats({
    redemptions: [
      row({ user_id: "a", grant_id: "ga" }), // running
      row({ user_id: "b", grant_id: "gb", granted_ends_at: ago(1) }), // ran out
      row({ user_id: "c", grant_id: "gc" }), // revoked by an admin
      row({ user_id: "d", grant_id: null }), // grant row gone: not running
    ],
    grants: new Map([
      ["ga", live],
      ["gb", { endsAt: ago(1), revoked: false }],
      ["gc", { endsAt: ahead(24 * 20), revoked: true }],
    ]),
    claims: [],
    testIds: new Set(),
    now: NOW,
  });
  assert.equal(s.activated, 4);
  assert.equal(s.activeNow, 1);
  assert.equal(s.ended, 2);
  assert.equal(s.revoked, 1);
});

test("review m1: a pass's end is the grant's current end, not the one written at activation", () => {
  const s = lawyer30Stats({
    redemptions: [
      row({ user_id: "a", grant_id: "short", granted_ends_at: ahead(24 * 20) }), // an admin shortened it: over
      row({ user_id: "b", grant_id: "long", granted_ends_at: ago(2) }), // an admin extended it: running
      row({ user_id: "c", grant_id: "gone" }), // grant row deleted: not running
    ],
    grants: new Map([
      ["short", { endsAt: ago(1), revoked: false }],
      ["long", { endsAt: ahead(24 * 5), revoked: false }],
    ]),
    claims: [],
    testIds: new Set(),
    now: NOW,
  });
  assert.equal(s.activeNow, 1);
  assert.equal(s.ended, 2);
  assert.equal(s.revoked, 0);
});

test("the last 24 hours and 7 days, and the fallback points", () => {
  const s = lawyer30Stats({
    redemptions: [
      row({ user_id: "a", redeemed_at: ago(3), fallback_points: 25 }),
      row({ user_id: "b", redeemed_at: ago(30) }),
      row({ user_id: "c", redeemed_at: ago(24 * 8) }),
    ],
    grants: new Map([["g1", live]]),
    claims: [],
    testIds: new Set(),
    now: NOW,
  });
  assert.equal(s.last24h, 1);
  assert.equal(s.last7d, 2);
  assert.equal(s.withFallbackPoints, 1);
  assert.equal("followupsStopped" in s, false); // nothing writes followups_stopped_at: no number that is always 0
});

test("test accounts are left out of every count and counted apart", () => {
  const s = lawyer30Stats({
    redemptions: [row({ user_id: "t1" }), row({ user_id: "real" })],
    grants: new Map([["g1", live]]),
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
  assert.equal(s.claimedFree, 1);
});

test("review I3: a claim written before the stages were switched on (legacy) is a free claim by the code", () => {
  const s = lawyer30Stats({
    redemptions: [],
    grants: new Map(),
    claims: [
      { user_id: "early", stage: "legacy" },
      { user_id: "later", stage: "free" },
      { user_id: "buyer", stage: "paid300" },
    ],
    testIds: new Set(),
    now: NOW,
  });
  assert.equal(s.claimedFree, 2);
  assert.equal(s.claimsByStage.paid300, 1);
});

test("an unknown claim stage and unreadable dates count nowhere they cannot be placed", () => {
  const s = lawyer30Stats({
    redemptions: [row({ redeemed_at: "not a date", granted_ends_at: "nope" })],
    grants: new Map([["g1", { endsAt: "nope", revoked: false }]]),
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
  // l30 (owner package v3 12-11): paid150 with no paid300 date set — no end, no promise of «ثم ٣٠٠»
  const open150 = lawyer30PhaseView(null, { stage: "paid150", startsAt: CAMPAIGN.startsAt, endsAt: null }).stageAr;
  assert.match(open150, /^المرحلة الحالية: .*١٥٠/);
  assert.match(open150, /، ولم يُحدَّد بعد موعد الانتقال إلى .*٣٠٠/);
  assert.doesNotMatch(open150, /حتى|، ثم /);
  assert.match(lawyer30PhaseView(null, { stage: "paid300", startsAt: CAMPAIGN.startsAt, endsAt: null }).stageAr, /٣٠٠/);
  assert.match(lawyer30PhaseView(null, { stage: "legacy", startsAt: null, endsAt: null }).codeAr, /غير مُعدّة/);
  assert.match(lawyer30PhaseView(null, { stage: "legacy", startsAt: null, endsAt: null }).stageAr, /لم يُحدَّد/);
});
