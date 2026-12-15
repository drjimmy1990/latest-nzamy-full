import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDb, has } from "./payments/fakeDb.test-helper.ts";
import { readCompany } from "./payments/billingCore.ts";
import { choiceFromEntry, choiceWaits, nextForChoice, onboardingPlansCategory, plansChoiceReady, PLANS_CONFIG } from "./pricing/plansStep.ts";

const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("onboarding uses signup choices and merges existing specialties before completion", () => {
  const page = source("../app/onboarding/page.tsx");
  assert.ok(page.includes("specialtyChoices([])"));
  assert.ok(page.includes("current.roleProfile.specialties"));
  assert.ok(page.includes("...specialties])"));
  const save = page.indexOf('"/api/v1/profile", "PATCH", { specialties: selected }');
  assert.ok(save > 0 && save < page.lastIndexOf("onboarding_completed: true"));
});

test("ledger never renders a no-match hint for a failed fetch", () => {
  const ui = source("../components/dashboard/financeLedger/financeLedgerUi.tsx");
  assert.match(ui, /failed: casesFailed/);
  assert.match(ui, /s && !s.failed\s*\? caseSearchNote/);
  assert.ok(!source("../app/dashboard/lawyer/finance/page.tsx").includes("isSupabaseMode && clientCases.length > 0"));
});

test("dismissal filters the dashboard before ranking and preserves active memberships", () => {
  const ui = source("../components/offers/StagedOffersCard.tsx");
  assert.ok(ui.includes('variant === "dashboard" && dismissed'));
  assert.ok(ui.includes('step.key !== FOUNDER_STEP_KEY || step.state === "active"'));
  assert.ok(ui.includes("ladderView(visible)"));
});

for (const kind of ["activation", "credit"] as const) {
  test(kind + " seller is read from the issued document, including a deliberately absent issuer", async () => {
    for (const company of [{ name: "original" }, null]) {
      const db = fakeDb(() => ({ data: { seller_snapshot: { company } } }));
      assert.deepEqual(await readCompany(db.client, { kind, id: "doc" }), company);
      assert.equal(db.log.length, 1);
      assert.equal(db.log[0].table, kind === "credit" ? "payment_credit_notes" : "coupon_redemptions");
      assert.ok(has(db.log[0], "eq", kind === "credit" ? "order_id" : "id", "doc"));
    }
  });
  test(kind + " old document uses current seller, missing document does not", async () => {
    for (const row of [{ seller_snapshot: null }, null]) {
      const db = fakeDb(q => ({ data: q.table === "platform_settings" ? { value: "current" } : row }));
      assert.equal(await readCompany(db.client, { kind, id: "doc" }), row ? "current" : null);
    }
  });
}

test("independent consultant only gets sold options and no advocate campaign", () => {
  const choice = choiceFromEntry("consultant", { next: null, billing: null, plan: "independent" });
  assert.ok(choice);
  assert.equal(choice.option?.billing, "yearly");
  assert.equal(choice.option.itemId, "consultant-independent");
  assert.match(nextForChoice("consultant", choice) ?? "", /checkout.*consultant-independent/);
  assert.equal(nextForChoice("lawyer", choice), null);
  assert.equal(choiceFromEntry("consultant", { next: "/laws-offer", billing: null, plan: null }), null);
  assert.equal(onboardingPlansCategory("lawyer", false, false, "consultant"), "consultant");
  assert.equal(onboardingPlansCategory("lawyer", true, false, "consultant"), null);
});

test("provider choices wait for explicit requests and never start checkout", () => {
  assert.equal(onboardingPlansCategory("provider", false, false, "provider"), "provider");
  assert.equal(onboardingPlansCategory("provider", false, false, null), null);
  for (const plan of ["pro", "elite"]) {
    const choice = choiceFromEntry("provider", { next: null, billing: null, plan });
    assert.ok(choice && plansChoiceReady(choice));
    assert.ok(choiceWaits(null, choice, choice));
    assert.equal(nextForChoice("provider", choice), "/plans?plan=provider-" + plan);
    assert.equal(nextForChoice("consultant", choice), null);
  }
  assert.ok(PLANS_CONFIG.provider.cards.every(c => c.options.length === 0));
  const page = source("../app/plans/page.tsx");
  assert.ok(page.includes("<PlanRequestCard"));
  assert.ok(page.includes("/api/v1/coupons/validate"));
  assert.ok(!page.includes("/api/v1/coupons/redeem"));
});

test("lawyer scheduling does not silently turn an AI conversation into an appointment", () => {
  const route = source("../app/api/v1/lawyer/consultations/[id]/route.ts");
  assert.ok(route.includes('(body.mode ?? row.mode) === "ai"'));
  assert.ok(source("../app/dashboard/lawyer/_components/consultations/ConsultationActionModal.tsx").includes('mode === "ai" && <p role="status"'));
});
