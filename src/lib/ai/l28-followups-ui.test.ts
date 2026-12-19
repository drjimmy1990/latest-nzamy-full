/**
 * l28-followups-ui.test.ts — batch l28 Track F, the screens: «أسئلة مقترحة»
 * as chips (FollowupChips) under each answer of the research studio
 * (/laws/research). A click FILLS the question box and sends nothing; the
 * question the reader then sends goes on in the same conversation. The advisor's
 * quick and chat modes are Track M's files: their wiring is in the l28-hf report.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l28-followups-ui.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askLibrary } from "../../app/laws/[slug]/_library-assistant.ts";

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const RUN = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const CID = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const now = { sleep: async () => {}, now: () => 0 };

test("askLibrary: the answer's suggestions come back cleaned (in the request and after a poll); none → no key", async () => {
  const direct = (async () => json(200, { output: { reply: "ج [S1]", followups: ["ما المدة؟", "https://x.sa؟", "ما الأثر؟"] }, citations: [] })) as unknown as typeof fetch;
  const a = await askLibrary({ message: "س" }, "/laws/research", direct);
  assert.deepEqual(a.followups, ["ما المدة؟", "ما الأثر؟"]);

  const bare = (async () => json(200, { output: { reply: "ج" }, citations: [] })) as unknown as typeof fetch;
  assert.deepEqual(await askLibrary({ message: "س" }, "/laws/labor-law", bare), { text: "ج", citations: [] });

  let reads = 0;
  const polled = (async (url: string) => {
    if (url === "/api/v1/ai/runs") return json(202, { runId: RUN, conversationId: CID });
    reads += 1;
    return json(200, { run: { status: "succeeded", output: { reply: "ج", followups: ["هل يسري؟", 5] }, citations: [] } });
  }) as unknown as typeof fetch;
  const p = await askLibrary({ message: "س" }, "/laws/research", polled, undefined, now);
  assert.equal(reads, 1);
  assert.deepEqual(p, { text: "ج", citations: [], followups: ["هل يسري؟"], conversationId: CID });

  // A refusal never carries suggestions.
  const refused = (async () => json(402, { error: "رصيدك لا يكفي", code: "insufficient_points" })) as unknown as typeof fetch;
  assert.ok(!("followups" in (await askLibrary({ message: "س" }, "/laws/research", refused))));
});

test("FollowupChips: cleaned items under «أسئلة مقترحة»; a click hands the question to onPick and sends nothing", () => {
  const c = read("components/ai/FollowupChips.tsx");
  assert.ok(c.includes("const list = cleanFollowups(items);"));
  assert.ok(c.includes("if (list.length === 0) return null;"));
  assert.ok(c.includes("{FOLLOWUPS_LABEL_AR}"));
  assert.ok(c.includes('type="button"'));
  assert.ok(c.includes("onClick={() => onPick(q)}"));
  assert.doesNotMatch(c, /fetch\(|askLibrary|\bsend\(|\/api\//, "no request from a chip");
  assert.doesNotMatch(c, /text-(?:gray|slate|zinc)-(?:100|200)\b/, "no surface gray as text (dark-mode trap)");
});

test("the studio: chips under each answer fill the question box (prefill); the conversation is not reset", () => {
  const turn = read("app/laws/research/_components/ResearchTurn.tsx");
  assert.ok(turn.includes("onFollowup?: (question: string) => void;"));
  assert.ok(turn.includes("{onFollowup && a.followups && a.followups.length > 0 && ("));
  assert.ok(turn.includes("<FollowupChips items={a.followups} onPick={onFollowup} isDark={isDark} />"));
  const studio = read("app/laws/research/_components/ResearchStudio.tsx");
  assert.ok(studio.includes("onFollowup={prefill}"));
  // prefill only writes the box and focuses it: no send, no reset (same conversationId).
  const prefill = studio.slice(studio.indexOf("function prefill("), studio.indexOf("const shown = useMemo"));
  assert.ok(prefill.includes("setInput(text.slice(0, QUESTION_MAX));"));
  assert.doesNotMatch(prefill, /send\(|reset\(|submit\(/);
  const hook = read("app/laws/research/_components/useLibraryResearch.ts");
  assert.ok(hook.includes("followups: res.followups"));
  assert.ok(hook.includes("followups?: string[];"));
});

test("the /laws tab (19 Dec 2026, changed on purpose): the studio's chips under each answer, filling the box only", () => {
  const tab = read("app/laws/components/AiTabContent.tsx");
  assert.ok(tab.includes("onFollowup={fillExample}"));
  // fillExample only writes the box and focuses it: nothing is sent or charged until the reader presses send.
  const fill = tab.slice(tab.indexOf("function fillExample("), tab.indexOf("const headerBtn"));
  assert.ok(fill.includes("setInput(prompt.slice(0, QUESTION_MAX));"));
  assert.doesNotMatch(fill, /send\(|reset\(|submit\(/);
});
