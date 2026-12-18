/**
 * l28-history-wiring.test.ts — after Tracks M and H merge: every tool on
 * AI_REOPEN_IN_TOOL has a page whose component passes the tool to useAiRun, so
 * «افتح النتيجة» draws the stored run there; every other tool opens
 * /ai/runs/<id>. And the advisor's two modes draw the suggestion chips.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l28-history-wiring.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_TOOL_PAGES } from "./toolLabels.ts";
import { AI_REOPEN_IN_TOOL, reopenHref } from "./aiToolHistory.ts";

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const IN_TOOL: Record<string, string> = {
  "quick-answer": "app/ai/assistant/_QuickAnswerMode.tsx",
  communicate: "app/ai/legal-opinion/_components/ShortMessagePanel.tsx",
  "business-letter": "app/ai/business-letter/_components/BusinessLetterTool.tsx",
  "analyze-strength": "app/ai/wargaming/_StrengthPath.tsx",
  "brief-check": "app/ai/draft/_BriefReviewTab.tsx",
  "case-brief": "components/ai/caseBrief/CaseBriefStudio.tsx",
  "simple-contract": "app/ai/simple-contract/_components/SimpleContractTool.tsx",
};
const ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

test("l28-H: each tool reopened on its own page passes its id to useAiRun there; every other tool opens /ai/runs/<id>", () => {
  assert.deepEqual([...AI_REOPEN_IN_TOOL].sort(), Object.keys(IN_TOOL).sort());
  for (const [tool, file] of Object.entries(IN_TOOL)) {
    assert.equal(typeof AI_TOOL_PAGES[tool], "string", `${tool} has a page`);
    assert.equal(read(file).split(`useAiRun("${tool}")`).length - 1, 1, file);
    assert.ok(reopenHref(tool, ID)!.includes(`run=${ID}`), tool);
  }
  for (const tool of Object.keys(AI_TOOL_PAGES)) {
    if (!AI_REOPEN_IN_TOOL.has(tool)) assert.equal(reopenHref(tool, ID), `/ai/runs/${ID}`, tool);
  }
});

test("l28-F: the advisor's quick and chat modes draw the chips; the chat client keeps the cleaned followups", () => {
  assert.ok(read("app/ai/assistant/_QuickAnswerMode.tsx").includes("<FollowupChips"));
  assert.ok(read("app/ai/assistant/page.tsx").includes("<FollowupChips"));
  assert.ok(read("app/ai/assistant/_assistant-client.ts").includes("cleanFollowups(output.followups)"));
});
