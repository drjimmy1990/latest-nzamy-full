/**
 * L-31, the individual's plans step (owner v3, 11 Dec: 08 line 16, 09 items
 * 4–5; plan reports/l31-plans-screen-PLAN.md «Phase 2 — Individual»).
 *
 *   - Main choices: «ابدأ مجاناً» · «الباقة الذكية» (ind-ai) · «ربعي» (shown
 *     «قريباً», never picked: no price, no benefits yet — 08).
 *   - Points are an add-on, not a main choice (09 item 5); one service is a
 *     separate choice with no product (after the account: the services list).
 *   - The protection membership is not on the screen (09 item 5; not sold).
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  MISSING_PRICES,
  PLANS_CODE_NOTE_AR,
  PLANS_CODE_NOTE_EN,
  PLANS_CONFIG,
  SERVICE_REQUEST_PATH,
  choiceFromEntry,
  choiceName,
  clientPlansCategoryFor,
  codeBoxFor,
  guestCodeNote,
  isCodeOnly,
  nextForChoice,
  plansChoiceReady,
  plansHandoffNext,
  pickedCardChoice,
  type PlansChoice,
} from "./plansStep.ts";
import { buyerAllowed, sellableItem } from "../payments/catalog.ts";
import { bookEntry, isOnSale } from "./priceBook.ts";

const IND = PLANS_CONFIG.individual;
const card = (key: string) => IND.cards.find((c) => c.key === key);

test("individual: the account type of the client form's «فرد» card", () => {
  assert.equal(IND.buyer, "individual");
  assert.equal(clientPlansCategoryFor("individual"), "individual");
  for (const sector of ["ngo", "government"]) assert.equal(clientPlansCategoryFor(sector), sector);
  for (const other of ["company", "micro", null, undefined, "lawyer"]) {
    assert.equal(clientPlansCategoryFor(other), null, String(other));
  }
});

test("individual: main choices are free, the smart plan and ربعي; points are an add-on; one service is a choice with no product", () => {
  assert.ok(IND.freeCard, "«ابدأ مجاناً» is a main choice (owner 08 / 09)");
  assert.equal(IND.freeCard!.titleAr, "ابدأ مجاناً");
  const main = IND.cards.filter((c) => !c.addon && !c.href).map((c) => c.key);
  assert.deepEqual(main, ["smart", "group"]);
  assert.equal(card("points")!.addon, true, "09 item 5: «بطاقتا الشحن ليستا فئتين رئيسيتين»");
  assert.equal(card("service")!.href, SERVICE_REQUEST_PATH);
  assert.equal(SERVICE_REQUEST_PATH, "/dashboard/client/services");
  assert.deepEqual(card("service")!.options, []);
  assert.equal(card("smart")!.titleAr, "الباقة الذكية");
  assert.equal(card("group")!.titleAr, "ربعي");
});

test("individual: ربعي is «قريباً» — no option, no price, never picked, never an entry", () => {
  const group = card("group")!;
  assert.equal(group.soon, true);
  assert.deepEqual(group.options, []);
  assert.ok(MISSING_PRICES.some((m) => m.nameAr === "ربعي"), "listed with the unpriced products (class C)");
  const picked: PlansChoice = { card: "group", option: null, coupon: null };
  assert.equal(plansChoiceReady(picked), false);
  assert.equal(nextForChoice("individual", picked), null);
});

test("individual: no protection membership, no preventive plan, no professional pack anywhere on the screen", () => {
  const ids = IND.cards.flatMap((c) => c.options.map((o) => o.itemId));
  for (const gone of ["ind-litigation", "ind-preventive", "ind-protection", "topup-50", "topup-500"]) {
    assert.ok(!ids.includes(gone), gone);
  }
});

test("individual: every option is on sale and sold to an individual (the book decides)", () => {
  const options = IND.cards.flatMap((c) => c.options);
  assert.ok(options.length > 0);
  for (const o of options) {
    const entry = bookEntry(o.itemId);
    assert.ok(entry && isOnSale(entry), o.itemId);
    assert.ok(buyerAllowed(sellableItem(o.itemId)!, "individual"), o.itemId);
  }
  assert.deepEqual(card("smart")!.options, [{ itemId: "ind-ai", billing: "yearly" }], "the smart plan's retired cycles stay out");
  assert.deepEqual(card("points")!.options.map((o) => o.itemId), ["topup-100", "topup-250"]);
});

test("individual: the code box shows on the smart plan only (L-35; checkout's own rule)", () => {
  assert.equal(codeBoxFor("individual", "ind-ai"), true);
  assert.equal(codeBoxFor("individual", "topup-100"), false);
  assert.equal(codeBoxFor("individual", "topup-250"), false);
});

test("individual: the hand-off — the smart plan's checkout (with its code), a pack's, the services list, a code alone, free", () => {
  const smart: PlansChoice = { card: "smart", option: { itemId: "ind-ai", billing: "yearly" }, coupon: null };
  assert.equal(nextForChoice("individual", smart), "/checkout?item=ind-ai&billing=yearly");
  assert.equal(nextForChoice("individual", { ...smart, coupon: " save10 " }), "/checkout?item=ind-ai&billing=yearly&coupon=SAVE10");
  const pack: PlansChoice = { card: "points", option: { itemId: "topup-100", billing: "once" }, coupon: "SAVE10" };
  assert.equal(nextForChoice("individual", pack), "/checkout?item=topup-100&billing=once", "no code on a top-up");
  const service: PlansChoice = { card: "service", option: null, coupon: null };
  assert.equal(plansChoiceReady(service), true);
  assert.equal(nextForChoice("individual", service), "/dashboard/client/services");
  assert.equal(choiceName("individual", service, "ar"), "طلب خدمة واحدة");
  const codeOnly: PlansChoice = { card: null, option: null, coupon: "gift1" };
  assert.equal(isCodeOnly(codeOnly), true);
  assert.equal(nextForChoice("individual", codeOnly), "/redeem?code=GIFT1");
  assert.equal(nextForChoice("individual", { card: null, option: null, coupon: "LAWYER30" }), null, "LAWYER30 is not an individual's");
  assert.equal(nextForChoice("individual", { card: null, option: null, coupon: null }), null);
});

test("individual: the guest code notes — LAWYER30 names the individual's account, not «حساب المكتب»; no code on a pack or a service", () => {
  const l30 = guestCodeNote("individual", { card: null, option: null, coupon: "LAWYER30" }, "live");
  assert.equal(l30, "lawyer30-individual");
  assert.match(PLANS_CODE_NOTE_AR[l30], /حساب الفرد/);
  assert.doesNotMatch(PLANS_CODE_NOTE_AR[l30], /المكتب/);
  assert.match(PLANS_CODE_NOTE_EN[l30], /individual account/);
  assert.equal(guestCodeNote("firm", { card: null, option: null, coupon: "LAWYER30" }, "live"), "lawyer30-lawyers-only", "the firm's note is unchanged");
  assert.equal(guestCodeNote("individual", { card: "points", option: { itemId: "topup-250", billing: "once" }, coupon: "X1" }, "unknown"), "code-not-for-option");
  const svc = guestCodeNote("individual", { card: "service", option: null, coupon: "X1" }, "unknown");
  assert.equal(svc, "code-not-for-service");
  assert.match(PLANS_CODE_NOTE_AR[svc], /خدمة/);
  assert.equal(guestCodeNote("individual", { card: "smart", option: { itemId: "ind-ai", billing: "yearly" }, coupon: "X1" }, "unknown"), "checked-later");
});

test("individual: /pricing's three links and a checkout next preselect the choice", () => {
  const smart = choiceFromEntry("individual", { next: null, plan: "ind-ai", billing: null });
  assert.deepEqual(smart, { card: "smart", option: { itemId: "ind-ai", billing: "yearly" }, coupon: null });
  assert.deepEqual(choiceFromEntry("individual", { next: null, plan: "ind-ai", billing: "monthly" })?.option, { itemId: "ind-ai", billing: "yearly" }, "a retired cycle falls back to yearly");
  assert.deepEqual(choiceFromEntry("individual", { next: null, plan: "topup-100", billing: null }), { card: "points", option: { itemId: "topup-100", billing: "once" }, coupon: null });
  assert.deepEqual(choiceFromEntry("individual", { next: null, plan: "topup-250", billing: null })?.card, "points");
  assert.deepEqual(
    choiceFromEntry("individual", { next: "/checkout?item=ind-ai&billing=yearly&coupon=save10", plan: null, billing: null }),
    { card: "smart", option: { itemId: "ind-ai", billing: "yearly" }, coupon: "SAVE10" },
  );
  assert.equal(choiceFromEntry("individual", { next: null, plan: "lawyer-pro", billing: null }), null, "another type's plan");
  assert.equal(choiceFromEntry("individual", { next: "/laws-offer", plan: null, billing: null }), null, "the lawyers' offer is not an individual's");
});

test("individual: where the sign-up goes on to (plansHandoffNext)", () => {
  const entry = choiceFromEntry("individual", { next: null, plan: "ind-ai", billing: null })!;
  // /pricing's link names a plan and no next: the plan's checkout, untouched.
  assert.equal(plansHandoffNext(null, entry, entry, "individual"), "/checkout?item=ind-ai&billing=yearly");
  // A link whose next is the choice: that next, unchanged.
  const next = "/checkout?item=ind-ai&billing=yearly";
  const fromNext = choiceFromEntry("individual", { next, plan: null, billing: null })!;
  assert.equal(plansHandoffNext(next, fromNext, fromNext, "individual"), next);
  // Changed to free: nothing; to the service: the services list.
  assert.equal(plansHandoffNext(next, { card: null, option: null, coupon: null }, fromNext, "individual"), null);
  assert.equal(plansHandoffNext(null, { card: "service", option: null, coupon: null }, null, "individual"), "/dashboard/client/services");
  // No entry, nothing picked: nothing.
  assert.equal(plansHandoffNext(null, { card: null, option: null, coupon: null }, null, "individual"), null);
});

test("picking a card: its only option comes picked (the smart plan is yearly only); several options wait for level 2", () => {
  assert.deepEqual(pickedCardChoice(card("smart")!, "SAVE10"), { card: "smart", option: { itemId: "ind-ai", billing: "yearly" }, coupon: "SAVE10" });
  assert.deepEqual(pickedCardChoice(card("points")!, null), { card: "points", option: null, coupon: null });
  assert.deepEqual(pickedCardChoice(card("service")!, null), { card: "service", option: null, coupon: null });
  for (const c of [...PLANS_CONFIG.lawyer.cards, ...PLANS_CONFIG.firm.cards]) {
    assert.equal(pickedCardChoice(c, null).option, null, `phase 1 unchanged: ${c.key} has ${c.options.length} options`);
  }
});

test("a link's next that is not a plan (a lawyer's page, a request) survives a free or untouched plans step", () => {
  for (const next of ["/lawyers/x", "/dashboard/client/services", "/laws/some-article"]) {
    const entry = choiceFromEntry("individual", { next, plan: null, billing: null });
    assert.equal(entry, null, next);
    // Untouched and «ابدأ مجاناً» clicked are the same choice (free, no code): the link's next goes on.
    assert.equal(plansHandoffNext(next, { card: null, option: null, coupon: null }, entry, "individual"), next, next);
    // A paid choice, the service or a code replaces it.
    assert.equal(plansHandoffNext(next, { card: "smart", option: { itemId: "ind-ai", billing: "yearly" }, coupon: null }, entry, "individual"), "/checkout?item=ind-ai&billing=yearly");
    assert.equal(plansHandoffNext(next, { card: "service", option: null, coupon: null }, entry, "individual"), "/dashboard/client/services");
    assert.equal(plansHandoffNext(next, { card: null, option: null, coupon: "gift1" }, entry, "individual"), "/redeem?code=GIFT1");
  }
});
