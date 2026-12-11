/**
 * l28 Track O (owner package 6 Dec 2026, section ٥ + the 3-stage HTML spec):
 * the /laws-offer stage, from the one stored start
 * (platform_settings.laws_offer_stage1_starts_at). The SQL twin
 * public.laws_offer_stage_at is held to the SAME boundaries by
 * supabase/tests/rls/l28_laws_offer.test.sql.
 *
 * l30 (owner package v3, 11 Dec 2026, item 5): the stages follow explicit
 * instants — the paid150 start (= the free end) and the paid300 start, two
 * more platform_settings keys. No paid300 start = paid150 with no end: never
 * an automatic 300. lawsOfferStageBetween's twin is
 * public.laws_offer_stage_between (20270107_30), pinned row for row by
 * src/app/l30-lawyer30-dates.test.ts.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/campaigns/lawsOfferStage.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  LAWS_OFFER_FREE_DAYS,
  LAWS_OFFER_PAID150_UNTIL_DAY,
  LAWS_OFFER_STAGE1_SETTING_KEY,
  LAWS_OFFER_STAGE2_SETTING_KEY,
  LAWS_OFFER_STAGE3_SETTING_KEY,
  LAWS_OFFER_STAGE_SETTING_KEYS,
  isPaidStage,
  lawsOfferStageAt,
  lawsOfferStageBetween,
  lawsOfferStageFromSetting,
  lawsOfferStageSettingsFromRows,
  parseLawsOfferStageReply,
  parseStage1Start,
} from "./lawsOfferStage.ts";

const at = (iso: string) => new Date(iso);

test("the setting key and the windows are the plan's", () => {
  assert.equal(LAWS_OFFER_STAGE1_SETTING_KEY, "laws_offer_stage1_starts_at");
  assert.equal(LAWS_OFFER_FREE_DAYS, 10);
  assert.equal(LAWS_OFFER_PAID150_UNTIL_DAY, 40);
});

test("l30: the paid150 and paid300 starts are two more keys, read together with the stage-1 start", () => {
  assert.equal(LAWS_OFFER_STAGE2_SETTING_KEY, "laws_offer_stage2_starts_at");
  assert.equal(LAWS_OFFER_STAGE3_SETTING_KEY, "laws_offer_stage3_starts_at");
  assert.deepEqual([...LAWS_OFFER_STAGE_SETTING_KEYS], [
    "laws_offer_stage1_starts_at",
    "laws_offer_stage2_starts_at",
    "laws_offer_stage3_starts_at",
  ]);
});

test("legacy: no stored start (absent, null, empty, not a timestamp) → everything as today", () => {
  for (const v of [undefined, null, "", "  ", "tomorrow", 123, {}, [], "2026-12-10", "2026-12-10 00:00:00+03", true]) {
    assert.equal(parseStage1Start(v), null, `value ${JSON.stringify(v)}`);
    const s = lawsOfferStageFromSetting(v, at("2026-12-20T00:00:00Z"));
    assert.deepEqual(s, { stage: "legacy", startsAt: null, endsAt: null }, `value ${JSON.stringify(v)}`);
  }
});

test("the stored value is an ISO instant with a zone (what the SQL setter writes)", () => {
  assert.equal(parseStage1Start("2026-12-09T21:00:00.000000Z"), Date.parse("2026-12-10T00:00:00+03:00"));
  assert.equal(parseStage1Start("2026-12-10T00:00:00+03:00"), Date.parse("2026-12-09T21:00:00Z"));
  assert.equal(parseStage1Start("2026-12-10T00:00:00"), null, "no zone → refused (never the server's local time)");
});

// The owner's start (coordinator, 7 Dec 2026, corrected): stage 1 starts 2026-12-10 00:00 Riyadh.
const OWNER_START = "2026-12-09T21:00:00.000000Z";

test("the owner's start alone (no paid150 / paid300 key): free until start + 10 days, then paid150 with no end — never an automatic paid300 (l30)", () => {
  const s = (iso: string) => lawsOfferStageFromSetting(OWNER_START, at(iso));
  const free = { stage: "free", startsAt: "2026-12-09T21:00:00.000Z", endsAt: "2026-12-19T21:00:00.000Z" };
  // before the start (the key is set a day or two early): already free, counting to start + 10 days
  assert.deepEqual(s("2026-12-07T12:00:00+03:00"), free);
  assert.deepEqual(s("2026-12-09T23:59:59.999+03:00"), free);
  // free
  assert.deepEqual(s("2026-12-10T00:00:00+03:00"), free);
  assert.equal(s("2026-12-19T23:59:59.999+03:00").stage, "free");
  // paid150 — exactly +10 days, and no end while no paid300 start is set
  const paid150 = { stage: "paid150", startsAt: "2026-12-09T21:00:00.000Z", endsAt: null };
  assert.deepEqual(s("2026-12-20T00:00:00+03:00"), paid150);
  assert.deepEqual(s("2027-01-19T00:00:00+03:00"), paid150, "the old +40-day boundary moves nothing");
  assert.deepEqual(s("2030-01-01T00:00:00+03:00"), paid150);
});

// ── l30: the owner's decision of 11 Dec 2026 (package v3, item 5) ────────────

const DECISION = { stage1: OWNER_START, stage2: "2026-12-31T21:00:00.000000Z", stage3: null };

test("l30 decision: free until 31 Dec 2026 (end 2027-01-01 00:00 +03), paid150 from 1 Jan 2027 with no end, no paid300", () => {
  const s = (iso: string) => lawsOfferStageFromSetting(DECISION, at(iso));
  const free = { stage: "free", startsAt: "2026-12-09T21:00:00.000Z", endsAt: "2026-12-31T21:00:00.000Z" };
  assert.deepEqual(s("2026-12-20T00:00:00+03:00"), free, "20 Dec is no longer an end");
  assert.deepEqual(s("2026-12-25T00:00:00+03:00"), free);
  assert.deepEqual(s("2026-12-31T23:59:59.999+03:00"), free);
  const paid150 = { stage: "paid150", startsAt: "2026-12-09T21:00:00.000Z", endsAt: null };
  assert.deepEqual(s("2027-01-01T00:00:00+03:00"), paid150);
  assert.deepEqual(s("2027-01-05T00:00:00+03:00"), paid150);
  assert.deepEqual(s("2027-06-01T00:00:00+03:00"), paid150, "still paid150 while paid300 is null");
});

test("l30: once the admin sets paid300 (2027-02-01 00:00 +03), paid150 ends there and paid300 follows", () => {
  const set = { ...DECISION, stage3: "2027-01-31T21:00:00.000000Z" };
  const s = (iso: string) => lawsOfferStageFromSetting(set, at(iso));
  assert.deepEqual(s("2027-01-05T00:00:00+03:00"), { stage: "paid150", startsAt: "2026-12-09T21:00:00.000Z", endsAt: "2027-01-31T21:00:00.000Z" });
  assert.equal(s("2027-01-31T23:59:59.999+03:00").stage, "paid150");
  assert.deepEqual(s("2027-02-01T00:00:00+03:00"), { stage: "paid300", startsAt: "2026-12-09T21:00:00.000Z", endsAt: null });
  assert.equal(s("2027-02-02T00:00:00+03:00").stage, "paid300");
});

test("l30: unreadable paid150 / paid300 values count as unset; an empty stage-1 start is legacy whatever the others say", () => {
  for (const bad of [undefined, null, "", "2027-01-01", "2027-01-01 00:00:00+03", 5, {}, []]) {
    const s = lawsOfferStageFromSetting({ stage1: OWNER_START, stage2: bad, stage3: bad }, at("2026-12-25T00:00:00+03:00"));
    assert.deepEqual(s, { stage: "paid150", startsAt: "2026-12-09T21:00:00.000Z", endsAt: null }, JSON.stringify(bad));
  }
  for (const v of [undefined, null, "nope"]) {
    assert.deepEqual(lawsOfferStageFromSetting({ ...DECISION, stage1: v }, at("2026-12-25T00:00:00+03:00")), { stage: "legacy", startsAt: null, endsAt: null });
  }
});

test("lawsOfferStageSettingsFromRows: platform_settings rows (key, value) → the three raw values; anything else reads as unset", () => {
  assert.deepEqual(
    lawsOfferStageSettingsFromRows([
      { key: "laws_offer_stage3_starts_at", value: null },
      { key: "laws_offer_stage1_starts_at", value: OWNER_START },
      { key: "other", value: "x" },
      { key: "laws_offer_stage2_starts_at", value: "2026-12-31T21:00:00.000000Z" },
    ]),
    DECISION,
  );
  assert.deepEqual(lawsOfferStageSettingsFromRows([{ key: "laws_offer_stage1_starts_at", value: OWNER_START }]), {
    stage1: OWNER_START,
    stage2: undefined,
    stage3: undefined,
  });
  for (const v of [null, undefined, "x", {}, [null, 1, "a"]]) {
    assert.deepEqual(lawsOfferStageSettingsFromRows(v), { stage1: undefined, stage2: undefined, stage3: undefined }, JSON.stringify(v));
  }
});

test("lawsOfferStageBetween: the pure twin — null paid150 start = start + 10 days; null paid300 start = no paid300", () => {
  const S = Date.parse("2026-12-10T00:00:00+03:00");
  const E = Date.parse("2027-01-01T00:00:00+03:00");
  const T = Date.parse("2027-02-01T00:00:00+03:00");
  assert.equal(lawsOfferStageBetween(S, E, null, E - 1).stage, "free");
  assert.equal(lawsOfferStageBetween(S, E, null, E).stage, "paid150");
  assert.equal(lawsOfferStageBetween(S, E, T, T - 1).endsAt, new Date(T).toISOString());
  assert.equal(lawsOfferStageBetween(S, E, T, T).stage, "paid300");
  assert.equal(lawsOfferStageBetween(S, null, null, S + 10 * 86_400_000).stage, "paid150");
  assert.equal(lawsOfferStageBetween(S, null, null, S + 10 * 86_400_000 - 1).endsAt, new Date(S + 10 * 86_400_000).toISOString());
  // a paid300 start at or before the free end: free to its end, then straight to 300 (the setter refuses this order)
  assert.equal(lawsOfferStageBetween(S, E, E - 86_400_000, E - 1).stage, "free");
  assert.equal(lawsOfferStageBetween(S, E, E - 86_400_000, E).stage, "paid300");
  assert.equal(lawsOfferStageBetween(null, E, T, E).stage, "legacy");
  assert.equal(lawsOfferStageBetween(Number.NaN, E, T, E).stage, "legacy");
  assert.equal(lawsOfferStageBetween(S, E, T, Number.NaN).stage, "legacy");
});

test("boundaries are whole 24-hour days from the start (Riyadh has no daylight saving); before the start it is already free", () => {
  const start = Date.parse("2027-03-15T13:45:00+03:00");
  const day = 86_400_000;
  assert.equal(lawsOfferStageAt(start, start).stage, "free");
  assert.equal(lawsOfferStageAt(start, start + 10 * day - 1).stage, "free");
  assert.equal(lawsOfferStageAt(start, start + 10 * day).stage, "paid150");
  assert.equal(lawsOfferStageAt(start, start + 40 * day - 1).stage, "paid150");
  assert.equal(lawsOfferStageAt(start, start + 40 * day).stage, "paid300");
  assert.deepEqual(lawsOfferStageAt(start, start - 365 * day), { stage: "free", startsAt: new Date(start).toISOString(), endsAt: new Date(start + 10 * day).toISOString() });
  assert.equal(lawsOfferStageAt(null, start).stage, "legacy");
  assert.equal(lawsOfferStageAt(Number.NaN, start).stage, "legacy");
  assert.equal(lawsOfferStageAt(start, Number.NaN).stage, "legacy");
});

test("isPaidStage: only the two paid stages", () => {
  assert.equal(isPaidStage("paid150"), true);
  assert.equal(isPaidStage("paid300"), true);
  assert.equal(isPaidStage("free"), false);
  assert.equal(isPaidStage("legacy"), false);
  assert.equal(isPaidStage(null), false);
});

test("parseLawsOfferStageReply: the stage API's answer read defensively in the browser", () => {
  const ok = { stage: "paid150", endsAt: "2027-01-18T21:00:00.000Z", net: 15000, vatPercent: 15, total: 17250, serverNow: "2026-12-21T09:00:00.000Z" };
  assert.deepEqual(parseLawsOfferStageReply(ok), ok);
  assert.deepEqual(parseLawsOfferStageReply({ ...ok, stage: "paid300", endsAt: null, net: 30000, total: 34500 }), { ...ok, stage: "paid300", endsAt: null, net: 30000, total: 34500 });
  assert.deepEqual(parseLawsOfferStageReply({ ...ok, vatPercent: 0, total: 15000 }), { ...ok, vatPercent: 0, total: 15000 });
  for (const bad of [null, [], "x", { ...ok, stage: "paid200" }, { ...ok, net: -1 }, { ...ok, total: 1.5 }, { ...ok, endsAt: "nope" }, { ...ok, serverNow: null }, { ...ok, vatPercent: 7 }, { ...ok, endsAt: 5 }]) {
    assert.equal(parseLawsOfferStageReply(bad), null, JSON.stringify(bad));
  }
  // l30: paid150 has no end while no paid300 start is set
  assert.deepEqual(parseLawsOfferStageReply({ ...ok, endsAt: null }), { ...ok, endsAt: null });
  assert.equal(parseLawsOfferStageReply({ ...ok, stage: "paid300", endsAt: "2027-02-01T00:00:00.000Z", net: 30000, total: 34500 }), null, "paid300 never has an end");
  // free has an end, legacy has none
  assert.equal(parseLawsOfferStageReply({ ...ok, stage: "free", endsAt: null, net: 0, total: 0 }), null);
  assert.deepEqual(parseLawsOfferStageReply({ ...ok, stage: "legacy", endsAt: null, net: 0, total: 0 }), { ...ok, stage: "legacy", endsAt: null, net: 0, total: 0 });
});

// ── fix round 1 (review I3): the stage is the single source of truth for the LAWYER30 row ──

test("libraryTrialRowForStage: in paid150 / paid300 the LAWYER30 row reads as not active whatever it says; free and legacy as it is", async () => {
  const { libraryTrialRowForStage, activeLibraryTrialView, libraryTrialCampaignOpen } = await import("../library/libraryTrialCore.ts");
  const { libraryTrialFromRow } = await import("./libraryTrialOffer.ts");
  // a stray re-run of 20261224_10 after the switch: the row is open again until 31 Jan
  const row = {
    id: "c1",
    slug: "library_30d_launch_v3",
    coupon_code: "LAWYER30",
    plan_ref: "lib-m1",
    trial_days: 30,
    fallback_ai_points: 25,
    starts_at: "2026-11-30T21:00:00.000Z",
    ends_at: "2027-01-31T20:59:59.000Z",
    max_redemptions: null,
    is_active: true,
  };
  const now = at("2026-12-25T09:00:00.000Z");
  for (const stage of ["paid150", "paid300"] as const) {
    const closed = libraryTrialRowForStage(row, stage);
    assert.equal(closed.is_active, false, stage);
    assert.equal(libraryTrialCampaignOpen(closed, now), false, stage);
    assert.equal(activeLibraryTrialView(closed, now).active, false, stage);
    assert.equal(libraryTrialFromRow(closed, now.getTime())?.state, "ended", stage);
    assert.equal(row.is_active, true, "the input row is never mutated");
  }
  for (const stage of ["free", "legacy"] as const) {
    assert.equal(libraryTrialRowForStage(row, stage), row, stage);
    assert.equal(libraryTrialFromRow(libraryTrialRowForStage(row, stage), now.getTime())?.state, "live", stage);
  }
  assert.equal(libraryTrialRowForStage(null, "paid150"), null);
});
