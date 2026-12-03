/**
 * l20 (LAWYER30 spec v3.4 §2 items ٣ / ٤ / ٦ + the conflict map §3, owner
 * package 28 Nov 2026): the visitor side of the free library month.
 *
 * Negative controls (run by hand, 2026-11-29, each reverted):
 *   - guestPopupAllowedOnPath with a prefix match (`startsWith`) → the
 *     «/laws-offer» / «/laws/x» asserts fail (the popup would open on the
 *     landing page itself — T-LIB30-10);
 *   - countdownParts ignoring offsetMs → the «device clock» test fails;
 *   - lawsOfferView checking the campaign before the Article 18 refusal → the
 *     «ineligible whatever the campaign» test fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/campaigns/libraryTrialOffer.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { PAYABLE_ITEMS, type PayableItem } from "../payments/catalog.ts";
import {
  ARTICLE_18_REFUSAL_AR,
  LIBRARY_TRIAL_ACTIVATE_HREF,
  WELCOME_QUESTIONS,
  WELCOME_QUESTIONS_POINTS,
  clockOffsetMs,
  countdownParts,
  guestPopupAllowedOnPath,
  guestPopupCopy,
  guestPopupDue,
  LIBRARY_TRIAL_REDEEMED_AR,
  LIBRARY_TRIAL_VIEWER_ENDPOINT,
  lawsOfferAudience,
  lawsOfferView,
  lawsOfferViewForViewer,
  libraryPlanPrices,
  parseLibraryTrialViewer,
  libraryTrialFromApi,
  libraryTrialFromRow,
  scrollRatioOf,
  trialPlanPrice,
  twoDigitsAr,
} from "./libraryTrialOffer.ts";
import { LIBRARY_TRIAL_ALREADY_AR } from "../library/libraryTrialCore.ts";

const ROW = {
  slug: "library_30d_launch_v3",
  coupon_code: "LAWYER30",
  trial_days: 30,
  starts_at: "2026-12-01T00:00:00+03:00",
  ends_at: "2026-12-31T23:59:59+03:00",
  is_active: true,
};
const at = (iso: string) => Date.parse(iso);

test("the campaign row → pre / live / ended on the server's clock; an inactive row is ended", () => {
  assert.equal(libraryTrialFromRow(ROW, at("2026-11-30T12:00:00+03:00"))?.state, "pre");
  const live = libraryTrialFromRow(ROW, at("2026-12-15T12:00:00+03:00"));
  assert.equal(live?.state, "live");
  assert.equal(live?.couponCode, "LAWYER30");
  assert.equal(live?.trialDays, 30);
  assert.equal(live?.endsAt, "2026-12-31T20:59:59.000Z");
  assert.equal(libraryTrialFromRow(ROW, at("2027-01-01T00:00:00+03:00"))?.state, "ended");
  assert.equal(libraryTrialFromRow({ ...ROW, is_active: false }, at("2026-12-15T12:00:00+03:00"))?.state, "ended");
});

test("an unusable row is no campaign (never a guessed date)", () => {
  const now = at("2026-12-15T12:00:00+03:00");
  for (const bad of [
    null, [], "x",
    { ...ROW, ends_at: null },
    { ...ROW, starts_at: "nope" },
    { ...ROW, ends_at: ROW.starts_at },
    { ...ROW, coupon_code: "  " },
    { ...ROW, trial_days: 0 },
    { ...ROW, trial_days: "30" },
    { ...ROW, slug: null },
  ]) {
    assert.equal(libraryTrialFromRow(bad, now), null, JSON.stringify(bad));
  }
});

test("the route's answer is read defensively", () => {
  const c = libraryTrialFromRow(ROW, at("2026-12-15T12:00:00+03:00"));
  const ok = libraryTrialFromApi({ campaign: c, serverNow: "2026-12-15T09:00:00.000Z" });
  assert.deepEqual(ok.campaign, c);
  assert.equal(ok.serverNow, "2026-12-15T09:00:00.000Z");
  assert.deepEqual(libraryTrialFromApi(null), { campaign: null, serverNow: null });
  assert.equal(libraryTrialFromApi({ campaign: { ...c, state: "open" } }).campaign, null);
  assert.equal(libraryTrialFromApi({ campaign: { ...c, endsAt: "x" } }).campaign, null);
  assert.equal(libraryTrialFromApi({ campaign: c, serverNow: "x" }).serverNow, null);
});

test("T-LIB30-06: the countdown runs on the server's clock, not the device's", () => {
  const end = "2026-12-31T20:59:59.000Z";
  // The device clock is one day fast; the server said it is 15 Dec 09:00 UTC.
  const deviceNow = at("2026-12-16T09:00:00.000Z");
  const offset = clockOffsetMs("2026-12-15T09:00:00.000Z", deviceNow);
  assert.equal(offset, -86_400_000);
  assert.deepEqual(countdownParts(end, deviceNow, offset), { days: 16, hours: 11, minutes: 59, seconds: 59, done: false });
  // without the offset the device clock would steal a day
  assert.equal(countdownParts(end, deviceNow).days, 15);
  assert.equal(clockOffsetMs(null, deviceNow), 0);
  // a cached answer 8 s old: its serverNow is 8 s behind
  assert.equal(clockOffsetMs("2026-12-15T09:00:00.000Z", deviceNow, "8"), -86_400_000 + 8_000);
  assert.equal(clockOffsetMs("2026-12-15T09:00:00.000Z", deviceNow, "junk"), -86_400_000);
  // at and after the end: zero, closed
  assert.deepEqual(countdownParts(end, at(end)), { days: 0, hours: 0, minutes: 0, seconds: 0, done: true });
  assert.equal(countdownParts(end, at(end) + 5_000).done, true);
  assert.equal(countdownParts("nope", 0).done, true);
  assert.equal(twoDigitsAr(9), "٠٩");
  assert.equal(twoDigitsAr(16), "١٦");
});

test("T-LIB30-09 / -10: the guest popup only on / and /laws — never /founder, /checkout, /login, /laws-offer", () => {
  for (const p of ["/", "/laws", "/laws/"]) assert.equal(guestPopupAllowedOnPath(p), true, p);
  for (const p of ["/founder", "/checkout", "/login", "/laws-offer", "/laws-offer/", "/laws/my", "/laws/labor-law", "/pricing", "/dashboard/lawyer", "", null, undefined]) {
    assert.equal(guestPopupAllowedOnPath(p), false, String(p));
  }
});

test("the popup opens after 5 s or 40 % scrolled, whichever first", () => {
  assert.equal(guestPopupDue(4_999, 0.39), false);
  assert.equal(guestPopupDue(5_000, 0), true);
  assert.equal(guestPopupDue(0, 0.4), true);
  assert.equal(scrollRatioOf(400, 800, 1800), 0.4);
  assert.equal(scrollRatioOf(0, 800, 600), 0, "a short page never counts as scrolled");
  assert.equal(scrollRatioOf(5000, 800, 1800), 1);
});

test("the popup's words: the saving from the book, the days from the campaign", () => {
  const none = guestPopupCopy(null, 30);
  // l24 (owner item ١١ place ١): the only figure is ٠ — the price, never a saving, leads
  assert.doesNotMatch(none.title, /[١-٩]/, "no amount without a sold lib-m1");
  assert.equal(none.insteadOf, null, "no struck value without a sold lib-m1");
  assert.equal(none.badge, "مجاناً بالكامل — ٠ ر.س");
  assert.ok(none.body.includes("٣٠ يوماً") && none.body.includes("LAWYER30") && none.body.includes("١٠ أسئلة ترحيبية"));
  const priced = guestPopupCopy({ totalAr: "٢٬٦٩٩" }, 30);
  assert.equal(priced.title, "⚖️ هدية المحامي المرخّص — شهر مكتبة + مذكرة مجانية (٠ ر.س)");
  assert.deepEqual(priced.insteadOf, { lead: "بدلاً من حتى", amount: "٢٬٦٩٩ ر.س" });
  assert.doesNotMatch(priced.title + priced.badge, /وفّر|٢٬٦٩٩/, "the value never reads as the headline or a fee");
  assert.equal(WELCOME_QUESTIONS, 10, "free_questions stays 10 (spec v3.4)");
  assert.equal(WELCOME_QUESTIONS_POINTS, 50);
});

test("/laws-offer: who sees what (spec §3)", () => {
  const base = { userLoading: false, isLoggedIn: true, userType: "lawyer", practiceKind: "advocate", verification: "verified" as const };
  assert.equal(lawsOfferAudience({ ...base, userLoading: true }), "loading");
  assert.equal(lawsOfferAudience({ ...base, isLoggedIn: false }), "guest");
  for (const userType of ["individual", "firm", "corporate", "government", "ngo", "provider", "micro"]) {
    assert.equal(lawsOfferAudience({ ...base, userType }), "ineligible", userType);
  }
  assert.equal(lawsOfferAudience({ ...base, practiceKind: "consultant" }), "ineligible");
  assert.equal(lawsOfferAudience({ ...base, verification: "pending" }), "pending");
  assert.equal(lawsOfferAudience({ ...base, verification: "unverified" }), "pending");
  assert.equal(lawsOfferAudience({ ...base, verification: "unknown" }), "unknown");
  assert.equal(lawsOfferAudience({ ...base, verification: "loading" }), "loading");
  assert.equal(lawsOfferAudience(base), "verified");
});

test("/laws-offer: the Article 18 refusal and an open library whatever the campaign; the rest needs it live", () => {
  for (const campaign of ["live", "ended", "pre", null, "loading"] as const) {
    assert.equal(lawsOfferView({ audience: "ineligible", campaign, libraryOpen: null }), "ineligible");
    assert.equal(lawsOfferView({ audience: "verified", campaign, libraryOpen: true }), "active");
  }
  assert.equal(lawsOfferView({ audience: "verified", campaign: "live", libraryOpen: false }), "eligible");
  assert.equal(lawsOfferView({ audience: "verified", campaign: "live", libraryOpen: null }), "loading");
  assert.equal(lawsOfferView({ audience: "guest", campaign: "live", libraryOpen: null }), "guest");
  assert.equal(lawsOfferView({ audience: "pending", campaign: "live", libraryOpen: null }), "pending");
  assert.equal(lawsOfferView({ audience: "guest", campaign: "ended", libraryOpen: null }), "closed");
  assert.equal(lawsOfferView({ audience: "verified", campaign: "ended", libraryOpen: false }), "closed");
  assert.equal(lawsOfferView({ audience: "guest", campaign: null, libraryOpen: null }), "not_running");
  assert.equal(lawsOfferView({ audience: "guest", campaign: "pre", libraryOpen: null }), "not_running");
  assert.equal(lawsOfferView({ audience: "guest", campaign: "loading", libraryOpen: null }), "loading");
  assert.equal(lawsOfferView({ audience: "unknown", campaign: "live", libraryOpen: null }), "unknown");
});

test("the refusal is the owner's text; the activation is lib-m1 once with LAWYER30", () => {
  assert.ok(ARTICLE_18_REFUSAL_AR.startsWith("نعتذر منك — عرض الشهر المجاني (LAWYER30)"));
  assert.ok(ARTICLE_18_REFUSAL_AR.includes("التزاماً بالمادة ١٨ من نظام المحاماة السعودي"));
  assert.equal(LIBRARY_TRIAL_ACTIVATE_HREF, "/checkout?item=lib-m1&billing=once&coupon=LAWYER30");
});

test("prices come from the book: lib-m1 shows only once it is sold (1,199 + VAT = 1,378.85)", () => {
  const today = libraryPlanPrices().map((p) => `${p.id}=${p.net}/${p.total}`);
  assert.ok(today.includes("lib-q1=١٬٩٩٠/٢٬٢٨٨٫٥٠"), today.join(" "));
  assert.ok(today.includes("lib-annual=٦٬٩٩٠/٨٬٠٣٨٫٥٠"));
  assert.equal(trialPlanPrice() !== null, "lib-m1" in PAYABLE_ITEMS);
  const q1 = PAYABLE_ITEMS["lib-q1"];
  const m1: PayableItem = Object.freeze({ ...q1, id: "lib-m1", prices: { once: 119_900 }, listedPrices: { once: 119_900 } });
  const withM1 = { ...PAYABLE_ITEMS, "lib-m1": m1 };
  assert.deepEqual(trialPlanPrice(withM1), { id: "lib-m1", label: "شهري (٣٠ يوماً)", net: "١٬١٩٩", total: "١٬٣٧٨٫٨٥" });
  assert.equal(libraryPlanPrices(withM1)[0].id, "lib-m1", "the monthly plan first");
});

// ── l20 fixer (review F6): the signed-in viewer's state is the server's ─────

test("l20 fixer (F6): GET /api/v1/library/trial's states → the page's views — a used or running month is never offered again", () => {
  // shown whatever the campaign: an open library, a used month, Article 18
  for (const campaign of ["live", "ended", "pre", null, "loading"] as const) {
    assert.equal(lawsOfferViewForViewer("trial_active", campaign), "active", String(campaign));
    assert.equal(lawsOfferViewForViewer("library_active", campaign), "active", String(campaign));
    assert.equal(lawsOfferViewForViewer("redeemed", campaign), "redeemed", String(campaign));
    assert.equal(lawsOfferViewForViewer("ineligible", campaign), "ineligible", String(campaign));
  }
  // the offer itself only while live
  assert.equal(lawsOfferViewForViewer("eligible", "live"), "eligible");
  assert.equal(lawsOfferViewForViewer("verify", "live"), "pending");
  assert.equal(lawsOfferViewForViewer("guest", "live"), "guest");
  assert.equal(lawsOfferViewForViewer("eligible", "ended"), "closed");
  assert.equal(lawsOfferViewForViewer("eligible", "pre"), "not_running");
  assert.equal(lawsOfferViewForViewer("eligible", null), "not_running");
  assert.equal(lawsOfferViewForViewer("eligible", "loading"), "loading");
  assert.equal(lawsOfferViewForViewer("closed", "live"), "not_running", "the server's closed wins over a stale countdown");
  assert.equal(lawsOfferViewForViewer("loading", "live"), "loading");
  assert.equal(lawsOfferViewForViewer("unknown", "live"), "unknown");
  // negative control: the old client-side derivation offered the month again to a lawyer
  // whose free month had ended (verified, no library open, campaign live → eligible)
  assert.equal(lawsOfferView({ audience: "verified", campaign: "live", libraryOpen: false }), "eligible");
  assert.notEqual(lawsOfferViewForViewer("redeemed", "live"), "eligible");
});

test("l20 fixer (F6): the route's body is read defensively; the «already used» sentence is the campaign's", () => {
  assert.equal(LIBRARY_TRIAL_VIEWER_ENDPOINT, "/api/v1/library/trial");
  for (const s of ["closed", "guest", "ineligible", "verify", "eligible", "trial_active", "redeemed", "library_active"]) {
    assert.equal(parseLibraryTrialViewer(true, { state: s, campaign: {} }), s);
  }
  assert.equal(parseLibraryTrialViewer(false, { state: "eligible" }), "unknown", "a 503 is never read as eligible");
  assert.equal(parseLibraryTrialViewer(true, { state: "free_for_all" }), "unknown");
  assert.equal(parseLibraryTrialViewer(true, null), "unknown");
  assert.equal(parseLibraryTrialViewer(true, [{ state: "eligible" }]), "unknown");
  assert.equal(LIBRARY_TRIAL_REDEEMED_AR, LIBRARY_TRIAL_ALREADY_AR);
});
