/**
 * reviewCard.test.ts — l28 Track M fix round 1, finding M6.
 *
 * Item D replaced «مفاوض العقود» with the review of «محترف العقود», «مراجعة وتفاوض
 * عقد». The review card asked for ai:contracts, which firm free and firm shield
 * do not have, so those firms lost the negotiator's card. The base rule of the
 * negotiator card (l26) was: a lawyer-tools account (canSeeLawyerTools) while
 * tool-status says contract-negotiator runs for it. The review card now shows
 * for a lawyer-tools account that has ai:contracts OR meets that old rule.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/_hub/reviewCard.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { allowedHubTools, hubCardsFor, type HubUser } from "./hubCards.ts";
import { CONTRACT_REVIEW_HREF } from "../contracts/_mode.ts";
import { getPermissions } from "../../../hooks/userPermissions.ts";
import type { UserTier, UserType } from "../../../hooks/useUser.ts";

const TIERS: UserTier[] = ["free", "shield", "ai", "pro", "max", "corp", "enterprise"];
const account = (userType: UserType, tier: UserTier): HubUser => ({ userType, practiceKind: null, country: "SA", permissions: getPermissions(userType, tier) });
const has = (cards: readonly { href: string }[], href: string) => cards.some((c) => c.href === href);

test("M6: a firm on free or shield gets the review card while the negotiator's tool runs for it", () => {
  for (const tier of ["free", "shield"] as const) {
    const firm = account("firm", tier);
    assert.equal(firm.permissions.includes("ai:contracts"), false, `${tier}: the fixture is the case the review found`);
    const live = hubCardsFor(firm, true, { negotiatorLive: true });
    assert.ok(has(live, CONTRACT_REVIEW_HREF), `${tier}: no review card though the negotiator runs`);
    assert.equal(has(live, "/ai/contracts"), false, `${tier}: «محترف العقود» stays a plan card`);
    assert.equal(has(hubCardsFor(firm, true), CONTRACT_REVIEW_HREF), false, `${tier}: not live → no card, as the negotiator's`);
  }
});

test("M6: an account with ai:contracts keeps the card whatever tool-status says", () => {
  for (const t of ["lawyer", "firm", "admin"] as const) {
    for (const tier of TIERS) {
      const u = account(t, tier);
      if (!u.permissions.includes("ai:contracts")) continue;
      assert.ok(has(hubCardsFor(u, true), CONTRACT_REVIEW_HREF), `${t}/${tier}`);
      assert.ok(has(hubCardsFor(u, true, { negotiatorLive: false }), CONTRACT_REVIEW_HREF), `${t}/${tier}`);
    }
  }
});

test("M6: no other account gets it, live or not", () => {
  for (const t of ["individual", "corporate", "micro", "provider", "government", "ngo"] as const) {
    for (const tier of TIERS) {
      const u = account(t, tier);
      assert.equal(has(allowedHubTools(u), CONTRACT_REVIEW_HREF), false, `${t}/${tier}`);
      assert.equal(has(hubCardsFor(u, true, { negotiatorLive: true }), CONTRACT_REVIEW_HREF), false, `${t}/${tier}`);
    }
  }
});

test("M6: the hub asks tool-status about the negotiator only when the card hangs on it", () => {
  const hub = readFileSync(join(process.cwd(), "src", "app", "ai", "_hub", "AiHub.tsx"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(hub.includes('useLiveTools(["contract-negotiator"], !simulatesConsultant && allowedTools.some((t) => t.href === CONTRACT_REVIEW_HREF) && !hubUser.permissions.includes("ai:contracts")).has("contract-negotiator")'));
  assert.ok(hub.includes("hubCardsFor(hubUser, simpleContractLive, { adminShowAll: adminTools, negotiatorLive })"));
});
