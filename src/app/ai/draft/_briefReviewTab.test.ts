/**
 * Owner package v3 (memo review, «مراجع المذكرات AI وفق قرار المالك»): the
 * review tab of «الصائغ القانوني» (/ai/draft?tab=review) is the AI review only.
 * No team order, no scope choice, no consent to send the memo to the team; the
 * brief-check run is the one action, its report heads the most serious gaps.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/draft/_briefReviewTab.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { briefFindingsHeadingAr } from "./_briefReviewView.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** The code without its comments: a comment may tell the old story, the screen may not. */
const codeOf = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const TAB = read("./_BriefReviewTab.tsx");
const CODE = codeOf(TAB);
const REPORT = codeOf(read("./_BriefCheckReport.tsx"));

test("T1: the tab places no team order — no POST, no consent to the team, no «إرسال الطلب»", () => {
  assert.doesNotMatch(
    CODE,
    /apiMutate|\/api\/v1\/service-requests|buildBriefReviewOrderBody|validateBriefReviewForm|briefReviewSubmitErrorAr|createBrowserClient|PaperPlaneTilt|setConfirmed/,
  );
  assert.ok(!CODE.includes("إرسال الطلب"));
  assert.ok(!CODE.includes("فريق"), "no team wording left on the screen");
  assert.ok(!CODE.includes("للفريق"));
});

test("T1: the AI review is the one action — the two-option scope is gone", () => {
  assert.doesNotMatch(CODE, /BRIEF_REVIEW_SCOPES|reviewScope|gaps_report|full_revision|BriefReviewScopeId/);
  assert.ok(!CODE.includes("تنقيح"), "no «مراجعة وتنقيح كاملة»");
  assert.ok(!CODE.includes("أو: تقرير فوري"), "not offered beside something else any more");
  assert.ok(CODE.includes('ai.start("brief-check"'));
  assert.match(CODE, /const canRunAi = [^;]*!!capacity[^;]*;/, "the client's capacity is required");
});

test("T1: the inputs stay — memo file or paste, capacity, court, case type and notes", () => {
  assert.ok(CODE.includes("accept={MEMO_FILE_ACCEPT}"));
  assert.ok(CODE.includes("{AI_TEXT_FILES_ON && ("), "paste only where the flag allows it");
  assert.ok(CODE.includes("BRIEF_CLIENT_ROLES.map("));
  for (const max of ["MAX_ROLE_OTHER_LENGTH", "MAX_COURT_LENGTH", "MAX_CASE_TYPE_LENGTH", "MAX_NOTES_LENGTH"]) {
    assert.ok(CODE.includes(`maxLength={${max}}`), max);
  }
  assert.match(CODE, /client_capacity: capacity, court: [^,]+, case_type: [^,]+, notes: /);
});

test("T1: the price, the points available and the line about the provider abroad stay", () => {
  assert.ok(CODE.includes('{BRIEF_CHECK_PRICE.toLocaleString("ar-SA")} نقطة'));
  assert.ok(CODE.includes('<ToolPointsAvailable tool="brief-check" price={BRIEF_CHECK_PRICE}'));
  assert.ok(CODE.includes("تُرسل نسخة من المذكرة إلى مزوّد ذكاء اصطناعي خارج المملكة لقراءتها."));
});

test("T1: the top-up round trip keeps the form, with no scope in it", () => {
  assert.ok(CODE.includes('useToolDraft("brief-check"'));
  const draft = CODE.match(/const draft = \{[^}]*\}/)?.[0] ?? "";
  for (const k of ["clientRole", "clientRoleOther", "courtType", "caseType", "notes", "memoMode", "memoPaste"]) {
    assert.ok(draft.includes(k), k);
  }
  assert.ok(!draft.includes("reviewScope"));
});

test("T1: a guest signs in back to the tab itself", () => {
  assert.ok(CODE.includes("href={`/login?from=${encodeURIComponent(BRIEF_REVIEW_HREF)}`}"));
});

test("T1: the report heads its gaps «أهم ما يحتاج معالجتك», most serious first", () => {
  assert.equal(briefFindingsHeadingAr(3), "أهم ما يحتاج معالجتك (٣)");
  assert.equal(briefFindingsHeadingAr(12), "أهم ما يحتاج معالجتك (١٢)");
  // Nothing to fix: the heading does not promise a list over «لم تُرصد ثغرات.».
  assert.equal(briefFindingsHeadingAr(0), "الثغرات (٠)");
  assert.ok(REPORT.includes("{briefFindingsHeadingAr(findings.length)}"));
  // high → medium → low → unrated (the sort the view already had).
  assert.ok(REPORT.includes("const order = { high: 0, medium: 1, low: 2 } as const;"));
  assert.ok(REPORT.includes("(a.severity ? order[a.severity] : 3) - (b.severity ? order[b.severity] : 3)"));
  assert.ok(REPORT.includes("{findings.length === 0 && <p"), "the empty line stays");
});
