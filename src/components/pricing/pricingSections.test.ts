/**
 * Release 30, track F (owner v9, 16 Dec 2026): the /pricing layout rules that
 * are not prices — the lawyers' three sections and their one duration switch
 * (OWN15-06), the client / company founder cards (file 10 §0, §4), the named
 * library-seat card (OWN16-15, OWN16-28) and who sees the advocate offers
 * (an admin too since owner v10, 19 Dec 2026, for display only).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/pricing/pricingSections.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { AudienceTab } from "../../constants/pricing/pricing.types.ts";
import type { FounderPlanOffer } from "../../lib/pricing/founderPlanCards.ts";
import { PRICE_BOOK } from "../../lib/pricing/priceBook.ts";
import { LIBRARY_SEAT_ITEM_ID } from "../../lib/pricing/librarySeats.ts";
import { checkoutCarry } from "../../lib/payments/checkoutCarry.ts";
import { founderCta } from "../../lib/pricing/founderCard.ts";
import { lawsOfferAudience } from "../../lib/campaigns/libraryTrialOffer.ts";
import { FOUNDER_PLAN_CARDS, founderPlanCheckoutPath } from "../../lib/pricing/founderPlanCards.ts";
import {
  LAWYER_SECTIONS,
  advocateOffersShown,
  founderPlanAnchor,
  founderPlanCardShown,
  founderPlanReturnTo,
  founderPlanStripLine,
  hiddenByCycleNote,
  lawyerDefaultCycle,
  lawyerSwitchCycles,
  founderPlanForAudience,
  founderPlanInStrip,
  isLawyerSection,
  lawyerSectionPlans,
  libraryPassForCycle,
  librarySeatCardShown,
  librarySeatNoticeShown,
  librarySeatPriceBlock,
  librarySeatsPageForAudience,
  plansHiddenByCycle,
  founderSaleEndMs,
  pausedRequestKind,
  bundleFirmFromReply,
  seatSaleFromReply,
} from "./pricingSections.ts";

const ALL: AudienceTab[] = ["individuals", "companies", "lawyers", "firms", "micro", "ngo", "government", "providers"];

test("OWN15-06: three sections in the owner's order, «كل الخدمات / الباقات» first", () => {
  assert.deepEqual(LAWYER_SECTIONS.map((s) => s.id), ["all", "library", "points"]);
  assert.deepEqual(LAWYER_SECTIONS.map((s) => s.ar), ["كل الخدمات / الباقات", "المكتبة القانونية", "الشحن بالنقاط"]);
  assert.equal(isLawyerSection("points"), true);
  for (const junk of ["", "ALL", null, undefined, 3, "constructor"]) assert.equal(isLawyerSection(junk), false, String(junk));
});

test("the one switch moves the library too: the bundle's own library half per cycle, from the book", () => {
  assert.equal(libraryPassForCycle("quarterly"), "lib-q1");
  assert.equal(libraryPassForCycle("semiannual"), "lib-q2");
  assert.equal(libraryPassForCycle("yearly"), "lib-annual");
  assert.equal(libraryPassForCycle("monthly"), null, "no monthly cycle on the switch");
  for (const c of ["quarterly", "semiannual", "yearly"] as const) {
    const id = libraryPassForCycle(c)!;
    assert.equal(PRICE_BOOK[id].kind, "library", `${id} is a library pass`);
  }
});

const plan = (id: string, name = id) => ({ id, name, periodMonthly: "", periodYearly: "" });
const family = ["lawyer-pro", "lawyer-bundle", "topup-500", "topup-1000"].map((id) => plan(id));
const library = ["lib-m1", "lib-q1", "lib-q2", "lib-annual"].map((id) => plan(id));

test("each section draws its own cards; top-ups stand apart from subscriptions", () => {
  const ids = (s: "all" | "library" | "points", c: "quarterly" | "semiannual" | "yearly") =>
    lawyerSectionPlans(s, c, family, library).map((p) => p.id);
  assert.deepEqual(ids("all", "quarterly"), ["lawyer-pro", "lawyer-bundle", "lib-q1"]);
  assert.deepEqual(ids("all", "yearly"), ["lawyer-pro", "lawyer-bundle", "lib-annual"]);
  assert.deepEqual(ids("library", "semiannual"), ["lib-q2", "lib-m1"], "the cycle's pass, then the month (OWN16-25: 1,199 stays on screen)");
  assert.deepEqual(ids("points", "yearly"), ["topup-500", "topup-1000"]);
  for (const c of ["quarterly", "semiannual", "yearly"] as const) {
    assert.ok(!ids("all", c).some((id) => id.startsWith("topup-")), "no top-up among the subscriptions");
  }
});

test("the consultant: his own card stays in «كل الخدمات», the library at the lawyer's passes", () => {
  const consultant = [plan("consultant-independent"), plan("topup-500")];
  assert.deepEqual(lawyerSectionPlans("all", "quarterly", consultant, library).map((p) => p.id), ["consultant-independent", "lib-q1"]);
  assert.deepEqual(lawyerSectionPlans("library", "yearly", consultant, library).map((p) => p.id), ["lib-annual", "lib-m1"]);
});

test("a card the switch's cycle does not sell is named, never silently dropped", () => {
  const cards = [
    { id: "consultant-independent", name: "مستشار مستقل", periodMonthly: "", periodYearly: "" },
    { id: "lib-q1", name: "ربع سنوي", periodMonthly: "", periodYearly: "" },
  ];
  assert.deepEqual(plansHiddenByCycle(cards, "quarterly", "ar").map((p) => p.id), ["consultant-independent"]);
  assert.deepEqual(plansHiddenByCycle(cards, "yearly", "ar"), []);
  const soon = [{ id: "x-soon", name: "قريباً", comingSoon: true, periodMonthly: "", periodYearly: "" }];
  assert.deepEqual(plansHiddenByCycle(soon, "quarterly", "ar"), [], "a «قريباً» card is never hidden");
});

const offer = (state: FounderPlanOffer["state"]): FounderPlanOffer => ({ state, seatsLeft: 3, capacity: 9, endsOn: "2027-01-25" });

test("founder plan card: open → the card; paused → the card with its closed line (no buy button); else nothing", () => {
  assert.equal(founderPlanCardShown(null), false, "still loading: nothing");
  assert.equal(founderPlanCardShown(offer("open")), true);
  assert.equal(founderPlanCardShown(offer("paused")), true, "review M2: the company sale starts paused");
  for (const s of ["full", "ended", "closed", "pre", "unavailable"] as const) {
    assert.equal(founderPlanCardShown(offer(s)), false, s);
  }
});

test("founder plan in the gold strip: only while the sale is open — gone by itself when full, ended or paused", () => {
  assert.equal(founderPlanInStrip(null), false);
  assert.equal(founderPlanInStrip(offer("open")), true);
  for (const s of ["paused", "full", "ended", "closed", "pre", "unavailable"] as const) {
    assert.equal(founderPlanInStrip(offer(s)), false, s);
  }
});

test("the client founder lives on «أفراد», the company founder on «شركات», nowhere else", () => {
  for (const a of ALL) {
    const id = founderPlanForAudience(a);
    assert.equal(id, a === "individuals" ? "client-founder-2026" : a === "companies" ? "business-founder-2026" : null, a);
  }
});

// Owner v10 (19 Dec 2026, live note 1 / A 6.1): an admin sees the strip too, to check it — it was "admin: no" before.
// Display only: the strip's lines are links to the offers' own places, and each of those refuses an account that is
// not a lawyer (the two tests below).
test("advocate offers (founder lawyer, LAWYER30): a guest, an advocate or an admin; never a consultant, never while loading", () => {
  assert.equal(advocateOffersShown({ loading: true, isLoggedIn: false, userType: null, practiceKind: null }), false);
  assert.equal(advocateOffersShown({ loading: false, isLoggedIn: false, userType: null, practiceKind: null }), true);
  assert.equal(advocateOffersShown({ loading: false, isLoggedIn: true, userType: "lawyer", practiceKind: "advocate" }), true);
  assert.equal(advocateOffersShown({ loading: false, isLoggedIn: true, userType: "lawyer", practiceKind: "consultant" }), false);
  assert.equal(advocateOffersShown({ loading: false, isLoggedIn: true, userType: "lawyer", practiceKind: null }), true, "an unknown kind is an advocate's account (checkout decides)");
  assert.equal(advocateOffersShown({ loading: false, isLoggedIn: true, userType: "admin", practiceKind: null }), true);
  assert.equal(advocateOffersShown({ loading: true, isLoggedIn: true, userType: "admin", practiceKind: null }), false);
  for (const userType of ["firm", "individual", "corporate", "micro", "ngo", "government", "provider", null]) {
    assert.equal(advocateOffersShown({ loading: false, isLoggedIn: true, userType, practiceKind: null }), false, String(userType));
  }
});

test("A 6.1: the admin's strip is for display — the founder card and the LAWYER30 page give him no buy action", () => {
  const cta = founderCta({
    sessionLoading: false, signedIn: true, userType: "admin", practiceKind: null, member: false,
    verification: "unknown", gateway: { disabled: false, provider: "moyasar", loading: false },
  });
  assert.equal(cta.kind, "lawyers_only");
  assert.ok(!("href" in cta), "no link to checkout");
  assert.equal(lawsOfferAudience({ userLoading: false, isLoggedIn: true, userType: "admin", practiceKind: null, verification: "unknown" }), "ineligible");
  // the strip draws links only: no button, no checkout address
  const strip = readFileSync(new URL("./PricingOfferStrip.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(strip, /<button|checkout\?|checkoutHref/);
});

test("named library seats: companies, government, associations and law firms; the book's own buyers", () => {
  for (const a of ALL) {
    const expected = a === "companies" || a === "government" || a === "ngo" || a === "firms";
    assert.equal(librarySeatCardShown(a), expected, a);
  }
  assert.equal(librarySeatCardShown("lawyers"), false, "a lawyer buys a pass, not a seat");
  assert.equal(librarySeatNoticeShown("firms"), false, "OWN16-15's notice is for the entities that are not law firms");
  for (const a of ["companies", "government", "ngo"] as const) assert.equal(librarySeatNoticeShown(a), true, a);
  const buyers = PRICE_BOOK[LIBRARY_SEAT_ITEM_ID].buyers as readonly string[];
  const typeOf: Partial<Record<AudienceTab, string>> = { companies: "corporate", government: "government", ngo: "ngo", firms: "firm" };
  for (const [a, t] of Object.entries(typeOf)) {
    assert.ok(buyers.includes(t), `${t} buys library-seats`);
    assert.match(librarySeatsPageForAudience(a as AudienceTab) ?? "", /^\/dashboard\/(business|government|ngo|firm)\/library-seats$/);
  }
  assert.equal(librarySeatsPageForAudience("micro"), null);
  assert.equal(librarySeatsPageForAudience("individuals"), null);
});

test("the one switch: the lawyer's three cycles whenever the library is open — the consultant too (his library passes)", () => {
  assert.deepEqual(lawyerSwitchCycles([{ id: "lawyer-pro" }, { id: "topup-500" }], true), ["quarterly", "semiannual", "yearly"]);
  assert.deepEqual(lawyerSwitchCycles([{ id: "consultant-independent" }], true), ["quarterly", "semiannual", "yearly"]);
  assert.deepEqual(lawyerSwitchCycles([{ id: "consultant-independent" }], false), ["yearly"], "library locked: his yearly plan only");
  assert.deepEqual(lawyerSwitchCycles([{ id: "lawyer-pro" }], false), ["quarterly", "semiannual", "yearly"]);
});

test("a card the cycle hides says which cycle sells it", () => {
  assert.equal(hiddenByCycleNote({ id: "consultant-independent", name: "مستشار مستقل" }, "ar"), "«مستشار مستقل» لا يُباع بهذه المدة: اختر «سنوي» لعرضه.");
  assert.equal(hiddenByCycleNote({ id: "consultant-independent", name: "Independent Consultant" }, "en"), "«Independent Consultant» is not sold for this term: pick «Yearly» to see it.");
  assert.equal(hiddenByCycleNote({ id: "no-such", name: "x" }, "ar"), null);
});

test("the founder plan's line in the gold strip: open only, the server's seats and last day, a link to its card", () => {
  const open: FounderPlanOffer = { state: "open", seatsLeft: 37, capacity: 100, endsOn: "2027-01-25" };
  const line = founderPlanStripLine("client-founder-2026", open)!;
  assert.equal(line.title, FOUNDER_PLAN_CARDS["client-founder-2026"].titleAr);
  assert.match(line.detail, /٣٧/);
  assert.match(line.detail, /٢٠٢٧|يناير/);
  assert.equal(line.href, "#" + founderPlanAnchor("client-founder-2026"));
  assert.equal(founderPlanStripLine("business-founder-2026", { ...open, state: "paused" }), null);
  assert.equal(founderPlanStripLine("business-founder-2026", null), null);
});

test("campaign and returnTo survive checkout: the card returns to its own /pricing tab", () => {
  for (const id of ["client-founder-2026", "business-founder-2026"] as const) {
    const back = founderPlanReturnTo(id);
    assert.equal(back, `/pricing?audience=${FOUNDER_PLAN_CARDS[id].audience}`);
    const q = new URLSearchParams(founderPlanCheckoutPath(id, back).split("?")[1]);
    const carry = checkoutCarry({ campaign: q.get("campaign") ?? undefined, returnTo: q.get("returnTo") ?? undefined });
    assert.equal(carry.campaign, id);
    assert.equal(carry.returnTo, back);
  }
});

test("the switch opens on a cycle the family's own plan is sold in: quarterly for an advocate, yearly for the consultant", () => {
  const cycles = ["quarterly", "semiannual", "yearly"] as const;
  assert.equal(lawyerDefaultCycle([{ id: "lawyer-pro" }, { id: "lawyer-bundle" }, { id: "topup-500" }], cycles), "quarterly");
  assert.equal(lawyerDefaultCycle([{ id: "consultant-independent" }, { id: "topup-500" }], cycles), "yearly");
  assert.equal(lawyerDefaultCycle([{ id: "topup-500" }], cycles), "quarterly", "no plan of its own: the first cycle");
  assert.equal(lawyerDefaultCycle([], []), "yearly");
});

test("review L4: a founder card and strip line go by themselves at the end of the last day (Riyadh), without a reload", () => {
  const end = founderSaleEndMs("2027-01-25");
  assert.equal(end, Date.parse("2027-01-26T00:00:00+03:00"), "the day after, 00:00 Riyadh");
  assert.equal(founderSaleEndMs(null), null);
  assert.equal(founderSaleEndMs("25/01/2027"), null);
  const before = (end as number) - 1;
  assert.equal(founderPlanCardShown(offer("open"), before), true);
  assert.equal(founderPlanCardShown(offer("open"), end as number), false);
  assert.equal(founderPlanCardShown(offer("paused"), end as number), false);
  assert.equal(founderPlanInStrip(offer("open"), before), true);
  assert.equal(founderPlanInStrip(offer("open"), end as number), false);
  assert.equal(founderPlanStripLine("client-founder-2026", offer("open"), end as number), null);
  assert.equal(founderPlanCardShown({ ...offer("open"), endsOn: null }, end as number), true, "no last day: the server's state alone");
});

test("review L2: while online payment is paused a library pass files a LIBRARY request; a firm bundle or seats file none", () => {
  for (const id of ["lib-m1", "lib-q1", "lib-q2", "lib-annual"]) assert.equal(pausedRequestKind(id, false), "library", id);
  assert.equal(pausedRequestKind("lawyer-pro", false), "plan");
  assert.equal(pausedRequestKind("lawyer-pro", true), "library", "the library section keeps its kind");
  assert.equal(pausedRequestKind("lawyer-bundle", false), "plan");
  for (const id of ["firm-bundle-5", "firm-bundle-15", LIBRARY_SEAT_ITEM_ID]) {
    assert.equal(pausedRequestKind(id, false), "none", id);
    assert.equal(pausedRequestKind(id, true), "none", id);
  }
  assert.equal(pausedRequestKind("biz-sm-pro", false), "plan", "a card outside the book: as before");
});

// Owner v10, 19 Dec 2026 (prices rows 3.1 and 3.2)
test("the seat card's prices: a bundle firm reads 1,990 only; other firms and guests read both; companies read the ladder only", () => {
  const firm = librarySeatPriceBlock("firms", true, true);
  assert.match(firm.bundleLine ?? "", /١٬٩٩٠ ر\.س/);
  assert.deepEqual(firm.ladder, [], "never the company ladder to a firm on its bundle");
  assert.equal(firm.ladderTitle, null);
  const guest = librarySeatPriceBlock("firms", false, true);
  assert.equal(guest.bundleLine, firm.bundleLine);
  assert.match(guest.ladderTitle ?? "", /غير المشترك/);
  assert.equal(guest.ladder.length, 4);
  assert.match(guest.ladder.join(" "), /٦٬٩٩٠.*٤٬٩٩٠.*٣٬٩٩٠/);
  for (const audience of ["companies", "government", "ngo"] as const) {
    for (const flag of [true, false]) {
      const b = librarySeatPriceBlock(audience, flag, true);
      assert.deepEqual([b.bundleLine, b.ladderTitle, b.ladder.length], [null, null, 4], audience);
    }
  }
  const en = librarySeatPriceBlock("firms", false, false);
  assert.match(en.bundleLine ?? "", /SAR 1,990/);
  assert.match(en.ladder.join(" "), /SAR 6,990.*SAR 4,990.*SAR 3,990/);
  // nothing is promised of the time after the bundle (an open question with the owner)
  for (const b of [firm, guest]) assert.doesNotMatch(`${b.bundleLine} ${b.ladderTitle}`, /بعد انتهاء|دائم|مدى الحياة|عند التجديد/);
});

test("the seats API's answer → the 1,990 price only on the server's word; anything else shows both prices", () => {
  assert.equal(bundleFirmFromReply(200, { overview: {}, canBuy: true, seatRate: "firm_bundle" }), true);
  for (const [status, body] of [[200, { seatRate: "ladder" }], [200, { seatRate: null }], [200, {}], [503, { seatRate: "firm_bundle" }], [401, null], [null, null]] as const) {
    assert.equal(bundleFirmFromReply(status, body), false, JSON.stringify([status, body]));
  }
});

test("review L3: the seats API's answer → whether the seat cards may offer a purchase", () => {
  assert.equal(seatSaleFromReply(200, { overview: {}, canBuy: true }), "open");
  assert.equal(seatSaleFromReply(200, { overview: {} }), "open", "B: canBuy absent is true");
  assert.equal(seatSaleFromReply(200, { overview: {}, canBuy: false }), "owner-only");
  assert.equal(seatSaleFromReply(503, { error: "x" }), "unavailable", "the seat SQL not run (or the read failed): the same 503 checkout answers");
  assert.equal(seatSaleFromReply(500, null), "unavailable");
  assert.equal(seatSaleFromReply(null, null), "unavailable", "no answer at all");
  assert.equal(seatSaleFromReply(403, { error: "x" }), "not-manager");
  assert.equal(seatSaleFromReply(401, { error: "x" }), "unknown");
});
