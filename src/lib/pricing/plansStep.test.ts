/**
 * plansStep.test.ts — L-31 phase 1a (owner package 12-11): the plans step's
 * config and hand-off for a lawyer and a law firm (src/lib/pricing/plansStep.ts).
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/pricing/plansStep.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  MISSING_PRICES,
  NO_PLANS_CHOICE,
  PLANS_CODE_NOTE_AR,
  PLANS_CONFIG,
  cardCodeBox,
  choiceFromEntry,
  choiceName,
  choiceWaits,
  codeBoxFor,
  dropsKeptChoice,
  effectiveNext,
  firmTeamLabel,
  guestCodeNote,
  isCodeOnly,
  licencePanelNext,
  nextForChoice,
  optionLabel,
  optionPrice,
  plansCategoryFor,
  plansChoiceReady,
  plansEntryFrom,
  sameChoice,
  waitingBilling,
  type PlansCategory,
  type PlansChoice,
} from "./plansStep.ts";
import { PAYABLE_ITEMS, buyerAllowed } from "../payments/catalog.ts";
import { couponFieldShown } from "../payments/checkoutView.ts";
import { bookEntry, isOnSale, offeredBillings } from "./priceBook.ts";
import { LIBRARY_TRIAL_ACTIVATE_HREF } from "../campaigns/libraryTrialOffer.ts";
import { carriedNext, signupFormForNext } from "../auth/signupNext.ts";
import { forgetKeptChoice, keepChoice, readKeptChoice, type ChoiceStorage } from "../auth/keptChoice.ts";
import { LAWYER_DASHBOARD_HREF, afterVerifiedHref, signupNextFrom } from "../lawyerSignup/afterVerify.ts";

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

const BUYER: Record<PlansCategory, string> = { ngo: "ngo", government: "government", consultant: "lawyer", provider: "provider", lawyer: "lawyer", firm: "firm", individual: "individual" };
const CATEGORIES: PlansCategory[] = ["lawyer", "firm"];

function memoryStorage(): ChoiceStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

function pick(category: PlansCategory, itemId: string, billing: string, coupon: string | null = null): PlansChoice {
  for (const card of PLANS_CONFIG[category].cards) {
    const option = card.options.find((o) => o.itemId === itemId && o.billing === billing);
    if (option) return { card: card.key, option, coupon };
  }
  throw new Error(`${category}: no option ${itemId} ${billing}`);
}

// ── the config ──────────────────────────────────────────────────────────────

// Owner v9 (16 Dec 2026): the firm bundle (decision 3 / OWN16-28) and the
// client and company founder plans (file 10) are priced — C-1, C-2 and C-3
// leave the unpriced list; the firm gets its bundle card like the lawyer.
test("level 1: the lawyer's four cards and the firm's four (owner v9 priced the firm bundle)", () => {
  assert.deepEqual(PLANS_CONFIG.lawyer.cards.map((c) => c.key), ["library", "office", "bundle", "points"]);
  assert.deepEqual(PLANS_CONFIG.firm.cards.map((c) => c.key), ["library", "office", "bundle", "points"]);
  assert.deepEqual(MISSING_PRICES.map((m) => m.id), ["C-4", "C-5"], "only the association founder offer and «ربعي» are unpriced");
});

test("every option is on sale in its billing and sold to the card's account type", () => {
  for (const category of CATEGORIES) {
    for (const card of PLANS_CONFIG[category].cards) {
      assert.ok(card.options.length > 0, `${category}/${card.key} has options`);
      for (const o of card.options) {
        const entry = bookEntry(o.itemId);
        assert.ok(entry && isOnSale(entry), `${o.itemId} on sale`);
        assert.ok(offeredBillings(entry!).includes(o.billing), `${o.itemId} sold ${o.billing}`);
        assert.ok(buyerAllowed(PAYABLE_ITEMS[o.itemId], BUYER[category]), `${o.itemId} sold to ${category}`);
      }
    }
  }
});

test("level 2: durations, team sizes and point packs as the book sells them", () => {
  const lib = (c: PlansCategory) => PLANS_CONFIG[c].cards.find((x) => x.key === "library")!.options.map((o) => o.itemId);
  assert.deepEqual(lib("lawyer"), ["lib-m1", "lib-q1", "lib-q2", "lib-annual"]);
  assert.deepEqual(lib("firm"), ["lib-q1", "lib-q2", "lib-annual"], "the firm: 3 / 6 / 12 months (ruling 2)");
  // Owner v9 (16 Dec 2026, OWN16-26): the Article 18 consultant buys the library at the lawyer's prices — the same four passes as /pricing.
  assert.deepEqual(lib("consultant"), lib("lawyer"), "the consultant's library is the lawyer's");
  const office = PLANS_CONFIG.lawyer.cards.find((x) => x.key === "office")!;
  assert.deepEqual(office.options.map((o) => `${o.itemId}:${o.billing}`), ["lawyer-pro:quarterly", "lawyer-pro:semiannual", "lawyer-pro:yearly"]);
  const bundle = PLANS_CONFIG.lawyer.cards.find((x) => x.key === "bundle")!;
  assert.deepEqual(bundle.options.map((o) => `${o.itemId}:${o.billing}`), ["lawyer-bundle:quarterly", "lawyer-bundle:semiannual", "lawyer-bundle:yearly"]);
  const firmOffice = PLANS_CONFIG.firm.cards.find((x) => x.key === "office")!;
  assert.deepEqual(firmOffice.teamSizes, ["firm-basic", "firm-enterprise"]);
  assert.equal(firmOffice.options.length, 6);
  const firmBundle = PLANS_CONFIG.firm.cards.find((x) => x.key === "bundle")!;
  assert.deepEqual(firmBundle.teamSizes, ["firm-bundle-5", "firm-bundle-15"]);
  assert.deepEqual(firmBundle.options.map((o) => `${o.itemId}:${o.billing}`), [
    "firm-bundle-5:quarterly", "firm-bundle-5:semiannual", "firm-bundle-5:yearly",
    "firm-bundle-15:quarterly", "firm-bundle-15:semiannual", "firm-bundle-15:yearly",
  ]);
  for (const c of CATEGORIES) {
    const points = PLANS_CONFIG[c].cards.find((x) => x.key === "points")!;
    assert.deepEqual(points.options.map((o) => o.itemId), ["topup-500", "topup-1000", "topup-2500", "topup-5000", "topup-10000"], c);
    assert.ok(points.options.every((o) => o.billing === "once"));
  }
});

test("no price in the config: no 3-digit figure and no «ر.س» in the module's code", () => {
  const src = stripComments(read("src/lib/pricing/plansStep.ts"));
  assert.doesNotMatch(src, /[0-9٠-٩]{3,}/, "a price-like figure in plansStep.ts");
  assert.doesNotMatch(src, /ر\.س|SAR/);
});

test("the sales lines link where the catalog links (/pricing cards)", () => {
  // Owner v9 (OWN16-28): a team reaches the library through NAMED seats, never an open team library.
  const firmLibrary = PLANS_CONFIG.firm.cards.find((x) => x.key === "library")!.salesLine!;
  assert.equal(firmLibrary.ar, "لأعضاء الفريق: مقاعد مكتبة بالاسم");
  assert.equal(firmLibrary.href, "/pricing?audience=firms#library-seats");
  assert.match(read("src/components/pricing/LibrarySeatsCard.tsx"), /id=\{LIBRARY_SEATS_ANCHOR\}/, "the anchor exists on /pricing");
  const seats = PLANS_CONFIG.firm.cards.find((x) => x.key === "office")!.salesLine!;
  assert.match(read("src/constants/pricing/pricing.firms.ts"), new RegExp(`salesLine: \\{ label: "${seats.ar}", href: "${seats.href.replace(/[?]/g, "\\?")}" \\}`));
  assert.equal(PLANS_CONFIG.lawyer.cards.find((x) => x.key === "library")!.salesLine, undefined);
});

test("labels: durations, team sizes (FIRM_PLAN_SEATS) and point packs", () => {
  assert.equal(optionLabel({ itemId: "lib-m1", billing: "once" }, "ar"), "شهر");
  assert.equal(optionLabel({ itemId: "lib-q1", billing: "once" }, "ar"), "٣ أشهر");
  assert.equal(optionLabel({ itemId: "lib-annual", billing: "once" }, "ar"), "١٢ شهراً");
  assert.equal(optionLabel({ itemId: "lawyer-pro", billing: "semiannual" }, "ar"), "٦ أشهر");
  assert.equal(optionLabel({ itemId: "lawyer-pro", billing: "yearly" }, "en"), "12 months");
  assert.equal(optionLabel({ itemId: "topup-500", billing: "once" }, "ar"), "٥٠٠ نقطة · صالحة ٣ أشهر");
  assert.equal(optionLabel({ itemId: "topup-2500", billing: "once" }, "ar"), "٢٬٥٠٠ نقطة · صالحة ١٢ شهراً");
  assert.equal(firmTeamLabel("firm-basic", "ar"), "مكتب المحاماة — ٥ مقاعد");
  assert.equal(firmTeamLabel("firm-enterprise", "ar"), "شركة المحاماة — ١٥ مقعداً");
  assert.equal(firmTeamLabel("firm-bundle-5", "ar"), "مكتب المحاماة — ٥ مستخدمين، مقعد مكتبة واحد بالاسم");
  assert.equal(firmTeamLabel("firm-bundle-15", "ar"), "شركة المحاماة — ١٥ مستخدماً، مقعدان للمكتبة بالاسم");
  assert.equal(firmTeamLabel("firm-bundle-15", "en"), "Law firm — 15 users, 2 named library seats");
  assert.equal(choiceName("lawyer", pick("lawyer", "lawyer-pro", "quarterly"), "ar"), "إدارة المكتب · ٣ أشهر");
  assert.equal(choiceName("firm", pick("firm", "firm-basic", "yearly"), "ar"), "إدارة المكتب · مكتب المحاماة — ٥ مقاعد · ١٢ شهراً");
  assert.equal(choiceName("lawyer", { card: "points", option: null, coupon: null }, "ar"), "نقاط الذكاء الاصطناعي");
  assert.equal(choiceName("lawyer", NO_PLANS_CHOICE, "ar"), null);
});

test("prices come from the book; the launch price only from the server's map", () => {
  assert.deepEqual(optionPrice({ itemId: "lib-m1", billing: "once" }, null, "ar"), { price: "١٬١٩٩", original: null });
  assert.deepEqual(optionPrice({ itemId: "firm-basic", billing: "yearly" }, null, "ar"), { price: "٩٬٩٠٠", original: null });
  const launch = { "firm-basic:yearly": { sar: 8415, listSar: 9900 } };
  assert.deepEqual(optionPrice({ itemId: "firm-basic", billing: "yearly" }, launch, "ar"), { price: "٨٬٤١٥", original: "٩٬٩٠٠" });
  assert.deepEqual(optionPrice({ itemId: "firm-basic", billing: "quarterly" }, launch, "ar"), { price: "٢٬٩٩٠", original: null });
  assert.equal(optionPrice({ itemId: "no-such", billing: "once" }, null, "ar"), null);
});

// ── the code box (L-35) ─────────────────────────────────────────────────────

test("codeBoxFor: lawyer and firm only, never a top-up or the founder membership — couponFieldShown's parity", () => {
  assert.equal(codeBoxFor("lawyer", "lib-m1"), true);
  assert.equal(codeBoxFor("lawyer", "lawyer-pro"), true);
  assert.equal(codeBoxFor("lawyer", "lawyer-bundle"), true);
  assert.equal(codeBoxFor("lawyer", "topup-500"), false);
  assert.equal(codeBoxFor("lawyer", "lawyer-founder-2026"), false);
  assert.equal(codeBoxFor("firm", "firm-basic"), true);
  assert.equal(codeBoxFor("firm", "lib-q1"), true);
  assert.equal(codeBoxFor("firm", "topup-1000"), false);
  assert.equal(codeBoxFor("lawyer", "no-such"), false);
  for (const c of CATEGORIES) {
    for (const card of PLANS_CONFIG[c].cards) {
      for (const o of card.options) assert.equal(codeBoxFor(c, o.itemId), couponFieldShown(PAYABLE_ITEMS[o.itemId], true), o.itemId);
    }
    assert.equal(cardCodeBox(c, PLANS_CONFIG[c].cards.find((x) => x.key === "points")!), false);
    assert.equal(cardCodeBox(c, PLANS_CONFIG[c].cards.find((x) => x.key === "office")!), true);
  }
});

// ── the hand-off ────────────────────────────────────────────────────────────

test("nextForChoice: the checkout of the option, the code carried only where it can apply", () => {
  assert.equal(nextForChoice("lawyer", pick("lawyer", "lib-m1", "once", "lawyer30")), LIBRARY_TRIAL_ACTIVATE_HREF);
  assert.equal(nextForChoice("lawyer", pick("lawyer", "lawyer-pro", "quarterly", " abc1 ")), "/checkout?item=lawyer-pro&billing=quarterly&coupon=ABC1");
  assert.equal(nextForChoice("lawyer", pick("lawyer", "lawyer-bundle", "yearly")), "/checkout?item=lawyer-bundle&billing=yearly");
  assert.equal(nextForChoice("lawyer", pick("lawyer", "topup-500", "once", "ABC1")), "/checkout?item=topup-500&billing=once", "never a code on a top-up");
  assert.equal(nextForChoice("lawyer", pick("lawyer", "lawyer-pro", "yearly", "LAWYER30")), "/checkout?item=lawyer-pro&billing=yearly", "LAWYER30 rides only with the library month");
  assert.equal(nextForChoice("firm", pick("firm", "lib-q1", "once", "LAWYER30")), "/checkout?item=lib-q1&billing=once", "LAWYER30 is not a firm's");
  assert.equal(nextForChoice("firm", pick("firm", "firm-enterprise", "semiannual", "FIRM10")), "/checkout?item=firm-enterprise&billing=semiannual&coupon=FIRM10");
  assert.equal(nextForChoice("firm", pick("firm", "firm-bundle-5", "quarterly")), "/checkout?item=firm-bundle-5&billing=quarterly");
  assert.deepEqual(choiceFromEntry("firm", { next: null, plan: "firm-bundle-15", billing: "semiannual" }), pick("firm", "firm-bundle-15", "semiannual"), "a /pricing bundle card's sign-up keeps the choice");
  assert.equal(nextForChoice("lawyer", pick("lawyer", "lawyer-pro", "yearly", "a b")), "/checkout?item=lawyer-pro&billing=yearly", "a malformed code is dropped");
  assert.equal(nextForChoice("lawyer", NO_PLANS_CHOICE), null, "free: no next");
  assert.equal(nextForChoice("lawyer", { card: "office", option: null, coupon: null }), null, "incomplete: no next");
  assert.equal(nextForChoice("lawyer", { card: "office", option: null, coupon: "ABC1" }), null, "a card without its option is not code-only");
});

// ── owner update (11 Dec): the code box at the bottom, a code with no plan ───

const codeOnly = (coupon: string | null): PlansChoice => ({ card: null, option: null, coupon });

test("code only: LAWYER30 goes to its activation, any other code to /redeem once the account exists", () => {
  assert.equal(nextForChoice("lawyer", codeOnly("lawyer30")), LIBRARY_TRIAL_ACTIVATE_HREF, "the advocate's free month, as the offer link");
  assert.equal(nextForChoice("lawyer", codeOnly(" abc1 ")), "/redeem?code=ABC1");
  assert.equal(nextForChoice("firm", codeOnly("FIRM10")), "/redeem?code=FIRM10");
  assert.equal(nextForChoice("firm", codeOnly("LAWYER30")), null, "LAWYER30 is not a firm's: no hand-off, the box says why");
  assert.equal(nextForChoice("lawyer", codeOnly("a b")), null, "a malformed code is no code: free");
  assert.equal(nextForChoice("lawyer", codeOnly(null)), null, "neither plan nor code: free");
  // (a) a plan only and (b) a plan + a code stay as they were
  assert.equal(nextForChoice("lawyer", pick("lawyer", "lib-q1", "once")), "/checkout?item=lib-q1&billing=once");
  assert.equal(nextForChoice("lawyer", pick("lawyer", "lib-q1", "once", "ABC1")), "/checkout?item=lib-q1&billing=once&coupon=ABC1");
  // a plan that takes no code (points) + a code: the plan alone; the box offers «تابع بالكود وحده»
  assert.equal(nextForChoice("firm", pick("firm", "topup-500", "once", "ABC1")), "/checkout?item=topup-500&billing=once");
  assert.equal(isCodeOnly(codeOnly("ABC1")), true);
  assert.equal(isCodeOnly(codeOnly("a b")), false);
  assert.equal(isCodeOnly(pick("lawyer", "lib-q1", "once", "ABC1")), false);
  assert.equal(isCodeOnly({ card: "library", option: null, coupon: "ABC1" }), false);
  assert.equal(plansChoiceReady(codeOnly("ABC1")), true, "a code with no plan finishes the step");
  assert.equal(choiceName("lawyer", codeOnly("abc1"), "ar"), "الكود ABC1");
  assert.equal(choiceName("firm", codeOnly("abc1"), "en"), "Code ABC1");
});

test("code only: the hand-off is kept and survives every hop; nothing is spent on the way", () => {
  const next = nextForChoice("lawyer", codeOnly("ABC1"))!;
  assert.equal(carriedNext(next), next);
  const storage = memoryStorage();
  assert.equal(keepChoice(storage, next, 1_000), true, "an interrupted sign-up still ends on the code's own page");
  assert.equal(readKeptChoice(storage, 2_000), next);
  assert.equal(signupFormForNext(next), null);
  // the entry round-trips: a reload or a sign-in link that carries it
  assert.deepEqual(choiceFromEntry("lawyer", { next, plan: null, billing: null }), codeOnly("ABC1"));
  assert.deepEqual(choiceFromEntry("firm", { next: "/redeem?code=firm10", plan: null, billing: null }), codeOnly("FIRM10"));
  assert.equal(choiceFromEntry("lawyer", { next: "/redeem", plan: null, billing: null }), null);
  assert.equal(choiceFromEntry("lawyer", { next: "/redeem?code=a%20b", plan: null, billing: null }), null);
  // the module only builds links: no fetch, no write
  const src = readFileSync(join(process.cwd(), "src/lib/pricing/plansStep.ts"), "utf8");
  assert.doesNotMatch(src, /fetch\(|\.insert\(|\.update\(|\.rpc\(/);
});

test("choiceWaits: a code-only or paid choice the URL's next does not carry waits for step 5", () => {
  assert.equal(choiceWaits(null, codeOnly("ABC1"), null), true);
  assert.equal(choiceWaits("/redeem?code=ABC1", codeOnly("ABC1"), codeOnly("ABC1")), false, "the next already carries it");
  assert.equal(choiceWaits("/laws-offer", codeOnly("ABC1"), choiceFromEntry("lawyer", { next: "/laws-offer", plan: null, billing: null })), true);
  assert.equal(choiceWaits(null, pick("lawyer", "lib-q1", "once"), null), true);
  assert.equal(choiceWaits(null, NO_PLANS_CHOICE, null), false);
  assert.equal(choiceWaits(null, { card: "office", option: null, coupon: "ABC1" }, null), false);
  assert.equal(waitingBilling(null, codeOnly("ABC1"), null), null, "a code has no billing: nothing is saved as a pending plan");
  const entry = choiceFromEntry("lawyer", { next: "/laws-offer", plan: null, billing: null });
  assert.equal(effectiveNext("/laws-offer", codeOnly("ABC1"), entry, "lawyer"), "/redeem?code=ABC1");
  assert.equal(effectiveNext("/redeem?code=ABC1", codeOnly("abc1"), codeOnly("ABC1"), "lawyer"), "/redeem?code=ABC1");
});

test("the hand-off survives every hop: carriedNext, the kept choice, and the form it names", () => {
  const cases: [PlansCategory, PlansChoice, "lawyer" | "firm" | null][] = [
    ["lawyer", pick("lawyer", "lib-m1", "once", "LAWYER30"), "lawyer"],
    ["lawyer", pick("lawyer", "lawyer-pro", "quarterly", "ABC1"), "lawyer"],
    ["lawyer", pick("lawyer", "topup-500", "once"), null],
    ["firm", pick("firm", "firm-basic", "yearly"), "firm"],
    ["firm", pick("firm", "lib-annual", "once"), null],
    ["lawyer", { card: null, option: null, coupon: "LAWYER30" }, "lawyer"],
  ];
  for (const [c, choice, form] of cases) {
    const next = nextForChoice(c, choice)!;
    assert.equal(carriedNext(next), next, next);
    const storage = memoryStorage();
    assert.equal(keepChoice(storage, next, 1_000), true, next);
    assert.equal(readKeptChoice(storage, 2_000), next);
    assert.equal(signupFormForNext(next)?.type ?? null, form, next);
  }
});

test("choiceFromEntry: the LAWYER30 link, /laws-offer, a checkout, /laws/subscribe and /pricing's ?plan= round-trip", () => {
  const e = (next: string | null, plan: string | null = null, billing: string | null = null) => ({ next, plan, billing });
  const trial = choiceFromEntry("lawyer", e(LIBRARY_TRIAL_ACTIVATE_HREF))!;
  assert.deepEqual(trial, pick("lawyer", "lib-m1", "once", "LAWYER30"));
  assert.equal(nextForChoice("lawyer", trial), LIBRARY_TRIAL_ACTIVATE_HREF);

  const offer = choiceFromEntry("lawyer", e("/laws-offer"))!;
  assert.equal(offer.via, "laws-offer");
  assert.ok(sameChoice(offer, pick("lawyer", "lib-m1", "once", "LAWYER30")));
  assert.equal(choiceFromEntry("firm", e("/laws-offer")), null, "the offer is the lawyers'");

  const pro = choiceFromEntry("lawyer", e("/checkout?item=lawyer-pro&billing=yearly&coupon=abc1"))!;
  assert.deepEqual(pro, pick("lawyer", "lawyer-pro", "yearly", "ABC1"));
  assert.equal(nextForChoice("lawyer", pro), "/checkout?item=lawyer-pro&billing=yearly&coupon=ABC1");
  assert.equal(choiceFromEntry("lawyer", e("/checkout?item=ind-ai&billing=yearly")), null, "not a lawyer's item");
  assert.equal(choiceFromEntry("firm", e("/checkout?item=lib-m1&billing=once&coupon=LAWYER30")), null);

  assert.deepEqual(choiceFromEntry("lawyer", e("/laws/subscribe?plan=lib-annual")), pick("lawyer", "lib-annual", "once"));

  for (const c of CATEGORIES) {
    assert.deepEqual(choiceFromEntry(c, e(null, "topup-500")), pick(c, "topup-500", "once"), `${c}: a top-up link keeps its pack`);
    assert.deepEqual(choiceFromEntry(c, e(null, "topup-10000", "yearly")), pick(c, "topup-10000", "once"));
    assert.deepEqual(choiceFromEntry(c, e(null, "lib-q1")), pick(c, "lib-q1", "once"));
  }
  assert.equal(choiceFromEntry("firm", e(null, "lib-m1")), null, "no library month for a firm");
  assert.deepEqual(choiceFromEntry("lawyer", e(null, "lawyer-pro", "quarterly")), pick("lawyer", "lawyer-pro", "quarterly"));
  assert.deepEqual(choiceFromEntry("lawyer", e(null, "lawyer-pro")), pick("lawyer", "lawyer-pro", "yearly"), "no cycle: yearly");
  assert.deepEqual(choiceFromEntry("lawyer", e(null, "lawyer-pro", "monthly")), pick("lawyer", "lawyer-pro", "yearly"), "a cycle not sold: yearly");
  assert.deepEqual(choiceFromEntry("firm", e(null, "firm-enterprise", "semiannual")), pick("firm", "firm-enterprise", "semiannual"));
  assert.equal(choiceFromEntry("lawyer", e(null, "firm-basic")), null, "another role's plan");
  assert.equal(choiceFromEntry("lawyer", e(null, "lawyer-founder-2026")), null, "the founder offer is not a level-1 card");
  assert.deepEqual(choiceFromEntry("lawyer", e("/dashboard/lawyer", "lib-q2")), pick("lawyer", "lib-q2", "once"), "a next that names no choice falls back to ?plan=");
  assert.equal(choiceFromEntry("lawyer", e(null)), null);
  assert.equal(choiceFromEntry("lawyer", e("//evil.example/checkout?item=lib-m1&billing=once")), null);
});

test("plansEntryFrom: ?plan= and ?billing= of the sign-up link", () => {
  assert.deepEqual(plansEntryFrom("?type=lawyer&plan=topup-500&billing=yearly"), { plan: "topup-500", billing: "yearly" });
  assert.deepEqual(plansEntryFrom(""), { plan: null, billing: null });
  assert.deepEqual(plansEntryFrom(null), { plan: null, billing: null });
});

test("effectiveNext: the entry's next passes unchanged until the choice changes (KC-1)", () => {
  const entry = choiceFromEntry("lawyer", { next: "/laws-offer", plan: null, billing: null });
  assert.equal(effectiveNext("/laws-offer", entry!, entry, "lawyer"), "/laws-offer", "untouched /laws-offer stays");
  assert.equal(effectiveNext("/laws-offer", pick("lawyer", "lib-m1", "once", "LAWYER30"), entry, "lawyer"), "/laws-offer", "re-picking the same is no change");
  const changed = pick("lawyer", "lawyer-pro", "quarterly");
  assert.equal(effectiveNext("/laws-offer", changed, entry, "lawyer"), "/checkout?item=lawyer-pro&billing=quarterly");
  assert.equal(effectiveNext("/laws-offer", NO_PLANS_CHOICE, entry, "lawyer"), null, "free: no next");
  // a next that names no choice: unchanged while nothing is picked
  assert.equal(effectiveNext("/checkout?item=ind-ai&billing=yearly", NO_PLANS_CHOICE, null, "lawyer"), "/checkout?item=ind-ai&billing=yearly");
  assert.equal(effectiveNext(null, NO_PLANS_CHOICE, null, "firm"), null);
  // /pricing's ?plan= (no next): the URL carries no next, the plan waits below
  const plan = choiceFromEntry("firm", { next: null, plan: "firm-basic", billing: "yearly" });
  assert.equal(effectiveNext(null, plan!, plan, "firm"), null);
});

test("waitingBilling: a choice the URL's next does not carry waits on the page (the licence panel's redirect stays off)", () => {
  const entry = choiceFromEntry("lawyer", { next: "/laws-offer", plan: null, billing: null });
  assert.equal(waitingBilling("/laws-offer", entry!, entry), null, "untouched /laws-offer: the panel takes him there, as today");
  assert.equal(waitingBilling("/laws-offer", pick("lawyer", "lib-q1", "once"), entry), "once");
  assert.equal(waitingBilling("/laws-offer", NO_PLANS_CHOICE, entry), null);
  const plan = choiceFromEntry("lawyer", { next: null, plan: "lawyer-pro", billing: "quarterly" });
  assert.equal(waitingBilling(null, plan!, plan), "quarterly", "?plan= from /pricing waits, as today");
  assert.equal(waitingBilling(null, { card: "office", option: null, coupon: null }, null), null);
});

test("plansChoiceReady and plansCategoryFor", () => {
  assert.equal(plansChoiceReady(NO_PLANS_CHOICE), true, "free");
  assert.equal(plansChoiceReady({ card: "library", option: null, coupon: null }), false, "a card without its duration");
  assert.equal(plansChoiceReady(pick("lawyer", "lib-q1", "once")), true);
  assert.equal(plansCategoryFor("lawyer"), "lawyer");
  assert.equal(plansCategoryFor("firm"), "firm");
  assert.equal(plansCategoryFor("consultant"), "consultant");
  for (const type of ["notary", "tracker", "arbitrator"]) assert.equal(plansCategoryFor(type), "provider");
  assert.equal(plansCategoryFor(null), null);
});

test("guestCodeNote: LAWYER30 explained on the screen, any other code checked after the account exists", () => {
  const m1 = pick("lawyer", "lib-m1", "once", "LAWYER30");
  assert.equal(guestCodeNote("lawyer", m1, "live"), "lawyer30-applies");
  assert.equal(guestCodeNote("lawyer", pick("lawyer", "lawyer-pro", "yearly", "LAWYER30"), "live"), "lawyer30-goto");
  assert.equal(guestCodeNote("lawyer", pick("lawyer", "lib-q1", "once", "LAWYER30"), "live"), "lawyer30-goto");
  assert.equal(guestCodeNote("lawyer", m1, "ended"), "lawyer30-ended");
  assert.equal(guestCodeNote("lawyer", m1, "unknown"), "checked-later", "no free-month promise while the campaign is not known to be live");
  assert.equal(guestCodeNote("firm", pick("firm", "lib-q1", "once", "LAWYER30"), "live"), "lawyer30-lawyers-only");
  assert.equal(guestCodeNote("firm", pick("firm", "firm-basic", "yearly", "FIRM10"), "live"), "checked-later");
  assert.equal(guestCodeNote("lawyer", pick("lawyer", "lawyer-pro", "yearly"), "live"), "none");
  // owner update (11 Dec): the box stands alone — a code with no plan, or before a duration
  const only = (coupon: string): PlansChoice => ({ card: null, option: null, coupon });
  assert.equal(guestCodeNote("lawyer", only("LAWYER30"), "live"), "lawyer30-applies");
  assert.equal(guestCodeNote("lawyer", only("LAWYER30"), "unknown"), "checked-later");
  assert.equal(guestCodeNote("lawyer", only("ABC1"), "live"), "checked-later");
  assert.equal(guestCodeNote("firm", only("LAWYER30"), "live"), "lawyer30-lawyers-only");
  assert.equal(guestCodeNote("lawyer", { card: "library", option: null, coupon: "LAWYER30" }, "live"), "lawyer30-applies", "no duration yet: the code's own effect");
  assert.equal(guestCodeNote("lawyer", pick("lawyer", "topup-500", "once", "LAWYER30"), "live"), "lawyer30-goto");
  assert.equal(guestCodeNote("firm", pick("firm", "topup-500", "once", "ABC1"), "live"), "code-not-for-option", "points take no code: said, and «تابع بالكود وحده» offered");
  assert.equal(guestCodeNote("lawyer", only("a b"), "live"), "none");
  // the owner's sentences, word for word
  assert.ok(PLANS_CODE_NOTE_AR["lawyer30-applies"].startsWith("المكتبة شهراً مجاناً بعد اعتماد رخصتك"));
  assert.match(PLANS_CODE_NOTE_AR["lawyer30-applies"], /مرة واحدة/, "never an unconditional promise");
  assert.equal(PLANS_CODE_NOTE_AR["checked-later"], "سيُتحقق من الكود بعد إنشاء حسابك مباشرة.");
  assert.match(PLANS_CODE_NOTE_AR["code-not-for-option"], /النقاط/);
});

// ── merge review I-1: the licence panel's exit follows the step-4 choice ─────

test("licencePanelNext: the licence panel leaves for the choice step 4 left, never the link's abandoned next", () => {
  const lawsOffer = choiceFromEntry("lawyer", { next: "/laws-offer", plan: null, billing: null });
  const cases: [string, string | null, PlansChoice, PlansChoice | null, PlansCategory, string | null][] = [
    // a code alone, no link next: the code's own page (LAWYER30: its activation)
    ["LAWYER30 alone", null, codeOnly("LAWYER30"), null, "lawyer", LIBRARY_TRIAL_ACTIVATE_HREF],
    ["another code alone", null, codeOnly("abc1"), null, "lawyer", "/redeem?code=ABC1"],
    ["a firm's code alone", null, codeOnly("FIRM10"), null, "firm", "/redeem?code=FIRM10"],
    // came by /laws-offer, then changed: the new choice, not /laws-offer
    ["/laws-offer → a code", "/laws-offer", codeOnly("ABC1"), lawsOffer, "lawyer", "/redeem?code=ABC1"],
    ["/laws-offer → another plan", "/laws-offer", pick("lawyer", "lawyer-pro", "quarterly"), lawsOffer, "lawyer", "/checkout?item=lawyer-pro&billing=quarterly"],
    ["/laws-offer → free", "/laws-offer", NO_PLANS_CHOICE, lawsOffer, "lawyer", null],
    // untouched: the link's next, as before
    ["/laws-offer untouched", "/laws-offer", lawsOffer!, lawsOffer, "lawyer", "/laws-offer"],
    // /pricing's ?plan= (no next): the plan waiting below, the same href as «أكمل اختيارك»
    ["?plan= untouched", null, pick("lawyer", "lawyer-pro", "quarterly"), pick("lawyer", "lawyer-pro", "quarterly"), "lawyer", "/checkout?item=lawyer-pro&billing=quarterly"],
    ["nothing chosen", null, NO_PLANS_CHOICE, null, "lawyer", null],
  ];
  for (const [name, entryNext, choice, entryChoice, category, want] of cases) {
    const next = licencePanelNext(entryNext, choice, entryChoice, category);
    assert.equal(next, want, name);
    // the panel goes there once verified; null → the dashboard
    assert.equal(afterVerifiedHref(next), want ?? LAWYER_DASHBOARD_HREF, name);
    // a waiting choice: the panel's «المتابعة» and «أكمل اختيارك» are one link
    if (choiceWaits(entryNext, choice, entryChoice)) assert.equal(next, nextForChoice(category, choice), name);
    // the verify page (no session at sign-up) reads it back from ?next= unchanged
    if (next) assert.equal(signupNextFrom(`?next=${encodeURIComponent(next)}`), next, name);
  }
});

// ── merge review I-2: a dropped choice is not replayed after the code / sign-in ──

test("dropsKeptChoice: a plan or a code picked and then dropped clears the kept choice; an untouched page keeps an earlier one", () => {
  // the page's effect, as written: keep the next, else forget when the choice was dropped
  const effect = (storage: ChoiceStorage, signupNext: string | null, entryNext: string | null, picked: boolean, now: number) => {
    if (!keepChoice(storage, signupNext, now) && dropsKeptChoice(signupNext, entryNext, picked)) forgetKeptChoice(storage);
  };
  // the review's case: a firm with no link next picks «إدارة المكتب · ٣ أشهر», then «ابدأ مجاناً»
  const firm = memoryStorage();
  const plan = nextForChoice("firm", pick("firm", "firm-basic", "quarterly"))!;
  effect(firm, plan, null, true, 1_000);
  assert.equal(readKeptChoice(firm, 2_000), plan, "kept while chosen");
  effect(firm, null, null, true, 3_000);
  assert.equal(readKeptChoice(firm, 4_000), null, "dropped: /verify-phone and /login replay nothing");
  // a code applied, then removed: /redeem is not replayed (nor a coupon try spent)
  const code = memoryStorage();
  effect(code, nextForChoice("lawyer", codeOnly("ABC1")), null, true, 1_000);
  effect(code, null, null, true, 2_000);
  assert.equal(readKeptChoice(code, 3_000), null);
  // the link's next changed to free: dropped, as before
  const link = memoryStorage();
  effect(link, "/laws-offer", "/laws-offer", false, 1_000);
  effect(link, null, "/laws-offer", true, 2_000);
  assert.equal(readKeptChoice(link, 3_000), null);
  // nobody touched the step: an earlier guest checkout's kept choice stays
  const earlier = memoryStorage();
  keepChoice(earlier, "/checkout?item=lib-q1&billing=once", 1_000);
  effect(earlier, null, null, false, 2_000);
  assert.equal(readKeptChoice(earlier, 3_000), "/checkout?item=lib-q1&billing=once");
  assert.equal(dropsKeptChoice("/checkout?item=lib-q1&billing=once", null, true), false, "a choice handed on is kept, not dropped");
});
