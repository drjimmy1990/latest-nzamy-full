/**
 * campaignLadder.test.ts — the staged offers of the lawyer dashboard (owner
 * package v3, N-07 / priority #19): the pure ladder, its view, its wire
 * reader, and the popup / founder-notice rules.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/campaigns/campaignLadder.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  FOUNDER_STEP_KEY,
  LADDER_ENDPOINT,
  LAWYER_LADDER,
  LIBRARY_SUBSCRIBE_AR,
  LIBRARY_SUBSCRIBE_HREF,
  WELCOME_STEP_KEY,
  WELCOME_STEP_TITLE_AR,
  buildLadder,
  ladderHoldsPopup,
  ladderOwnsFounder,
  ladderView,
  parseLadderReply,
  visibleLadderItems,
  welcomeOfferFactsFromRows,
  type LadderFacts,
  type LadderReply,
  type LadderStep,
} from "./campaignLadder.ts";
import {
  LAWS_OFFER_FREE_NOW_AR,
  LAWS_OFFER_PENDING_AR,
  LAWS_OFFER_VERIFY_AR,
  LAWS_OFFER_VERIFY_PENDING_AR,
  type LawsOfferGate,
} from "./lawsOfferCheckout.ts";
import { lawsOfferStageBetween } from "./lawsOfferStage.ts";
import { FREE_ACTIVATE_CTA_AR, FREE_ACTIVATE_CTA_FOUNDER_AR } from "./lawsOfferV4.ts";
import { ARTICLE_18_REFUSAL_AR } from "./libraryTrialOffer.ts";
import {
  LIBRARY_TRIAL_VERIFY_AR,
  LIBRARY_TRIAL_VERIFY_HREF,
  LIBRARY_TRIAL_VERIFY_PENDING_AR,
  type LibraryTrialCampaignRow,
} from "../library/libraryTrialCore.ts";
import { offerMatchesViewer, type CampaignState, type OfferRow, type OfferViewer } from "../offers/offerRules.ts";

// ── fixtures: release 5's live dates ────────────────────────────────────────

const STAGE1 = Date.parse("2026-11-30T21:00:00.000Z");
/** free until the end of 31 Dec 2026 Riyadh = paid150 from 1 Jan 2027 00:00 Riyadh */
const STAGE2 = Date.parse("2026-12-31T21:00:00.000Z");
const DEC_12 = Date.parse("2026-12-12T09:00:00.000Z");

const ROW: LibraryTrialCampaignRow = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "library_30d_launch_v3",
  coupon_code: "LAWYER30",
  plan_ref: "lib-m1",
  trial_days: 30,
  fallback_ai_points: 25,
  starts_at: "2026-11-30T21:00:00.000Z",
  ends_at: "2026-12-31T21:00:00.000Z",
  max_redemptions: null,
  is_active: true,
};

const FOUNDER_ROW: OfferRow = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "founder-2026",
  title: "باقة المحامي المؤسس",
  body: "عضوية المحامي المؤسس السنوية — مقاعد محدودة لمن يوثّق رخصته ويُتم السداد",
  media_url: null,
  media_kind: null,
  cta_label: "اعرف التفاصيل",
  cta_href: "/founder",
  audience_account_types: ["lawyer"],
  audience_verification: "verified",
  exclude_buyers: true,
  plan_ref: "lawyer-founder-2026",
  campaign_id: "founder-2026",
  starts_at: null,
  ends_at: null,
  seats_total: null,
  seats_used: 0,
  priority: 100,
  status: "active",
  dismiss_return_minutes: 4320,
  created_at: "2026-11-28T00:00:00.000Z",
  updated_at: "2026-11-28T00:00:00.000Z",
};

const LIVE: CampaignState = { state: "live", seatsLeft: 40, capacity: 100, endsAtExclusive: "2027-01-31T21:00:00.000Z" };

const VERIFIED: OfferViewer = { audience: "lawyer", verified: true, pendingVerification: false, boughtPlanRefs: new Set(), founderSeat: false };
const PENDING: OfferViewer = { ...VERIFIED, verified: false, pendingVerification: true };
const CONSULTANT: OfferViewer = { ...VERIFIED, audience: "consultant" };

function facts(nowMs: number, over: {
  gate?: LawsOfferGate;
  claimed?: boolean;
  welcomeGrantEndsAt?: string | null;
  libraryOpen?: boolean;
  rows?: LibraryTrialCampaignRow[];
  founderSeat?: boolean;
  vatPercent?: number;
  viewer?: OfferViewer;
  offer?: OfferRow | null;
  campaign?: CampaignState | null;
  counter?: { count: number; cap: number } | null;
} = {}): LadderFacts {
  const stage = lawsOfferStageBetween(STAGE1, STAGE2, null, nowMs);
  return {
    nowMs,
    welcome: {
      gate: over.gate ?? { ok: true, stage: stage.stage },
      stage,
      campaignRows: over.rows ?? [ROW],
      claimed: over.claimed ?? false,
      welcomeGrantEndsAt: over.welcomeGrantEndsAt ?? null,
      libraryOpen: over.libraryOpen ?? false,
      founderSeat: over.founderSeat ?? false,
      vatPercent: over.vatPercent ?? 15,
    },
    founder: {
      offer: over.offer === undefined ? FOUNDER_ROW : over.offer,
      viewer: over.viewer ?? VERIFIED,
      campaign: over.campaign === undefined ? LIVE : over.campaign,
      counter: over.counter ?? null,
    },
  };
}

function ladder(f: LadderFacts): LadderReply {
  const r = buildLadder(f);
  assert.ok(r && r.applies, "the ladder answers");
  return r;
}

const step = (r: LadderReply, key: string): LadderStep => {
  assert.ok(r.applies);
  const s = r.steps.find((x) => x.key === key);
  assert.ok(s, `step ${key}`);
  return s;
};

const strings = (v: unknown): string => JSON.stringify(v);

// ── the registry ────────────────────────────────────────────────────────────

test("the lawyer ladder: step 1 the welcome library offer, step 2 the founder offer, in that order", () => {
  assert.equal(LAWYER_LADDER.length, 2);
  const r = ladder(facts(DEC_12));
  assert.ok(r.applies);
  assert.deepEqual(r.steps.map((s) => s.key), [WELCOME_STEP_KEY, FOUNDER_STEP_KEY]);
  assert.equal(FOUNDER_STEP_KEY, "founder-2026");
  assert.equal(LADDER_ENDPOINT, "/api/v1/campaigns/ladder");
});

// ── step 1: the six states ──────────────────────────────────────────────────

test("step 1 eligible (free stage, 12 Dec): LAWYER30 at 0 SAR from the row's own coupon, the dated price-rise line", () => {
  const s = step(ladder(facts(DEC_12)), WELCOME_STEP_KEY);
  assert.equal(s.state, "eligible");
  assert.equal(s.title, WELCOME_STEP_TITLE_AR);
  assert.equal(s.text, LAWS_OFFER_FREE_NOW_AR);
  assert.equal(
    s.note,
    "المرحلة الترحيبية الأولى: سارٍ مجاناً حتى نهاية يوم ٣١ ديسمبر ٢٠٢٦ بتوقيت الرياض — يرتفع السعر بعدها تلقائياً إلى ١٥٠ ر.س + الضريبة",
  );
  assert.deepEqual(s.cta, { label: FREE_ACTIVATE_CTA_AR, href: "/checkout?item=lib-m1&billing=once&coupon=LAWYER30" });
  assert.equal(s.offerId, null);
  // a founder-seat holder gets no free memo credit (20261220_20): the month-only button
  const seat = step(ladder(facts(DEC_12, { founderSeat: true })), WELCOME_STEP_KEY);
  assert.equal(seat.cta?.label, FREE_ACTIVATE_CTA_FOUNDER_AR);
});

test("step 1 step_required: no licence photo → the upload link; photo under review → «قيد المراجعة», no button", () => {
  const none = step(ladder(facts(DEC_12, { gate: { ok: false, error: "license_verification_required", verificationStatus: "none" } })), WELCOME_STEP_KEY);
  assert.equal(none.state, "step_required");
  assert.equal(none.text, LIBRARY_TRIAL_VERIFY_AR);
  assert.deepEqual(none.cta, { label: "ارفع صورة الرخصة الآن", href: LIBRARY_TRIAL_VERIFY_HREF });

  const review = step(ladder(facts(DEC_12, { gate: { ok: false, error: "license_verification_required", verificationStatus: "pending" } })), WELCOME_STEP_KEY);
  assert.equal(review.state, "step_required");
  assert.equal(review.text, LIBRARY_TRIAL_VERIFY_PENDING_AR);
  assert.match(review.text ?? "", /قيد المراجعة/);
  assert.equal(review.cta, null);

  // in the paid stages the same steps say the paid offer's words (lawsOfferCheckout.ts)
  const jan2 = Date.parse("2027-01-02T08:00:00+03:00");
  const paidNone = step(ladder(facts(jan2, { gate: { ok: false, error: "license_verification_required", verificationStatus: "rejected" } })), WELCOME_STEP_KEY);
  assert.equal(paidNone.text, LAWS_OFFER_VERIFY_AR);
  assert.equal(paidNone.cta?.href, LIBRARY_TRIAL_VERIFY_HREF);
  const paidReview = step(ladder(facts(jan2, { gate: { ok: false, error: "license_verification_required", verificationStatus: "pending" } })), WELCOME_STEP_KEY);
  assert.equal(paidReview.text, LAWS_OFFER_VERIFY_PENDING_AR);
  assert.equal(paidReview.cta, null);
});

test("step 1 active: his welcome grant runs → «مفعّل حتى <date>», no button", () => {
  const s = step(
    ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true, welcomeGrantEndsAt: "2027-01-05T10:00:00.000Z", libraryOpen: true })),
    WELCOME_STEP_KEY,
  );
  assert.equal(s.state, "active");
  assert.equal(s.line, "عرض المكتبة الترحيبي مفعّل حتى ٥ يناير ٢٠٢٧");
  assert.equal(s.cta, null);
});

test("step 1 used: claimed once, benefit over → the once-per-lawyer line, never an invite", () => {
  const s = step(ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true })), WELCOME_STEP_KEY);
  assert.equal(s.state, "used");
  assert.equal(s.line, "استفدت من عرض المكتبة الترحيبي من قبل. يُتاح العرض مرة واحدة لكل محامٍ.");
  assert.equal(s.cta, null);
  assert.doesNotMatch(strings(s), /فعّل/);
  // the gate's own «already_claimed» without our claim facts is still `used`, never `eligible`
  const gateOnly = step(ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" } })), WELCOME_STEP_KEY);
  assert.equal(gateOnly.state, "used");
});

test("step 1 ended: the LAWYER30 row closed in the free stage (admin switched it off) → ended, no button, nothing rendered", () => {
  const r = ladder(facts(DEC_12, { rows: [{ ...ROW, is_active: false }] }));
  const s = step(r, WELCOME_STEP_KEY);
  assert.equal(s.state, "ended");
  assert.equal(s.cta, null);
  const v = ladderView(r);
  assert.ok(v);
  assert.equal(v.items.some((i) => i.step.key === WELCOME_STEP_KEY), false);
  // no row at all: not running → ended too, and the licence step is never asked for an offer that is not running
  const noRow = step(ladder(facts(DEC_12, { rows: [], gate: { ok: false, error: "license_verification_required", verificationStatus: "none" } })), WELCOME_STEP_KEY);
  assert.equal(noRow.state, "ended");
  assert.equal(noRow.cta, null);
});

test("step 1 not_eligible: a consultant (Article 18, the gate's rule) gets no LAWYER30 — /laws-offer's own refusal, skipped by the view", () => {
  const r = ladder(facts(DEC_12, { gate: { ok: false, error: "not_advocate_lawyer", userType: "lawyer" }, viewer: CONSULTANT }));
  const s = step(r, WELCOME_STEP_KEY);
  assert.equal(s.state, "not_eligible");
  assert.equal(s.text, ARTICLE_18_REFUSAL_AR);
  assert.equal(s.cta, null);
  // the founder audience follows offerRules exactly: a consultant is its own key
  assert.equal(step(r, FOUNDER_STEP_KEY).state, "not_eligible");
  const v = ladderView(r);
  assert.ok(v);
  assert.equal(v.items.length, 0);
  assert.doesNotMatch(strings(v), /LAWYER30|الشهر المجاني/);
  // nothing current and no library open → the plain paid library link
  assert.deepEqual(v.fallback, { label: LIBRARY_SUBSCRIBE_AR, href: LIBRARY_SUBSCRIBE_HREF });
});

// ── CRITICAL: paid150 is not the end ────────────────────────────────────────

test("a never-claimed verified lawyer on 1–5 Jan 2027 (server clock) is ELIGIBLE at 150, not ended — though the LAWYER30 row closed on 31 Dec", () => {
  const instants = [
    "2027-01-01T00:00:00+03:00",
    "2027-01-01T09:00:00+03:00",
    "2027-01-02T12:00:00+03:00",
    "2027-01-03T18:30:00+03:00",
    "2027-01-04T23:59:59+03:00",
    "2027-01-05T23:59:59+03:00",
  ].map((s) => Date.parse(s));
  for (const t of instants) {
    const r = ladder(facts(t));
    const s = step(r, WELCOME_STEP_KEY);
    assert.equal(s.state, "eligible", new Date(t).toISOString());
    assert.equal(s.cta?.href, "/checkout?item=laws-offer&billing=once");
    assert.match(s.text ?? "", /١٥٠ ر\.س/);
    assert.match(s.cta?.label ?? "", /١٥٠ ر\.س/);
    assert.equal(s.note, "(١٧٢٫٥٠ ر.س شاملة الضريبة ١٥٪) · لمرة واحدة");
    // review: never the undated 300, never the free month's words
    assert.doesNotMatch(strings(s), /٣٠٠|LAWYER30|مجاناً/);
    // fix pass F1: nothing is free any more, so an open founder offer is the CURRENT card and the
    // welcome offer at 150 its secondary line — neither hidden
    const v = ladderView(r);
    assert.deepEqual(v?.items.map((i) => [i.kind, i.step.key]), [["current", FOUNDER_STEP_KEY], ["secondary", WELCOME_STEP_KEY]]);
    assert.equal(v?.items[1]?.step.line, "متاح لحسابك أيضاً: عرض المكتبة الترحيبي");
    assert.equal(v?.items[1]?.step.cta?.label, "اشترك بالعرض الترحيبي (١٥٠ ر.س) الآن");
    // no founder open → the welcome offer at 150 is the current card
    const alone = ladderView(ladder(facts(t, { campaign: { ...LIVE, state: "ended" } as CampaignState })));
    assert.deepEqual(alone?.items.map((i) => [i.kind, i.step.key]), [["current", WELCOME_STEP_KEY]]);
  }
  // the instant before is still the free stage
  const lastFree = step(ladder(facts(Date.parse("2026-12-31T23:59:59+03:00"))), WELCOME_STEP_KEY);
  assert.equal(lastFree.cta?.href, "/checkout?item=lib-m1&billing=once&coupon=LAWYER30");
});

test("paid150 with VAT 0: the bare price, still no 300", () => {
  const s = step(ladder(facts(Date.parse("2027-01-02T08:00:00+03:00"), { vatPercent: 0 })), WELCOME_STEP_KEY);
  assert.equal(s.note, "(المبلغ النهائي ١٥٠٫٠٠ ر.س) · لمرة واحدة");
  assert.doesNotMatch(strings(s), /٣٠٠/);
});

test("a PAID order waiting for its grant → step_required with checkout's own words, no button; an open (unpaid) order reads as eligible", () => {
  const jan2 = Date.parse("2027-01-02T08:00:00+03:00");
  const paid = step(ladder(facts(jan2, { gate: { ok: false, error: "order_pending", orderStatus: "paid", stage: "paid150" } })), WELCOME_STEP_KEY);
  assert.equal(paid.state, "step_required");
  assert.equal(paid.text, LAWS_OFFER_PENDING_AR);
  assert.equal(paid.cta, null);
  const open = step(ladder(facts(jan2, { gate: { ok: false, error: "order_pending", orderStatus: "created", stage: "paid150" } })), WELCOME_STEP_KEY);
  assert.equal(open.state, "eligible");
});

// ── the trial's own grant vs another library ────────────────────────────────

test("active means the TRIAL's grant; a paying subscriber is skipped — never «الشهر المجاني», not even with a licence under review", () => {
  const trial = ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true, welcomeGrantEndsAt: "2027-01-05T10:00:00.000Z", libraryOpen: true }));
  assert.equal(step(trial, WELCOME_STEP_KEY).state, "active");

  for (const gate of [
    { ok: false, error: "library_active" },
    { ok: false, error: "license_verification_required", verificationStatus: "pending" },
  ] as LawsOfferGate[]) {
    const paid = ladder(facts(DEC_12, { gate, libraryOpen: true }));
    const s = step(paid, WELCOME_STEP_KEY);
    assert.equal(s.state, "not_eligible");
    assert.equal(s.reason, "library_open");
    const v = ladderView(paid);
    assert.ok(v);
    assert.equal(v.items.some((i) => i.step.key === WELCOME_STEP_KEY), false);
    assert.doesNotMatch(strings(v), /الشهر المجاني|LAWYER30/);
    // the library is open: no «اشترك في المكتبة» beside it
    assert.equal(v.fallback, null);
  }
});

test("welcomeOfferFactsFromRows: the redemption's grant or the claim's paid order is the welcome grant; any other running grant is another library", () => {
  const now = DEC_12;
  const trialGrant = { id: "g-trial", order_id: null, ends_at: "2027-01-05T10:00:00.000Z" };
  const paidGrant = { id: "g-paid", order_id: "o-1", ends_at: "2027-01-20T10:00:00.000Z" };
  const other = { id: "g-other", order_id: "o-9", ends_at: "2027-06-01T00:00:00.000Z" };
  assert.deepEqual(
    welcomeOfferFactsFromRows({ claim: { redemption_id: "r-1", order_id: null }, redemptions: [{ grant_id: "g-trial", granted_ends_at: trialGrant.ends_at }], grants: [trialGrant] }, now),
    { claimed: true, welcomeGrantEndsAt: trialGrant.ends_at, libraryOpen: true },
  );
  assert.deepEqual(
    welcomeOfferFactsFromRows({ claim: { redemption_id: null, order_id: "o-1" }, redemptions: [], grants: [paidGrant] }, now),
    { claimed: true, welcomeGrantEndsAt: paidGrant.ends_at, libraryOpen: true },
  );
  assert.deepEqual(
    welcomeOfferFactsFromRows({ claim: null, redemptions: [], grants: [other] }, now),
    { claimed: false, welcomeGrantEndsAt: null, libraryOpen: true },
  );
  // a redemption with no claim row (before the backfill) still counts as claimed; its grant ended → used
  assert.deepEqual(
    welcomeOfferFactsFromRows({ claim: null, redemptions: [{ grant_id: "g-old", granted_ends_at: "2026-12-01T00:00:00.000Z" }], grants: [] }, now),
    { claimed: true, welcomeGrantEndsAt: null, libraryOpen: false },
  );
  // a grant whose end has passed on the clock passed in is not running
  assert.deepEqual(
    welcomeOfferFactsFromRows({ claim: { redemption_id: "r-1", order_id: null }, redemptions: [{ grant_id: "g-trial", granted_ends_at: trialGrant.ends_at }], grants: [trialGrant] }, Date.parse("2027-01-06T00:00:00Z")),
    { claimed: true, welcomeGrantEndsAt: null, libraryOpen: false },
  );
});

// ── step 2 and the view ─────────────────────────────────────────────────────

test("the founder offer becomes the current card once step 1 is active, used, ended or not eligible", () => {
  const cases: Array<[string, Parameters<typeof facts>[1]]> = [
    ["active", { gate: { ok: false, error: "already_claimed" }, claimed: true, welcomeGrantEndsAt: "2027-01-05T10:00:00.000Z", libraryOpen: true }],
    ["used", { gate: { ok: false, error: "already_claimed" }, claimed: true }],
    ["ended", { rows: [{ ...ROW, is_active: false }] }],
    ["not_eligible", { gate: { ok: false, error: "library_active" }, libraryOpen: true }],
  ];
  for (const [state, over] of cases) {
    const r = ladder(facts(DEC_12, over));
    assert.equal(step(r, WELCOME_STEP_KEY).state, state);
    const v = ladderView(r);
    assert.ok(v);
    const current = v.items.find((i) => i.kind === "current");
    assert.equal(current?.step.key, FOUNDER_STEP_KEY, state);
    assert.deepEqual(current?.step.cta, { label: "اعرف التفاصيل", href: "/founder" });
    assert.equal(current?.step.title, "باقة المحامي المؤسس");
    assert.equal(current?.step.offerId, FOUNDER_ROW.id);
    assert.equal(v.items.some((i) => i.kind === "secondary"), false);
  }
  // active and used keep their one compact line — after the current card (fix pass R21)
  const usedView = ladderView(ladder(facts(DEC_12, cases[1][1])));
  assert.deepEqual(usedView?.items.map((i) => [i.kind, i.step.key]), [["current", FOUNDER_STEP_KEY], ["line", WELCOME_STEP_KEY]]);
  assert.equal(usedView?.items[1]?.step.line, "استفدت من عرض المكتبة الترحيبي من قبل. يُتاح العرض مرة واحدة لكل محامٍ.");
});

test("never hide a purchase right: while LAWYER30 is current, an open founder offer is a secondary LINE with its link, not a competing card", () => {
  const v = ladderView(ladder(facts(DEC_12)));
  assert.ok(v);
  assert.deepEqual(v.items.map((i) => [i.kind, i.step.key]), [["current", WELCOME_STEP_KEY], ["secondary", FOUNDER_STEP_KEY]]);
  const sec = v.items[1].step;
  assert.equal(sec.line, "متاح لحسابك أيضاً: باقة المحامي المؤسس");
  assert.deepEqual(sec.cta, { label: "اعرف التفاصيل", href: "/founder" });
  assert.equal(v.fallback, null);

  // a licence still pending: step 1 asks for it, and the founder seat (offered to a pending advocate) stays a line
  const pend = ladderView(ladder(facts(DEC_12, { gate: { ok: false, error: "license_verification_required", verificationStatus: "pending" }, viewer: PENDING })));
  assert.deepEqual(pend?.items.map((i) => [i.kind, i.step.key]), [["current", WELCOME_STEP_KEY], ["secondary", FOUNDER_STEP_KEY]]);

  // founder closed (sold out) → no line
  const sold = ladderView(ladder(facts(DEC_12, { campaign: { ...LIVE, state: "sold_out", seatsLeft: 0 } })));
  assert.deepEqual(sold?.items.map((i) => i.kind), ["current"]);
});

test("founder step: a seat (or the plan bought) is active with no ladder line — «عضويتي المؤسسة» shows it — whatever exclude_buyers says; not_started is not eligible", () => {
  const seat = ladder(facts(DEC_12, { viewer: { ...VERIFIED, founderSeat: true }, offer: { ...FOUNDER_ROW, exclude_buyers: false } }));
  const s = step(seat, FOUNDER_STEP_KEY);
  assert.equal(s.state, "active");
  assert.equal(s.line, null);
  assert.equal(s.cta, null);
  assert.equal(ladderView(seat)?.items.some((i) => i.step.key === FOUNDER_STEP_KEY), false);

  const bought = ladder(facts(DEC_12, { viewer: { ...VERIFIED, boughtPlanRefs: new Set(["lawyer-founder-2026"]) } }));
  assert.equal(step(bought, FOUNDER_STEP_KEY).state, "active");

  const pre = ladder(facts(DEC_12, { campaign: { ...LIVE, state: "pre" } as CampaignState }));
  assert.equal(step(pre, FOUNDER_STEP_KEY).state, "not_eligible");
  assert.equal(step(pre, FOUNDER_STEP_KEY).reason, "not_started");

  const paused = ladder(facts(DEC_12, { offer: { ...FOUNDER_ROW, status: "paused" } }));
  assert.equal(step(paused, FOUNDER_STEP_KEY).state, "ended");
  const noRow = ladder(facts(DEC_12, { offer: null }));
  assert.equal(step(noRow, FOUNDER_STEP_KEY).state, "ended");
});

test("the founder card's seats are the founder counter's (the number the offers card shows); no counter → no seat line", () => {
  const withCounter = step(ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true, counter: { count: 60, cap: 100 } })), FOUNDER_STEP_KEY);
  assert.equal(withCounter.note, "بقي ٤٠ مقعدًا من ١٠٠");
  const none = step(ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true })), FOUNDER_STEP_KEY);
  assert.equal(none.note, null);
});

test("used and ended never carry an activate button; the view shows used as one line and ended not at all", () => {
  for (const f of [
    facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true }),
    facts(DEC_12, { rows: [] }),
    facts(DEC_12, { campaign: { ...LIVE, state: "ended" } as CampaignState }),
  ]) {
    const r = ladder(f);
    assert.ok(r.applies);
    for (const s of r.steps) if (s.state === "used" || s.state === "ended") assert.equal(s.cta, null, `${s.key} ${s.state}`);
    const v = ladderView(r);
    for (const i of v?.items ?? []) {
      if (i.step.state === "used") assert.equal(i.kind, "line");
      assert.notEqual(i.step.state, "ended");
    }
  }
});

test("nothing current and no library open → the plain paid library link; a running welcome month → no link", () => {
  const nothing = ladderView(ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true, campaign: { ...LIVE, state: "ended" } as CampaignState })));
  assert.deepEqual(nothing?.fallback, { label: "اشترك في المكتبة", href: "/laws/subscribe" });
  const running = ladderView(
    ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true, welcomeGrantEndsAt: "2027-01-05T10:00:00.000Z", libraryOpen: true, campaign: { ...LIVE, state: "ended" } as CampaignState })),
  );
  assert.equal(running?.fallback, null);
  assert.deepEqual(running?.items.map((i) => i.kind), ["line"]);
});

// ── fix pass F2: an unverified advocate (no photo / rejected) ────────────────

const UNVERIFIED: OfferViewer = { ...VERIFIED, verified: false, pendingVerification: false };
const LICENCE_NONE: LawsOfferGate = { ok: false, error: "license_verification_required", verificationStatus: "none" };

test("F2: an advocate the founder offer would admit but for his licence gets a founder LICENCE step — a line, never a second card", () => {
  for (const verificationStatus of ["none", "unverified", "rejected"]) {
    const r = ladder(facts(DEC_12, { gate: { ok: false, error: "license_verification_required", verificationStatus }, viewer: UNVERIFIED }));
    const f = step(r, FOUNDER_STEP_KEY);
    assert.equal(f.state, "step_required", verificationStatus);
    assert.equal(f.reason, "licence");
    assert.equal(f.title, "باقة المحامي المؤسس");
    assert.equal(f.text, "تُتاح بعد اعتماد توثيق رخصتك.");
    assert.equal(f.line, "باقة المحامي المؤسس — تُتاح بعد اعتماد رخصتك");
    assert.deepEqual(f.cta, { label: "اعرف التفاصيل", href: "/founder" });
    // «العروض» does not list the offer to him, so the step is not an offers row there
    assert.equal(f.offerId, null);
    const v = ladderView(r);
    assert.deepEqual(v?.items.map((i) => [i.kind, i.step.key]), [["current", WELCOME_STEP_KEY], ["secondary", FOUNDER_STEP_KEY]]);
    assert.deepEqual(visibleLadderItems(v!, "offers").map((i) => i.step.key), [WELCOME_STEP_KEY, FOUNDER_STEP_KEY]);
    assert.equal(ladderHoldsPopup(r, FOUNDER_ROW.id), false);
  }
  // purchase rights unchanged: offerRules still keep him outside the offer
  assert.equal(offerMatchesViewer(FOUNDER_ROW, UNVERIFIED), false);
  // nothing current before it (the welcome offer closed) → the founder licence step is the card
  const alone = ladderView(ladder(facts(DEC_12, { gate: LICENCE_NONE, viewer: UNVERIFIED, rows: [] })));
  assert.deepEqual(alone?.items.map((i) => [i.kind, i.step.key]), [["current", FOUNDER_STEP_KEY]]);
});

test("F2: the licence step only where the offer would admit him — not a consultant, not an unread verification, not a closed sale", () => {
  const consultant = ladder(facts(DEC_12, { gate: { ok: false, error: "not_advocate_lawyer" }, viewer: { ...UNVERIFIED, audience: "consultant" } }));
  assert.equal(step(consultant, FOUNDER_STEP_KEY).state, "not_eligible");
  const unread = ladder(facts(DEC_12, { gate: LICENCE_NONE, viewer: { ...UNVERIFIED, verified: null } }));
  assert.equal(step(unread, FOUNDER_STEP_KEY).state, "not_eligible");
  const ended = ladder(facts(DEC_12, { gate: LICENCE_NONE, viewer: UNVERIFIED, campaign: { ...LIVE, state: "ended" } as CampaignState }));
  assert.equal(step(ended, FOUNDER_STEP_KEY).state, "ended");
  const pre = ladder(facts(DEC_12, { gate: LICENCE_NONE, viewer: UNVERIFIED, campaign: { ...LIVE, state: "pre" } as CampaignState }));
  assert.equal(step(pre, FOUNDER_STEP_KEY).state, "not_eligible");
  assert.deepEqual(ladderOwnsFounder(pre), { notice: false, invite: false });
  // a pending advocate is admitted by offerRules (l9): eligible, as before
  assert.equal(step(ladder(facts(DEC_12, { viewer: PENDING })), FOUNDER_STEP_KEY).state, "eligible");
});

// ── the popup and the founder notice ────────────────────────────────────────

test("the popup does not push founder while LAWYER30 is current; it may once founder is the current step", () => {
  const lawyer30Current = ladder(facts(DEC_12));
  assert.equal(ladderHoldsPopup(lawyer30Current, FOUNDER_ROW.id), true);
  // an offer the ladder does not cover is left alone
  assert.equal(ladderHoldsPopup(lawyer30Current, "33333333-3333-4333-8333-333333333333"), false);
  const founderCurrent = ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true }));
  assert.equal(ladderHoldsPopup(founderCurrent, FOUNDER_ROW.id), false);
  // a failed / absent ladder leaves the popup as it is (the card then shows nothing)
  assert.equal(ladderHoldsPopup(null, FOUNDER_ROW.id), false);
  assert.equal(ladderHoldsPopup(undefined, FOUNDER_ROW.id), false);
  assert.equal(ladderHoldsPopup({ applies: false }, FOUNDER_ROW.id), false);
});

test("fix pass F1: the popup is held ONLY while the FREE month is eligible — never for a step still required, never in a paid stage", () => {
  // held: the free stage, and the legacy stage (the LAWYER30 row decides: the free month)
  assert.equal(ladderHoldsPopup(ladder(facts(DEC_12)), FOUNDER_ROW.id), true);
  const legacy = facts(DEC_12);
  legacy.welcome.stage = lawsOfferStageBetween(null, null, null, DEC_12);
  assert.equal(ladderHoldsPopup(ladder(legacy), FOUNDER_ROW.id), true);
  // not held: step 1 still needs the licence / its review / a paid order — the card keeps that step current
  const required: Array<[string, LawsOfferGate]> = [
    ["review", { ok: false, error: "license_verification_required", verificationStatus: "pending" }],
    ["licence", { ok: false, error: "license_verification_required", verificationStatus: "unverified" }],
    ["order_pending", { ok: false, error: "order_pending", orderStatus: "paid" }],
  ];
  for (const [reason, gate] of required) {
    const r = ladder(facts(DEC_12, { gate, viewer: PENDING }));
    assert.equal(step(r, WELCOME_STEP_KEY).reason, reason);
    assert.equal(ladderView(r)?.items[0]?.step.key, WELCOME_STEP_KEY, reason);
    assert.equal(ladderHoldsPopup(r, FOUNDER_ROW.id), false, reason);
  }
  // not held: paid150 (founder is the current card) and paid300
  const jan2 = Date.parse("2027-01-02T08:00:00+03:00");
  assert.equal(ladderHoldsPopup(ladder(facts(jan2)), FOUNDER_ROW.id), false);
  const p300 = facts(jan2, { gate: { ok: true, stage: "paid300" } });
  p300.welcome.stage = lawsOfferStageBetween(STAGE1, STAGE2, Date.parse("2027-01-01T21:00:00.000Z"), jan2);
  assert.equal(p300.welcome.stage.stage, "paid300");
  const r300 = ladder(p300);
  assert.equal(step(r300, WELCOME_STEP_KEY).state, "eligible");
  assert.equal(ladderHoldsPopup(r300, FOUNDER_ROW.id), false);
  assert.equal(ladderView(r300)?.items[0]?.step.key, FOUNDER_STEP_KEY);
});

test("the founder notice / invite step aside only when the ladder ANSWERED and shows the founder (fail open)", () => {
  assert.deepEqual(ladderOwnsFounder(ladder(facts(DEC_12))), { notice: true, invite: true });
  const member = ladder(facts(DEC_12, { viewer: { ...VERIFIED, founderSeat: true } }));
  assert.deepEqual(ladderOwnsFounder(member), { notice: true, invite: false });
  const closed = ladder(facts(DEC_12, { campaign: { ...LIVE, state: "ended" } as CampaignState }));
  assert.deepEqual(ladderOwnsFounder(closed), { notice: false, invite: false });
  const pre = ladder(facts(DEC_12, { campaign: { ...LIVE, state: "pre" } as CampaignState }));
  assert.deepEqual(ladderOwnsFounder(pre), { notice: false, invite: false });
  // fix pass F2: an unverified advocate — the ladder carries the founder offer as a licence step, so
  // the notice's «انضم إلى المؤسسين» card no longer competes with it (the invite is a verified member's)
  const unverified = ladder(facts(DEC_12, { gate: LICENCE_NONE, viewer: UNVERIFIED }));
  assert.deepEqual(ladderOwnsFounder(unverified), { notice: true, invite: false });
  assert.deepEqual(ladderOwnsFounder(undefined), { notice: true, invite: true });
  for (const r of [null, { applies: false } as const]) assert.deepEqual(ladderOwnsFounder(r), { notice: false, invite: false });
});

// ── failed reads, the wire, the clock ───────────────────────────────────────

test("a failed read gives nothing: no reply, an unreadable reply, or a gate answer the code does not know", () => {
  assert.equal(ladderView(null), null);
  assert.equal(ladderView(undefined), null);
  assert.equal(ladderView({ applies: false }), null);
  assert.equal(parseLadderReply(null), null);
  assert.equal(parseLadderReply({ error: "تعذّر" }), null);
  assert.equal(parseLadderReply({ applies: true, steps: "x", libraryOpen: false, serverNow: new Date(DEC_12).toISOString() }), null);
  assert.equal(buildLadder(facts(DEC_12, { gate: { ok: false, error: "something_new" } })), null);

  const good = ladder(facts(DEC_12));
  const wire = JSON.parse(JSON.stringify(good));
  assert.deepEqual(parseLadderReply(wire), good);
  // one bad step spoils the whole reply (never a half ladder)
  const badState = JSON.parse(JSON.stringify(good));
  badState.steps[0].state = "maybe";
  assert.equal(parseLadderReply(badState), null);
  const badHref = JSON.parse(JSON.stringify(good));
  badHref.steps[1].cta.href = "//evil.example/x";
  assert.equal(parseLadderReply(badHref), null);
  assert.deepEqual(parseLadderReply({ applies: false }), { applies: false });
});

test("the dates come from the server clock passed in — never Date.now() / new Date() inside the module", () => {
  const src = readFileSync(join(import.meta.dirname, "campaignLadder.ts"), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.doesNotMatch(src, /Date\.now\s*\(/);
  assert.doesNotMatch(src, /new Date\(\s*\)/);
  // behaviour: the same facts on two clocks
  const f = { gate: { ok: false, error: "already_claimed" } as LawsOfferGate, claimed: true, welcomeGrantEndsAt: "2027-01-05T10:00:00.000Z", libraryOpen: true };
  assert.equal(step(ladder(facts(DEC_12, f)), WELCOME_STEP_KEY).state, "active");
  assert.equal(step(ladder(facts(Date.parse("2027-01-06T00:00:00Z"), f)), WELCOME_STEP_KEY).state, "used");
  const r = ladder(facts(DEC_12));
  assert.ok(r.applies);
  assert.equal(r.serverNow, new Date(DEC_12).toISOString());
});

test("the module is pure: relative imports only (node --test loads it, the browser bundles it)", () => {
  const src = readFileSync(join(import.meta.dirname, "campaignLadder.ts"), "utf8");
  for (const m of src.matchAll(/^import[^"']*["']([^"']+)["']/gm)) assert.match(m[1], /^\.\.?\//, m[1]);
  assert.doesNotMatch(src, /server-only|@supabase|next\//);
});

// ── /dashboard/offers (T4) ──────────────────────────────────────────────────

test("on «العروض» the offer-backed steps are dropped at RENDER time: the current card and the fallback still come from the full ladder", () => {
  // LAWYER30 current: the founder line goes (OffersList shows the founder card below)
  const v1 = ladderView(ladder(facts(DEC_12)));
  assert.ok(v1);
  assert.deepEqual(visibleLadderItems(v1, "offers").map((i) => [i.kind, i.step.key]), [["current", WELCOME_STEP_KEY]]);
  assert.deepEqual(visibleLadderItems(v1, "dashboard").map((i) => i.kind), ["current", "secondary"]);
  // founder current (step 1 used): only the used line here, and NO «اشترك في المكتبة» above the founder card
  const v2 = ladderView(ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true })));
  assert.ok(v2);
  assert.deepEqual(visibleLadderItems(v2, "offers").map((i) => [i.kind, i.step.key]), [["line", WELCOME_STEP_KEY]]);
  assert.equal(v2.fallback, null);
});

test("a founder seat (active or awaiting the licence) is never told to buy the library: no fallback link while any step is active", () => {
  const seat = ladderView(ladder(facts(DEC_12, { gate: { ok: false, error: "already_claimed" }, claimed: true, viewer: { ...VERIFIED, founderSeat: true } })));
  assert.ok(seat);
  assert.equal(step(ladder(facts(DEC_12, { viewer: { ...VERIFIED, founderSeat: true } })), FOUNDER_STEP_KEY).state, "active");
  assert.equal(seat.fallback, null);
  assert.deepEqual(seat.items.map((i) => [i.kind, i.step.key]), [["line", WELCOME_STEP_KEY]]);
});

test("legacy stage (no stage settings: the row decides) and a free stage with no end: eligible from the row, no invalid date, no throw", () => {
  const legacy = facts(DEC_12);
  legacy.welcome.stage = lawsOfferStageBetween(null, null, null, DEC_12);
  assert.equal(legacy.welcome.stage.stage, "legacy");
  const s1 = step(ladder(legacy), WELCOME_STEP_KEY);
  assert.equal(s1.state, "eligible");
  assert.equal(s1.cta?.href, "/checkout?item=lib-m1&billing=once&coupon=LAWYER30");
  // the row closed in legacy → ended, never a guess
  const closed = facts(DEC_12, { rows: [{ ...ROW, ends_at: "2026-12-01T00:00:00.000Z" }] });
  closed.welcome.stage = lawsOfferStageBetween(null, null, null, DEC_12);
  assert.equal(step(ladder(closed), WELCOME_STEP_KEY).state, "ended");
  const open = facts(DEC_12);
  open.welcome.stage = { stage: "free", startsAt: "2026-11-30T21:00:00.000Z", endsAt: null };
  const s2 = step(ladder(open), WELCOME_STEP_KEY);
  assert.equal(s2.state, "eligible");
  for (const s of [s1, s2]) assert.doesNotMatch(strings(s), /Invalid|NaN|undefined/);
});
