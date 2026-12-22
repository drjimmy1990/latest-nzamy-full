/**
 * The workflow «legal-drafter-stages» (n8n/ai/legalDrafterStages.mjs), one stage a run. Its Code
 * nodes run here the way n8n runs them, with a fake `$` and a fake model. Nothing on n8n.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/n8nLegalDrafterStages.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_WORKFLOWS } from "../../../n8n/ai/workflows.mjs";
import { toLegalDrafterV2Workflow, V2_PATH, V2_WEBHOOK_ID } from "../../../n8n/ai/legalDrafterV2.mjs";
import { STAGES_PATH, toLegalDrafterStagesWorkflow } from "../../../n8n/ai/legalDrafterStages.mjs";
import { AI_TOOLS } from "./tools.ts";
import { STAGED_STAGES, type StagedStage } from "./sayeghStaged.ts";

type Json = Record<string, any>;
type Flow = { name: string; nodes: Json[]; connections: Json };
const wf = toLegalDrafterStagesWorkflow() as Flow;
const codeOf = (name: string) => wf.nodes.find((n) => n.name === name)!.parameters.jsCode as string;
const read = (p: string) => readFileSync(new URL(`../../../n8n/ai/${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const specOf = (stage: StagedStage) => AI_TOOLS["sayegh-v2"].variant!({ path: "staged", stage })!;

const SOURCES = [
  { sid: "S1", kind: "article", title: "نظام العمل — المادة 80", text: "لا يجوز لصاحب العمل فسخ العقد دون مكافأة." },
  { sid: "S101", kind: "own", title: "تعميم الوزارة", text: "يلتزم صاحب العمل بالصرف خلال أسبوع." },
];
const MEMO = { title: "لائحة اعتراض", sections: [{ heading: "الوقائع", body: "عمل خمس سنوات." }, { heading: "الوجه الأول", body: "نص [S1]" }], requests: ["التعويض"] };
const INPUT = {
  path: "staged", pipeline: "v2", kind: "appeal", client_role: "plaintiff", facts: "عمل سالم خمس سنوات.", case_number: "4501",
  read_brief: { brief: "عصارة الملف (ص 3)" }, issues: [{ title: "سبب الإنهاء", detail: "" }], defenses: [{ title: "لا سبب", basis: "سند [S1]", issue: 1 }], requests: ["التعويض"],
};
/** One run of the workflow: `reply` is what the model answers; the requests it was sent are returned. */
function run(stage: StagedStage, reply: Json | string, over: { input?: Json; prior?: Json; first?: Json; raw?: (text: string, n: number) => Json } = {}) {
  const body = {
    run_id: "r1", model: "models/claude-haiku-5-5", files: [], sources: SOURCES,
    input: { ...INPUT, stage, phase: stage === "issues" ? "issues" : "draft", ...over.input }, prior: over.prior ?? {},
  };
  const asked: Json[] = [];
  let last: Json | null = null;
  const $ = (name: string) => (name === "Webhook" ? { first: () => ({ json: { body } }) } : { last: () => last });
  const exec = (name: string, json: Json) => (new Function("$", "$json", "$input", codeOf(name))($, json, { first: () => ({ json }), all: () => [{ json }] }) as Json[])[0];
  let json: Json = over.first ?? { body };
  for (let n = 0; n < 6; n++) {
    const next = exec("Next stage", json);
    if (next.json.status) return { final: next.json as Json, asked };
    last = next;
    asked.push(next.json);
    const text = typeof reply === "string" ? reply : JSON.stringify(reply);
    json = exec("Absorb", over.raw?.(text, n) ?? { type: "message", stop_reason: "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 5 }, model: "claude-haiku-5-5" }).json;
  }
  throw new Error("the loop did not end");
}
const REPLIES: Record<StagedStage, Json> = {
  intake: { brief: "الأطراف: سالم (ص 1)", facts: ["التاريخ غير واضح [يحتاج تحقق]"], case_facts: "عمل سالم خمس سنوات.", case: { plaintiff_name: "سالم", defendant_name: "[....]", court: "", case_number: "4501", judgment_number: "", judgment_date: "", ruling: "", reasons: "" }, pages: { plaintiff_name: 1, defendant_name: 0, court: 0, case_number: 2, judgment_number: 0, judgment_date: 0, ruling: 0, reasons: 0 } },
  issues: { facts_summary: "ملخص", issues: [{ title: "سبب الإنهاء", detail: "شرح" }], defenses: [{ title: "لا سبب", basis: "سند [S1]", issue: 1 }], requests: ["التعويض"], missing: ["العقد"], cited: [] },
  sources: { uses: [{ sid: "S1", defenses: [1], why: "يمنع الفسخ" }, { sid: "S9", defenses: [1], why: "غير مرسل" }], missing: [{ what: "لائحة العمل", defense: 1 }] },
  write: { ...MEMO, cited: [] },
  extraction: { items: [{ sid: "S1", law: "نظام العمل", article: 80, verbatim: "لا يجوز لصاحب العمل فسخ العقد", supports: "الوجه الأول" }, { sid: "S1", law: "نظام العمل", article: 80, verbatim: "عبارة ليست في النص", supports: "" }], gaps: ["مدة الإشعار"], conflicts: [] },
  adversary: { verdict: "تحتاج عملاً", findings: [{ severity: "high", where: "الوجه الأول", issue: "بلا رد على السبب الثاني", suggestion: "أضف رداً" }] },
  refine: { ...MEMO, title: "لائحة منقحة", cited: [], changes: [{ where: "الوجه الأول", what: "أضيف الرد" }] },
  najiz: { text: "نص ناجز [S1]" },
};
const PRIOR: Json = {
  memo: MEMO, extraction: { items: [{ sid: "S1", law: "نظام العمل", article: 80, verbatim: "لا يجوز", supports: "", verified: true }], gaps: [], conflicts: [] },
  accepted: [{ severity: "high", where: "الوجه الأول", issue: "بلا رد", suggestion: "", lawyer_note: "ردّ بالمادة 80" }], rejected: [{ where: "المقدمة", issue: "طويلة", reason: "مقصودة" }],
};

test("every stage is one model call whose answer the platform accepts", () => {
  for (const stage of STAGED_STAGES) {
    const { final, asked } = run(stage, REPLIES[stage], { prior: PRIOR });
    assert.equal(final.status, "succeeded", `${stage}: ${JSON.stringify(final.error)}`);
    assert.equal(asked.length, 1, stage);
    assert.equal(asked[0].claude.output_config.format.type, "json_schema", stage);
    assert.ok(specOf(stage).validateOutput(final.output, INPUT), `${stage}: ${JSON.stringify(final.output)}`);
    assert.equal(final.usage.output_tokens, 5, stage);
    assert.ok(!/undefined|\[object/.test(asked[0].content), stage);
  }
});

test("the workflow has a path of its own and is the drafter's graph otherwise", () => {
  const v2 = toLegalDrafterV2Workflow() as Flow;
  assert.equal(STAGES_PATH, specOf("write").n8nPath);
  assert.notEqual(STAGES_PATH, V2_PATH);
  const hook = wf.nodes.find((n) => n.name === "Webhook")!;
  assert.equal(hook.parameters.path, STAGES_PATH);
  assert.ok(![V2_WEBHOOK_ID, ...AI_WORKFLOWS.map((d: { webhookId: string }) => d.webhookId)].includes(hook.webhookId));
  assert.deepEqual(wf.connections, v2.connections);
  assert.deepEqual(wf.nodes.map((n) => n.name), v2.nodes.map((n) => n.name));
});

test("the exported files are the source's, and the integrated workflow did not change", () => {
  assert.equal(read("legal-drafter-stages.json"), `${JSON.stringify(wf, null, 2)}\n`);
  assert.equal(read("legal-drafter-v2.json"), `${JSON.stringify(toLegalDrafterV2Workflow(), null, 2)}\n`);
});

test("the reading stage gives the facts to approve, the case's data and their pages", () => {
  const { final, asked } = run("intake", REPLIES.intake, { input: { read_brief: undefined }, first: { ready: true, fields: "file0" } });
  assert.equal(asked[0].read, true);
  assert.equal(asked[0].fields, "file0");
  const note = specOf("intake").validateOutput(final.output, INPUT)!.lawyer_notes as Json;
  assert.equal(note.intake.case_facts, "عمل سالم خمس سنوات.");
  assert.deepEqual(note.intake.case, { plaintiff_name: "سالم", case_number: "4501" }, "a blank is nothing to fill with");
  assert.deepEqual(note.intake.pages, { plaintiff_name: 1, case_number: 2 });
});

test("a stage reads what was approved: the facts, the reading of the files, the case number and his own texts", () => {
  for (const stage of ["issues", "sources", "write", "extraction", "adversary", "refine", "najiz"] as const) {
    const { content } = run(stage, REPLIES[stage], { prior: PRIOR }).asked[0];
    for (const part of ["عصارة الملف (ص 3)", "رقم القضية: «4501»", "تعميم الوزارة"]) assert.ok(content.includes(part), `${stage}: ${part}`);
    assert.equal(content.split("عمل سالم خمس سنوات.").length, 2, `${stage}: the facts are said once`);
  }
  assert.ok(run("sources", REPLIES.sources).asked[0].content.includes("لا سبب — سند [S1]"));
});

test("a mark is sent only for a source that was sent, and a quotation is matched to its text", () => {
  assert.deepEqual(run("sources", REPLIES.sources).final.output.lawyer_notes.sources.uses.map((u: Json) => u.sid), ["S1"]);
  assert.deepEqual(run("extraction", REPLIES.extraction, { prior: PRIOR }).final.output.lawyer_notes.extraction.items.map((x: Json) => x.verified), [true, false]);
});

test("the refining stage treats the accepted findings, and is told what he refused and why", () => {
  const { content } = run("refine", REPLIES.refine, { prior: PRIOR }).asked[0];
  for (const part of ["ردّ بالمادة 80", "مقصودة", "لا تحذف طلباً منها"]) assert.ok(content.includes(part), part);
  assert.ok(content.indexOf("بلا رد") < content.indexOf("مقصودة"));
  const none = run("refine", REPLIES.refine, { prior: { ...PRIOR, accepted: [], rejected: [] } }).asked[0].content;
  assert.ok(!none.includes("رفضها المحامي"));
});

test("a stage done again reads his comment and its last version", () => {
  const { content } = run("write", REPLIES.write, { input: { feedback: "اختصر الوقائع" }, prior: { previous: { title: "النسخة السابقة" } } }).asked[0];
  assert.ok(content.includes("اختصر الوقائع") && content.includes("النسخة السابقة"));
  assert.ok(!run("write", REPLIES.write).asked[0].content.includes("<previous>"));
});

test("an answer cut at its limit is asked once more; one that is not a memo is a failure", () => {
  const cut = run("write", REPLIES.write, { raw: (text, n) => ({ type: "message", stop_reason: n === 0 ? "max_tokens" : "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 1, output_tokens: 1 }, model: "claude-haiku-5-5" }) });
  assert.equal(cut.final.status, "succeeded");
  assert.deepEqual(cut.asked.map((a) => a.claude.output_config.effort), ["medium", "low"]);
  assert.equal(run("write", { title: "بلا أقسام" }).final.error.code, "schema_invalid");
  assert.equal(run("issues", "ليس JSON").final.status, "failed");
  assert.equal(run("nope" as StagedStage, {}).final.error.code, "schema_invalid");
});

test("22 Dec: a stage is told today's date when the app sends it", () => {
  assert.match(String((toLegalDrafterStagesWorkflow().nodes as Array<{ name: string; parameters: { jsCode?: string } }>).find((n) => n.name === "Next stage")!.parameters.jsCode), /b\.today/);
});
