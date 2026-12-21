/**
 * toolGuideMounts.test.ts — «كيف أستخدمها؟» is on every chat screen the owner
 * listed (owner v10, 19 Dec 2026: OWN18-08, CHAT-01, CHAT-02), each with its own
 * text and its own box, and what it does to that box is never a send.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/toolGuideMounts.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUIDE_IDS } from "./toolGuide.ts";

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** Screen → the guide it opens and the expression its box is filled with. */
const MOUNTS: [string, string[], RegExp][] = [
  ["app/laws/components/AiTabContent.tsx", ["library-research"], /onFill=\{access === "open" \? fillExample : undefined\}/],
  ["app/laws/research/_components/ResearchStudio.tsx", ["library-research"], /onFill=\{access === "open" \? prefill : undefined\}/],
  ["app/ai/assistant/_QuickAnswerMode.tsx", ["quick-answer"], /onFill=\{fillQuestion\}/],
  ["app/ai/assistant/page.tsx", ["advisor-chat"], /onFill=\{fillMessage\}/],
  ["app/ai/draft/page.tsx", ["drafter"], /onFill=\{fillFacts\}/],
  ["app/ai/draft/_BriefReviewTab.tsx", ["memo-review"], /onFill=\{access\?\.usable === true \? setNotes : undefined\}/],
  ["app/ai/contracts/page.tsx", ["contract-review", "contract-draft"], /onFill=\{reviewGuide \? fillFears : fillIdea\}/],
  ["app/ai/legal-opinion/page.tsx", ["legal-opinion"], /onFill=\{fillOpinion\}/],
  ["app/ai/legal-opinion/_components/LetterWorkflow.tsx", ["legal-letter"], /onFill=\{fillSubject\}/],
  ["app/ai/wargaming/page.tsx", ["case-simulation"], /onFill=\{fillSummary\}/],
  ["app/ai/wargaming/_StrengthPath.tsx", ["position-strength"], /onFill=\{fillSummary\}/],
];

test("each listed screen opens its own guide and hands it its box", () => {
  for (const [file, guides, fill] of MOUNTS) {
    const src = read(file);
    assert.match(src, /import HowToUseGuide from "@\/components\/ai\/HowToUseGuide";/, file);
    const at = src.indexOf("<HowToUseGuide");
    assert.ok(at > 0, file);
    const tag = src.slice(at, src.indexOf("/>", at));
    for (const g of guides) assert.ok(tag.includes(`"${g}"`), `${file}: ${g}`);
    assert.match(tag, fill, file);
    assert.match(tag, /value=\{/, `${file}: the guide sees what is typed, so it asks before replacing it`);
  }
  assert.deepEqual([...new Set(MOUNTS.flatMap(([, g]) => g))].sort(), [...GUIDE_IDS].sort(), "no guide without a screen");
});

test("filling the box never sends: no fill handler starts a run or submits", () => {
  const bodyOf = (file: string, name: string) => {
    const src = read(file);
    const at = src.indexOf(`function ${name}(`);
    assert.ok(at > 0, `${file}: ${name}`);
    return src.slice(at, src.indexOf("\n  }\n", at));
  };
  for (const [file, name] of [
    ["app/laws/components/AiTabContent.tsx", "fillExample"],
    ["app/ai/assistant/_QuickAnswerMode.tsx", "fillQuestion"],
    ["app/ai/assistant/page.tsx", "fillMessage"],
    ["app/ai/draft/page.tsx", "fillFacts"],
    ["app/ai/contracts/page.tsx", "fillIdea"],
    ["app/ai/contracts/page.tsx", "fillFears"],
    ["app/ai/legal-opinion/page.tsx", "fillOpinion"],
    ["app/ai/legal-opinion/_components/LetterWorkflow.tsx", "fillSubject"],
    ["app/ai/wargaming/page.tsx", "fillSummary"],
    ["app/ai/wargaming/_StrengthPath.tsx", "fillSummary"],
  ]) {
    assert.doesNotMatch(bodyOf(file, name), /send|\.start\(|submit\(|submitOrder|ask\(\)|fetch\(/i, `${file}: ${name}`);
  }
});

test("the chat's own opening suggestions fill the box too: a click there no longer pays for a conversation", () => {
  const chat = read("app/ai/assistant/page.tsx");
  assert.match(chat, /<WelcomeScreen onPrompt=\{fillMessage\}/);
  assert.doesNotMatch(chat, /onPrompt=\{[^}]*sendMessage/);
});

test("the contract review names its price only once it is open to the account (q296)", () => {
  assert.match(read("app/ai/contracts/page.tsx"), /priced=\{!reviewGuide \|\| reviewUsable === true\}/);
});

test("the researcher keeps its interface tour beside the guide", () => {
  for (const file of ["app/laws/components/AiTabContent.tsx", "app/laws/research/_components/ResearchStudio.tsx"]) {
    assert.match(read(file), /<ResearchTour open=\{tourOpen\}/, file);
  }
});
