/**
 * r29SmartPlanYear.test.ts — release 29 track B (owner v9, 16 Dec 2026):
 *   OWN16-09: «الباقة الذكية» includes 60 questions + 5 simplified contracts a
 *     SUBSCRIPTION YEAR (it was 5 + 2 a Riyadh calendar month) — SQL
 *     20270117_10, the app's defaults, the screen lines, every card and table.
 *   QA13-13: fail closed — when the counter cannot answer, a subscriber's run
 *     is refused (503, nothing charged), never started free and uncounted, and
 *     never charged points he did not expect.
 *
 * The SQL itself is proved in Docker: supabase/tests/rls/r29_smart_plan_yearly.test.sql.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/r29SmartPlanYear.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { IND_AI_QUESTIONS_PER_YEAR, IND_AI_WORKS_PER_YEAR, PLAN_ALLOWANCE_COPY } from "./planAllowance.ts";
import { libraryToolRefusal } from "./libraryToolRefusal.ts";
import { INDIVIDUAL_TOPUP_LINE_AR } from "../payments/individualTopup.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SQL = "../../../supabase/migrations/20270117_10_smart_plan_yearly_quota.sql";

test("OWN16-09: the app's defaults and the SQL's are the owner's 60 questions + 5 contracts", () => {
  assert.equal(IND_AI_QUESTIONS_PER_YEAR, 60);
  assert.equal(IND_AI_WORKS_PER_YEAR, 5);
  const sql = read(SQL);
  assert.match(sql, /v_q\s+int := 60;/);
  assert.match(sql, /v_w\s+int := 5;/);
  assert.match(sql, /'\{"questions_per_year": 60, "works_per_year": 5\}'/);
  // the old code reads the same columns of the same function: it runs before the deploy
  assert.match(sql, /create or replace function public\.ai_plan_allowance_status\(p_user uuid\)\nreturns table \(plan_active boolean, questions_limit int, questions_used int, works_limit int, works_used int, month_start date\)/);
  // the money function keeps its body (its lock, run-id key and give-back rule)
  assert.doesNotMatch(sql, /create or replace function public\.(ai_start_plan_allowance_run|ind_ai_plan_active|ai_plan_allowance_kind)/);
});

test("OWN16-09: the verify block is in _verify.sql, every check coalesced or guarded", () => {
  const all = read("../../../supabase/migrations/_verify.sql");
  const start = all.indexOf("-- >>> verify:r29_smart_plan_yearly");
  const end = all.indexOf("-- <<< verify:r29_smart_plan_yearly");
  assert.ok(start >= 0 && end > start);
  const part = all.slice(start, end);
  assert.equal((part.match(/^select '/gm) ?? []).length, 6);
  assert.equal((part.match(/ as ok;$/gm) ?? []).length, 6);
  assert.doesNotMatch(part, /\b(insert|update|delete|create|drop|alter)\b(?! or)/i, "read only");
});

test("OWN16-09: the lines a subscriber reads speak of his subscription year, not of a month", () => {
  assert.equal(PLAN_ALLOWANCE_COPY.left("question", 58, 60), "أسئلة باقتك الذكية المتبقية في سنة اشتراكك: ٥٨ من ٦٠ — لا تُخصم نقاط");
  assert.equal(PLAN_ALLOWANCE_COPY.left("work", 4, 5), "العقود المبسّطة المتبقية في باقتك الذكية في سنة اشتراكك: ٤ من ٥ — لا تُخصم نقاط");
  for (const kind of ["question", "work"] as const) {
    for (const line of [PLAN_ALLOWANCE_COPY.left(kind, 1, 5), PLAN_ALLOWANCE_COPY.usedNote(kind), PLAN_ALLOWANCE_COPY.refused(kind, 5)]) {
      assert.match(line, /سنة اشتراكك/, line);
      assert.doesNotMatch(line, /الشهر|شهري/, line);
    }
    // when it comes back: with the renewal, from the next year's start (an early renewal does not refill it)
    assert.match(PLAN_ALLOWANCE_COPY.usedNote(kind), /مع بداية السنة التالية عند تجديد الاشتراك/);
    assert.match(PLAN_ALLOWANCE_COPY.refused(kind, 60), /الحد السنوي: ٦٠، ولا يُرحَّل/);
    assert.match(PLAN_ALLOWANCE_COPY.refused(kind, 60), /بباقة ١٠٠ أو ٢٥٠ نقطة/);
  }
  assert.match(INDIVIDUAL_TOPUP_LINE_AR, /حصته السنوية: بعد ٦٠ سؤالاً، وبعد ٥ عقود مبسّطة حين يُفعَّل صائغ العقود المبسّط \(قيد التفعيل\)/);
  const tier = libraryToolRefusal("library_tier", "سؤال قانوني سريع", "individual", true)!.text;
  assert.match(tier, /ضمن حصتهم السنوية أولاً/);
});

test("QA13-13: the refusal says nothing was charged and to try again; no fail-open path is left", () => {
  assert.equal(PLAN_ALLOWANCE_COPY.unavailable, "تعذّر التحقق من رصيد باقتك الذكية الآن، ولم تُخصم أي نقاط. حاول مرة أخرى بعد قليل.");
  for (const rel of ["./planAllowance.ts", "./runCore.ts"]) {
    const src = read(rel);
    assert.doesNotMatch(src, /state: "degraded"|=== "degraded"/, rel);
    assert.doesNotMatch(src, /p_price: 0 \}/, `${rel}: no start at a price the caller forced to 0`);
  }
  // while the counter is silent the screen is given neither a count nor a shortfall it cannot vouch for
  assert.match(read("../../app/api/v1/ai/points-standing/route.ts"), /if \(state\.state === "unavailable"\) return NextResponse\.json\(\{ short: false \}, \{ headers: NO_STORE \}\);/);
  // both pages show the server's message for a code they do not know
  assert.match(read("../../app/ai/assistant/_QuickAnswerMode.tsx"), /quickAnswerRefusalText\(run\.code\) \?\? run\.error/);
  assert.match(read("../../app/ai/simple-contract/_components/SimpleContractTool.tsx"), /\{run\.error\}/);
});

test("OWN16-09: every ind-ai card and table says 60 + 5 a subscription year; no monthly allowance is left", () => {
  for (const rel of ["../../constants/pricing/pricing.individuals.ts", "../pricing/plans.ts"]) {
    const text = read(rel);
    assert.match(text, /مستشارك القانوني الذكي — ٦٠ سؤالاً و٥ عقود مبسّطة \(قيد التفعيل\) في سنة الاشتراك وفق سياسة الاستخدام العادل/, rel);
    assert.match(text, /Your AI legal assistant — 60 questions and 5 simplified contracts \(coming soon\) per subscription year under the fair-use policy/, rel);
    assert.match(text, /"المجيب القانوني السريع: ٦٠ سؤالاً في سنة الاشتراك"/, rel);
    assert.match(text, /"صائغ العقود المبسّط: ٥ عقود مبسّطة في سنة الاشتراك \(قيد التفعيل\)"/, rel);
    assert.match(text, /"يتجدد الرصيد مع تجديد الاشتراك ولا يُرحَّل غير المستخدم، وما زاد يُدفع بالنقاط \(شحن ١٠٠ أو ٢٥٠\)"/, rel);
    assert.match(text, /"Quick legal answer: 60 questions per subscription year"/, rel);
    assert.match(text, /"Simplified contract drafter: 5 simplified contracts per subscription year \(coming soon\)"/, rel);
    assert.match(text, /"The allowance renews with the subscription and does not carry over; beyond it you pay in points \(top-up 100 or 250\)"/, rel);
    assert.doesNotMatch(text, /٥ أسئلة|عقدان مبسّطان|5 questions|2 simplified|إلى الشهر التالي/, rel);
    // the contract tool is still closed to individuals: the mark stays wherever the contracts are named
    for (const m of text.matchAll(/٥ عقود مبسّطة[^"]*/g)) assert.match(m[0], /\(قيد التفعيل\)/, `${rel}: «${m[0]}»`);
    for (const m of text.matchAll(/5 simplified contracts[^"]*/g)) assert.match(m[0], /\(coming soon\)/, `${rel}: «${m[0]}»`);
  }
  const table = read("../../constants/pricing/pricing.individuals.ts");
  assert.match(table, /"ind-ai": "٦٠ سؤالاً \+ ٥ عقود مبسّطة \(قيد التفعيل\) في السنة"/);
  assert.match(table, /"ind-ai": "60 questions \+ 5 simplified contracts \(coming soon\) a year"/);
});
