/**
 * advisorPrice.test.ts — l28 Track M fix round 1, finding M4.
 *
 * The hub's «المستشار القانوني الذكي» card is the quick question and the chat in
 * one. The lawyer and the firm land on the chat (advisorModeFor), and so does the
 * admin since M7, so their card prints the chat's price (the assistant tool);
 * every other account lands on the quick question and sees its price — the card
 * prints the price of the mode the account lands on. Both are read from the
 * registry's pricing functions (toolPointsDisplay.ts), never written by hand.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/_hub/advisorPrice.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { ADVISOR_HREF, hubCardsFor, type HubUser } from "./hubCards.ts";
import { advisorModeFor } from "../assistant/_mode.ts";
import { getPermissions } from "../../../hooks/userPermissions.ts";
import type { UserTier, UserType } from "../../../hooks/useUser.ts";
import { aiToolPointRange, aiToolPointsLabel, pointsNounAr } from "../../../lib/ai/toolPointsDisplay.ts";

const TIERS: UserTier[] = ["free", "shield", "ai", "pro", "max", "corp", "enterprise"];
const account = (userType: UserType, tier: UserTier): HubUser => ({
  userType,
  practiceKind: null,
  country: "SA",
  permissions: getPermissions(userType, tier),
});

const priceAr = (id: "assistant" | "quick-answer") => `${aiToolPointsLabel(id, "ar")} ${pointsNounAr(aiToolPointRange(id)[1])}`;
const priceEn = (id: "assistant" | "quick-answer") => `${aiToolPointsLabel(id, "en")} pts`;

test("M4: the two modes have different prices (else the card could not mislead)", () => {
  assert.notEqual(priceAr("assistant"), priceAr("quick-answer"));
});

test("M4: the lawyer, the firm and the admin (who land on the chat) see the chat's price on the advisor card", () => {
  let seen = 0;
  for (const t of ["lawyer", "firm", "admin"] as const) {
    for (const tier of TIERS) {
      const card = hubCardsFor(account(t, tier), true).find((c) => c.href === ADVISOR_HREF);
      if (!card) continue;
      seen++;
      assert.equal(card.badgeAr, priceAr("assistant"), `${t}/${tier}`);
      assert.equal(card.badgeEn, priceEn("assistant"), `${t}/${tier}`);
    }
  }
  assert.ok(seen >= 2, "no lawyer or firm hub drew the advisor card");
});

test("M4: every other account sees the quick question's price", () => {
  let seen = 0;
  for (const t of ["individual", "corporate", "micro", "provider", "government", "ngo"] as const) {
    for (const tier of TIERS) {
      const card = hubCardsFor(account(t, tier), true).find((c) => c.href === ADVISOR_HREF);
      if (!card) continue;
      seen++;
      assert.equal(card.badgeAr, priceAr("quick-answer"), `${t}/${tier}`);
      assert.equal(card.badgeEn, priceEn("quick-answer"), `${t}/${tier}`);
    }
  }
  assert.ok(seen >= 3, "too few accounts drew the advisor card");
});

test("M4: the card's price is the price of the mode the account lands on", () => {
  for (const t of ["lawyer", "firm", "admin", "individual", "corporate", "micro", "provider", "government", "ngo"] as const) {
    for (const tier of TIERS) {
      const card = hubCardsFor(account(t, tier), true).find((c) => c.href === ADVISOR_HREF);
      if (!card) continue;
      assert.equal(card.badgeAr, priceAr(advisorModeFor(null, t) === "chat" ? "assistant" : "quick-answer"), `${t}/${tier}`);
    }
  }
});

test("M4: the admin's all-tools view still shows no badge", () => {
  const card = hubCardsFor(account("admin", "enterprise"), true, { adminShowAll: true }).find((c) => c.href === ADVISOR_HREF);
  assert.ok(card);
  assert.equal(card.badgeAr ?? card.badgeEn ?? card.badge, undefined);
});
