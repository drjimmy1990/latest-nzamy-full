/**
 * A-11 (profile audit 2026-12-10): on the free side the write controls the
 * server refuses there become 🔒 links to the plans (or are not offered),
 * instead of a form whose save is refused.
 *   - case page: «إضافة مهلة», the case-task quick add, time and expenses;
 *   - AddHearingModal: only a market case assigned to him, no colleague, no
 *     prep task (a case task), no unlinked appointment;
 *   - tasks: no colleague picker (TaskCard), and AddTaskModal treats a gate
 *     that is still loading as the free side.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { marketLinkableCases, officeControlState } from "./officeControls.ts";

const SRC = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("officeControlState: locked → 🔒 link, loading → not shown, otherwise open", () => {
  assert.equal(officeControlState({ locked: true, pending: false }), "locked");
  assert.equal(officeControlState({ locked: false, pending: true }), "hidden");
  assert.equal(officeControlState({ locked: false, pending: false }), "open");
});

test("marketLinkableCases: on the free side only a market case assigned to him", () => {
  const cases = [
    { id: "m", assignedTo: "me", requesterUserId: "client" },
    { id: "own", assignedTo: "me", requesterUserId: "me" },
    { id: "other", assignedTo: "someone", requesterUserId: "client" },
    { id: "bare" },
    { id: "office", assignedTo: "me", requesterUserId: "me", firmId: "f" },
  ];
  assert.deepEqual(marketLinkableCases(cases, "me", true).map((c) => c.id), ["m"]);
  assert.deepEqual(marketLinkableCases(cases, "me", false).map((c) => c.id), ["m", "own", "other", "bare", "office"]);
  // R30 Q17: a member whose personal space alone is closed keeps the office's cases
  assert.deepEqual(marketLinkableCases(cases, "me", true, true).map((c) => c.id), ["m", "office"]);
  assert.deepEqual(marketLinkableCases(cases, undefined, true), []);
});

test("AddHearingModal narrows itself on the free side", () => {
  const src = read("app/dashboard/lawyer/_components/AddHearingModal.tsx");
  assert.match(src, /const freeSide = officeGate\.locked \|\| officeGate\.pending;/);
  // R30 Q17: the plan of the space the hearing is filed in; a case he picks decides for itself
  assert.match(src, /const spaceClosed = !caseRequestId && spaceLock\.state !== "open";/);
  assert.match(src, /const officeLimited = freeSide \|\| \(spaceClosed && !linkedCaseId\);/);
  assert.match(src, /const showAssignee = !officeLimited && /);
  assert.match(src, /const wantsPrepTask = prepTask && !officeLimited;/);
  assert.match(src, /marketLinkableCases\(cases \?\? \[\], user\.userId, freeSide \|\| spaceClosed, !freeSide\)/);
  assert.match(src, /\{!linkedCaseId && !officeLimited && \(/);
  assert.match(src, /assignedTo: r\.assignedTo \?\? null,/);
});

test("tasks: no colleague picker while the gate says free side or is loading", () => {
  assert.match(read("app/dashboard/lawyer/_components/AddTaskModal.tsx"), /const freeSide = officeGate\.locked \|\| officeGate\.pending;/);
  assert.match(read("app/dashboard/lawyer/tasks/page.tsx"), /assigneeOptions=\{officeGate\.locked \|\| officeGate\.pending \? null\s*: task\.inFirm === false && !task\.caseId \? assigneeOptions\?\.filter\(o => o\.isSelf\) \?\? null : assigneeOptions\}/);
});

test("the case page locks the deadline add, the task quick add and time/expenses", () => {
  const page = read("app/dashboard/lawyer/cases/[id]/page.tsx");
  assert.match(page, /const officeWrites = officeControlState\(officeGate\);/);
  assert.match(page, /officeWrites === "locked" \? \(\s*<OfficeLockedAction/);
  assert.match(page, /<CaseTimeExpensesSection caseId=\{id\} isDark=\{isDark\} statementBase="\/dashboard\/lawyer\/finance\/statement" officeLocked=\{officeGate\.locked\} lockAudience=\{lockAudience\} privateCase=\{privateCase\} \/>/);
  const section = read("components/dashboard/financeLedger/CaseTimeExpensesSection.tsx");
  assert.match(section, /\{officeLocked \? \(/);
  assert.match(section, /href=\{OFFICE_PLAN_PRICING_HREF\}/);
});

test("free side: the case's time and expense rows stay readable, every write is withheld (GET is free; POST/PATCH refuse)", () => {
  const section = read("components/dashboard/financeLedger/CaseTimeExpensesSection.tsx");
  // `spaceClosed`: his private case, his own plan (owner v10, 19 Dec 2026, R30 Q17)
  assert.match(section, /<TimeEntriesPanel isDark=\{isDark\} caseId=\{caseId\} compact readOnly=\{officeLocked \|\| spaceClosed\} \/>/);
  assert.match(section, /<ExpensesPanel isDark=\{isDark\} caseId=\{caseId\} compact readOnly=\{officeLocked \|\| spaceClosed\} \/>/);
  assert.equal(section.split("<TimeEntriesPanel").length - 1, 1, "the panels are drawn once, locked or not");
  for (const panel of ["TimeEntriesPanel", "ExpensesPanel"]) {
    const src = read(`components/dashboard/financeLedger/${panel}.tsx`);
    assert.match(src, /readOnly = false/, `${panel}: readOnly defaults off (FinanceLedgerTabs keeps its full panels)`);
    assert.match(src, /\{!readOnly && <button type="button" className=\{t\.primary\}/, `${panel}: no add button when read-only`);
    assert.match(src, /\{formOpen && !readOnly && \(/, `${panel}: no form when read-only`);
    assert.match(src, /\{!readOnly && !r\.voided && voidId !== r\.id && \(/, `${panel}: no void when read-only`);
  }
  assert.match(read("components/dashboard/financeLedger/ExpensesPanel.tsx"), /\{!readOnly && !r\.hasReceipt && r\.mine/);
});
