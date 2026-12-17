/**
 * targetedReach.test.ts — owner v9 OWN16-04, after review M2 (17 Dec 2026): a
 * grant is refused at creation, by name, for an account that could not use it.
 * The gates are the ones activation asks (couponRedeemCore step 4) and checkout.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { targetedReach, type ReachAccount, type ReachDeps } from "./targetedReach.ts";
import { CONSULTANT_REFUSED_PLAN_ID_LIST } from "../pricing/audienceForUserType.ts";
import { grantablePlans } from "../payments/couponGrantRules.ts";
import { PAYABLE_ITEMS } from "../payments/catalog.ts";
import type { UpgradeDecision } from "../payments/upgradeProration.ts";

const NOW = new Date("2026-12-17T09:00:00Z");
const facts = (lawyerStatus: string) => ({ userType: "lawyer", lawyerStatus, ownedFirmStatuses: [], memberFirmStatuses: [], licenceSubmitted: lawyerStatus !== "none" });
const verified = facts("verified");
const deps = (over: Partial<ReachDeps> = {}): ReachDeps => ({
  now: NOW,
  libraryOpen: async () => true,
  consultant: async () => false,
  licence: async () => verified,
  heldPlans: async () => ({ decision: { kind: "none" }, rows: [] }),
  ...over,
});
const acc = (name: string, user_type: string): ReachAccount => ({ id: `id-${name}`, user_type, display_name: name });

const plans = grantablePlans();
const officePlan = plans.find((p) => CONSULTANT_REFUSED_PLAN_ID_LIST.includes(p.id) && p.buyers !== "any")!;
const individualPlan = plans.find((p) => p.buyers !== "any" && p.buyers.includes("individual") && !p.buyers.includes("lawyer"))!;
const plan = (p: { id: string; billings: readonly string[] }) => ({ kind: "plan" as const, planId: p.id, planBilling: p.billings[0] });

test("fixtures exist in the price book", () => {
  assert.ok(officePlan && individualPlan);
});

test("days, points and a plain offer reach every account the library is open to", async () => {
  assert.deepEqual(await targetedReach(deps(), { kind: "points", amount: 5 }, [acc("Alpha", "individual")]), { ok: true });
  assert.deepEqual(await targetedReach(deps(), { kind: "none" }, [acc("Alpha", "lawyer")]), { ok: true });
  const closed = await targetedReach(deps({ libraryOpen: async (id) => id !== "id-Bravo" }), { kind: "library_days", amount: 7 }, [acc("Alpha", "lawyer"), acc("Bravo", "individual")]);
  assert.equal(closed.ok, false);
  assert.match(closed.ok ? "" : closed.error, /Bravo/);
  assert.doesNotMatch(closed.ok ? "" : closed.error, /Alpha/);
  const thrown = await targetedReach(deps({ libraryOpen: async () => { throw new Error("x"); } }), { kind: "library_days", amount: 7 }, [acc("Alpha", "lawyer")]);
  assert.equal(thrown.ok ? 0 : thrown.status, 409, "a library read that throws is a closed library, as at checkout");
});

test("a free plan: the account type, the independent consultant, the licence and a running paid plan are asked, and named", async () => {
  const wrongType = await targetedReach(deps(), plan(individualPlan), [acc("Lawyer", "lawyer")]);
  assert.equal(wrongType.ok, false);
  assert.match(wrongType.ok ? "" : wrongType.error, /Lawyer/);
  const consultant = await targetedReach(deps({ consultant: async () => true }), plan(officePlan), [acc("Consultant", "lawyer")]);
  assert.equal(consultant.ok, false);
  assert.match(consultant.ok ? "" : consultant.error, /Consultant/);
  const unverified = await targetedReach(deps({ licence: async () => facts("none") }), plan(officePlan), [acc("Unverified", "lawyer")]);
  assert.equal(unverified.ok, false);
  assert.match(unverified.ok ? "" : unverified.error, /Unverified/);
  const running = await targetedReach(
    deps({ heldPlans: async () => ({ decision: { kind: "none" }, rows: [{ id: "s", plan_id: "other-plan", tier: "pro", status: "active", current_period_end: "2027-02-01T00:00:00Z" }] }) }),
    plan(officePlan), [acc("Subscriber", "lawyer")],
  );
  assert.equal(running.ok, false);
  assert.match(running.ok ? "" : running.error, /Subscriber/);
  const decisions: UpgradeDecision[] = [{ kind: "refused", reason: "downgrade", error: "x" }, { kind: "credit", creditHalalas: 100, parts: [], key: "k" }];
  for (const decision of decisions) {
    const held = await targetedReach(deps({ heldPlans: async () => ({ decision, rows: [] }) }), plan(officePlan), [acc("Higher", "lawyer")]);
    assert.match(held.ok ? "" : held.error, /Higher/, decision.kind);
  }
  assert.deepEqual(await targetedReach(deps(), plan(officePlan), [acc("Clean", "lawyer")]), { ok: true });
  const bundle = Object.values(PAYABLE_ITEMS).find((i) => i.libraryByBilling)!;
  const locked = await targetedReach(deps({ libraryOpen: async () => false }), plan({ id: bundle.id, billings: Object.keys(bundle.prices) }), [acc("Locked", "lawyer")]);
  assert.match(locked.ok ? "" : locked.error, /Locked/, "a bundle with the library asks the library lock");
});

test("a read that fails is not a yes: the grant waits, nothing is created", async () => {
  for (const d of [deps({ consultant: async () => null }), deps({ licence: async () => null }), deps({ heldPlans: async () => null })]) {
    const r = await targetedReach(d, plan(officePlan), [acc("Clean", "lawyer")]);
    assert.equal(r.ok, false);
    assert.equal(r.ok ? 0 : r.status, 503);
  }
});

test("a discount needs one listed product each account may buy", async () => {
  const lawyerOnly = Object.values(PAYABLE_ITEMS).find((i) => i.kind === "plan" && i.buyers !== "any" && i.buyers.includes("lawyer") && !i.buyers.includes("individual"))!;
  const r = await targetedReach(deps(), { kind: "discount", percent: 10, allowedItems: [lawyerOnly.id] }, [acc("Person", "individual"), acc("Lawyer", "lawyer")]);
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /Person/);
  assert.doesNotMatch(r.ok ? "" : r.error, /Lawyer/);
  const services = { kind: "discount" as const, percent: 10, allowedItems: ["kind:service"] };
  assert.equal((await targetedReach(deps(), services, [acc("Person", "individual"), acc("Company", "corporate")])).ok, true, "services are ordered by the client accounts");
  const notClient = await targetedReach(deps(), services, [acc("Lawyer", "lawyer"), acc("Provider", "provider")]);
  assert.match(notClient.ok ? "" : notClient.error, /Lawyer.*Provider/);
  assert.equal((await targetedReach(deps(), { kind: "discount", percent: 10, allowedItems: [] }, [acc("Person", "individual")])).ok, false);
  const consultantOnly = await targetedReach(deps({ consultant: async () => true }), { kind: "discount", percent: 10, allowedItems: ["lawyer-pro"] }, [acc("Consultant", "lawyer")]);
  assert.match(consultantOnly.ok ? "" : consultantOnly.error, /Consultant/);
});
