/**
 * l28-followups.test.ts — batch l28 Track F: two or three model-written
 * follow-up questions under an answer of «سؤال قانوني سريع» (quick-answer),
 * «المستشار الذكي» (assistant) and the library assistant. The model writes them
 * as a trailer under a line holding only [[أسئلة_مقترحة]]; each workflow's
 * parser cuts that block off the answer BEFORE the [S…] markers are collected
 * (prose after the block stays), and the app keeps them
 * as `followups` (at most three, each a short question, no link, no marker).
 * The floating window shares quick-answer's workflow; it is never asked for
 * them (input.no_followups) and never keeps them.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l28-followups.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_WORKFLOWS, FOLLOWUPS_RULE, FOLLOWUPS_SENTINEL, toWorkflow } from "../../../n8n/ai/workflows.mjs";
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

const SENT = "[[أسئلة_مقترحة]]";

test("the rule: plain text for a '…' string; the sentinel line alone, then 2–3 questions that name their subject, after any required closing sentence", () => {
  assert.doesNotMatch(FOLLOWUPS_RULE, /['{}\\\n]/);
  assert.equal(FOLLOWUPS_SENTINEL, SENT);
  assert.ok(FOLLOWUPS_RULE.includes(SENT));
  assert.ok(!FOLLOWUPS_RULE.includes("أسئلة مقترحة"), "the plain phrase is never asked for: ordinary Arabic may hold it");
  assert.match(FOLLOWUPS_RULE, /سؤالين أو ثلاثة/);
  assert.match(FOLLOWUPS_RULE, /بلا معرّفات مصادر ولا روابط/);
  assert.match(FOLLOWUPS_RULE, /يذكر موضوعه صراحة/, "a chip is asked with no context, so each question stands alone");
  assert.ok(FOLLOWUPS_RULE.includes("واجعل هذا القسم بعد أي جملة ختامية مطلوبة، فلا يأتي بعده شيء"));
  // Never read as a source marker: CITED_IDS needs «[S» and a digit, MARKERS_FN an S and a digit inside the bracket.
  assert.doesNotMatch(SENT, /[\[［【]\s*[Ss]\s*[0-9٠-٩]/);
});

test("the three tools ask for the trailer; the floating window and every other workflow do not, contract-review included", () => {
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
  // «مساعد نظامي» (floating) runs quick-answer's workflow with its own input flag: the rule is not sent at all.
  const floatingIn = AI_TOOLS.floating.validateInput({ question: "هل يحق لصاحب العمل خصم راتبي دون إذني؟" });
  assert.deepEqual(floatingIn, { ok: true, input: { question: "هل يحق لصاحب العمل خصم راتبي دون إذني؟", no_followups: true } });
  const floatingSystem = runCode(def("quick-answer").build, pkg("floating", (floatingIn as { input: Record<string, unknown> }).input, "individual"))[0].json.system as string;
  assert.ok(!floatingSystem.includes(FOLLOWUPS_RULE) && !floatingSystem.includes("أسئلة_مقترحة"), "floating: no rule");
  // Same account type on both sides: an individual's quick answer also carries the practical-answer line (owner v3 09/3).
  const quickIndividual = runCode(def("quick-answer").build, pkg("quick-answer", { question: "س" }, "individual"))[0].json.system as string;
  assert.equal(floatingSystem, quickIndividual.replace(`\n${FOLLOWUPS_RULE}`, ""), "floating: quick-answer's prompt without the rule, nothing else");
  // A client cannot switch the rule off for quick-answer: its checker drops the flag.
  assert.deepEqual(AI_TOOLS["quick-answer"].validateInput({ question: "هل يحق لصاحب العمل خصم راتبي؟", no_followups: true }), { ok: true, input: { question: "هل يحق لصاحب العمل خصم راتبي؟" } });
  const followupsTools = new Set(["quick-answer", "library-assistant", "assistant"]);
  for (const d of AI_WORKFLOWS as unknown as Def[]) {
    if (followupsTools.has(d.tool)) continue;
    for (const phrase of [FOLLOWUPS_RULE, "أسئلة مقترحة", "أسئلة_مقترحة"]) assert.ok(!(d.build ?? "").includes(phrase), `${d.tool}: build`);
    assert.ok(!(d.parse ?? "").includes("followups"), `${d.tool}: parse`);
  }
  // «استجوبني»: «مباشر» stays its prefix; it adds a line that keeps the section out of this mode altogether.
  const grill = systems[4][1];
  const direct = systems[3][1];
  assert.ok(grill.startsWith(direct));
  assert.ok(grill.slice(direct.length).includes(`لا تكتب في طريقة الرد هذه السطر ${SENT}`));
});

test("room for the trailer: each of the three may write 200 tokens more than before", () => {
  assert.equal(def("quick-answer").maxOutputTokens, 1700);
  assert.equal(def("library-assistant").maxOutputTokens, 2000);
  assert.equal(def("assistant").maxOutputTokens, 2700);
});

// ── the parser ───────────────────────────────────────────────────────────────

const HEADS = [SENT, "أسئلة مقترحة:"] as const;
const noTrailer = (s: string) => !s.includes("أسئلة مقترحة") && !s.includes("أسئلة_مقترحة") && !s.includes("[[");

test("a good trailer (the sentinel line, or the plain heading): the answer alone in its field, the questions in `followups`, and the trailer's markers never cited", () => {
  for (const { tool, field, body } of TOOLS) {
    // A cited item is body text under a plain heading (final review I-1), so [S3] is tried under the sentinel only.
    for (const [head, mid] of [[SENT, "هل تُحسب الإجازات [S3]؟"], ["أسئلة مقترحة:", "ما مدة التجربة؟"]] as const) {
      const r = parseWith(tool, body, `${ANSWER}\n\n${head}\n- ما مدة الإنذار؟\n- ${mid}\n- كيف تُحسب المكافأة عند الفصل؟`);
      assert.equal(r.status, "succeeded", tool);
      const kept = head === SENT ? ["ما مدة الإنذار؟", "كيف تُحسب المكافأة عند الفصل؟"] : ["ما مدة الإنذار؟", "ما مدة التجربة؟", "كيف تُحسب المكافأة عند الفصل؟"];
      assert.deepEqual(r.output, { [field]: ANSWER, followups: kept }, `${tool}: ${head}`);
      assert.deepEqual(r.citations, ["S2", "S1"], `${tool}: [S3] in a suggestion is not a citation`);
      // The app's checker keeps the field as the parser wrote it.
      assert.deepEqual(AI_TOOLS[tool].validateOutput(r.output, {}), r.output, tool);
    }
  }
});

test("the sentinel's other forms: bold, a space for the underscore, inner spaces, after the answer's last sentence, with the first question on its line", () => {
  for (const { tool, field, body } of TOOLS) {
    for (const text of [
      `${ANSWER}\n**${SENT}**\n- ما مدة الإنذار؟\n- هل يجوز الفسخ؟`,
      `${ANSWER}\n[[أسئلة مقترحة]]\n- ما مدة الإنذار؟\n- هل يجوز الفسخ؟`,
      `${ANSWER}\n[[ أسئلة_مقترحة ]]\n- ما مدة الإنذار؟\n- هل يجوز الفسخ؟`,
      `${ANSWER} ${SENT}\n- ما مدة الإنذار؟\n- هل يجوز الفسخ؟`,
      `${ANSWER}\n${SENT} - ما مدة الإنذار؟\n- هل يجوز الفسخ؟`,
    ]) {
      const r = parseWith(tool, body, text);
      assert.deepEqual(r.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "هل يجوز الفسخ؟"] }, `${tool}: ${JSON.stringify(text)}`);
      assert.deepEqual(r.citations, ["S2", "S1"], tool);
    }
  }
});

test("the plain heading's other forms (bold, heading, no colon, a separator line) and numbered items are read; at most three", () => {
  const { tool, field, body } = TOOLS[1];
  // A fourth item is read only under the sentinel: under a plain heading it makes the list the answer's own (final review I-1).
  for (const head of ["**أسئلة مقترحة:**", "### أسئلة مقترحة", "أسئلة مقترحة", "- أسئلة مقترحة :", SENT]) {
    const fourth = head === SENT ? "\n4. ما المهلة؟" : "";
    const r = parseWith(tool, body, `${ANSWER}\n---\n${head}\n1. ما مدة الإنذار؟\n٢) هل يجوز الفسخ؟\n3- ما الأثر؟${fourth}`);
    assert.deepEqual(r.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "هل يجوز الفسخ؟", "ما الأثر؟"] }, head);
  }
});

test("every numbering form is read: «١،», «2،», «(1)», «( ٢ )», a lone «*»", () => {
  const { tool, field, body } = TOOLS[0];
  for (const head of HEADS) {
    const r = parseWith(tool, body, `${ANSWER}\n${head}\n١، ما مدة الإنذار في نظام العمل؟\n(1) هل يجوز فسخ العقد؟\n( ٢ ) ما أثر الفسخ على المكافأة؟`);
    assert.deepEqual(r.output, { [field]: ANSWER, followups: ["ما مدة الإنذار في نظام العمل؟", "هل يجوز فسخ العقد؟", "ما أثر الفسخ على المكافأة؟"] }, head);
    const r2 = parseWith(tool, body, `${ANSWER}\n${head}\n2، ما مدة الإنذار؟\n* هل يجوز الفسخ؟`);
    assert.deepEqual(r2.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "هل يجوز الفسخ؟"] }, head);
  }
});

test("the plain heading sharing a line: with the first question, or at the end of the answer's last line", () => {
  for (const { tool, field, body } of TOOLS) {
    const same = parseWith(tool, body, `${ANSWER}\nأسئلة مقترحة: - ما مدة الإنذار في نظام العمل السعودي؟\n- هل يجوز الفسخ؟\n- ما الأثر؟`);
    assert.deepEqual(same.output, { [field]: ANSWER, followups: ["ما مدة الإنذار في نظام العمل السعودي؟", "هل يجوز الفسخ؟", "ما الأثر؟"] }, tool);
    assert.deepEqual(same.citations, ["S2", "S1"], tool);
    const bold = parseWith(tool, body, `${ANSWER}\n**أسئلة مقترحة:** **ما الأثر؟**`);
    assert.deepEqual(bold.output, { [field]: ANSWER, followups: ["ما الأثر؟"] }, tool);
    const inline = parseWith(tool, body, `${ANSWER} أسئلة مقترحة:\n- ما مدة الإنذار؟\n- هل يجوز الفسخ؟`);
    assert.deepEqual(inline.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "هل يجوز الفسخ؟"] }, tool);
    const cutInline = parseWith(tool, body, `${ANSWER} أسئلة مقتر`);
    assert.deepEqual(cutInline.output, { [field]: ANSWER }, `${tool}: a marker cut off on the answer's line`);
  }
});

// The review's probe replies (l28-hf-review.md, C-1): the phrase inside the answer never cuts it.
const PROBE_1 = "يمكنك إعداد أسئلة مقترحة لاستجواب الشاهد [S1]:\n- هل كنت حاضراً وقت الواقعة؟\n- متى وصلت؟\nثم اطلب من المحكمة ضم المحضر [S2].";
const PROBE_2 = "سألتَ عن «أسئلة مقترحة» في نموذج المحكمة: لا يلزم النظام ذلك [S1]. ويكفي بيان الطلبات [S2].";
const PROBE_3 = "الجزء الأول [S1].\nأسئلة مقترحة: هل تريد التفصيل؟\nالجزء الثاني من الإجابة [S2].\nالجزء الثالث [S3].";

test("the phrase mid-sentence never splits: a lawyer's requested questions and the user's own words stay whole (review probes 1 and 2)", () => {
  for (const { tool, field, body } of TOOLS) {
    for (const text of [PROBE_1, PROBE_2]) {
      const r = parseWith(tool, body, text);
      assert.equal(r.status, "succeeded", tool);
      assert.deepEqual(r.output, { [field]: text }, `${tool}: ${JSON.stringify(text)}`);
      assert.deepEqual(r.citations, ["S1", "S2"], tool);
    }
    // The same answer with the sentinel trailer after it: the body stays, the trailer leaves.
    const both = parseWith(tool, body, `${PROBE_1}\n\n${SENT}\n- ما حكم امتناع الشاهد عن الحضور؟`);
    assert.deepEqual(both.output, { [field]: PROBE_1, followups: ["ما حكم امتناع الشاهد عن الحضور؟"] }, tool);
    assert.deepEqual(both.citations, ["S1", "S2"], tool);
  }
});

test("prose after the trailer stays in the answer with its markers (review probe 3, a required closing sentence, a bold cited caveat)", () => {
  for (const { tool, field, body } of TOOLS) {
    // Re-review I-5: a PLAIN heading with prose after it is the answer's own text (only the sentinel splits mid-reply).
    const p3 = parseWith(tool, body, PROBE_3);
    assert.deepEqual(p3.output, { [field]: PROBE_3 }, tool);
    assert.deepEqual(p3.citations, ["S1", "S2", "S3"], tool);
    const closing = "للمراجعة الكاملة للعقد استعمل أداة «محترف العقود».";
    for (const head of [SENT]) {
      const r = parseWith(tool, body, `${ANSWER}\n${head}\n- ما مدة الإنذار؟\n- هل يجوز الفسخ؟\n${closing}`);
      assert.deepEqual(r.output, { [field]: `${ANSWER}\n${closing}`, followups: ["ما مدة الإنذار؟", "هل يجوز الفسخ؟"] }, `${tool}: ${head}`);
      const caveat = "**تنبيه:** يسري ذلك على العقد المحدد المدة [S3].";
      const c = parseWith(tool, body, `${ANSWER}\n\n${head}\n* ما مدة الإنذار؟\n\n${caveat}`);
      assert.deepEqual(c.output, { [field]: `${ANSWER}\n\n${caveat}`, followups: ["ما مدة الإنذار؟"] }, `${tool}: ${head}`);
      assert.deepEqual(c.citations, ["S2", "S1", "S3"], `${tool}: the caveat's [S3] is cited`);
    }
  }
});

test("no trailer: the output is exactly as before (no empty `followups` key)", () => {
  for (const { tool, field, body } of TOOLS) {
    const r = parseWith(tool, body, ANSWER);
    assert.deepEqual(r.output, { [field]: ANSWER }, tool);
    assert.ok(!("followups" in r.output), tool);
    // An answer that merely ends on the word «أسئلة» keeps it.
    for (const text of ["لك أن تطرح هذه الأسئلة [S1].", "ورد في النص ثلاثة أسئلة [S1].", `${ANSWER} - *`, "أسئلة مقترحة لاستجواب الشاهد [S1]:\n- متى وصلت؟"]) {
      assert.deepEqual(parseWith(tool, body, text).output, { [field]: text }, `${tool}: ${text}`);
    }
  }
});

test("a stray sentinel mid-sentence never splits; the token alone leaves the answer", () => {
  for (const { tool, field, body } of TOOLS) {
    const r = parseWith(tool, body, "يستحق [[أسئلة_مقترحة]] العامل ثلث المكافأة [S2].");
    assert.deepEqual(r.output, { [field]: "يستحق العامل ثلث المكافأة [S2]." }, tool);
    assert.deepEqual(r.citations, ["S2"], tool);
  }
});

test("a malformed or half-written trailer: a clean answer and no suggestions", () => {
  const cases = [
    `${ANSWER}\n\nأسئلة مقترحة:`,
    `${ANSWER}\n\nأسئلة مقترحة:\n- راجع https://example.com؟\n- {x}؟`,
    `${ANSWER}\n\nأسئلة مقتر`,
    `${ANSWER}\n\nأسئلة`,
    `${ANSWER}\n\n${SENT}`,
    `${ANSWER}\n\n${SENT}\n- ما مدة الإن`,
    `${ANSWER}\n\n${SENT}\nما مدة الإنذار؟ وهل يجوز الفسخ؟`,
    `${ANSWER}\n\n[[أسئلة_مق`,
    `${ANSWER}\n\n[[`,
  ];
  for (const { tool, field, body } of TOOLS) {
    for (const text of cases) {
      const r = parseWith(tool, body, text);
      assert.equal(r.status, "succeeded", `${tool}: ${text}`);
      assert.deepEqual(r.output, { [field]: ANSWER }, `${tool}: ${JSON.stringify(text)}`);
      assert.deepEqual(r.citations, ["S2", "S1"]);
    }
    // Under a PLAIN heading a line that is not a bulleted question makes the list the answer's own (final review I-1).
    for (const text of [`${ANSWER}\n\nأسئلة مقترحة:\n- ما مدة الإن`, `${ANSWER}\n\nأسئلة مقترحة:\nما مدة الإنذار؟ وهل يجوز الفسخ؟`]) {
      assert.deepEqual(parseWith(tool, body, text).output, { [field]: text }, `${tool}: ${JSON.stringify(text)}`);
    }
  }
});

// Changed on purpose in fix round 1 (review I-1): «نص زائد», prose after the
// trailer, now STAYS in the answer; the trailer itself still never does.
test("the reply never keeps the trailer; prose after it stays", () => {
  const cases: Array<[string, string]> = [];
  for (const head of HEADS) {
    cases.push(
      [`${ANSWER}\n${head}\n- ما مدة الإنذار؟`, ANSWER],
      [`${ANSWER}\n\n${head}\n- طويل ${"جداً ".repeat(40)}؟`, ANSWER],
    );
  }
  // Prose after the block: only the sentinel splits there (a plain heading there is body text, re-review I-5).
  cases.push([`${ANSWER}\n**${SENT}**\n* ما مدة الإنذار؟\nنص زائد`, `${ANSWER}\nنص زائد`]);
  for (const { tool, field, body } of TOOLS) {
    for (const [text, answer] of cases) {
      const out = parseWith(tool, body, text).output;
      assert.equal(out[field], answer, `${tool}: ${JSON.stringify(text)}`);
      assert.ok(noTrailer(String(out[field])), tool);
      for (const q of out.followups ?? []) assert.ok(q.length <= FOLLOWUP_MAX_CHARS);
    }
  }
});

test("«استجوبني» (grill): no suggestions are kept; a sentinel block still leaves, the clarifying questions under a plain heading stay whole", () => {
  const body = pkg("assistant", { context: "general", message: "سؤال", mode: "grill" });
  const r = parseWith("assistant", body, `${ANSWER}\n\n${SENT}\n- ما مدة الإنذار؟\n- هل يجوز الفسخ؟`);
  assert.deepEqual(r.output, { reply: ANSWER });
  const clarifying = "أسئلة مقترحة:\n1. هل العقد محدد المدة [S1]؟\n2. متى أُبلغت بالفسخ [S2]؟";
  const c = parseWith("assistant", body, clarifying);
  assert.equal(c.status, "succeeded");
  assert.deepEqual(c.output, { reply: clarifying });
  assert.deepEqual(c.citations, ["S1", "S2"]);
});

test("the floating window (no_followups): no suggestions are kept and a plain heading is the answer's own text", () => {
  const body = pkg("floating", { question: "ما مكافأة المستقيل؟", no_followups: true }, "individual");
  const r = parseWith("quick-answer", body, `${ANSWER}\n\n${SENT}\n- ما مدة الإنذار؟`);
  assert.deepEqual(r.output, { answer: ANSWER });
  const plain = `${ANSWER}\n\nأسئلة مقترحة:\n- ما مدة الإنذار؟`;
  assert.deepEqual(parseWith("quick-answer", body, plain).output, { answer: plain });
});

test("a reply that is only the sentinel trailer is not an answer (refunded as schema_invalid)", () => {
  for (const { tool, body } of TOOLS) {
    for (const head of [SENT]) {
      const r = parseWith(tool, body, `${head}\n- ما مدة الإنذار؟`);
      assert.equal(r.status, "failed", tool);
      assert.equal(r.error.code, "schema_invalid", tool);
    }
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

test("re-review I-5: a plain «أسئلة مقترحة» list inside the answer stays whole with its markers; only one that ENDS the reply is split; a reply that is only that list is kept", () => {
  for (const { tool, field, body } of TOOLS) {
    const witness = `${ANSWER}\n\nأسئلة مقترحة:\n- هل كنت حاضراً [S3]؟\n- متى وصلت؟\n- من كان معك؟\n- ماذا رأيت؟\n\nثم اطلب ضم المحضر [S1].`;
    const w = parseWith(tool, body, witness);
    assert.equal(w.status, "succeeded", tool);
    assert.deepEqual(w.output, { [field]: witness }, tool);
    assert.deepEqual(w.citations, ["S2", "S1", "S3"], `${tool}: the list's [S3] is cited`);
    const onlyList = "أسئلة مقترحة:\n1. هل كنت حاضراً [S1]؟\n2. متى وصلت [S2]؟";
    const o = parseWith(tool, body, onlyList);
    assert.equal(o.status, "succeeded", `${tool}: kept, not refunded`);
    assert.deepEqual(o.output, { [field]: onlyList }, tool);
    // At the very end of the reply it is still a trailer.
    const end = parseWith(tool, body, `${ANSWER}\n\nأسئلة مقترحة:\n- ما مدة الإنذار؟`);
    assert.deepEqual(end.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟"] }, tool);
  }
});

test("final-review I-1: a plain «أسئلة مقترحة» list ending the reply stays the answer's when it has more than three items, cites a source, or holds a line that is not a bulleted question", () => {
  const INTRO = "هذه أسئلة لمناقشة الشاهد بحسب نظام الإثبات [S1].";
  const PLAIN_INTRO = "إليك أسئلة لمناقشة الشاهد.";
  const cases: Array<[string, string, string[]]> = [
    // R1: a cited intro, then five witness questions.
    [`${INTRO}\n\nأسئلة مقترحة:\n- هل كنت حاضراً وقت الواقعة؟\n- متى وصلت؟\n- من كان معك؟\n- ماذا رأيت؟\n- هل تعرف الطرفين؟`, "R1", ["S1"]],
    // R2: an uncited intro, then three questions, two of them citing the library.
    [`${PLAIN_INTRO}\n\nأسئلة مقترحة:\n- هل كنت حاضراً بحسب المحضر [S2]؟\n- هل تتفق إفادتك مع المادة [S3]؟\n- متى وصلت؟`, "R2", ["S2", "S3"]],
    // R3: an uncited intro, then four questions.
    [`${INTRO}\n\nأسئلة مقترحة:\n- هل كنت حاضراً؟\n- متى وصلت؟\n- من كان معك؟\n- ماذا رأيت؟`, "R3", ["S1"]],
    // Lines that are not bulleted questions: an instruction, a paragraph.
    [`${INTRO}\n\n**أسئلة مقترحة:**\n1. اسأل الشاهد عن وقت وصوله\n2. هل رأى الواقعة؟`, "instruction", ["S1"]],
    [`${INTRO}\n\nأسئلة مقترحة:\nما مدة الإنذار؟ وهل يجوز الفسخ؟`, "paragraph", ["S1"]],
  ];
  for (const { tool, field, body } of TOOLS) {
    for (const [text, name, cited] of cases) {
      const r = parseWith(tool, body, text);
      assert.equal(r.status, "succeeded", `${tool}: ${name}`);
      assert.deepEqual(r.output, { [field]: text }, `${tool}: ${name} stays whole, no suggestions`);
      assert.deepEqual(r.citations, cited, `${tool}: ${name} keeps its markers`);
    }
    // R4, the legitimate trailer shape, still splits; so does the same list under the sentinel.
    const r4 = parseWith(tool, body, `${ANSWER}\n\n**أسئلة مقترحة:**\n1. ما مدة الإنذار؟\n2. هل يجوز الفسخ؟`);
    assert.deepEqual(r4.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "هل يجوز الفسخ؟"] }, `${tool}: R4`);
    const sent = parseWith(tool, body, `${ANSWER}\n\n${SENT}\n- ما مدة الإنذار؟\n- هل يجوز الفسخ [S3]؟\n- من كان معك؟\n- ماذا رأيت؟`);
    assert.deepEqual(sent.output, { [field]: ANSWER, followups: ["ما مدة الإنذار؟", "من كان معك؟", "ماذا رأيت؟"] }, `${tool}: the sentinel is always a trailer`);
    assert.deepEqual(sent.citations, ["S2", "S1"], tool);
  }
});
