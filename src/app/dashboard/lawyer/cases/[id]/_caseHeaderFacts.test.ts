/**
 * Profile audit 2026-12-10, Wave 3 — the lawyer case page:
 * A-15 status select only for the assignee · A-16 notes peek from case_notes ·
 * A-17 unreadable events/documents said, not shown empty · A-18 document
 * buttons always visible · A-19 «حالة الملف» vs the court degree · A-32 counts
 * wait for their read · A-36 upload note · A-37 opponent + company icon ·
 * A-38 «صياغة مذكرة» not offered to a consultant · A-45 / A-47 digits, RTL.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FILE_STEPS, fileStepIndex, courtDegreeLine, clientSeesCaseFiles, caseClientIsCompany, caseOpponentName,
} from "./_caseHeaderFacts.ts";

const page = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8").replace(/\r\n/g, "\n");

test("A-19: the file bar has no step that no status reaches", () => {
  assert.deepEqual([...FILE_STEPS], ["تقديم", "قيد التداول", "إغلاق"]);
  const reached = new Set((["pending", "active", "suspended", "closed"] as const).map(fileStepIndex));
  assert.deepEqual([...reached].sort(), [0, 1, 2]);
  assert.equal(courtDegreeLine({ degree: "استئناف", courtName: "محكمة الاستئناف بالرياض" }, true), "استئناف — محكمة الاستئناف بالرياض");
  assert.equal(courtDegreeLine({ degree: "ابتدائي", courtName: "" }, false), "ابتدائي (مغلقة)");
  assert.equal(courtDegreeLine(null, true), null);
});

test("A-19: the header says «حالة الملف»; the summary prints the file status and the real degree", () => {
  assert.ok(!page.includes(`"مراجعة"`), "no unreachable «مراجعة» step");
  assert.ok(page.includes(">حالة الملف<"), "header caption");
  assert.match(page, /fileStatus: status === "cancelled" \? "ملغاة" : FILE_STEPS\[fileStep\]/);
  assert.match(page, /courtDegree: stagesView === "ready" \? courtDegreeLine\(/);
});

test("A-36: the upload note only where a client can see the file", () => {
  assert.equal(clientSeesCaseFiles({ requesterUserId: "L", requesterRole: "lawyer", caseFirmId: null, viewerId: "L" }), false, "his own case");
  assert.equal(clientSeesCaseFiles({ requesterUserId: "C2", requesterRole: "lawyer", caseFirmId: "F", viewerId: "L" }), false, "a colleague's office case");
  assert.equal(clientSeesCaseFiles({ requesterUserId: "X", requesterRole: "individual", caseFirmId: "F", viewerId: "L" }), true);
  assert.equal(clientSeesCaseFiles({ requesterUserId: "X", requesterRole: "corporate", caseFirmId: null, viewerId: "L" }), true);
  assert.equal(clientSeesCaseFiles({ requesterUserId: null, requesterRole: undefined, caseFirmId: null, viewerId: "L" }), true, "unknown warns");
  assert.equal(clientSeesCaseFiles({ requesterUserId: "X", requesterRole: "lawyer", caseFirmId: null, viewerId: "L" }), true, "a lawyer client outside an office case warns");
  assert.match(page, /const clientSeesUploads = clientSeesCaseFiles\(\{/);
  const at = page.indexOf("الموكّل يرى هذا الملف");
  assert.match(page.slice(Math.max(0, at - 700), at), /\{clientSeesUploads && \(/);
});

test("A-37: company clients and the opponent", () => {
  for (const r of ["corporate", "micro", "company"]) assert.equal(caseClientIsCompany(r, null), true, r);
  assert.equal(caseClientIsCompany("individual", "corporate"), true);
  assert.equal(caseClientIsCompany("individual", null), false);
  assert.equal(caseClientIsCompany("business", null), false, "no such account type");
  assert.equal(caseOpponentName({ opponentName: "  شركة س  " }), "شركة س");
  assert.equal(caseOpponentName({ opponentName: "" }), null);
  assert.equal(caseOpponentName(null), null);
  assert.match(page, /const opponentName = caseOpponentName\(/);
  assert.match(page, /role: "الخصم"/);
  assert.match(page, /caseClientIsCompany\(caseData\.requester\?\.role/);
});

test("A-15: the status select is offered only to the case's assignee", () => {
  assert.match(page, /const mayChangeStatus = canMoveCaseOnBoard\(caseData\.assignedTo, user\.userId\);/);
  assert.match(page, /\{currentMove && mayChangeStatus && \(/);
});

test("A-16: the overview notes peek reads the saved notes; the dead event-derived feed is gone", () => {
  assert.ok(!page.includes("ملاحظات من سجل الأحداث"));
  assert.ok(!/const notes: NoteRow\[\]/.test(page));
  const head = page.indexOf(">آخر الملاحظات");
  assert.ok(head > 0);
  const peek = page.slice(head, head + 2500);
  assert.match(peek, /caseNotesView === "loading"/);
  assert.match(peek, /caseNotesView === "unreadable"/);
  assert.match(peek, /caseNotesItems\.slice\(0, 3\)/);
});

test("A-17: an unreadable events or documents part is said, with a retry", () => {
  assert.match(page, /const unreadableParts = unreadablePartsOf\(caseData\);/);
  assert.match(page, /unreadableParts\.has\("attachments"\)/);
  assert.match(page, /unreadableParts\.has\("events"\)/);
});

test("A-18: the documents row has one always-visible «فتح» button", () => {
  const docs = page.slice(page.indexOf("── Documents ──"), page.indexOf("── Team ──"));
  assert.ok(!docs.includes("opacity-0 group-hover:opacity-100"));
  assert.equal((docs.match(/onClick=\{\(\) => handleDownload\(doc\)\}/g) ?? []).length, 1);
  assert.ok(docs.includes(">فتح<") || docs.includes("فتح\n"));
});

test("A-32: the hearings and stages headers wait for their reads", () => {
  assert.match(page, /\{hearingsKnown \? countPhraseAr\(hearings\.length, HEARINGS_COUNT\) : "الجلسات"\}/);
  assert.match(page, /\{stagesKnown \? countPhraseAr\(caseStages\.length, STAGES_COUNT\) : "درجات التقاضي"\}/);
});

test("A-38: «صياغة مذكرة» is not offered to a consultant", () => {
  const at = page.indexOf("صياغة مذكرة");
  assert.match(page.slice(Math.max(0, at - 500), at), /\{courtToolsAllowed && \(\s*<Link href="\/ai\/draft"/);
});

test("A-45 / A-47: Arabic digits on the parties count; logical side on the upcoming-hearing bar", () => {
  assert.match(page, /أطراف القضية: \{toArabicDigits\(team\.length\)\}/);
  assert.ok(!page.includes("border-l-4"));
  assert.ok(page.includes("border-s-4 border-s-royal"));
});
