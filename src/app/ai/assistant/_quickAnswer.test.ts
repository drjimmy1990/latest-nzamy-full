/**
 * _quickAnswer.test.ts — the quick answer's pure copy and its sidebar rows (S3-06).
 * l28 Track M item A (owner ٩): moved with the quick answer from /ai/quick-answer
 * into «المستشار القانوني الذكي» (/ai/assistant); the page strings it pins are
 * now in _QuickAnswerMode.tsx, and the two sidebar rows became one, on purpose.
 *
 * Owner P-12 (1 Dec 2026, l21): 5 points (was 10, ٤١٢); the roles stay as they are. Owner ٤١٣
 * option A: an answer with no library text is shown under a label, charged.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/assistant/_quickAnswer.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  QUICK_ANSWER_EXAMPLES,
  QUICK_ANSWER_FOLLOW_UPS,
  QUICK_ANSWER_UNGROUNDED_LABEL,
  isUngroundedAnswer,
  quickAnswerExportText,
  quickAnswerRefusalText,
} from "./_quickAnswer.ts";
import { LAWYER_SIDEBAR, FIRM_SIDEBAR } from "../../../constants/navigation.sidebars.legal.ts";
import { AI_TOOLS } from "../../../lib/ai/tools.ts";

const rows = (sidebar: typeof LAWYER_SIDEBAR) => sidebar.flatMap((g) => g.items);
const page = () => readFileSync(join(process.cwd(), "src/app/ai/assistant/_QuickAnswerMode.tsx"), "utf8");

test("four neutral examples: no invented numbers, Latin or Arabic-Indic", () => {
  assert.equal(QUICK_ANSWER_EXAMPLES.length, 4);
  assert.equal(new Set(QUICK_ANSWER_EXAMPLES).size, 4);
  for (const q of QUICK_ANSWER_EXAMPLES) {
    assert.doesNotMatch(q, /[0-9٠-٩۰-۹]/u, q);
    assert.ok(q.length >= 8, `the page refuses a question under 8 characters: ${q}`);
  }
});

test("the refusals say the points came back; anything else keeps the server's own message", () => {
  assert.ok(quickAnswerRefusalText("no_sources")?.includes("أُعيدت نقاطك"));
  assert.ok(quickAnswerRefusalText("ungrounded")?.includes("أُعيدت نقاطك"));
  assert.equal(quickAnswerRefusalText("x"), null);
  assert.equal(quickAnswerRefusalText(null), null);
  // A refusal before any charge has its own server message and no refund claim.
  for (const code of ["tool_off", "role", "insufficient_points", "still_running"]) assert.equal(quickAnswerRefusalText(code), null, code);
});

test("the follow-ups are the three real next tools", () => {
  assert.deepEqual(QUICK_ANSWER_FOLLOW_UPS.map((f) => f.href), ["/ai/legal-opinion", "/ai/analyze", "/ai/wargaming"]);
  // Changed on purpose in l28 item E (owner ٩): /ai/analyze's new name.
  assert.deepEqual(QUICK_ANSWER_FOLLOW_UPS.map((f) => f.labelAr), ["الرأي الفصل", "إحاطة القضية وطلبات الموكل", "المحاكي الشامل"]);
});

test("l28: each legal sidebar has one «المستشار القانوني الذكي» row, and none to the old quick-answer address", () => {
  for (const [name, sidebar] of [["lawyer", LAWYER_SIDEBAR], ["firm", FIRM_SIDEBAR]] as const) {
    const advisor = rows(sidebar).filter((r) => r.href === "/ai/assistant");
    assert.equal(advisor.length, 1, name);
    assert.deepEqual(
      { label: advisor[0].label, labelEn: advisor[0].labelEn, icon: advisor[0].icon, badge: advisor[0].badge, liveToolId: advisor[0].liveToolId },
      // l28 fix round 1 (M1): either tool live shows the merged row.
      { label: "المستشار القانوني الذكي", labelEn: "Smart Legal Advisor", icon: "ChatCircle", badge: "قريباً", liveToolId: ["quick-answer", "assistant"] },
      name,
    );
    assert.equal(rows(sidebar).filter((r) => r.href.split("?")[0] === "/ai/quick-answer").length, 0, name);
  }
});

test("P-12: 5 points, every registered role (٤١٧); an individual's free questions are here (register 4 / 36, l9), shown only from the server's count", () => {
  const tool = AI_TOOLS["quick-answer"];
  assert.equal(tool.price({}, {} as never), 5);
  assert.deepEqual([...tool.roles], ["individual", "lawyer", "firm", "corporate", "micro", "provider", "government", "ngo"]);
  assert.ok(tool.retrieval, "the ungrounded rule stands on retrieval");
  assert.equal(tool.freeQuestions, true, "the individual's free questions (register 4 / 36)");
  const shown = page().replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
  // no hard-coded promise: the only free wording is the server-counted line
  assert.doesNotMatch(shown, /مجاني|سؤال يومي|free daily/i);
  assert.match(shown, /fetch\(`\/api\/v1\/ai\/free-question\?tool=\$\{GENERAL_FREE_QUESTION_TOOL\}`/);
  // Q181 (l13): asked for every individual; the route answers NONE unless the setting names quick-answer.
  assert.match(shown, /const freeHere = user\.userType === "individual";/);
  // Q181 (l13): his free questions in «مساعد نظامي» are named here before he pays, server-counted.
  assert.match(shown, /fetch\(`\/api\/v1\/ai\/free-question\?tool=\$\{FLOATING_FREE_QUESTION_TOOL\}`/);
  assert.match(shown, /\{floatingFree && \(/);
  assert.match(shown, /FREE_QUESTION_COPY\.floatingElsewhere\(floatingFree\.left, floatingFree\.total\)/);
  assert.match(shown, /\{free && <> · <span[^>]*>\{FREE_QUESTION_COPY\.left\(free\.left, free\.total\)\}<\/span><\/>\}/);
});

test("the page: examples, collapsible sources, the shared actions, a reset, and the stage kept (R4)", () => {
  const src = page();
  assert.ok(src.includes("QUICK_ANSWER_EXAMPLES.map"));
  assert.ok(src.includes("<details"), "the sources collapse");
  assert.ok(src.includes("open={i === 0}"), "the first source starts open");
  assert.ok(src.includes("<SourceList"));
  assert.match(src, /<AiResultActions[\s\S]{0,200}text=\{quickAnswerExportText\(stripCitationMarkers\(answer\), ungrounded\)\}[\s\S]{0,200}collectorSource="other"/);
  assert.ok(src.includes("اسأل سؤالاً آخر"));
  assert.ok(src.includes("QUICK_ANSWER_FOLLOW_UPS"));
  assert.ok(src.includes("quickAnswerRefusalText(run.code)"));
  assert.ok(src.includes("<AiThinkingStage"));
  assert.ok(src.includes('aiToolPriceText("quick-answer", "ar")'));
  assert.ok(src.includes("isConsultantBlockedPath"), "a consultant is not sent to /ai/wargaming, which refuses him");
});

test("٤١٣: an ungrounded answer is labelled on the page and in the exported text; a cited one is not", () => {
  assert.equal(QUICK_ANSWER_UNGROUNDED_LABEL, "إجابة عامة بلا سند مرجعي — تحقق منها");
  assert.equal(isUngroundedAnswer({ answer: "x", ungrounded: true }), true);
  for (const o of [{ answer: "x" }, { answer: "x", ungrounded: "true" }, null, undefined]) assert.equal(isUngroundedAnswer(o), false);
  assert.equal(quickAnswerExportText("جواب", true), `${QUICK_ANSWER_UNGROUNDED_LABEL}\n\nجواب`);
  assert.equal(quickAnswerExportText("جواب", false), "جواب");
  const src = page();
  assert.ok(src.includes("{ungrounded && ("), "the label shows only on an ungrounded answer");
  assert.ok(src.includes("{QUICK_ANSWER_UNGROUNDED_LABEL}"));
  assert.ok(src.indexOf("{QUICK_ANSWER_UNGROUNDED_LABEL}") < src.indexOf("<CitedText"), "the label sits above the answer");
  assert.ok(src.includes("{cites.length > 0 && ("), "no empty «المصادر» heading");
});
