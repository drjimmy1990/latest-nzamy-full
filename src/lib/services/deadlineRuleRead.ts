/**
 * deadlineRuleRead.ts — the two reads behind a statutory deadline (A-06,
 * profile audit 2026-12-10). Pure, no imports, so `node --test` loads it.
 *
 *   ruleDeadlineInputs  POST /api/v1/lawyer/deadlines computes a due date
 *                       from a rule only when the rule AND the court-holiday
 *                       calendar were both read; a failed read is a 503 —
 *                       a date computed without the holidays is not stored.
 *   deadlineRuleCaveat  a card keeps «قاعدة افتراضية — تحتاج مراجعتك» when
 *                       the rule is unverified OR could not be read.
 */

export type RuleDeadlineInputs = "ok" | "rule_missing" | "unavailable";

export function ruleDeadlineInputs(input: { ruleError: unknown; rule: unknown; holidayError: unknown }): RuleDeadlineInputs {
  if (input.ruleError) return "unavailable";
  if (!input.rule) return "rule_missing";
  if (input.holidayError) return "unavailable";
  return "ok";
}

export const DEADLINE_INPUTS_UNAVAILABLE_AR =
  "تعذّر قراءة قاعدة المهلة أو تقويم العطل الآن — لم يُحفظ شيء. حاول مرة أخرى بعد قليل.";

/**
 * `ruleVerified`: true / false from the rules table, null when the rule could
 * not be read. A row without the field (undefined) claims nothing.
 */
export function deadlineRuleCaveat(d: { ruleId?: string | null; computedByRule?: boolean; ruleVerified?: boolean | null }): boolean {
  if (d.ruleVerified === false) return true;
  return d.ruleVerified === null && (Boolean(d.ruleId) || d.computedByRule === true);
}
