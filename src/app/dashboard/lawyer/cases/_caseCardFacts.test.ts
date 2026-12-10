/**
 * A-05 (profile audit 2026-12-10): a case card shows the priority the lawyer
 * chose («مستوى الأهمية / الاستعجال», AddCaseModal → metadata.priority) and a
 * stage line read from the case's status — nothing derived from the payment
 * amount, nothing invented for a case he filed himself.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { casePriorityOf, caseStageLineOf } from "./_caseCardFacts.ts";

const SRC = join(import.meta.dirname, "../../../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("priority comes from metadata.priority; anything else is normal", () => {
  assert.equal(casePriorityOf({ priority: "critical" }), "critical");
  assert.equal(casePriorityOf({ priority: "high" }), "high");
  assert.equal(casePriorityOf({ priority: "low" }), "low");
  assert.equal(casePriorityOf({ priority: "normal" }), "normal");
  assert.equal(casePriorityOf({ priority: "urgent" }), "normal", "not a case priority");
  assert.equal(casePriorityOf({}), "normal");
  assert.equal(casePriorityOf(null), "normal");
  assert.equal(casePriorityOf(undefined), "normal");
});

test("the stage line is the status in words — one per backend status", () => {
  assert.equal(caseStageLineOf("draft"), "مسودة");
  assert.equal(caseStageLineOf("pending_payment"), "بانتظار السداد");
  assert.equal(caseStageLineOf("pending_assignment"), "بانتظار التوجيه");
  assert.equal(caseStageLineOf("assigned"), "قيد العمل");
  assert.equal(caseStageLineOf("in_review"), "قيد المراجعة");
  assert.equal(caseStageLineOf("completed"), "مكتملة");
  assert.equal(caseStageLineOf("cancelled"), "ملغاة");
  assert.equal(caseStageLineOf("something_new"), "", "an unknown status says nothing");
  assert.equal(caseStageLineOf(null), "");
});

test("workflowToCase reads both helpers, not the amount or a fixed sentence", () => {
  const src = read("constants/lawyerCasesData.ts");
  assert.match(src, /priority: casePriorityOf\(request\.metadata\)/);
  assert.match(src, /stage: caseStageLineOf\(request\.status\)/);
  assert.doesNotMatch(src, /request\.payment\.amount >= 800/);
  assert.doesNotMatch(src, /طلب وارد من منصة نظامي/);
});

test("the «عضو الفريق» filter and board grouping show only when a team is known", () => {
  const page = read("app/dashboard/lawyer/cases/page.tsx");
  assert.match(page, /\{allTeam\.length > 0 && \(\s*<div>\s*<p[^>]*>عضو الفريق<\/p>/);
  const board = read("components/dashboard/cases/CaseKanbanBoard.tsx");
  assert.match(board, /GROUPS\.filter\(\(g\) => g\.k !== "team" \|\| teamMembers\.length > 0\)/);
});
