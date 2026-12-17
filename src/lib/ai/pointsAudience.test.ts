/**
 * Owner v9 (16 Dec 2026), rule ح١٣: «ربط شحن النقاط بأهلية الأدوات الفعلية لكل فئة
 * وتوضيحها في جدول الجمهور».
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRICED_AI_TOOL_IDS } from "./toolPointsDisplay.ts";
import { needsLibraryPlan, offersTopup, pointsAudienceTable, pointToolsFor, POINTS_AUDIENCE } from "./pointsAudience.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const liveOnly = (...ids: string[]) => Object.fromEntries(PRICED_AI_TOOL_IDS.map((id) => [id, ids.includes(id)]));

test("each account type's tools are the registry's, not a list typed here", () => {
  assert.deepEqual(pointToolsFor("individual").sort(), ["quick-answer", "simple-contract"]);
  // The quick answer needs a plan of the library AI's tier, which is not sold to these four.
  for (const t of ["corporate", "micro"]) assert.deepEqual(pointToolsFor(t).sort(), ["business-letter", "simple-contract"], t);
  for (const t of ["government", "ngo"]) assert.deepEqual(pointToolsFor(t), [], t);
  assert.deepEqual(pointToolsFor("provider").sort(), ["library-assistant", "quick-answer"]);
  assert.deepEqual(pointToolsFor("lawyer", "consultant"), ["library-assistant"]);
  assert.ok(pointToolsFor("lawyer").length > 10);
  assert.ok(!pointToolsFor("lawyer").includes("simple-contract"));
  assert.deepEqual(pointToolsFor(""), []);
  assert.deepEqual(pointToolsFor(null), []);
});

test("the plan rule is the run path's own", () => {
  assert.equal(needsLibraryPlan("quick-answer", "individual"), false);
  for (const t of ["corporate", "micro", "government", "ngo", "provider", "lawyer"]) assert.equal(needsLibraryPlan("quick-answer", t), true, t);
  assert.equal(needsLibraryPlan("simple-contract", "corporate"), false, "the library only helps it");
  assert.equal(needsLibraryPlan("business-letter", "corporate"), false);
  const route = read("../../app/api/v1/ai/runs/route.ts");
  assert.match(route, /if \(quickAnswerOpensFor\(userType, toolId\)\) return true;/);
});

test("a top-up is offered only where a tool the account may run is open today", () => {
  const closed = liveOnly();
  for (const t of ["individual", "corporate", "micro", "government", "ngo", "provider", "", null]) {
    assert.equal(offersTopup(t, closed), false, `${t}: no open tool`);
    assert.equal(offersTopup(t, null), false, `${t}: unknown`);
  }
  assert.equal(offersTopup("corporate", liveOnly("business-letter")), true);
  assert.equal(offersTopup("government", liveOnly("business-letter")), false, "the company's tool is not the government's");
  assert.equal(offersTopup("individual", liveOnly("quick-answer")), true);
  assert.equal(offersTopup("individual", liveOnly("wargaming")), false, "a lawyer's tool");
  for (const t of ["corporate", "government", "ngo", "provider"]) {
    assert.equal(offersTopup(t, liveOnly("quick-answer"), "free"), false, `${t}: the run would refuse him`);
    assert.equal(offersTopup(t, liveOnly("quick-answer")), false, `${t}: unknown tier`);
    assert.equal(offersTopup(t, liveOnly("quick-answer"), "corp"), true, `${t} on a plan that opens it`);
  }
  for (const t of ["lawyer", "firm", "admin"]) assert.equal(offersTopup(t, null), true, t);
});

test("the table: every account type once, only the tools open today, with the registry's price", () => {
  assert.equal(pointsAudienceTable(null), null, "an unknown answer draws no table");
  const table = pointsAudienceTable(liveOnly("quick-answer", "library-assistant", "simple-contract"))!;
  assert.deepEqual(table.map((r) => r.key), POINTS_AUDIENCE.map((r) => r.key));
  const row = (key: string) => table.find((r) => r.key === key)!;
  assert.deepEqual(row("individual").tools[0], { id: "quick-answer", name: "المستشار القانوني الذكي — سؤال سريع", price: "٥ نقاط" });
  assert.deepEqual(row("corporate").tools.map((t) => t.id), ["simple-contract"]);
  assert.deepEqual(row("government").tools, []);
  assert.deepEqual(row("consultant").tools.map((t) => t.name), ["مساعد المكتبة (مع الباقة الاحترافية أو أعلى)"]);
  assert.deepEqual(pointsAudienceTable(liveOnly())!.flatMap((r) => r.tools), []);
});

test("the balance card and the price page use it", () => {
  const card = read("../../components/payments/PointsBalanceCard.tsx");
  assert.match(card, /<EligibleTopupLink \/>/);
  const link = read("../../components/payments/EligibleTopupLink.tsx");
  assert.match(link, /offersTopup\(userType, live, tier\)/);
  assert.match(link, /href=\{TOPUP_HREF\}/);
  assert.match(link, /\{NO_POINT_TOOL_AR\}/);
  const cards = read("../../components/pricing/PricingCards.tsx");
  assert.match(cards, /\{!libraryMode && isAr && <PointsAudienceTable \/>\}/);
});
