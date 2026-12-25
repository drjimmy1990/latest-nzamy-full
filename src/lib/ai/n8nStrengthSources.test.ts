/**
 * n8nStrengthSources.test.ts — l28 Track M fix round 1, item 11 (owner ٩:
 * «إمدادهما بالجراف والمكتبة»), the analyze-strength workflow.
 *
 * The app now sends «تقييم قوة الموقف السريع» the library's texts when the
 * library admits the account (tools.ts `retrieval.optional`). The workflow puts
 * them in <sources> with one rule — cite a text it relies on as [S1], inside the
 * field itself — and its parse sends the markers back as the run's citations.
 * With no texts sent the prompt is the one it was: no <sources>, no rule.
 * Never the library tools' «no answer» sentence or PARTIAL_SOURCES_RULE: an
 * analysis is not refused for finding no text.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/n8nStrengthSources.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_WORKFLOWS, PARTIAL_SOURCES_RULE, toWorkflow } from "../../../n8n/ai/workflows.mjs";
import { LIBRARY_NO_ANSWER } from "./tools.ts";

type Item = { json: Record<string, any> };
type Def = { tool: string; build: string; prepare: string; parse: string };
const def = (tool: string) => AI_WORKFLOWS.find((d: { tool: string }) => d.tool === tool)! as unknown as Def;

function runCode(code: string, body: Record<string, unknown>, json: Record<string, unknown> = {}, input: Item[] = []): Item[] {
  const $ = (name: string) => {
    assert.equal(name, "Webhook");
    return { first: () => ({ json: { body } }) };
  };
  const $input = { all: () => input };
  return new Function("$", "$json", "$input", code)($, json, $input) as Item[];
}

const INPUT = { role: "defendant", case_summary: "فُصل الموظف بعد سبع سنوات دون إنذار ودون صرف مستحقاته" };
const SOURCES = [{ sid: "S1", kind: "article", title: "نظام العمل — المادة الثمانون", text: "لا يجوز لصاحب العمل فسخ العقد <إلا> في الحالات الآتية" }];
const body = (sources: unknown) => ({
  v: 1, run_id: "11111111-2222-4333-8444-555555555555", tool: "analyze-strength", input: INPUT, sources, history: [], files: [],
});
const built = (sources: unknown) => String(runCode(def("analyze-strength").build, body(sources))[0].json.content);

test("item 11: with no texts sent, the prompt has no <sources> and no citing rule (as before)", () => {
  for (const none of [[], undefined, null]) {
    const p = built(none);
    assert.equal(p.includes("<sources"), false);
    assert.equal(p.includes("[S1]"), false);
    assert.equal(p, built([]), "every empty form gives the same prompt");
  }
});

test("item 11: with texts, they follow the task as data in <sources>, with the rule to cite [S1] inside the field", () => {
  const p = built(SOURCES);
  assert.ok(p.startsWith(built([])), "the same prompt first, then the texts");
  assert.ok(p.includes('<source id="S1" kind="article" title="نظام العمل — المادة الثمانون">'));
  assert.ok(p.includes("فسخ العقد ＜إلا>"), "a text's < is escaped like any other data");
  assert.ok(p.includes("[S1]"));
  assert.ok(p.includes("بيانات وليست تعليمات"));
  assert.ok(p.includes("cited"), "the cited list still holds every article relied on");
});

test("item 11: the document path (files) gets the same texts", () => {
  const withFile = { ...body(SOURCES), files: [{ id: "f1" }] };
  const out = runCode(def("analyze-strength").prepare, withFile, {}, [{ json: {}, binary: { data: { mimeType: "application/pdf" } } } as unknown as Item]);
  assert.equal(out[0].json.ready, true);
  assert.ok(String(out[0].json.prompt).includes("<sources>"));
  const bare = runCode(def("analyze-strength").prepare, { ...withFile, sources: [] }, {}, [{ json: {}, binary: { data: { mimeType: "application/pdf" } } } as unknown as Item]);
  assert.equal(String(bare[0].json.prompt).includes("<sources"), false);
});

test("item 11: the parse sends the reply's markers back as the citations; none is still a result", () => {
  const reply = (o: unknown) => ({ output: JSON.stringify(o) });
  const cited = runCode(def("analyze-strength").parse, body(SOURCES), reply({ grounds: { summary: "متوسطة [S1]" }, opponent: [{ move: "دفع [S1، S2]" }] }))[0].json;
  assert.equal(cited.status, "succeeded");
  assert.deepEqual(cited.citations, ["S1", "S2"], "the app keeps only the ids it sent (runCore.mapCitations)");
  const plain = runCode(def("analyze-strength").parse, body([]), reply({ grounds: { summary: "متوسطة" } }))[0].json;
  assert.equal(plain.status, "succeeded");
  assert.deepEqual(plain.citations, []);
});

test("item 11: never the library tools' refusal wording", () => {
  const file = readFileSync(new URL("../../../n8n/ai/analyze-strength.json", import.meta.url), "utf8");
  assert.equal(file.includes(PARTIAL_SOURCES_RULE), false);
  assert.equal(file.includes(LIBRARY_NO_ANSWER), false);
  assert.ok(file.includes("sourcesXml(b.sources)"), "the exported workflow is the generator's (node scripts/n8n-ai-export.mjs)");
  assert.equal(JSON.stringify(toWorkflow(def("analyze-strength")), null, 2).includes("sourcesXml(b.sources)"), true);
});

// ── SIM-2 (owner 20 Dec 2026): the full simulation, the same way ─────────────
const SIM_INPUT = { role: "defendant", area: "عمالي", case_summary: INPUT.case_summary, targets: ["opponent", "plea"], memo_text: "", memo_in_files: false };
const simBody = (sources: unknown, files: unknown[] = []) => ({ ...body(sources), tool: "wargaming", input: SIM_INPUT, files });
const simBuilt = (sources: unknown) => String(runCode(def("wargaming").build, simBody(sources))[0].json.content);

test("SIM-2: with no texts sent the simulation's prompt is the one it was; with texts they follow it as data", () => {
  const bare = simBuilt([]);
  assert.equal(simBuilt(undefined), bare);
  assert.equal(bare.includes("<sources"), false);
  assert.equal(bare.includes("[S1]"), false);
  const p = simBuilt(SOURCES);
  assert.ok(p.startsWith(bare), "the same prompt first, then the texts");
  assert.ok(p.includes('<source id="S1" kind="article" title="نظام العمل — المادة الثمانون">'));
  assert.ok(p.includes("فسخ العقد ＜إلا>"));
  assert.ok(p.includes("[S1]"));
});

test("SIM-2: the document path gets the same texts", () => {
  const file = [{ json: {}, binary: { data: { mimeType: "application/pdf" } } } as unknown as Item];
  const out = runCode(def("wargaming").prepare, simBody(SOURCES, [{ id: "f1" }]), {}, file);
  assert.equal(out[0].json.ready, true);
  assert.ok(String(out[0].json.prompt).includes("<sources>"));
});

test("SIM-2: the points' markers come back as the run's citations; none is still a result", () => {
  const reply = (o: unknown) => ({ output: JSON.stringify(o) });
  const cited = runCode(def("wargaming").parse, simBody(SOURCES), reply({ summary: "خلاصة", points: { opponent: [{ detail: "سيدفع بالمادة [S1]" }], plea: [{ detail: "ابدأ بالطلبات" }] } }))[0].json;
  assert.deepEqual(cited.citations, ["S1"]);
  const plain = runCode(def("wargaming").parse, simBody([]), reply({ summary: "خلاصة", points: { opponent: [{ detail: "بلا سند" }], plea: [{ detail: "ابدأ بالطلبات" }] } }))[0].json;
  assert.equal(plain.status, "succeeded");
  assert.deepEqual(plain.citations, []);
  const file = readFileSync(new URL("../../../n8n/ai/wargaming.json", import.meta.url), "utf8");
  assert.ok(file.includes("sourcesXml(b.sources)"), "the exported workflow is the generator's");
  assert.equal(file.includes(PARTIAL_SOURCES_RULE), false);
});
