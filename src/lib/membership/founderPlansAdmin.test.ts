/**
 * founderPlansAdmin.test.ts — release 30 track A, item 9 and the manual
 * exception of item 2: each campaign's own seats, pause and dates on the admin
 * screen, and the super admin's one seat without a payment.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  founderPlanPauseAction,
  founderPlanRefundOrders,
  founderPlanSettingIssue,
  founderPlanStateAr,
  manualAnswer,
  mergeFounderPlanSetting,
  parseFounderPlanPatch,
  parseManualGrant,
  parseManualRevoke,
} from "./founderPlansAdmin.ts";

const SETTING = { starts_on: "2026-12-17", ends_on: "2027-01-25", capacity: 496, sale_paused: false };
const C = "client-founder-2026";
const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (p: string) => src(p).split("\n").filter((l) => !/^\s*(\*|\/\*|\/\/)/.test(l)).join("\n");

test("a change names one campaign and only its pause, seats or dates", () => {
  assert.deepEqual(parseFounderPlanPatch({ campaign: C, salePaused: true }), { ok: true, campaign: C, patch: { sale_paused: true } });
  assert.deepEqual(parseFounderPlanPatch({ campaign: C, capacity: 500, startsOn: "2026-12-20", endsOn: "2027-01-25" }), {
    ok: true, campaign: C, patch: { capacity: 500, starts_on: "2026-12-20", ends_on: "2027-01-25" },
  });
  for (const bad of [
    null, [], {}, { campaign: C }, { salePaused: true }, { campaign: "founder-2026", salePaused: true }, { campaign: C, salePaused: "yes" },
    { campaign: C, capacity: 0 }, { campaign: C, capacity: 1.5 }, { campaign: C, capacity: "9" }, { campaign: C, capacity: 1e9 },
    { campaign: C, endsOn: "2027-02-30" }, { campaign: C, endsOn: null }, { campaign: C, price: 1, salePaused: true },
  ]) assert.equal(parseFounderPlanPatch(bad).ok, false, JSON.stringify(bad));
});

test("the stored value keeps the other keys, and is one the database reads as configured", () => {
  const merged = mergeFounderPlanSetting(SETTING, { sale_paused: true });
  assert.deepEqual(merged, { ...SETTING, sale_paused: true });
  assert.equal(founderPlanSettingIssue(merged), null);
  assert.match(founderPlanSettingIssue(mergeFounderPlanSetting(SETTING, { ends_on: "2026-12-01" })) ?? "", /البداية/);
  for (const bad of [null, {}, { ...SETTING, capacity: "9" }, { ...SETTING, starts_on: null }, { ...SETTING, sale_paused: 1 }, { ...SETTING, extra: 1 }]) {
    assert.notEqual(founderPlanSettingIssue(bad), null, JSON.stringify(bad));
  }
  // nothing stored → a pause alone can never invent dates or seats
  assert.notEqual(founderPlanSettingIssue(mergeFounderPlanSetting(null, { sale_paused: false })), null);
});

test("the manual exception: an e-mail, a campaign and a written reason", () => {
  const note = "بسبب عطل في الدفع يوم الإطلاق";
  const id = "22222222-2222-4222-8222-222222222222";
  assert.deepEqual(parseManualGrant({ campaign: C, account: " A@b.co ", note }), { ok: true, campaign: C, email: "A@b.co", userId: null, note });
  assert.deepEqual(parseManualGrant({ campaign: C, account: id, note }), { ok: true, campaign: C, email: null, userId: id, note });
  for (const bad of [null, { campaign: C, account: "a@b.co" }, { campaign: C, account: "a@b.co", note: "قصير" }, { campaign: C, account: "x", note }, { campaign: "founder-2026", account: "a@b.co", note }, { campaign: C, account: "a@b.co", note: "س".repeat(301) }]) {
    assert.equal(parseManualGrant(bad).ok, false, JSON.stringify(bad));
  }
  const seatId = "11111111-1111-4111-8111-111111111111";
  assert.deepEqual(parseManualRevoke({ seatId, note }), { ok: true, seatId, note });
  for (const bad of [{ seatId: "1", note }, { seatId }, null]) assert.equal(parseManualRevoke(bad).ok, false);
});

test("what the database answered, in words; an answer it does not know is a failure", () => {
  assert.equal(manualAnswer({ state: "granted" }).status, 200);
  assert.equal(manualAnswer({ state: "revoked" }).status, 200);
  assert.equal(manualAnswer({ state: "not_authorized" }).status, 403);
  for (const s of ["not_eligible", "already_member", "full", "higher_plan"]) assert.equal(manualAnswer({ state: s }).status, 409, s);
  assert.equal(manualAnswer({ state: "not_found" }).status, 404);
  assert.equal(manualAnswer({ state: "invalid" }).status, 400);
  for (const s of [null, {}, { state: "ok" }]) assert.equal(manualAnswer(s).status, 503);
  for (const s of ["granted", "revoked", "full", "higher_plan"]) assert.match(manualAnswer({ state: s }).message, /[؀-ۿ]/);
});

test("review M2: the company sale starts closed until the owner opens it, and opening it says what is still coming", () => {
  const sql = src("../supabase/migrations/20270119_10_client_business_founder_plans.sql");
  assert.match(sql, /\('founder_business_campaign',\s*'\{"starts_on": "2026-12-17", "ends_on": "2027-01-25", "capacity": 9, "sale_paused": true\}'::jsonb/);
  assert.match(sql, /\('founder_client_campaign',\s*'\{"starts_on": "2026-12-17", "ends_on": "2027-01-25", "capacity": 496, "sale_paused": false\}'::jsonb/);
  const open = founderPlanPauseAction("business-founder-2026", "paused");
  assert.deepEqual([open.salePaused, open.labelAr], [false, "فتح بيع باقة «شركة مؤسسة»"]);
  assert.match(open.confirmAr, /«قريباً»/);
  assert.match(open.confirmAr, /قرار المالك/);
  assert.doesNotMatch(founderPlanPauseAction(C, "paused").confirmAr, /قريباً/, "the client plan has no such warning");
  const stop = founderPlanPauseAction(C, "open");
  assert.deepEqual([stop.salePaused, stop.labelAr], [true, "إيقاف بيع باقة «عميل مؤسس» مؤقتًا"]);
  assert.match(stop.confirmAr, /يستطيع إكمال الدفع/);
  assert.equal(founderPlanStateAr("paused"), "البيع موقوف، ولا يُعرض للشراء");
  const panel = src("app/dashboard/admin/founder/FounderPlansPanel.tsx");
  assert.match(panel, /founderPlanPauseAction\(s\.campaignId, s\.state\)/);
  assert.match(panel, /founderPlanPauseAction\(id, s\.state\)\.labelAr/);
});

test("each state has its words, and the paid orders that gave nothing wait for a refund", () => {
  for (const s of ["closed", "pre", "open", "paused", "full", "ended"] as const) assert.ok(founderPlanStateAr(s).length > 3, s);
  const o = (id: string, founder: unknown, over: Record<string, unknown> = {}) => ({
    id, user_id: "u1", item_id: C, status: "paid", total_halalas: 34040, receipt_number: "R1", paid_at: "2026-12-20T00:00:00Z", live: true, metadata: { founder, already_entitled: founder !== "ok" }, ...over,
  });
  const rows = founderPlanRefundOrders(
    [o("a", "full"), o("b", "ok"), o("c", "activated"), o("d", "not_eligible"), o("e", "already_member"), o("f", "full", { status: "refunded" })],
    new Map([["u1", { name: "س", email: null }]]),
  );
  assert.deepEqual(rows.map((r) => r.id), ["a", "c", "d", "e"]);
  assert.ok(rows.every((r) => r.name === "س"));
  assert.match(rows[0].reasonAr, /اكتملت المقاعد/);
  assert.match(rows[1].reasonAr, /باقة أعلى/, "seated, then given back for the higher plan he has");
});

test("the routes: staff read, settings.write to change, the super admin alone for a seat without a payment, audited", () => {
  const plans = code("app/api/v1/admin/founder/plans/route.ts");
  assert.match(plans, /requireStaff\("read"\)/);
  assert.match(plans, /requireStaff\("settings\.write"\)/);
  assert.match(plans, /founderCapacityLiteralIssue\(raw\)/);
  assert.match(plans, /founderCapacityFloorIssue\(/);
  assert.match(plans, /action: "founder_plan_sale_updated"/);
  const manual = code("app/api/v1/admin/founder/plans/manual/route.ts");
  assert.equal(manual.match(/gate\.role !== "super_admin"/g)?.length, 2, "both methods, after requireStaff");
  assert.match(manual, /founder_manual_grant/);
  assert.match(manual, /founder_manual_revoke/);
  assert.match(manual, /p_actor: gate\.userId/);
  assert.doesNotMatch(manual, /from\("founder_seats"\)|from\("subscriptions"\)/, "no seat and no plan is written outside the database function");
  // the ordinary founder retry never opens a plan order
  assert.match(code("lib/membership/founderAdmin.ts"), /order\.kind !== "membership"\) return \{ status: 400/);
});

test("the screen: three plans side by side, the exception drawn for the super admin only", () => {
  const page = src("app/dashboard/admin/founder/page.tsx");
  assert.match(page, /<FounderPlansPanel /);
  const panel = src("app/dashboard/admin/founder/FounderPlansPanel.tsx");
  for (const t of ["المحامي المؤسس", "FOUNDER_PLAN_CAMPAIGN_IDS.map", "superAdmin ?", "window.confirm("]) assert.ok(panel.includes(t), t);
});
