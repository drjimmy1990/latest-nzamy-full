/**
 * l20IndAiFairUse.test.ts — batch l20, builder «ai»:
 *   L20-04 (owner 28 Nov 2026): the ind-ai fair use was 5 questions on the
 *     quick answer + 2 simple contracts a Riyadh month (SQL 20261215_50).
 *     Owner v9 (16 Dec 2026, OWN16-09) made it 60 + 5 a subscription year: the
 *     app's numbers, the cards and the lines are in r29SmartPlanYear.test.ts;
 *     only the shape of the old migration file is still checked here;
 *   ٢٥١ (owner 28 Nov 2026): the quick answer is open to ANY individual for
 *     points — the run route's tier opener, the price + «اشحن رصيدك» on the
 *     page, the wallet's top-up card for every individual who can use it.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l20IndAiFairUse.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLAN_ALLOWANCE_TOPUP_HREF, quickAnswerOpensFor } from "./planAllowance.ts";
import { libraryToolRefusal } from "./libraryToolRefusal.ts";
import { INDIVIDUAL_TOPUP_LINE_AR, topupCardShown } from "../payments/individualTopup.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SQL = "../../../supabase/migrations/20261215_50_ind_ai_fair_use_5_questions.sql";

test("L20-04: 20261215_50 re-creates the status with default 5 and moves only the l19 default 30", () => {
  const sql = read(SQL);
  assert.match(sql, /^begin;\nset local lock_timeout = '5s';/m);
  assert.match(sql, /v_q\s+int := 5;/);
  assert.match(sql, /v_w\s+int := 2;/);
  assert.doesNotMatch(sql, /v_q\s+int := 30;/);
  // the l19 rules the old _verify block greps, kept word for word
  assert.match(sql, /date_trunc\('month', pg_catalog\.now\(\) at time zone 'Asia\/Riyadh'\)/);
  assert.match(sql, /r\.status <> 'failed'/);
  assert.match(sql, /least\(1000, greatest\(0, floor\(\(v_set ->> 'questions_per_month'\)::numeric\)\)\)::int/);
  // the setting: only the l19 default is moved, a chosen number is left alone, a missing row inserted
  assert.match(sql, /and value -> 'questions_per_month' = '30'::jsonb;/);
  assert.match(sql, /'\{"questions_per_month": 5, "works_per_month": 2\}'::jsonb/);
  assert.match(sql, /get diagnostics v_changed = row_count;/);
  // grants unchanged, verify notice, closing select
  assert.match(sql, /revoke all on function public\.ai_plan_allowance_status\(uuid\) from public, anon, authenticated;\ngrant execute on function public\.ai_plan_allowance_status\(uuid\) to service_role;/);
  assert.match(sql, /set search_path = ''/);
  assert.match(sql, /raise notice 'l20_ind_ai_fair_use_5 verify: OK/);
  assert.match(sql, /select 'l20 ind-ai fair use 5 questions \(20261215_50\)[^']*' as migration, true as ok;\s*$/);
  assert.match(sql, /AFTER THE DEPLOY/);
  // the other l19 functions are not re-created (their bodies hold no number)
  assert.doesNotMatch(sql, /create or replace function public\.(ai_start_plan_allowance_run|ind_ai_plan_active|ai_plan_allowance_kind)/);
});

test("L20-04: _verify.sql carries the l20 block after the l19 one, every check coalesced", () => {
  const v = read("../../../supabase/migrations/_verify.sql");
  const start = v.indexOf("-- >>> verify:l20_ind_ai_fair_use_5");
  const end = v.indexOf("-- <<< verify:l20_ind_ai_fair_use_5");
  assert.ok(start > v.indexOf("-- <<< verify:l19_ind_ai_fair_use") && end > start);
  const block = v.slice(start, end);
  const checks = block.match(/^select '/gm) ?? [];
  // 20270117_10 (owner v9) retired the two that pinned 5 a month: verify:r29_smart_plan_yearly
  assert.equal(checks.length, 1);
  assert.equal((block.match(/coalesce\(/g) ?? []).length >= 1, true);
  assert.doesNotMatch(block, /int := 5;|questions_per_month/);
  // the marker sits on its own line (the file ended without a newline before)
  assert.match(v, /\n-- <<< verify:l19_office_insert_guard\n-- >>> verify:l20_ind_ai_fair_use_5/);
});

test("٢٥١: the quick answer's tier rule opens for every individual, and for nothing else", () => {
  assert.equal(quickAnswerOpensFor("individual", "quick-answer"), true);
  for (const [type, tool] of [
    ["lawyer", "quick-answer"], ["firm", "quick-answer"], ["business", "quick-answer"], ["", "quick-answer"], [null, "quick-answer"],
    ["individual", "library-assistant"], ["individual", "assistant"], ["individual", "simple-contract"], ["individual", "floating"], ["individual", null],
  ] as const) {
    assert.equal(quickAnswerOpensFor(type, tool), false, `${type} / ${tool}`);
  }
  // the route asks it first, with no plan read and no balance read (the start's 402 handles a short balance)
  const route = read("../../app/api/v1/ai/runs/route.ts");
  assert.match(route, /libraryAccess: libraryAccessFor\(user\.id, async \(toolId\) => \{[\s\S]*?if \(quickAnswerOpensFor\(userType, toolId\)\) return true;/);
  assert.doesNotMatch(route, /indAiPlanActiveWith/);
});

test("٢٥١: the page shows the price and sends an individual's «اشحن رصيدك» to his wallet packs", () => {
  const page = read("../../app/ai/assistant/_QuickAnswerMode.tsx");
  assert.match(page, /\$\{aiToolPriceText\("quick-answer", "ar"\)\} للسؤال/);
  assert.match(page, /<ToolPointsAvailable tool="quick-answer" price=\{aiToolPointRange\("quick-answer"\)\[0\]\} leading=" · " topupHref=\{user\.userType === "individual" \? PLAN_ALLOWANCE_TOPUP_HREF : undefined\} \/>/);
  const c = read("../../components/payments/ToolPointsAvailable.tsx");
  assert.match(c, /href=\{answer\?\.planAllowance \? PLAN_ALLOWANCE_TOPUP_HREF : \(topupHref \?\? "\/pricing"\)\}/);
  assert.equal(PLAN_ALLOWANCE_TOPUP_HREF, "/dashboard/client/wallet#topup");
});

test("٢٥١: the wallet's top-up card shows to a subscriber or to an individual who can use the quick answer", () => {
  assert.equal(topupCardShown(true, null), true);
  assert.equal(topupCardShown(true, false), true);
  assert.equal(topupCardShown(false, true), true);
  assert.equal(topupCardShown(false, false), false, "the tool is off for him: no points sold");
  assert.equal(topupCardShown(false, null), false, "unknown yet: no card");
  assert.match(INDIVIDUAL_TOPUP_LINE_AR, /«المجيب القانوني السريع» لأي فرد/);
  assert.match(INDIVIDUAL_TOPUP_LINE_AR, /بعد ٦٠ سؤالاً/); // owner v9, 16 Dec 2026 (was ٥ أسئلة)
  assert.match(INDIVIDUAL_TOPUP_LINE_AR, /\(قيد التفعيل\)/);
  assert.match(INDIVIDUAL_TOPUP_LINE_AR, /\+ ضريبة القيمة المضافة/);
  assert.doesNotMatch(INDIVIDUAL_TOPUP_LINE_AR, /الثلاثين|٣٠/);
});

test("٢٥١: an individual is never told the quick answer is for subscribers only", () => {
  const r = libraryToolRefusal("library_tier", "سؤال قانوني سريع", "individual", true)!;
  assert.match(r.text, /متاح لكل فرد بالنقاط/);
  assert.doesNotMatch(r.text, /متاح لمشتركي/);
  // the other account types keep their own wording
  assert.doesNotMatch(libraryToolRefusal("library_tier", "x", "lawyer", true)!.text, /لكل فرد/);
});
