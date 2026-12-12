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

import {
  BRIEF_REVIEW_RETRY_AR, BRIEF_REVIEW_UNAVAILABLE_AR, briefFindingsHeadingAr, briefReviewRetryOffered,
} from "./_briefReviewView.ts";
import { RUN_REOPEN_FAILED_CODE, RUN_REOPEN_UNAVAILABLE_CODE, RUN_STILL_RUNNING_CODE } from "../../../lib/ai/aiRunClient.ts";
import { INSUFFICIENT_POINTS_CODE } from "../../../lib/payments/topUpDraft.ts";
import { UNVERIFIED_PROVIDER_CODE } from "../../../lib/auth/verifiedProvider.ts";
import { LEGACY_AI_TOOLS } from "../_hub/hubCards.ts";
import { LAWYER_QUICK_TOOLS } from "../../../lib/lawyerQuickTools.ts";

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
  assert.match(CODE, /const (canRunAi|inputsReady) = [^;]*!!capacity[^;]*;/, "the client's capacity is required");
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

test("T2: «أعد المحاولة» after a failed run, only when a second run is right and the inputs are in the form", () => {
  assert.equal(BRIEF_REVIEW_RETRY_AR, "أعد المحاولة");
  const failed = { phase: "error", code: "timeout", reopened: false, inputsReady: true } as const;
  assert.equal(briefReviewRetryOffered(failed), true);
  // A run that failed after it started (refunded), a lost reply, a passing outage.
  for (const code of [null, "tool_failed", "bad_reply", "internal", "store_failed", "output_blocked", "no_sources", "unavailable", "not_ready"]) {
    assert.equal(briefReviewRetryOffered({ ...failed, code }), true, String(code));
  }
  for (const phase of ["idle", "starting", "running", "done", "review"]) {
    assert.equal(briefReviewRetryOffered({ ...failed, phase }), false, phase);
  }
  // A run reopened from the history may have no file in the form: the user just runs again.
  assert.equal(briefReviewRetryOffered({ ...failed, reopened: true }), false);
  assert.equal(briefReviewRetryOffered({ ...failed, inputsReady: false }), false);
  // A second run would charge twice (still running, the same key), or is refused the same way again.
  for (const code of [
    RUN_STILL_RUNNING_CODE, "duplicate", INSUFFICIENT_POINTS_CODE, UNVERIFIED_PROVIDER_CODE, "daily_limit", "tool_off", "role",
    "consultant_blocked", "price_changed", "invalid_input", "files_required", "files_not_accepted", "too_many_files",
    "too_many_pages", "paste_unavailable", RUN_REOPEN_FAILED_CODE, RUN_REOPEN_UNAVAILABLE_CODE,
    // The page lost a run it had started (a 404 while following it): whether it ran and was charged is unknown.
    "not_found",
  ]) {
    assert.equal(briefReviewRetryOffered({ ...failed, code }), false, code);
  }
});

test("T2: the tab shows the error, then «أعد المحاولة» that runs the form again; the form is never emptied", () => {
  assert.match(CODE, /const inputsReady = \(pasting \? paste\.ok : memoIsReadable\) && !!capacity && !uploading;/);
  assert.ok(CODE.includes("const canRunAi = inputsReady && !ai.busy;"));
  assert.ok(CODE.includes("const retryOffered = briefReviewRetryOffered({ phase: ai.phase, code: ai.code, reopened: ai.reopened, inputsReady });"));
  assert.match(CODE, /\{retryOffered && \(\s*<button[^>]*onClick=\{runAiReport\}[\s\S]*?\{BRIEF_REVIEW_RETRY_AR\}/);
  assert.equal(CODE.split('useAiRun("brief-check")').length - 1, 1, "one run state: the retry is the same run client");
  assert.equal(CODE.split("setMemo(null)").length - 1, 1, "only «إزالة المذكرة» drops the memo");
  assert.doesNotMatch(CODE, /setMemoPaste\(""\)|setClientRole\(""\)|setNotes\(""\)/);
  // The run stays saved and reopenable: the history list is kept.
  assert.ok(CODE.includes('<AiHistoryList isDark={isDark} tool="brief-check" recent />'));
});

test("T3: not usable → one clear line and no form, no price, no team fallback; unknown → a checking line", () => {
  assert.equal(BRIEF_REVIEW_UNAVAILABLE_AR, "مراجعة المذكرة بالذكاء الاصطناعي غير متاحة لحسابك الآن.");
  assert.ok(CODE.includes('const aiUsable = useToolUsable("brief-check");'));
  assert.match(CODE, /\{signedIn && aiUsable === null && \(\s*<p[^>]*>جارٍ التحقق من إتاحة المراجعة لحسابك…<\/p>/);
  assert.match(CODE, /\{signedIn && aiUsable === false && \(\s*<p role="status"[^>]*>\{BRIEF_REVIEW_UNAVAILABLE_AR\}<\/p>/);
  // The form — memo, capacity, price, button — only when the server said yes.
  const form = CODE.indexOf("{signedIn && aiUsable === true && (");
  assert.ok(form > 0, "the form is behind aiUsable === true");
  for (const inside of ["accept={MEMO_FILE_ACCEPT}", "{BRIEF_CLIENT_ROLES.map(r =>", "<ToolPointsAvailable", "onClick={runAiReport}"]) {
    assert.ok(CODE.indexOf(inside) > form, inside);
  }
  // A run reopened from the history and the history itself stay outside the gate.
  const history = CODE.indexOf('<AiHistoryList isDark={isDark} tool="brief-check" recent />');
  const reportView = CODE.indexOf("{report && <BriefCheckReportView");
  assert.ok(history > form && reportView > form);
  assert.equal((CODE.match(/aiUsable === (true|false|null)/g) ?? []).length, 3, "no other aiUsable branch (no team fallback)");
});

test("T5: no screen promises a team memo review any more — the hub card, the drafter's card B, the quick tile, the services wizard", () => {
  const card = LEGACY_AI_TOOLS.find((c) => c.id === "ai:brief-check");
  assert.ok(card);
  assert.equal(card.descAr, "ارفع مذكرتك ليراجعها الذكاء الاصطناعي: الثغرات مع تصحيح مقترح، والتحقق من كل مادة تستشهد بها");
  assert.equal(card.descEn, "Upload your brief for an AI review: its gaps with a suggested fix, and every cited article checked in the library");
  assert.equal(card.titleAr, "مراجعة وتدقيق مذكرة", "the owner's name for the service stays");

  const pre = codeOf(read("../../../components/draft/DraftPreStep.tsx"));
  const cardB = pre.slice(pre.indexOf("{onOpenReview && ("));
  assert.ok(cardB.includes("ارفع مذكرتك ليراجعها الذكاء الاصطناعي: الثغرات مع تصحيح مقترح، والتحقق من كل مادة تستشهد بها"));
  assert.ok(cardB.includes('{["رفع المذكرة", "تحديد صفة الموكل", "الثغرات مع تصحيح مقترح", "التحقق من المواد في المكتبة"].map('));
  assert.ok(!cardB.includes("فريق"), "card B: no team");
  assert.ok(!cardB.includes("تنقيح"), "card B: no full revision");

  const tile = LAWYER_QUICK_TOOLS.find((t) => t.id === "brief-check");
  assert.equal(tile?.desc, "يراجعها الذكاء الاصطناعي");

  const wizard = read("../../../components/services/ServiceRequestWizardData.ts");
  assert.ok(!wizard.includes('value: "brief_review"'), "the wizard no longer offers «مراجعة مذكرة» to the team queue");
  assert.ok(wizard.includes('value: "session_attendance"') && wizard.includes('value: "specialist_consult"'), "its other choices stay");

  // The tab's own header: no fix promised for every gap (a finding's fix may be empty).
  assert.ok(CODE.includes("مع تصحيح مقترح،"));
  assert.ok(!CODE.includes("لكل ثغرة"));
});
