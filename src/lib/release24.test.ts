import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PLANS_CONFIG, NO_PLANS_CHOICE, choiceFromEntry, plansHandoffNext,
  nextForChoice, plansChoiceReady, cardCodeBox, pickedCardChoice,
} from "./pricing/plansStep.ts";
import { libraryAccessDecision } from "./library/accountAccess.ts";
import { LIBRARY_ELIGIBLE_USER_TYPES } from "./library/libraryPurchaseEligibility.ts";
import { stripShown } from "./pricing/plansOfferStrip.ts";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

for (const sector of ["ngo", "government"] as const) {
  test(sector + " selects a quote only, including a direct link, with no coupon or checkout", () => {
    assert.ok(PLANS_CONFIG[sector].freeCard);
    assert.equal(stripShown(sector), false);
    const aliases = sector === "ngo" ? ["impact", "institutional"] : ["department", "enterprise"];
    assert.equal(PLANS_CONFIG[sector].cards.length, aliases.length);
    for (const [index, card] of PLANS_CONFIG[sector].cards.entries()) {
      const picked = pickedCardChoice(card, null);
      assert.equal(cardCodeBox(sector, card), false);
      assert.equal(picked.option, null);
      assert.ok(plansChoiceReady(picked));
      const url = "/contact?type=" + sector + "&plan=" + aliases[index];
      assert.equal(plansHandoffNext(null, picked, null, sector), url);
      for (const plan of [card.key, aliases[index]]) {
        const entry = choiceFromEntry(sector, { plan, next: null, billing: null });
        assert.deepEqual(entry, picked);
        assert.equal(plansHandoffNext(null, picked, entry, sector), url);
        assert.equal(plansHandoffNext(null, NO_PLANS_CHOICE, entry, sector), null);
      }
      assert.equal(nextForChoice(sector === "ngo" ? "government" : "ngo", picked), null);
    }
  });

  test(sector + " free choice never inherits a different account's checkout", () => {
    for (const next of ["/checkout?item=ind-ai&billing=yearly", "/redeem?code=TRY", "/contact?type=ngo&plan=impact"]) {
      assert.equal(choiceFromEntry(sector, { plan: null, next, billing: null }), null);
      assert.equal(plansHandoffNext(next, NO_PLANS_CHOICE, null, sector), null);
    }
    assert.equal(plansHandoffNext("/blog", NO_PLANS_CHOICE, null, sector), "/blog");
  });
}

test("library inventory distinguishes default access from purchase eligibility", () => {
  for (const userType of ["lawyer", "firm", "corporate", "government", "micro", "ngo", "provider", "individual"]) {
    for (const practiceKind of userType === "lawyer" ? ["advocate", "consultant"] : [null]) {
      const decision = libraryAccessDecision({ userType, practiceKind, map: null, override: null });
      assert.equal(decision.allowed, ["lawyer", "firm"].includes(userType));
      assert.equal(LIBRARY_ELIGIBLE_USER_TYPES.includes(userType), ["lawyer", "firm", "corporate", "government"].includes(userType));
    }
  }
  assert.equal(libraryAccessDecision({ userType: "individual", practiceKind: null, map: { individual: true }, override: true }).allowed, false);
});

test("broadcast changes are conditional on stored status, deletion waits for confirmation", () => {
  const route = read("app/api/v1/admin/broadcasts/[id]/route.ts");
  assert.match(route, /\.update\(update\)\s*\.eq\("id", id\)\s*\.in\("status", \["draft", "scheduled"\]\)/);
  assert.match(route, /if \(!data\)[\s\S]+status: 409[\s\S]+status: 404/);
  const page = read("app/dashboard/admin/content/articles/page.tsx");
  assert.match(page, /if \(!window.confirm\(message\)\) return;\s*const .*withoutArticle\(articles, id\)/);
});

test("unread provider role has only neutral links and no welcome prompt", () => {
  const menu = read("components/floating/constants/floatingServices.tsx");
  assert.match(menu, /provider-home[\s\S]+provider-notifications[\s\S]+provider-settings/);
  assert.match(read("app/dashboard/provider/page.tsx"), /!user\.loading && !subRoleUnread && <OnboardingBanner/);
  assert.match(read("components/OnboardingBanner.tsx"), /quickAnswerUsable === false \? \(offlineCopy\[role\]/);
});

test("campaign read errors are not reported as expiry and readiness notes match the available controls", () => {
  assert.match(read("lib/campaigns/campaignLadderServer.ts"), /readFounderCampaignState\(admin, now, true\)/);
  assert.match(read("lib/offers/offersServer.ts"), /error && strictRead\) throw new OffersReadError/);
  const readiness = read("constants/adminBackendReadiness.ts");
  assert.match(readiness, /\/dashboard\/admin\/broadcasts/);
  assert.match(readiness, /لا تعرض الصفحة سجلات الجهات/);
  assert.doesNotMatch(read("constants/platformOwnerCatalog.ts"), /betaNotes: .*?(Mock|src\/|CMS)/);
});
