/**
 * _mode.test.ts — l28 Track M item A (owner ٩): «المستشار القانوني الذكي» at
 * /ai/assistant runs two tools under two modes. «سؤال سريع» runs quick-answer
 * (every registered account); «محادثة وتحليل استجوابي» runs assistant (lawyer,
 * firm and admin — the run route's own roles, unchanged in tools.ts).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/assistant/_mode.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ADVISOR_MODES, ADVISOR_TITLE_AR, advisorModeFor, advisorModeHref, canRunAdvisorChat } from "./_mode.ts";
import { AI_TOOLS } from "../../../lib/ai/tools.ts";
import { LAWYER_ONLY_AI_PAGES, lawyerOnlyAiTool } from "../../../lib/ai/lawyerOnlyTools.ts";

const DIR = join(process.cwd(), "src", "app", "ai", "assistant");
const read = (name: string) => readFileSync(join(DIR, name), "utf8").replace(/\r\n/g, "\n");

// Changed on purpose in l28 fix round 1 (M7): the admin opens in chat too (_modeAdmin.test.ts).
test("the default mode: chat for the lawyer and the firm, the quick question for everyone else", () => {
  assert.equal(advisorModeFor(null, "lawyer"), "chat");
  assert.equal(advisorModeFor(undefined, "firm"), "chat");
  for (const t of ["individual", "corporate", "micro", "government", "ngo", "provider", null, undefined, ""]) {
    assert.equal(advisorModeFor(null, t), "quick", String(t));
  }
});

test("?mode=quick|chat decides when it is one of the two; anything else falls back to the default", () => {
  assert.equal(advisorModeFor("quick", "lawyer"), "quick");
  assert.equal(advisorModeFor("chat", "individual"), "chat", "the chat tab then shows the lawyer-only notice");
  for (const junk of ["", "QUICK", "grill", "chat ", "../x"]) {
    assert.equal(advisorModeFor(junk, "firm"), "chat", junk);
    assert.equal(advisorModeFor(junk, "individual"), "quick", junk);
  }
  assert.deepEqual([...ADVISOR_MODES], ["quick", "chat"]);
  assert.equal(advisorModeHref("quick"), "/ai/assistant?mode=quick");
  assert.equal(advisorModeHref("chat"), "/ai/assistant?mode=chat");
});

test("who may run the chat follows the assistant tool's own roles (server untouched)", () => {
  for (const t of ["lawyer", "firm", "admin"]) assert.equal(canRunAdvisorChat(t), true, t);
  for (const t of ["individual", "corporate", "micro", "government", "ngo", "provider", null]) assert.equal(canRunAdvisorChat(t), false, String(t));
  assert.deepEqual([...AI_TOOLS.assistant.roles].sort(), ["firm", "lawyer"], "tools.ts keeps the assistant lawyer and firm only");
  assert.ok(AI_TOOLS["quick-answer"].roles.includes("individual"), "tools.ts keeps the quick question open");
});

test("/ai/assistant admits every registered account at the edge: it left LAWYER_ONLY_AI_PAGES", () => {
  assert.equal(Object.prototype.hasOwnProperty.call(LAWYER_ONLY_AI_PAGES, "/ai/assistant"), false);
  assert.equal(lawyerOnlyAiTool("/ai/assistant"), null);
  assert.equal(lawyerOnlyAiTool("/ai/assistant?mode=chat"), null);
});

test("the page: one title, both modes, ?mode read from the URL, each mode gated on its own tool", () => {
  assert.equal(ADVISOR_TITLE_AR, "المستشار القانوني الذكي");
  assert.match(read("layout.tsx"), /title: "المستشار القانوني الذكي — نظامي"/);
  const page = read("page.tsx");
  assert.ok(page.includes("useSearchParams()"), "the page reads ?mode=");
  assert.ok(page.includes("<Suspense"), "useSearchParams sits under Suspense");
  assert.ok(page.includes("advisorModeFor("), "one rule decides the mode");
  assert.ok(page.includes("{ADVISOR_TITLE_AR}"), "the h1 is the merged title");
  assert.ok(page.includes("<QuickAnswerMode"), "the quick mode is mounted");
  assert.ok(page.includes("<LawyerOnlyToolNotice"), "a non-lawyer's chat tab shows the lawyer-only notice");
  assert.ok(page.includes("canRunAdvisorChat("), "the chat is gated by the assistant's roles");
  assert.ok(page.includes('tool="assistant"'), "the chat keeps its own tool-status gate");
  // The whole page is not under the assistant's gate any more: the quick mode has its own.
  assert.doesNotMatch(page, /export default function \w+\(\) \{\s*return \(\s*<ToolUsableGate/);
  assert.ok(read("_QuickAnswerMode.tsx").includes('useToolUsable("quick-answer")'));
  // Both tools put a refused input back after a top-up.
  assert.ok(read("_QuickAnswerMode.tsx").includes('useToolDraft("quick-answer"'));
  assert.ok(page.includes('useToolDraft("assistant"'));
  assert.ok(page.includes('saveToolDraft(sessionStorageOrNull(), "assistant"'));
  // The quick-answer page is gone (next.config sends its address here).
  assert.equal(existsSync(join(process.cwd(), "src", "app", "ai", "quick-answer")), false);
});
