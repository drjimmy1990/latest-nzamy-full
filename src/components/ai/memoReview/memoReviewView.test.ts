/**
 * What the pages of «مراجعة المذكرة فقرة فقرة» show, and what a test of the pure view cannot see: the memo's
 * address, and the way in to it.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/ai/memoReview/memoReviewView.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EDIT_LIMITS, memoReviewInput } from "../../../lib/ai/memoReview.ts";
import { BLANK_CASE, basisOf, basisText, blockedCase, caseFields, editInput, memoBlocks, memoReviewShown, segmentsOf, textProblem, unfinishedIn, unreadIn } from "./memoReviewView.ts";

const CITES = [
  { sid: "S1", kind: "article", title: "نظام العمل — المادة 77", url: "/laws/labor#77" },
  { sid: "S2", kind: "principle", title: "مبدأ عمالي", url: "/precedents/p#1" },
];

test("it is shown to the super admin alone until it is opened", () => {
  const admin = { usable: true, userType: "admin", staffRole: "super_admin", adminShowAll: true };
  assert.equal(memoReviewShown(admin), true);
  for (const other of [{ staffRole: "operations" }, { adminShowAll: false }, { usable: false }, { usable: null }, { userType: "lawyer", staffRole: null }, { userType: "firm", staffRole: null }]) {
    assert.equal(memoReviewShown({ ...admin, ...other }), false, JSON.stringify(other));
  }
});

test("a note says what it stands on, that no ruling supports it, or that it is not verified", () => {
  assert.deepEqual(basisOf({ basis: ["S1", "S2"] }, CITES), { sources: CITES, says: null });
  assert.match(basisOf({ basis: ["S1"] }, CITES).says!, /لا تطبيق قضائي مثبت في المكتبة/);
  assert.equal(basisOf({ basis: ["S2"] }, CITES).says, null);
  assert.match(basisOf({ basis: [] }, CITES).says!, /^غير متحقق منه/);
  assert.match(basisOf({ basis: ["S9"] }, CITES).says!, /^غير متحقق منه/);
  assert.match(basisText({ basis: ["S1"] }, CITES), /^نظام العمل — المادة 77\. لا تطبيق قضائي مثبت في المكتبة/);
});

test("the words a note is on are marked in the paragraph, each once", () => {
  const p = "يستحق موكلي التعويض عن الإنهاء.";
  assert.deepEqual(segmentsOf(p, ["التعويض"]), [{ text: "يستحق موكلي ", mark: false }, { text: "التعويض", mark: true }, { text: " عن الإنهاء.", mark: false }]);
  assert.equal(segmentsOf(p, ["التعويض", "موكلي التعويض", "الإنهاء"]).map((s) => s.text).join(""), p, "notes that overlap lose no letter");
  assert.deepEqual(segmentsOf(p, ["ليست هنا", ""]), [{ text: p, mark: false }]);
});

test("the case he describes, and what is missing from it", () => {
  assert.ok(blockedCase(BLANK_CASE));
  assert.ok(blockedCase({ ...BLANK_CASE, role: "other" }));
  assert.equal(blockedCase({ ...BLANK_CASE, role: "other", roleOther: "متدخل" }), null);
  assert.deepEqual(caseFields({ ...BLANK_CASE, role: "plaintiff", court: " المحكمة العمالية " }), { client_capacity: "مدعٍ", court: "المحكمة العمالية", case_type: "", notes: "" });
});

test("a memo too short or too long is said before it is sent, in the server's words", () => {
  assert.ok(textProblem("قصير"));
  assert.equal(textProblem("نص المذكرة ".repeat(40)), null);
  for (const text of ["قصير", "نص المذكرة ".repeat(40), "كلمة ".repeat(20_000)]) {
    const server = memoReviewInput({ path: "paragraphs", stage: "review", client_capacity: "المدعي", text });
    assert.equal(textProblem(text), server.ok ? null : server.error);
  }
  assert.equal(unreadIn("أ [تعذرت القراءة] ب\nج [تعذرت القراءة]"), 2);
  assert.equal(unfinishedIn("تاريخ [....] ومقدار [...] في [تعذرت القراءة]، والمادة [77]"), 3, "a blank a note left, and a word nobody read");
});

test("an edit sends the paragraph between its neighbours as they read now, and the server takes it", () => {
  const lines = [{ id: "0", text: "أولى" }, { id: "1", text: "" }, { id: "2", text: "ثانية" }, { id: "f0", text: "ثالثة ".repeat(600) }];
  const input = editInput(lines, "2", { way: "basis", request: " " });
  assert.deepEqual([input.before, input.paragraph, input.way, "request" in input], ["أولى", "ثانية", "basis", false], "an emptied paragraph is no neighbour");
  assert.equal(String(input.after).length, EDIT_LIMITS.beside);
  assert.ok(memoReviewInput({ path: "paragraphs", ...input }).ok);
  assert.equal(editInput(lines, "0", { request: "اختصر" }).before, "");
});

test("the letterhead document is the memo as it stands: its short first line heads it, and no word is added", () => {
  const lines = [{ id: "0", text: "لائحة دعوى" }, { id: "1", text: "" }, { id: "2", text: "نص\nوتتمته" }];
  assert.deepEqual(memoBlocks(lines), [{ kind: "title", text: "لائحة دعوى" }, { kind: "para", text: "نص" }, { kind: "para", text: "وتتمته" }]);
  assert.equal(memoBlocks([{ id: "0", text: "وقائع الدعوى أن موكلي عمل لدى المدعى عليها." }])[0].kind, "para");
});

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the page keeps the memo's address, starts afresh for another memo, and starts nothing on one it has not read", () => {
  const studio = read("./MemoReviewStudio.tsx");
  assert.match(studio, /window\.history\.replaceState\(null, "", `\$\{MEMO_REVIEW_PAGE\}\?c=\$\{ai\.conversationId\}`\)/);
  assert.match(studio, /const unread = unopened \|\| \(over && readRun !== ai\.runId\);/);
  assert.match(studio, /const working = ai\.busy \|\| running !== null \|\| unread;/);
  assert.match(studio, /if \(working \|\| memo\?\.running\) return;/);
  const page = read("../../../app/ai/draft/review/page.tsx");
  assert.match(page, /const key = pageKey\(own, conversation\);/);
  assert.match(page, /<MemoReviewStudio key=\{key\}/);
});

test("the way in and the page ask the same question", () => {
  const question = /memoReviewShown\(\{ usable, userType: user\.userType, staffRole: user\.staffRole, adminShowAll: showAll \}\)/;
  assert.match(read("../../../app/ai/draft/review/page.tsx"), question);
  assert.match(read("./MemoReviewLink.tsx"), question);
  assert.match(read("../../../app/ai/draft/_BriefReviewTab.tsx"), /<MemoReviewLink \/>/);
});
