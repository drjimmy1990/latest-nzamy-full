/**
 * aiThinkingStage.mounts.test.ts — the ten places that show a run's live progress
 * (S2 E9, E10), and what each of them says about a legacy held run (R30).
 *
 * A file that moves keeps its mount: update the path here, never drop it (R4).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/ai/aiThinkingStage.mounts.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = (rel: string) => readFileSync(join(process.cwd(), "src", rel), "utf8").replace(/\r\n/g, "\n");

/** A page and the tool it runs. */
const MOUNTS: Record<string, string> = {
  "components/draft/steps/StepAiDraft.tsx": "legal-drafter",
  "components/contracts/steps/draft/StepGenerate.tsx": "contracts-pro",
  "app/ai/contract-drafter/page.tsx": "contract-drafter",
  // l28 item F (owner ٩): the review tab of «الصائغ القانوني» (the old /ai/brief-check page, moved whole).
  "app/ai/draft/_BriefReviewTab.tsx": "brief-check",
  "app/ai/wargaming/page.tsx": "wargaming",
  // l28 item C (owner ٩): a path of the simulator now.
  "app/ai/wargaming/_StrengthPath.tsx": "analyze-strength",
  "components/ai/caseBrief/CaseBriefStudio.tsx": "case-brief",
  "app/ai/assistant/_QuickAnswerMode.tsx": "quick-answer",
  "components/contracts/steps/review/StepRAiReview.tsx": "contract-review",
  // l28 item D (owner ٩): «مفاوض العقود» is deleted (308 to /ai/contracts?mode=review);
  // its stances are in the review above.
};

for (const [file, tool] of Object.entries(MOUNTS)) {
  test(`${file} mounts the stage for ${tool}`, () => {
    const page = src(file);
    assert.ok(page.includes("<AiThinkingStage"), "no stage");
    assert.ok(page.includes(`toolLabel={aiToolLabelAr("${tool}")}`), "the header names the tool");
  });
}

test("the consultation and the letter share one stage, in the panel both render (points 8 and 9)", () => {
  const panel = src("app/ai/legal-opinion/_components/AiOpinionPanel.tsx");
  assert.ok(panel.includes("<AiThinkingStage"));
  assert.ok(panel.includes("toolLabel={aiToolLabelAr(AI_OPINION_TOOL[kind])}"));
  assert.match(src("app/ai/legal-opinion/_components/LetterWorkflow.tsx"), /<AiOpinionPanel[\s\S]{0,80}run=\{letterRun\}/);
  assert.match(src("app/ai/legal-opinion/page.tsx"), /<AiOpinionPanel[\s\S]{0,200}run=\{/);
  assert.doesNotMatch(src("app/ai/legal-opinion/_components/LetterWorkflow.tsx"), /<AiThinkingStage/, "a second stage would show twice");
});

test("contracts pro: the page hands its run to the step that shows the stage", () => {
  assert.match(src("app/ai/contracts/page.tsx"), /<StepGenerate[\s\S]{0,200}run=\{run\}/);
  assert.match(src("app/ai/contracts/page.tsx"), /<StepRAiReview[\s\S]{0,300}run=\{reviewRun\}/);
});

test("the stage replaced the fixed waiting lines and fake motion it stands for", () => {
  const gone: [string, RegExp][] = [
    ["components/draft/steps/StepAiDraft.tsx", /busyText/],
    ["components/contracts/steps/draft/StepGenerate.tsx", /\{phase === "running" &&/],
    ["app/ai/contract-drafter/page.tsx", /\{run\.phase === "running" &&/],
    ["components/ai/caseBrief/CaseBriefStudio.tsx", /repeat: Infinity/],
    ["app/ai/assistant/_QuickAnswerMode.tsx", /repeat: Infinity/],
    ["app/ai/assistant/_QuickAnswerMode.tsx", /يبحث في مكتبة الأنظمة ثم يكتب الإجابة/],
    ["app/ai/legal-opinion/_components/AiOpinionPanel.tsx", /c\.running/],
  ];
  for (const [file, pattern] of gone) assert.doesNotMatch(src(file), pattern, file);
});

test("R30: a legacy held run reads the one sentence, with no promise of a team review", () => {
  const held = [
    "components/draft/steps/StepAiDraft.tsx",
    "components/contracts/steps/draft/StepGenerate.tsx",
    "app/ai/contract-drafter/page.tsx",
    "app/ai/draft/_BriefReviewTab.tsx",
    "app/ai/wargaming/page.tsx",
    "app/ai/wargaming/_StrengthPath.tsx",
    "components/ai/caseBrief/CaseBriefStudio.tsx",
    "app/ai/assistant/_QuickAnswerMode.tsx",
    "app/ai/legal-opinion/_components/AiOpinionPanel.tsx",
    "components/contracts/steps/review/StepRAiReview.tsx",
  ];
  for (const file of held) {
    const page = src(file);
    assert.ok(page.includes("RUN_HELD_MESSAGE_AR"), file);
    assert.doesNotMatch(page, /تنتظر مراجعة الفريق|ينتظر مراجعة الفريق|awaits the team/, file);
  }
});

// P1-27 (owner package 17 Nov): communicate and najiz-optimizer now mount the
// stage (real elapsed time, «no details yet»); see src/lib/ai/assistantModes.test.ts.
test("the admin usage page keeps its own waiting UI: a stage there would show nothing real", () => {
  for (const file of ["app/dashboard/admin/ai-usage/page.tsx"]) {
    assert.doesNotMatch(src(file), /<AiThinkingStage/, file);
  }
});

test("while a run is still going, the named screens offer no charged button: a retry would be a second charge", () => {
  const review = src("components/contracts/steps/review/StepRAiReview.tsx");
  assert.match(review, /const stillRunning = phase === "error" && run\.code === RUN_STILL_RUNNING_CODE;/);
  assert.match(review, /const settled = phase === "review" \|\| phase === "done" \|\| stillRunning;/);
  assert.match(review, /\{stillRunning && error && \(/, "StepSubmit carried the sentence, and it is gone in this state");

  // l28 item D (owner ٩): «مفاوض العقود» is deleted (308 to /ai/contracts?mode=review).

  const brief = src("components/ai/caseBrief/CaseBriefStudio.tsx");
  assert.match(brief, /\{run\.code !== RUN_STILL_RUNNING_CODE && \(<>\n\s*<motion\.button[\s\S]{0,200}onClick=\{runBrief\}[\s\S]*?CASE_BRIEF_PRICES\.large[\s\S]*?<\/>\)\}/);

  const wargaming = src("app/ai/wargaming/page.tsx");
  assert.match(wargaming, /\{ai\.code !== RUN_STILL_RUNNING_CODE && \(<>\n\s*<FounderCreditChoice[\s\S]{0,400}onClick=\{runAi\}[\s\S]*?<\/button>\n\s*<\/>\)\}/);

  // A retry here answers 409 conversation_full and wipes the link: only the run link stays.
  const draft = src("components/draft/steps/StepAiDraft.tsx");
  assert.match(draft, /\{writing\.code !== RUN_STILL_RUNNING_CODE && \(<>\n\s*<button[\s\S]{0,120}onClick=\{startDraft\}[\s\S]*?الصياغة مشمولة بنقاط التحليل\.<\/p>\n\s*<\/>\)\}/);
  assert.match(draft, /<RunStatus isDark=\{isDark\} run=\{writing\} free \/>/, "the link itself stays");
});

test("the drafter's analysis offers no charged button while its run may still be going", () => {
  const draft = src("components/draft/steps/StepAiDraft.tsx");
  const gate = draft.indexOf("analysis.code !== RUN_STILL_RUNNING_CODE");
  assert.ok(gate > 0);
  assert.ok(gate < draft.indexOf("onClick={startAnalysis}"));
});
