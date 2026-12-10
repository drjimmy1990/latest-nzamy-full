import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isLawyerCaseRow, matchesClientFilter, summarizeOpenDeadlines, isDeadlineSoon, deadlineSortKey,
  CASE_STATUS_MOVES, CASE_STATUS_MOVE_LABEL_AR, CASE_STATUS_MOVE_ORDER, caseStatusMoveOf, isCaseStatusMove,
  canMoveCaseOnBoard,
} from "./_caseListRules.ts";

const req = (metadata: Record<string, unknown> = {}, type = "service") => ({ type, metadata }) as never;

test("isLawyerCaseRow keeps cases and drops tasks, clients, invoices and hearing-shaped rows", () => {
  assert.equal(isLawyerCaseRow(req({ court: "المحكمة العامة" })), true);
  assert.equal(isLawyerCaseRow(req({})), true);
  assert.equal(isLawyerCaseRow(req({ task: true })), false);
  assert.equal(isLawyerCaseRow(req({ client: true })), false);
  assert.equal(isLawyerCaseRow(req({ invoice: true })), false);
  assert.equal(isLawyerCaseRow(req({ hearing: true })), false);
  assert.equal(isLawyerCaseRow(req({ caseName: "", time: "" })), false);
  assert.equal(isLawyerCaseRow(req({}, "consultation")), false);
});

// ── CODE-F20 / LIVE-F16 ──
test("client filter matches by card id or by the linked account, never by name", () => {
  assert.equal(matchesClientFilter({ lawyer_client_id: "card-1" }, "card-1", null), true);
  assert.equal(matchesClientFilter({ lawyer_client_id: "card-2" }, "card-1", null), false);
  assert.equal(matchesClientFilter({ requester_user_id: "acct-9" }, "card-1", "acct-9"), true);
  assert.equal(matchesClientFilter({ requester_user_id: "acct-9" }, "card-1", null), false);
  // a "profile" client: the id in the URL IS the account id
  assert.equal(matchesClientFilter({ requester_user_id: "acct-9" }, "acct-9", null), true);
  assert.equal(matchesClientFilter({}, "card-1", "acct-9"), false);
  assert.equal(matchesClientFilter({ lawyer_client_id: "x" }, "", null), true, "no filter keeps everything");
});

// ── CODE-F25 ──
const dl = (caseRequestId: string | null, dueDate: string, status = "open") => ({ caseRequestId, dueDate, status });

test("deadline summary: a failed read is «unknown» for every case, never «none»", () => {
  assert.deepEqual(summarizeOpenDeadlines({ ok: false })("c1"), { state: "unknown" });
  assert.deepEqual(summarizeOpenDeadlines(null)("c1"), { state: "unknown" });
});

test("deadline summary: nearest open due date and count per case; none for a case with no row", () => {
  const of = summarizeOpenDeadlines({ ok: true, truncated: false, items: [
    dl("c1", "2026-11-10"), dl("c1", "2026-11-02"), dl("c2", "2026-12-01"), dl(null, "2026-11-01"), dl("c3", "2026-11-01", "done"),
  ] });
  assert.deepEqual(of("c1"), { state: "open", nearestDue: "2026-11-02", count: 2 });
  assert.deepEqual(of("c2"), { state: "open", nearestDue: "2026-12-01", count: 1 });
  assert.deepEqual(of("c3"), { state: "none" });
  assert.deepEqual(of("c4"), { state: "none" });
});

test("deadline summary: a truncated read cannot say «none» for a case it did not see", () => {
  const of = summarizeOpenDeadlines({ ok: true, truncated: true, items: [dl("c1", "2026-11-02")] });
  assert.equal(of("c1").state, "open");
  assert.deepEqual(of("c9"), { state: "unknown" });
});

test("soon = overdue or within 7 days of Riyadh today; unknown today is never soon", () => {
  const open = (d: string) => ({ state: "open" as const, nearestDue: d, count: 1 });
  assert.equal(isDeadlineSoon(open("2026-11-06"), "2026-10-30"), true);
  assert.equal(isDeadlineSoon(open("2026-11-07"), "2026-10-30"), false);
  assert.equal(isDeadlineSoon(open("2026-10-20"), "2026-10-30"), true);
  assert.equal(isDeadlineSoon(open("2026-10-31"), ""), false);
  assert.equal(isDeadlineSoon({ state: "none" }, "2026-10-30"), false);
  assert.ok(deadlineSortKey(open("2026-11-01")) < deadlineSortKey(open("2026-12-01")));
  assert.ok(deadlineSortKey(open("2026-12-01")) < deadlineSortKey({ state: "none" }));
});

// ── wiring (source shape) ──
const page = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");

test("the list reads ?client= and filters by id before every count, with a clearable chip", () => {
  assert.match(page, /searchParams\??\.get\("client"\)/);
  assert.match(page, /matchesClientFilter\(/);
  assert.match(page, /إلغاء تصفية الموكّل/);
  assert.match(page, /router\.replace\(/);
});

test("the «مهلة» priority comes from public.deadlines, not metadata.deadline", () => {
  assert.match(page, /getDeadlines\(\{ status: "open"/);
  assert.match(page, /summarizeOpenDeadlines\(/);
  assert.match(page, /تعذّر التحقق من المهل/);
  assert.doesNotMatch(page, /c\.hasDeadline/);
});

// ── BUG-05: one set of status moves for the board and the case page ──────────

test("the status moves are the board's three columns, written as service_requests statuses", () => {
  assert.deepEqual({ ...CASE_STATUS_MOVES }, { active: "assigned", pending: "pending_assignment", closed: "completed" });
  assert.deepEqual([...CASE_STATUS_MOVE_ORDER], ["active", "pending", "closed"]);
  assert.deepEqual({ ...CASE_STATUS_MOVE_LABEL_AR }, { active: "نشطة", pending: "انتظار", closed: "مغلقة" });
  assert.equal(isCaseStatusMove("suspended"), false, "«معلقة» has no backend status that round-trips");
  assert.equal(isCaseStatusMove("primary"), false, "a degree column is not a status move");
});

test("caseStatusMoveOf buckets a raw status like the case page; a cancelled case has no move", () => {
  assert.equal(caseStatusMoveOf("assigned"), "active");
  assert.equal(caseStatusMoveOf("in_review"), "active");
  assert.equal(caseStatusMoveOf("pending_assignment"), "pending");
  assert.equal(caseStatusMoveOf("pending_payment"), "pending");
  assert.equal(caseStatusMoveOf("draft"), "pending");
  assert.equal(caseStatusMoveOf("completed"), "closed");
  assert.equal(caseStatusMoveOf("cancelled"), null);
  for (const move of CASE_STATUS_MOVE_ORDER) assert.equal(caseStatusMoveOf(CASE_STATUS_MOVES[move]), move, "a move lands in its own column");
});

test("the board and the case page share the moves and the write", () => {
  const list = readFileSync(join(process.cwd(), "src/app/dashboard/lawyer/cases/page.tsx"), "utf8");
  const detail = readFileSync(join(process.cwd(), "src/app/dashboard/lawyer/cases/[id]/page.tsx"), "utf8");
  assert.match(list, /CASE_STATUS_MOVES\[col\]/);
  assert.doesNotMatch(list, /statusForCol/, "no second copy of the map");
  assert.match(detail, /CASE_STATUS_MOVES\[move\]/);
  assert.match(detail, /updateWorkflowRequestById\(caseData\.id, \{ status: nextStatus \}\)/);
  assert.match(detail, /nzamy-workflow-updated/);
  assert.match(detail, /aria-label="تغيير حالة القضية"/);
});

test("file 15 row 70 (l9): the case list pages on the server — «تحميل المزيد» reads the next page from the real total", () => {
  // T10-F5 (batch l11) adds the server-side search term `q` to the same read.
  assert.ok(page.includes('{ receiver: "lawyer", limit: LIST_LIMIT, offset, ...(q ? { q } : {}) }'));
  assert.ok(page.includes("const truncated = rawTotal > rawLoaded;"));
  assert.ok(page.includes("await fetchLawyerRows(rawLoaded, serverQuery)"));
  assert.ok(page.includes("تحميل المزيد"));
  assert.ok(!page.includes("تُعرض أحدث {LIST_LIMIT} سجل فقط"), "the dead-end note is gone");
});

// ── Batch l26: one Kanban board for the lawyer and the firm case lists ───────

test("the firm board drags only the viewer's own cases — the server's move rule, unchanged", () => {
  assert.equal(canMoveCaseOnBoard("u-1", "u-1"), true);
  assert.equal(canMoveCaseOnBoard("u-2", "u-1"), false, "a colleague's case is not moved from the firm board");
  assert.equal(canMoveCaseOnBoard(null, "u-1"), false, "an unassigned case has no mover");
  assert.equal(canMoveCaseOnBoard(undefined, "u-1"), false);
  assert.equal(canMoveCaseOnBoard("", ""), false, "no viewer id, no drag");
  assert.equal(canMoveCaseOnBoard("u-1", null), false);
  assert.equal(canMoveCaseOnBoard(42 as unknown, "42"), false, "only a string id");
});

const boardSrc = readFileSync(join(process.cwd(), "src/components/dashboard/cases/CaseKanbanBoard.tsx"), "utf8").replace(/\r\n/g, "\n");
const lawyerList = page.replace(/\r\n/g, "\n");
const firmList = readFileSync(join(process.cwd(), "src/app/dashboard/firm/cases/page.tsx"), "utf8").replace(/\r\n/g, "\n");

test("CaseKanbanBoard: cases / groupBy / canDrag / onMove / deadlineOf; drag only in status mode AND when canDrag says so", () => {
  assert.match(boardSrc, /^"use client";/);
  for (const prop of ["cases", "groupBy", "canDrag", "onMove", "deadlineOf"]) {
    assert.match(boardSrc, new RegExp(`\\n  ${prop}\\??: `), `prop ${prop}`);
  }
  assert.match(boardSrc, /const statusMode = groupBy === "status";/);
  assert.match(boardSrc, /const draggable = statusMode && canDrag\(c\);/);
  assert.match(boardSrc, /cols\.filter\(\(col\) => col\.cases\.length > 0 \|\| statusMode\)/, "status columns always show; others only when filled");
  assert.match(boardSrc, /onDrop=\{\(\) => \{ if \(statusMode\) drop\(col\.key\); \}\}/);
  assert.match(boardSrc, /if \(!dragId\.current\) return;[\s\S]{0,120}onMove\(caseId, colKey\);/, "a drop without a dragged card moves nothing");
  assert.match(boardSrc, /onClick=\{\(e\) => \{ if \(dragId\.current\) e\.preventDefault\(\); \}\}/, "a drag never opens the case");
  // lawyer parity: a column lights in status mode exactly as before the extraction
  assert.match(boardSrc, /onDragOver=\{\(e\) => \{ e\.preventDefault\(\); if \(statusMode\) setDragOverCol\(col\.key\); \}\}/);
  // a card the viewer may not move cannot start a native (link) drag — never true on the lawyer board
  assert.match(boardSrc, /draggable=\{statusMode && !draggable \? false : undefined\}/);
  assert.ok(boardSrc.split("\n").length <= 300, "the board stays one focused component");
});

test("the lawyer list renders the shared board with the same moves — no second copy", () => {
  // negative control (noted): put `function KanbanView()` back in the page → red.
  assert.doesNotMatch(lawyerList, /function KanbanView\(/);
  assert.doesNotMatch(lawyerList, /draggable=/, "the drag markup lives in the board only");
  assert.match(lawyerList, /<CaseKanbanBoard\s/);
  assert.match(lawyerList, /canDrag=\{canDragCase\}/); // A-15: assigned cases only
  assert.match(lawyerList, /onMove=\{onKanbanMove\}/);
  assert.match(lawyerList, /deadlineOf=\{deadlineOf\}/);
  assert.match(lawyerList, /teamMembers=\{allTeam\}/, "team columns keep the whole list's order");
  assert.match(lawyerList, /const onKanbanMove = useCallback\(\(caseId: string, col: string\) => \{/);
});

test("the firm list offers list / Kanban and drags only cases assigned to the viewer", () => {
  assert.match(firmList, /<CaseKanbanBoard\s/);
  assert.match(firmList, /canDrag=\{\(c\) => canMoveCaseOnBoard\(rowParties\[c\.id\]\?\.assigned_to, user\.userId\)\}/);
  assert.match(firmList, /hrefBase="\/dashboard\/firm\/cases"/);
  assert.match(firmList, /aria-pressed=\{viewMode === v\.key\}/, "a real two-way switch");
  assert.match(firmList, /\{ key: "kanban", icon: Kanban, title: "كانبان" \}/);
  // the same moves and the same write as the lawyer board
  assert.match(firmList, /if \(!isCaseStatusMove\(col\)\) return;/);
  assert.match(firmList, /updateWorkflowRequestById\(caseId, \{ status: CASE_STATUS_MOVES\[col\] \}\)/);
  assert.match(firmList, /تعذّر نقل القضية\. لم يتغيّر شيء على الخادم\./);
  assert.doesNotMatch(firmList, /Kanban board — the mock's 3-status board/, "the old «no Kanban» note is retired");
});

test("the firm board shows closed cases (its «مغلقة» column) and a move never blanks the board", () => {
  // negative control (noted): feed the board `filtered` (closed dropped off the
  // archive) → red; «مغلقة» would stay empty and a drop there would vanish.
  assert.match(firmList, /cases=\{kanbanCases\}/);
  assert.doesNotMatch(firmList, /cases=\{filtered\}/);
  const kb = firmList.slice(firmList.indexOf("const kanbanCases = useMemo("), firmList.indexOf("const kanbanCases = useMemo(") + 400);
  assert.ok(kb.length > 0 && firmList.includes("const kanbanCases = useMemo("), "the board's own list is found");
  assert.match(kb, /if \(c\.status === "archived"\) return false;/, "closed yes, archived no — the lawyer board's base");
  assert.doesNotMatch(kb, /c\.status === "closed"/);
  assert.match(kb, /statusFilter !== "all" && c\.status !== statusFilter/);
  assert.match(kb, /caseMatchesSearch\(c, search\)/);
  assert.match(firmList, /\(showKanban \? kanbanCases : filtered\)\.length === 0 \?/, "the empty state reads what is shown");
  // the re-read after a move would set `loading` and swap the whole board for
  // the skeleton; the optimistic state is already the server's answer
  const mv = firmList.slice(firmList.indexOf("const onKanbanMove = useCallback("), firmList.indexOf("}, []);", firmList.indexOf("const onKanbanMove = useCallback(")));
  assert.ok(mv.length > 0, "the move handler is found");
  assert.doesNotMatch(mv, /dispatchEvent/);
});

test("A-15: the lawyer board drags only a case assigned to the viewer (live data)", () => {
  const list = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");
  assert.ok(!list.includes("useCallback(() => true, [])"), "no always-true drag rule");
  assert.match(list, /!isSupabaseMode \|\| canMoveCaseOnBoard\(clientKeysById\[c\.id\]\?\.assigned_to, user\.userId\)/);
  assert.match(list, /canDrag=\{canDragCase\}/);
});

test("A-45: the archive counter uses Arabic-Indic digits", () => {
  const list = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8");
  assert.match(list, /\{toArabicDigits\(filtered\.length\)\}\{q \? ` \/ \$\{toArabicDigits\(allArchived\.length\)\}` : ""\}/);
});
