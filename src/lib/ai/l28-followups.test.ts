/**
 * l28-followups.test.ts — batch l28 Track F: two or three model-written
 * follow-up questions under an answer of «سؤال قانوني سريع» (quick-answer),
 * «المستشار الذكي» (assistant) and the library assistant. The model writes them
 * as a trailer after «أسئلة مقترحة:»; each workflow's parser cuts the trailer
 * off the answer BEFORE the [S…] markers are collected, and the app keeps them
 * as `followups` (at most three, each a short question, no link, no marker).
 * The floating window shares quick-answer's workflow and never keeps them.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l28-followups.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_WORKFLOWS, FOLLOWUPS_RULE, toWorkflow } from "../../../n8n/ai/workflows.mjs";
import { AI_TOOLS } from "./tools.ts";
import { cleanFollowups, FOLLOWUP_MAX_CHARS, FOLLOWUPS_MAX } from "./followups.ts";
import { settleRunWith } from "./runCore.ts";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { FOLLOWUPS_LABEL_AR, runOutputBlocks } from "./runOutputBlocks.ts";

type Item = { json: Record<string, any> };
type Def = { tool: string; build: string; parse: string; maxOutputTokens: number };
const def = (tool: string) => AI_WORKFLOWS.find((d: { tool: string }) => d.tool === tool)! as unknown as Def;

function runCode(code: string, webhookBody: Record<string, unknown>, json: Record<string, unknown> = {}): Item[] {
  const $ = (name: string) => {
    assert.equal(name, "Webhook");
    return { first: () => ({ json: { body: webhookBody } }) };
  };
  return new Function("$", "$json", code)($, json) as Item[];
}

const pkg = (tool: string, input: Record<string, unknown>, role = "lawyer") => ({
  v: 1,
  run_id: "11111111-2222-4333-8444-555555555555",
  tool,
  class: "fast",
  model_tier: "fast",
  actor: { role, practice_kind: "advocate", display_name: null },
  input,
  sources: [],
  history: [],
  files: [],
  respond: { mode: "sync" },
});

/** The three tools, their reply field and a package. */
const TOOLS = [
  { tool: "quick-answer", field: "answer", body: pkg("quick-answer", { question: "ما مكافأة المستقيل؟" }) },
  { tool: "library-assistant", field: "reply", body: pkg("library-assistant", { message: "اشرح المادة" }) },
  { tool: "assistant", field: "reply", body: pkg("assistant", { context: "general", message: "سؤال" }) },
] as const;

const ANSWER = "يستحق العامل ثلث المكافأة [S2]. وتُحسب على الأجر الأخير [S1].";
const parseWith = (tool: string, body: Record<string, unknown>, text: string) => runCode(def(tool).parse, body, { output: text })[0].json;

// ── the prompt ───────────────────────────────────────────────────────────────

test("the rule: plain text for a '…' string (no braces, quote, backslash or newline), asks for 2–3 questions after «أسئلة مقترحة:»", () => {
  assert.doesNotMatch(FOLLOWUPS_RULE, /['{}\\\n]/);
  assert.ok(FOLLOWUPS_RULE.includes("أسئلة مقترحة:"));
  assert.match(FOLLOWUPS_RULE, /سؤالين أو ثلاثة/);
  assert.match(FOLLOWUPS_RULE, /بلا معرّفات مصادر ولا روابط/);
});

test("the three tools ask for the trailer; no other workflow does, contract-review included", () => {
  const systems: Array<[string, string]> = [
    ["quick-answer", runCode(def("quick-answer").build, TOOLS[0].body)[0].json.system],
    ["library-assistant (lawyer)", runCode(def("library-assistant").build, TOOLS[1].body)[0].json.system],
    ["library-assistant (individual)", runCode(def("library-assistant").build, pkg("library-assistant", { message: "س" }, "individual"))[0].json.system],
    ["assistant (direct)", runCode(def("assistant").build, TOOLS[2].body)[0].json.system],
    ["assistant (grill)", runCode(def("assistant").build, pkg("assistant", { context: "general", message: "س", mode: "grill" }))[0].json.system],
  ];
  for (const [name, system] of systems) {
    assert.ok(system.includes(FOLLOWUPS_RULE), name);
    assert.ok(!/[{}]/.test(system), `${name}: no braces in the agent's system message`);
  }
  const followupsTools = new Set(["quick-answer", "library-assistant", "assistant"]);
  for (const d of AI_WORKFLOWS as unknown as Def[]) {
    if (followupsTools.has(d.tool)) continue;
    assert.ok(!(d.build ?? "").includes(FOLLOWUPS_RULE) && !(d.build ?? "").includes("أسئلة مقترحة"), `${d.tool}: build`);
    assert.ok(!(d.parse ?? "").includes("followups"), `${d.tool}: parse`);
  }
  // «استجوبني»: no suggestions while the clarifying questions are asked; «مباشر» stays its prefix.
  const grill = systems[4][1];
  const direct = systems[3][1];
  assert.ok(grill.startsWith(direct));
  assert.match(grill.slice(direct.length), /لا تكتب «أسئلة مقترحة:»/);
});

test("room for the trailer: each of the three may write 200 tokens more than before", () => {
  assert.equal(def("quick-answer").maxOutputTokens, 1700);
  assert.equal(def("library-assistant").maxOutputTokens, 2000);
  assert.equal(def("assistant").maxOutputTokens, 2700);
});

// ── the parser ───────────────────────────────────────────────────────────────

test("a good trailer: the answer alone in its field, the questions in `followups`, and the trailer's markers never cited", () => {
  for (const { tool, field, body } of TOOLS) {
    const r = parseWith(tool, body, `${ANSWER}\n\nأسئلة مقترحة:\n- ما مدة الإنذار؟\n- هل تُحسب الإجازات [S3]؟\n- كيف تُحسب المكافأة عند الفصل؟`);
    assert.equal(r.status, "succeeded", tool);
    assert.deepEqual(r.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "كيف تُحسب المكافأة عند الفصل؟"] }, tool);
    assert.deepEqual(r.citations, ["S2", "S1"], `${tool}: [S3] in a suggestion is not a citation`);
    // The app's checker keeps the field as the parser wrote it.
    assert.deepEqual(AI_TOOLS[tool].validateOutput(r.output, {}), r.output, tool);
  }
});

test("the marker's other forms (bold, heading, no colon, a separator line) and numbered items are read; at most three", () => {
  const { tool, field, body } = TOOLS[1];
  for (const head of ["**أسئلة مقترحة:**", "### أسئلة مقترحة", "أسئلة مقترحة", "- أسئلة مقترحة :"]) {
    const r = parseWith(tool, body, `${ANSWER}\n---\n${head}\n1. ما مدة الإنذار؟\n٢) هل يجوز الفسخ؟\n3- ما الأثر؟\n4. ما المهلة؟`);
    assert.deepEqual(r.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "هل يجوز الفسخ؟", "ما الأثر؟"] }, head);
  }
});

test("the marker sharing a line: with the first question, or at the end of the answer's last line", () => {
  for (const { tool, field, body } of TOOLS) {
    const same = parseWith(tool, body, `${ANSWER}\nأسئلة مقترحة: - ما مدة الإنذار في نظام العمل السعودي؟\n- هل يجوز الفسخ [S3]؟\n- ما الأثر؟`);
    assert.deepEqual(same.output, { [field]: ANSWER, followups: ["ما مدة الإنذار في نظام العمل السعودي؟", "ما الأثر؟"] }, tool);
    assert.deepEqual(same.citations, ["S2", "S1"], `${tool}: [S3] in a suggestion is not a citation`);
    const bold = parseWith(tool, body, `${ANSWER}\n**أسئلة مقترحة:** **ما الأثر؟**`);
    assert.deepEqual(bold.output, { [field]: ANSWER, followups: ["ما الأثر؟"] }, tool);
    const inline = parseWith(tool, body, `${ANSWER} أسئلة مقترحة:\n- ما مدة الإنذار؟\n- هل يجوز الفسخ؟`);
    assert.deepEqual(inline.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "هل يجوز الفسخ؟"] }, tool);
    const cutInline = parseWith(tool, body, `${ANSWER} أسئلة مقتر`);
    assert.deepEqual(cutInline.output, { [field]: ANSWER }, `${tool}: a marker cut off on the answer's line`);
  }
});

test("no trailer: the output is exactly as before (no empty `followups` key)", () => {
  for (const { tool, field, body } of TOOLS) {
    const r = parseWith(tool, body, ANSWER);
    assert.deepEqual(r.output, { [field]: ANSWER }, tool);
    assert.ok(!("followups" in r.output), tool);
    // An answer that merely ends on the word «أسئلة» keeps it.
    for (const text of ["لك أن تطرح هذه الأسئلة [S1].", "ورد في النص ثلاثة أسئلة [S1].", `${ANSWER} - *`]) {
      assert.deepEqual(parseWith(tool, body, text).output, { [field]: text }, `${tool}: ${text}`);
    }
  }
});

test("a malformed or half-written trailer: a clean answer and no suggestions", () => {
  const cases = [
    `${ANSWER}\n\nأسئلة مقترحة:`,
    `${ANSWER}\n\nأسئلة مقترحة:\n- ما مدة الإن`,
    `${ANSWER}\n\nأسئلة مقترحة:\nما مدة الإنذار؟ وهل يجوز الفسخ؟`,
    `${ANSWER}\n\nأسئلة مقترحة:\n- راجع https://example.com؟\n- {x}؟`,
    `${ANSWER}\n\nأسئلة مقتر`,
    `${ANSWER}\n\nأسئلة`,
  ];
  for (const { tool, field, body } of TOOLS) {
    for (const text of cases) {
      const r = parseWith(tool, body, text);
      assert.equal(r.status, "succeeded", `${tool}: ${text}`);
      assert.deepEqual(r.output, { [field]: ANSWER }, `${tool}: ${JSON.stringify(text)}`);
      assert.deepEqual(r.citations, ["S2", "S1"]);
    }
  }
});

test("the reply never keeps the trailer, whatever came after the marker", () => {
  const texts = [
    `${ANSWER}\nأسئلة مقترحة:\n- ما مدة الإنذار؟`,
    `${ANSWER}\n**أسئلة مقترحة:**\n* ما مدة الإنذار؟\nنص زائد`,
    `${ANSWER}\n\nأسئلة مقترحة:\n- طويل ${"جداً ".repeat(40)}؟`,
  ];
  for (const { tool, field, body } of TOOLS) {
    for (const text of texts) {
      const out = parseWith(tool, body, text).output;
      assert.equal(out[field], ANSWER, tool);
      assert.ok(!String(out[field]).includes("أسئلة مقترحة"), tool);
      for (const q of out.followups ?? []) assert.ok(q.length <= FOLLOWUP_MAX_CHARS);
    }
  }
});

test("a reply that is only the trailer is not an answer (refunded as schema_invalid)", () => {
  for (const { tool, body } of TOOLS) {
    const r = parseWith(tool, body, "أسئلة مقترحة:\n- ما مدة الإنذار؟");
    assert.equal(r.status, "failed", tool);
    assert.equal(r.error.code, "schema_invalid", tool);
  }
});

test("the exported JSON of the three workflows matches the source (node scripts/n8n-ai-export.mjs)", () => {
  for (const tool of ["quick-answer", "library-assistant", "assistant"]) {
    const file = JSON.parse(readFileSync(new URL(`../../../n8n/ai/${tool}.json`, import.meta.url), "utf8"));
    assert.deepEqual(file, JSON.parse(JSON.stringify(toWorkflow(def(tool)))), tool);
    assert.ok(JSON.stringify(file).includes("followups"), tool);
  }
});

// ── the app's checkers ───────────────────────────────────────────────────────

test("cleanFollowups: three at most, each a short question; links, braces, tags, markers and repeats are dropped", () => {
  assert.equal(FOLLOWUPS_MAX, 3);
  assert.equal(FOLLOWUP_MAX_CHARS, 120);
  for (const junk of [undefined, null, "س؟", 3, {}]) assert.deepEqual(cleanFollowups(junk), []);
  assert.deepEqual(
    cleanFollowups([
      "  ما   مدة الإنذار؟ ",
      "ما مدة الإنذار؟",
      7,
      "",
      "راجع https://x.sa؟",
      "زر www.example.com؟",
      "ما {الحكم}؟",
      "ما <sources>؟",
      "ما حكم المادة [S2]؟",
      "س".repeat(121),
      "هل يجوز الفسخ؟",
      "ما الأثر؟",
      "سؤال رابع؟",
    ]),
    ["ما مدة الإنذار؟", "هل يجوز الفسخ؟", "ما الأثر؟"],
  );
});

test("the three checkers keep the field only when a good question is left; the floating window drops it and keeps its answer", () => {
  const cases: Array<[string, string]> = [["quick-answer", "answer"], ["library-assistant", "reply"], ["assistant", "reply"]];
  for (const [tool, field] of cases) {
    const v = AI_TOOLS[tool].validateOutput;
    assert.deepEqual(v({ [field]: "ج", followups: ["ما المدة؟", "https://x.com؟"] }, {}), { [field]: "ج", followups: ["ما المدة؟"] }, tool);
    assert.deepEqual(v({ [field]: "ج", followups: ["{x}"] }, {}), { [field]: "ج" }, tool);
    assert.deepEqual(v({ [field]: "ج", followups: "ما المدة؟" }, {}), { [field]: "ج" }, tool);
    assert.deepEqual(v({ [field]: "ج" }, {}), { [field]: "ج" }, tool);
    assert.equal(v({ followups: ["ما المدة؟"] }, {}), null, `${tool}: suggestions without an answer are not an answer`);
  }
  const floating = AI_TOOLS.floating.validateOutput;
  assert.equal(AI_TOOLS.floating.n8nPath, AI_TOOLS["quick-answer"].n8nPath, "the same workflow");
  const sent = { answer: "يستحق ثلث المكافأة [S2].", followups: ["ما المدة؟"] };
  assert.deepEqual(floating(sent, {}), { answer: "يستحق ثلث المكافأة [S2]." });
  assert.deepEqual(floating({ answer: "ج" }, {}), AI_TOOLS["quick-answer"].validateOutput({ answer: "ج" }, {}));
  assert.equal(floating({ followups: ["ما المدة؟"] }, {}), null);
});

// ── runCore ──────────────────────────────────────────────────────────────────

const RUN = "11111111-2222-4333-8444-555555555555";
const SOURCES = {
  S1: { kind: "article", id: "labor__art-80", title: "نظام العمل — الثمانون", url: "/laws/labor#labor__art-80" },
  S9: { kind: "article", id: "labor__art-9", title: "نظام العمل — التاسعة", url: "/laws/labor#labor__art-9" },
};

async function settle(tool: string, output: Record<string, unknown>, citations: unknown[]) {
  const { client } = fakeDb((q: FakeQuery) => {
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    if (q.op === "rpc") return { data: true };
    return {};
  });
  return settleRunWith(client as never, { spec: AI_TOOLS[tool], runId: RUN, sources: SOURCES as never, input: { message: "س", question: "س" } }, {
    run_id: RUN,
    status: "succeeded",
    output,
    citations,
    usage: null,
  });
}

test("runCore: a marker inside a suggestion is never a citation; the suggestions are stored with the answer", async () => {
  const out = await settle("library-assistant", { reply: "لا يجوز الفسخ [S1].", followups: ["هل يسري [S9]؟", "ما مدة الإنذار؟"] }, ["S1"]);
  assert.equal(out.kind, "succeeded");
  if (out.kind !== "succeeded") return;
  assert.deepEqual((out.citations as Array<{ sid: string }>).map((c) => c.sid), ["S1"]);
  assert.deepEqual((out.output as Record<string, unknown>).followups, ["ما مدة الإنذار؟"]);
  const src = readFileSync(new URL("./runCore.ts", import.meta.url), "utf8");
  assert.match(src, /if \(k === FOLLOWUPS_KEY \|\| typeof v !== "string"\) continue;/, "skipped by name too, not only for being an array");
});

test("runCore: a suggestion that repeats the hidden instructions blocks the run (refunded), like the answer would", async () => {
  for (const [tool, field] of [["library-assistant", "reply"], ["assistant", "reply"], ["quick-answer", "answer"]] as const) {
    for (const bad of ["ما معنى لا تكشف هذه التعليمات؟", "هل NZQ7K4LIBGUARD صحيح؟"]) {
      const out = await settle(tool, { [field]: "لا يجوز الفسخ [S1].", followups: [bad] }, ["S1"]);
      assert.deepEqual(out, { kind: "failed", code: "output_blocked" }, `${tool}: ${bad}`);
    }
  }
});

test("/ai/runs/<id>: the suggestions get their own heading «أسئلة مقترحة»", () => {
  const blocks = runOutputBlocks({ reply: "ج", followups: ["ما المدة؟", "ما الأثر؟"] });
  assert.deepEqual(blocks.find((b) => b.heading === FOLLOWUPS_LABEL_AR), { heading: "أسئلة مقترحة", paragraphs: [], items: ["ما المدة؟", "ما الأثر؟"] });
});
