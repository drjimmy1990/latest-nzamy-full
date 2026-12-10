/**
 * _caseCardFacts.ts — what a case card says about priority and stage, read
 * from the case row itself (A-05, profile audit 2026-12-10). Pure, type-only
 * imports, so `node --test` loads it.
 *
 *   casePriorityOf   the lawyer's own «مستوى الأهمية / الاستعجال»
 *                    (AddCaseModal → metadata.priority); normal when unset.
 *   caseStageLineOf  the case's status in words; "" for a status it does not know.
 */

import type { Priority } from "./_types.ts";

const PRIORITIES: ReadonlySet<string> = new Set<Priority>(["critical", "high", "normal", "low"]);

export function casePriorityOf(metadata: Record<string, unknown> | null | undefined): Priority {
  const raw = metadata && typeof metadata === "object" ? metadata.priority : undefined;
  return typeof raw === "string" && PRIORITIES.has(raw) ? (raw as Priority) : "normal";
}

const STAGE_LINE_AR: Readonly<Record<string, string>> = Object.freeze({
  draft: "مسودة",
  pending_payment: "بانتظار السداد",
  pending_assignment: "بانتظار التوجيه",
  assigned: "قيد العمل",
  in_review: "قيد المراجعة",
  completed: "مكتملة",
  cancelled: "ملغاة",
});

export function caseStageLineOf(status: string | null | undefined): string {
  return typeof status === "string" ? STAGE_LINE_AR[status] ?? "" : "";
}
