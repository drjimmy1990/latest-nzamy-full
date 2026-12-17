/**
 * Release 30, track F — OWN16-12 (owner v9, 16 Dec 2026): after sign-in the
 * plans screen shows «باقتك الحالية» first (what, until when — the server's
 * own subscription rows), then the upgrades and the fitting top-ups; the
 * lower plans wait behind «عرض الكل». No plan → the normal list. A failed
 * read never claims «no plan»: the full list, with a quiet note.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/pricing/memberPlans.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  MEMBER_PLAN_READ_FAILED_AR,
  memberPlanFromRows,
  memberPlanLines,
  splitMemberPlans,
  type MemberPlanRead,
} from "./memberPlans.ts";

const NOW = Date.parse("2026-12-18T09:00:00Z");
const DAY = 86_400_000;
const row = (plan_id: string, tier: string, endMs: number | null, billing_cycle = "yearly") => ({
  plan_id,
  tier,
  billing_cycle,
  status: "active",
  current_period_end: endMs === null ? null : new Date(endMs).toISOString(),
});

test("the read: an error or a broken body is «failed» — never «none»", () => {
  assert.deepEqual(memberPlanFromRows({ data: null, error: { message: "boom" } }, NOW), { kind: "failed" });
  assert.deepEqual(memberPlanFromRows({ data: [row("lawyer-pro", "pro", NOW + DAY)], error: { code: "42501" } }, NOW), { kind: "failed" });
  assert.deepEqual(memberPlanFromRows({ data: "nope", error: null }, NOW), { kind: "failed" });
  assert.deepEqual(memberPlanFromRows({ data: null, error: null }, NOW), { kind: "failed" });
});

test("the read: no running row is «none»; the running row the server grants is the plan (highest tier, then the longer)", () => {
  assert.deepEqual(memberPlanFromRows({ data: [], error: null }, NOW), { kind: "none" });
  assert.deepEqual(memberPlanFromRows({ data: [row("lawyer-pro", "pro", NOW - DAY)], error: null }, NOW), { kind: "none" }, "an ended row is not the current plan");
  const read = memberPlanFromRows({ data: [row("ind-ai", "ai", NOW + 90 * DAY), row("lawyer-pro", "pro", NOW + 30 * DAY, "quarterly")], error: null }, NOW);
  assert.deepEqual(read, { kind: "plan", planId: "lawyer-pro", tier: "pro", endsAt: new Date(NOW + 30 * DAY).toISOString(), billing: "quarterly" });
  const open = memberPlanFromRows({ data: [row("firm-basic", "corp", null)], error: null }, NOW);
  assert.equal(open.kind === "plan" && open.endsAt, null, "an open-ended row has no end date");
});

const cards = ["lawyer-pro", "lawyer-bundle", "lib-q1", "lib-m1", "topup-500", "consultant-independent"].map((id) => ({ id }));
const plan = (planId: string, tier: string): MemberPlanRead => ({ kind: "plan", planId, tier, endsAt: null, billing: "yearly" });
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

test("no plan, still loading or a failed read: the full list, nothing hidden", () => {
  for (const read of [{ kind: "none" }, { kind: "failed" }, { kind: "loading" }] as MemberPlanRead[]) {
    const split = splitMemberPlans(cards, read);
    assert.deepEqual(ids(split.shown), ids(cards), read.kind);
    assert.deepEqual(split.lower, [], read.kind);
  }
});

test("«إدارة المكتب»: the bundle is the upgrade; the same plan waits behind «عرض الكل»", () => {
  const split = splitMemberPlans(cards, plan("lawyer-pro", "pro"));
  assert.deepEqual(ids(split.lower), ["lawyer-pro", "consultant-independent"], "the same tier without the library");
  assert.deepEqual(ids(split.shown), ["lawyer-bundle", "lib-q1", "lib-m1", "topup-500"]);
});

test("the bundle: the office plan and the library passes it already holds are lower", () => {
  const split = splitMemberPlans(cards, plan("lawyer-bundle", "pro"));
  assert.deepEqual(ids(split.lower), ["lawyer-pro", "lawyer-bundle", "lib-q1", "lib-m1", "consultant-independent"]);
  assert.deepEqual(ids(split.shown), ["topup-500"], "the top-ups always fit");
});

test("firms: a 5-user office sees the 15-user plan and both bundles; a 15-user firm only the larger bundle", () => {
  const firm = ["firm-basic", "firm-bundle-5", "firm-enterprise", "firm-bundle-15", "topup-500"].map((id) => ({ id }));
  assert.deepEqual(ids(splitMemberPlans(firm, plan("firm-basic", "corp")).lower), ["firm-basic"]);
  assert.deepEqual(ids(splitMemberPlans(firm, plan("firm-enterprise", "enterprise")).lower), ["firm-basic", "firm-bundle-5", "firm-enterprise"]);
  assert.deepEqual(ids(splitMemberPlans(firm, plan("firm-enterprise", "enterprise")).shown), ["firm-bundle-15", "topup-500"]);
});

test("cards the book does not rank (company, provider, government plans; one service) are never hidden", () => {
  const list = ["biz-sm-basic", "biz-sm-pro", "pay-per-piece", "provider-pro"].map((id) => ({ id }));
  const split = splitMemberPlans(list, plan("biz-sm-pro", "pro"));
  assert.deepEqual(ids(split.shown), ids(list));
  assert.deepEqual(split.lower, []);
});

test("the individual's smart plan: its own card waits; one service and the top-ups stay", () => {
  const list = ["pay-per-piece", "ind-ai", "topup-100", "topup-250"].map((id) => ({ id }));
  const split = splitMemberPlans(list, plan("ind-ai", "ai"));
  assert.deepEqual(ids(split.lower), ["ind-ai"]);
  assert.deepEqual(ids(split.shown), ["pay-per-piece", "topup-100", "topup-250"]);
});

test("«باقتك الحالية» lines: the book's name, the cycle and the last day; an open-ended plan says so", () => {
  const lines = memberPlanLines({ kind: "plan", planId: "lawyer-pro", tier: "pro", endsAt: "2027-03-18T09:00:00.000Z", billing: "quarterly" }, "lawyer", "advocate");
  assert.equal(lines.nameAr, "إدارة المكتب");
  assert.equal(lines.cycleAr, "ربع سنوي");
  assert.match(lines.untilAr, /^سارية حتى .*٢٠٢٧/);
  const open = memberPlanLines({ kind: "plan", planId: "firm-basic", tier: "corp", endsAt: null, billing: null }, "firm", null);
  assert.equal(open.untilAr, "سارية دون تاريخ انتهاء");
  assert.equal(open.cycleAr, null);
  const unknown = memberPlanLines({ kind: "plan", planId: "legacy-x", tier: "pro", endsAt: null, billing: "weird" }, "lawyer", "advocate");
  assert.ok(unknown.nameAr.length > 0 && unknown.nameAr !== "legacy-x", "an id outside the book is named after the account's own family");
  assert.equal(unknown.cycleAr, null);
});

test("the failed-read note is quiet and claims nothing about the plan", () => {
  assert.match(MEMBER_PLAN_READ_FAILED_AR, /تعذّر/);
  assert.doesNotMatch(MEMBER_PLAN_READ_FAILED_AR, /لا (توجد|يوجد) باقة|لا باقة/);
});
