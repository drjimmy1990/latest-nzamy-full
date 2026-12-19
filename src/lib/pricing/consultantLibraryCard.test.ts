/**
 * Owner v10 (19 Dec 2026, A 6.2 / live note 3): the «مقدمو الخدمات» tab of
 * /pricing names the library passes an independent legal consultant may buy,
 * at the price book's prices, and says who may buy them. Nobody else on that
 * tab is offered them: a notary, arbitrator or government agent (`provider`) is
 * refused at checkout, so he never sees the card.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/pricing/consultantLibraryCard.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buyerAllowed } from "../payments/catalog.ts";
import { libraryPurchaseEligibility } from "../library/libraryPurchaseEligibility.ts";
import { bookEntry, bookPriceText } from "./priceBook.ts";
import { choiceFromEntry, plansCategoryFor, plansEntryFrom } from "./plansStep.ts";
import { consultantLibraryPasses, consultantLibraryRegisterHref, consultantLibraryView } from "./consultantLibraryCard.ts";

const PASSES = ["lib-m1", "lib-q1", "lib-q2", "lib-annual"];
const who = (userType: string | null, over: object = {}) =>
  consultantLibraryView({ audience: "providers", loading: false, isLoggedIn: true, userType, libraryLocked: false, ...over });

test("the four passes, in order, at the book's own prices", () => {
  const rows = consultantLibraryPasses(null, "ar");
  assert.deepEqual(rows.map((r) => r.id), PASSES);
  for (const r of rows) assert.equal(r.price, bookPriceText(r.id, "once", "ar"), r.id);
  // the owner's figures (19 Dec 2026), said once here so that a change in the book is noticed
  assert.deepEqual(rows.map((r) => r.price), ["١٬١٩٩", "١٬٩٩٠", "٣٬٧٩٠", "٦٬٩٩٠"]);
  assert.deepEqual(rows.map((r) => r.label), ["شهر", "٣ أشهر", "٦ أشهر", "١٢ شهراً"]);
});

test("a launch price the server runs is shown here as on the lawyers' tab, the listed one beside it", () => {
  const list = 1990;
  const row = consultantLibraryPasses({ "lib-q1:once": { sar: 1500, listSar: list } }, "en").find((r) => r.id === "lib-q1");
  assert.deepEqual([row?.price, row?.original], ["1,500", "1,990"]);
});

test("who sees it: a guest with sign-up links, an admin without any; never a provider account, another tab or a loading session", () => {
  assert.equal(who(null, { isLoggedIn: false }), "guest");
  assert.equal(who("admin"), "display");
  assert.equal(who(null), "display", "an account with no type yet: the prices, no link");
  for (const t of ["provider", "lawyer", "firm", "individual", "corporate", "micro", "ngo", "government"]) assert.equal(who(t), "hidden", t);
  assert.equal(who(null, { loading: true, isLoggedIn: false }), "hidden");
  assert.equal(who("admin", { libraryLocked: true }), "hidden");
  for (const audience of ["lawyers", "firms", "companies", "individuals", "micro", "ngo", "government"] as const) {
    assert.equal(who(null, { audience, isLoggedIn: false }), "hidden", audience);
  }
});

test("what the card says about the buyer is what the sale decides", () => {
  for (const id of PASSES) {
    const entry = bookEntry(id)!;
    assert.equal(buyerAllowed(entry, "lawyer"), true, "the consultant is a lawyer account of the consultant kind");
    assert.equal(buyerAllowed(entry, "provider"), false, id);
  }
  // the library checkout's own rule (it refuses a provider account before any payment)
  assert.equal(libraryPurchaseEligibility("lawyer").eligible, true);
  assert.equal(libraryPurchaseEligibility("provider").eligible, false);
  const card = readFileSync(new URL("../../components/pricing/ConsultantLibraryCard.tsx", import.meta.url), "utf8");
  assert.match(card, /المستشار القانوني المستقل \(م\/١٨\)/);
  assert.match(card, /ولا تُباع لحسابات الموثّق والمحكّم والمراجع الحكومي/);
  for (const lang of ["ar", "en"] as const) {
    for (const r of consultantLibraryPasses(null, lang)) assert.ok(!card.includes(r.price), `${r.price} is typed on the card`);
  }
  assert.doesNotMatch(card, /1,?199|1,?990|3,?790|6,?990/);
  assert.match(card, /<VatNoticeText/);
});

test("the guest's link opens the consultant sign-up with that very pass chosen", () => {
  for (const id of PASSES) {
    const url = new URL(consultantLibraryRegisterHref(id), "https://example.test");
    assert.equal(url.pathname, "/register/provider");
    const category = plansCategoryFor(url.searchParams.get("type"));
    assert.equal(category, "consultant");
    assert.deepEqual(choiceFromEntry("consultant", { next: null, ...plansEntryFrom(url.search) })?.option, { itemId: id, billing: "once" });
  }
});

test("/pricing draws it under the providers' cards, from the page's own session and lock", () => {
  const page = readFileSync(new URL("../../app/pricing/page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(page, /<ConsultantLibraryCard isAr=\{isAr\} view=\{consultantLibraryView\(\{ audience, loading: userLoading, isLoggedIn, userType, libraryLocked: libraryLock\.locked \}\)\} \/>/);
  assert.ok(page.indexOf("<PricingCards") < page.indexOf("<ConsultantLibraryCard") && page.indexOf("<ConsultantLibraryCard") < page.indexOf("<PricingComparison"));
});
