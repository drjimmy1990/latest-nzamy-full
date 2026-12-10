/**
 * A-06 (profile audit 2026-12-10): a statutory date is computed only from a
 * rule and a holiday calendar that were both read; and a deadline whose rule
 * could not be read keeps the «قاعدة افتراضية — تحتاج مراجعتك» caveat.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEADLINE_INPUTS_UNAVAILABLE_AR, deadlineRuleCaveat, ruleDeadlineInputs } from "./deadlineRuleRead.ts";

const SRC = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("rule inputs: a failed rule or holiday read is «unavailable», never a guess", () => {
  assert.equal(ruleDeadlineInputs({ ruleError: { code: "57014" }, rule: null, holidayError: null }), "unavailable");
  assert.equal(ruleDeadlineInputs({ ruleError: null, rule: { id: "r" }, holidayError: { code: "08006" } }), "unavailable");
  assert.equal(ruleDeadlineInputs({ ruleError: null, rule: null, holidayError: null }), "rule_missing");
  assert.equal(ruleDeadlineInputs({ ruleError: null, rule: { id: "r" }, holidayError: null }), "ok");
  assert.match(DEADLINE_INPUTS_UNAVAILABLE_AR, /لم يُحفظ شيء/);
});

test("the caveat: shown for an unverified rule AND for a rule that could not be read", () => {
  assert.equal(deadlineRuleCaveat({ ruleId: "r", computedByRule: true, ruleVerified: false }), true);
  assert.equal(deadlineRuleCaveat({ ruleId: "r", computedByRule: true, ruleVerified: null }), true, "unknown keeps the caveat");
  assert.equal(deadlineRuleCaveat({ ruleId: null, computedByRule: true, ruleVerified: null }), true, "computed by a rule since deleted");
  assert.equal(deadlineRuleCaveat({ ruleId: "r", computedByRule: true, ruleVerified: true }), false);
  assert.equal(deadlineRuleCaveat({ ruleId: null, computedByRule: false, ruleVerified: null }), false, "a manual date has no rule");
  assert.equal(deadlineRuleCaveat({ ruleId: "r", computedByRule: true }), false, "a DTO without the field claims nothing");
});

test("the POST route answers 503 when the rule or the holidays cannot be read", () => {
  const src = read("app/api/v1/lawyer/deadlines/route.ts");
  assert.match(src, /ruleDeadlineInputs\(\{ ruleError, rule, holidayError \}\)/);
  assert.match(src, /DEADLINE_INPUTS_UNAVAILABLE_AR \}, \{ status: 503 \}/);
});

test("the deadline card draws the caveat from deadlineRuleCaveat, also without a rule title", () => {
  const src = read("app/dashboard/lawyer/_components/DeadlineCard.tsx");
  assert.match(src, /deadlineRuleCaveat\(deadline\)/);
  assert.match(src, /\(deadline\.ruleTitleAr \|\| ruleCaveat\) &&/);
});
