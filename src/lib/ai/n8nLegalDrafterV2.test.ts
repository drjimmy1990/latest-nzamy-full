/**
 * n8nLegalDrafterV2.test.ts — the staging workflow «legal-drafter-v2»
 * (n8n/ai/legalDrafterV2.mjs). Its Code nodes run here the way n8n runs them,
 * with a fake `$`, and a FAKE MODEL answers each stage; the loop
 * Next stage → model → Absorb → Next stage is driven by hand. No real model,
 * no network, nothing on n8n.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/n8nLegalDrafterV2.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_WORKFLOWS, CREDENTIALS, MODEL } from "../../../n8n/ai/workflows.mjs";
import {
  ABSORB_CODE, CODE, NAJIZ_MAX_CHARS, TEMP_PROMPTS, V2_NAME, V2_PATH, V2_STAGES, toLegalDrafterV2Workflow,
} from "../../../n8n/ai/legalDrafterV2.mjs";
import { AI_TOOLS } from "./tools.ts";
import { DRAFT_KINDS } from "./draftKinds.ts";

type Item = { json: Record<string, any>; binary?: Record<string, unknown> };
type Node = Record<string, any>;
type Reply = (stage: string, content: string) => string | null;

const RUN_ID = "11111111-2222-4333-8444-555555555555";
const SOURCES = [
  { sid: "S1", kind: "law", title: "نظام المرافعات الشرعية", text: "تُرفع الدعوى إلى المحكمة بصحيفة تودع لدى المحكمة المختصة." },
  { sid: "S2", kind: "law", title: "نظام الإثبات", text: "على المدعي أن يثبت ما يدعيه." },
];
const pkg = (input: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  v: 1, run_id: RUN_ID, tool: "legal-drafter", class: "job", model_tier: "deep",
  actor: { role: "lawyer", practice_kind: "advocate", display_name: null },
  input, sources: SOURCES, history: [], files: [], respond: { mode: "callback", callback_url: "https://example.invalid/cb" }, ...extra,
});
const DRAFT_INPUT = {
  phase: "draft", kind: "appeal", client_role: "plaintiff", facts: "وقائع [S1] مؤكدة",
  issues: [{ title: "الاختصاص", detail: "تفصيل" }], defenses: [{ title: "دفع", basis: "سند [S2]", issue: 1 }], requests: ["إلغاء الحكم"],
};
const MEMO = {
  title: "لائحة اعتراض", requests: ["إلغاء الحكم"], cited: [{ law: "نظام المرافعات الشرعية", article: 1, as_written: "x" }],
  sections: [{ heading: "الوقائع", body: "نص الوقائع [S1]" }, { heading: "الأسانيد", body: "نص الأسانيد [S2]" }],
};

const wf = toLegalDrafterV2Workflow() as { name: string; nodes: Node[]; connections: Record<string, any>; settings: Record<string, unknown> };
const codeOf = (name: string) => wf.nodes.find((n) => n.name === name)!.parameters.jsCode as string;

/** Drives the loop. `reply(stage, content)` is the fake model; null = the model fails. */
function run(
  body: Record<string, any>,
  reply: Reply,
  first: Record<string, any> = { body },
  binary?: Record<string, unknown>,
  meta?: (stage: string) => Record<string, unknown> | undefined,
  spy?: (json: Record<string, any>) => void,
  raw?: (stage: string, text: string) => Record<string, unknown>,
) {
  let lastNext: Item | null = null;
  const log: { stage: string; content: string; model: string; step: string; done: any }[] = [];
  const $ = (name: string) => {
    if (name === "Webhook") return { first: () => ({ json: { body } }) };
    if (name === "Next stage") return { last: () => lastNext! };
    throw new Error("unexpected node " + name);
  };
  let item: Item = { json: first, ...(binary ? { binary } : {}) };
  for (let guard = 0; guard < 12; guard++) {
    const next = new Function("$", "$json", "$input", codeOf("Next stage"))($, item.json, { first: () => item, all: () => [item] }) as Item[];
    const n = next[0];
    if (n.json.status) return { final: n.json, log, next: n };
    lastNext = n;
    spy?.(n.json);
    log.push({ stage: n.json.stage, content: n.json.content, model: n.json.model, step: n.json.step, done: n.json.done });
    const text = reply(n.json.stage, n.json.content);
    const absorbIn = text === null ? { error: "Service unavailable" } : raw ? raw(n.json.stage, text) : { output: text, ...(meta?.(n.json.stage) ?? {}) };
    if (text === null) return { final: runCode(CODE.modelError, body, absorbIn, $)[0].json, log, next: n };
    item = runCode(ABSORB_CODE, body, absorbIn, $)[0];
    if (item.json.status) return { final: item.json, log, next: n };
  }
  throw new Error("loop did not end");
}
function runCode(code: string, body: Record<string, any>, json: Record<string, unknown>, $?: any): Item[] {
  const dollar = $ ?? ((name: string) => ({ first: () => ({ json: { body } }) }));
  return new Function("$", "$json", "$input", code)(dollar, json, { all: () => [{ json }], first: () => ({ json }) }) as Item[];
}

const j = (o: unknown) => JSON.stringify(o);
const good: Reply = (stage) => {
  if (stage === "write") return j(MEMO);
  if (stage === "extraction") return j({ items: [{ sid: "S1", law: "المرافعات", article: 1, verbatim: "تودع لدى المحكمة المختصة", supports: "الوقائع" }], gaps: ["g"], conflicts: [] });
  if (stage === "adversary") return j({ verdict: "ضعيف", findings: [{ severity: "high", where: "الأسانيد", issue: "ثغرة", suggestion: "عالجها" }] });
  if (stage === "refine") return j({ ...MEMO, title: "لائحة منقحة", changes: [{ where: "الأسانيد", what: "أصلحت" }] });
  return j({ text: "نص ناجز مختصر" });
};

test("the workflow is a staging copy: own name and path, inactive, wired into one loop, no secrets", () => {
  assert.equal(wf.name, V2_NAME);
  assert.match(wf.name, /\(staging\)$/);
  const hook = wf.nodes.find((n) => n.name === "Webhook")!;
  assert.equal(hook.parameters.path, V2_PATH);
  assert.equal(V2_PATH, "nzamy-ai/legal-drafter-v2");
  assert.equal(hook.parameters.authentication, "headerAuth");
  assert.equal(hook.parameters.responseMode, "responseNode");
  assert.notEqual(V2_PATH, AI_TOOLS["legal-drafter"].n8nPath, "L14 keeps its own path");
  assert.ok(!AI_WORKFLOWS.some((d: { path: string }) => d.path === V2_PATH), "not in the registry-mirroring list");
  const ids = AI_WORKFLOWS.map((d: { webhookId: string }) => d.webhookId);
  assert.ok(!ids.includes(hook.webhookId), "its webhook id is its own");
  assert.equal((wf as Record<string, unknown>).active, undefined, "imported inactive");
  const names = new Set(wf.nodes.map((n) => n.name));
  assert.equal(names.size, wf.nodes.length);
  for (const [from, c] of Object.entries(wf.connections)) {
    assert.ok(names.has(from), from);
    for (const outs of Object.values(c as Record<string, any[][]>)) for (const o of outs) for (const l of o) assert.ok(names.has(l.node), `${from} → ${l.node}`);
  }
  assert.deepEqual(wf.connections.Absorb.main[0].map((l: { node: string }) => l.node), ["Next stage"], "the loop closes on Next stage");
  assert.deepEqual(wf.connections["Final?"].main[0].map((l: { node: string }) => l.node), ["Callback"]);
  assert.equal(wf.connections.Model, undefined, "no Agent sub-node: each call keeps the model's raw reply, so its tokens are counted");
  const write = wf.nodes.find((n) => n.name === "Write")!;
  assert.equal(write.onError, "continueErrorOutput");
  assert.equal(wf.connections.Write.main.length, 2);
  for (const n of wf.nodes) for (const c of Object.values(n.credentials ?? {}) as { id: string }[]) {
    assert.ok([CREDENTIALS.inbound.id, CREDENTIALS.callback.id, CREDENTIALS.gemini.id, CREDENTIALS.anthropic.id].includes(c.id), n.name);
  }
  // The direct Gemini call, as the other tools (owner ١٥٦) and as the workflow published on 10 Dec.
  assert.equal(write.type, MODEL.type);
  assert.equal(write.parameters.simplify, false);
  const text = readFileSync(new URL("../../../n8n/ai/legal-drafter-v2.json", import.meta.url), "utf8");
  assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(wf)), "the exported file is current (run scripts/n8n-ai-export.mjs)");
  assert.ok(!/(sk-|AIza|eyJ|Bearer |api[_-]?key["']?\s*:)/i.test(text), "no key or token in the export");
  assert.ok(!text.includes("N8N_API_KEY"));
});

test("the system message has no braces, and a TEMP stand-in exists for every post-draft stage", () => {
  const out = run(pkg(DRAFT_INPUT), good);
  assert.ok(!/[{}]/.test(out.next.json.system));
  assert.deepEqual(Object.keys(TEMP_PROMPTS).sort(), ["intake", ...V2_STAGES].sort());
});

test("issues and section phases: one stage, the L14 prompt and the output untouched", () => {
  const issues = { phase: "issues", kind: "claim", facts: "وقائع", requests: ["طلب"] };
  const out = run(pkg(issues), () => j({ facts_summary: "ملخص", issues: [], defenses: [], requests: [], missing: [], cited: [] }));
  assert.equal(out.log.length, 1);
  assert.match(out.log[0].content, /المرحلة الأولى: لا تكتب المذكرة بعد/);
  assert.equal(out.final.status, "succeeded");
  assert.equal(out.final.output.facts_summary, "ملخص");
  assert.equal(out.final.output.lawyer_notes, undefined);
  const sec = { phase: "section", kind: "claim", section_index: 0, instruction: "اختصر", section: { heading: "ع", body: "ن" } };
  const s = run(pkg(sec), () => j({ heading: "ع", body: "جديد [S1]", cited: [] }));
  assert.equal(s.log.length, 1);
  assert.match(s.log[0].content, /مرحلة تعديل قسم/);
  assert.deepEqual(s.final.citations, ["S1"]);
});

test("draft: write → extraction → adversary → refine → najiz, same memo shape plus a separate lawyer_notes", () => {
  const body = pkg(DRAFT_INPUT, { prompts: { draft: "نص برومبت النوع للاستئناف", extraction: "نص الاستخراج", adversary: "نص الفاحص", refine: "نص المنقح", najiz: "نص ناجز" } });
  const out = run(body, good);
  assert.deepEqual(out.log.map((l) => l.stage), ["write", "extraction", "adversary", "refine", "najiz"]);
  assert.deepEqual(out.log.map((l) => l.step), ["drafting", "drafting", "reviewing", "reviewing", "reviewing"]);
  const [w, e, a, r, n] = out.log.map((l) => l.content);
  assert.ok(w.startsWith("نص برومبت النوع للاستئناف"));
  assert.match(w, /الشكل: \{"title":""/, "the app's shape is still demanded");
  assert.ok(e.startsWith("نص الاستخراج") && a.startsWith("نص الفاحص") && r.startsWith("نص المنقح") && n.startsWith("نص ناجز"));
  assert.match(a, /<memo>/);
  assert.match(a, /الأسانيد/);
  assert.match(r, /ملاحظات الفاحص العدائي/);
  assert.match(r, /تقرير الاستخراج/);
  assert.match(n, /<memo_text>/);
  const f = out.final;
  assert.equal(f.status, "succeeded");
  assert.equal(f.output.title, "لائحة منقحة", "the refined memo is the memo");
  assert.deepEqual(Object.keys(f.output).filter((k) => ["title", "sections", "requests", "cited"].includes(k)), ["title", "sections", "requests", "cited"]);
  assert.deepEqual(f.output.requests, MEMO.requests);
  assert.equal(f.output.changes, undefined, "the refiner's change list is a note, not memo text");
  assert.equal(f.output.lawyer_notes.adversary.findings[0].severity, "high");
  assert.equal(f.output.lawyer_notes.extraction.items[0].verified, true);
  assert.equal(f.output.lawyer_notes.refine.changes.length, 1);
  assert.equal(f.output.lawyer_notes.refine.requests_changed, false);
  assert.deepEqual(f.output.lawyer_notes.engine.prompts, { write: "body", extraction: "body", adversary: "body", refine: "body", najiz: "body" });
  assert.equal(f.output.najiz.text, "نص ناجز مختصر");
  assert.deepEqual(f.citations, ["S1", "S2"]);
  assert.equal(f.usage.model, MODEL.modelName);
  assert.ok(!j(f).includes("نص الفاحص"), "no prompt text in the result");
  // The app's current validator for a draft keeps the memo and ignores the extras.
  const checked = AI_TOOLS["legal-drafter"].validateOutput!(f.output, { phase: "draft", kind: "appeal" });
  assert.ok(checked && (checked as Record<string, unknown>).title === "لائحة منقحة");
});

test("without the owner's texts the TEMP stand-ins run and the result says so", () => {
  const out = run(pkg(DRAFT_INPUT), good);
  assert.deepEqual(out.final.output.lawyer_notes.engine.prompts, { write: "built-in", extraction: "temp", adversary: "temp", refine: "temp", najiz: "temp" });
  assert.ok(out.log[1].content.startsWith(TEMP_PROMPTS.extraction));
  assert.match(out.log[0].content, /المرحلة الثانية: اكتب نص لائحة اعتراض بالاستئناف/, "the L14 wording when no type prompt came");
});

test("input.stages narrows the post-draft stages; a non-draft phase never runs them", () => {
  const out = run(pkg({ ...DRAFT_INPUT, stages: ["adversary", "bogus"] }), good);
  assert.deepEqual(out.log.map((l) => l.stage), ["write", "adversary"]);
  assert.equal(out.final.output.title, "لائحة اعتراض", "no refine, so the draft stands");
  assert.equal(out.final.output.najiz, undefined);
});

test("the adversary is read-only: its reply never reaches the memo", () => {
  const sneaky: Reply = (s, c) => (s === "adversary" ? j({ verdict: "x", findings: [], title: "عنوان مخترق", sections: [{ heading: "h", body: "b" }, { heading: "h2", body: "b2" }] }) : good(s, c));
  const out = run(pkg({ ...DRAFT_INPUT, stages: ["adversary"] }), sneaky);
  assert.equal(out.final.output.title, MEMO.title);
  assert.deepEqual(out.final.output.sections, MEMO.sections);
});

test("extraction keeps only sources that were sent and marks a quote that is not in its source", () => {
  const rep: Reply = (s, c) => (s === "extraction"
    ? j({ items: [
      { sid: "S9", law: "ليس مرسلاً", article: 1, verbatim: "عبارة", supports: "" },
      { sid: "S2", law: "الإثبات", article: 1, verbatim: "عبارة مخترعة لا وجود لها", supports: "" },
      { sid: "S2", law: "الإثبات", article: 1, verbatim: "على المدعي  أن يثبت ما يدعيه", supports: "" },
    ], gaps: [], conflicts: [] })
    : good(s, c));
  const x = run(pkg({ ...DRAFT_INPUT, stages: ["extraction"] }), rep).final.output.lawyer_notes.extraction;
  assert.equal(x.dropped, 1);
  assert.deepEqual(x.items.map((i: { verified: boolean }) => i.verified), [false, true]);
});

test("a failing stage fails the run (full refund) naming the stage; on_stage_error=skip lets a later stage be skipped, never the write", () => {
  const bad: Reply = (s, c) => (s === "adversary" ? "ليس JSON" : good(s, c));
  const strict = run(pkg(DRAFT_INPUT), bad).final;
  assert.equal(strict.status, "failed");
  assert.equal(strict.error.code, "schema_invalid");
  assert.match(strict.error.message, /^adversary:/);
  const soft = run(pkg({ ...DRAFT_INPUT, on_stage_error: "skip" }), bad).final;
  assert.equal(soft.status, "succeeded");
  assert.equal(soft.output.lawyer_notes.adversary, null);
  assert.deepEqual(soft.output.lawyer_notes.skipped.map((x: { stage: string }) => x.stage), ["adversary"]);
  const noWrite = run(pkg({ ...DRAFT_INPUT, on_stage_error: "skip" }), (s, c) => (s === "write" ? "ليس JSON" : good(s, c))).final;
  assert.equal(noWrite.status, "failed");
  const notMemo = run(pkg(DRAFT_INPUT), (s, c) => (s === "write" ? j({ title: "t", sections: [] , requests: [] }) : good(s, c))).final;
  assert.equal(notMemo.status, "failed", "a draft that is not a memo stops before the paid stages");
});

test("a model failure answers the app with a failed body", () => {
  const out = run(pkg(DRAFT_INPUT), (s, c) => (s === "refine" ? null : good(s, c)));
  assert.equal(out.final.status, "failed");
  assert.equal(out.final.error.code, "model_error");
});

test("a refined memo that is not a memo keeps the draft when skipping; najiz markers and the 9,000 limit are reported", () => {
  const rep: Reply = (s, c) => {
    if (s === "refine") return j({ title: "", sections: [], requests: [] });
    if (s === "najiz") return j({ text: "x".repeat(NAJIZ_MAX_CHARS + 1) });
    return good(s, c);
  };
  const out = run(pkg({ ...DRAFT_INPUT, on_stage_error: "skip" }), rep).final;
  assert.equal(out.output.title, MEMO.title);
  assert.equal(out.output.lawyer_notes.refine, null);
  assert.equal(out.output.najiz.over_limit, true);
  const withMark = { ...MEMO, sections: [{ heading: "ع", body: "[يحتاج تحقق] مبلغ" }, MEMO.sections[1]] };
  const kept = run(pkg({ ...DRAFT_INPUT, stages: ["najiz"] }), (s, c) => (s === "write" ? j(withMark) : s === "najiz" ? j({ text: "مختصر" }) : good(s, c))).final;
  assert.equal(kept.output.najiz.markers_kept, false);
});

test("a result that repeats a stage prompt is refused", () => {
  const prompt = "برومبت المالك السري ".repeat(8);
  const out = run(pkg(DRAFT_INPUT, { prompts: { refine: prompt } }), (s, c) => (s === "refine" ? j({ ...MEMO, sections: [{ heading: "ع", body: prompt }, MEMO.sections[1]] }) : good(s, c))).final;
  assert.equal(out.status, "failed");
  assert.equal(out.error.code, "prompt_leak");
});

test("body.models picks one stage's model; anything that is not a model id is ignored", () => {
  const out = run(pkg(DRAFT_INPUT, { models: { refine: "gemini-3.5-pro", najiz: "x; drop table", write: "models/gemini-3.1-flash-lite" } }), good);
  const D = MODEL.modelName;
  assert.deepEqual(out.log.map((l) => l.model), ["models/gemini-3.1-flash-lite", D, D, "models/gemini-3.5-pro", D]);
  assert.equal(out.final.usage.model, `models/gemini-3.1-flash-lite,${D},models/gemini-3.5-pro`);
});

test("models.draft is accepted as the write stage's model (ai_prompts calls that stage draft)", () => {
  const out = run(pkg(DRAFT_INPUT, { models: { draft: "gemini-3.5-pro" } }), good);
  assert.equal(out.log[0].model, "models/gemini-3.5-pro");
  assert.equal(out.log[1].model, MODEL.modelName);
});

test("files: Prepare passes binaries on, and only the first write stage reads them with Gemini", () => {
  const body = pkg(DRAFT_INPUT, { files: [{ url: "https://example.invalid/a.pdf", name: "a.pdf", mime: "application/pdf" }] });
  const prep = runCode(CODE.prepare, body, { binary: undefined }, undefined);
  assert.equal(prep[0].json.ready, false, "no binary downloaded: download_failed");
  assert.equal(prep[0].json.result.error.code, "download_failed");
  const $ = (n: string) => ({ first: () => ({ json: { body } }) });
  const ok = new Function("$", "$json", "$input", CODE.prepare)($, {}, { all: () => [{ json: {}, binary: { data: { id: 1 } } }] }) as Item[];
  assert.equal(ok[0].json.ready, true);
  const out = run(body, good, ok[0].json, ok[0].binary);
  assert.equal(out.log[0].stage, "write");
  assert.equal(out.log.length, 5);
  // The first Next stage item asked for Gemini's document read; the later ones did not.
  const w = new Function("$", "$json", "$input", codeOf("Next stage"))(
    (n: string) => (n === "Webhook" ? { first: () => ({ json: { body } }) } : { last: () => ({}) }), ok[0].json, { first: () => ok[0] },
  ) as Item[];
  assert.equal(w[0].json.read, true);
  assert.equal(w[0].json.fields, "file0");
  assert.ok(w[0].binary);
  assert.match(w[0].json.prompt, /المرحلة الثانية/);
});

test("the Read? / Write split and the progress steps use only the app's three step names", () => {
  const p = wf.nodes.find((n) => n.name === "Progress · stage")!;
  assert.match(p.parameters.jsonBody, /step: \$json\.step/);
  assert.equal(p.onError, "continueRegularOutput");
  const out = run(pkg(DRAFT_INPUT), good);
  for (const l of out.log) assert.ok(["reading", "drafting", "reviewing"].includes(l.step));
});

test("prices the app charges for the pleadings (draftKinds.ts), for the staging doc to quote", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(DRAFT_KINDS).map(([k, v]) => [k, v.price])),
    { claim: 200, reply: 500, rejoinder: 500, supplementary: 500, closing: 500, appeal: 800, cassation: 1500, petition: 1500 },
  );
});

test("each finished stage's output rides the next progress call; the Progress node sends it as stage_done", () => {
  const r = run(pkg(DRAFT_INPUT), good);
  assert.equal(r.log[0].done, null);
  assert.deepEqual(r.log.slice(1).map((l) => l.done.stage), ["write", "extraction", "adversary", "refine"]);
  assert.equal(r.log[1].done.output.title, MEMO.title);
  assert.equal(r.log[2].done.output.items[0].sid, "S1");
  assert.equal(r.log[4].done.output.memo.title, "لائحة منقحة");
  const progress = wf.nodes.find((n) => n.name === "Progress · stage")!;
  assert.ok(progress.parameters.jsonBody.includes("stage_done: $json.done"));
});

test("deadline guard: with too little time left the later stages are skipped as «deadline» and the run closes with what was done", () => {
  const body = pkg(DRAFT_INPUT, { deadline_at: new Date(Date.now() + 60_000).toISOString() });
  const r = run(body, good);
  assert.deepEqual(r.log.map((l) => l.stage), ["write"]);
  assert.equal(r.final.status, "succeeded");
  assert.deepEqual(r.final.output.lawyer_notes.skipped.map((x: any) => [x.stage, x.reason]), V2_STAGES.map((s) => [s, "deadline"]));
  assert.equal(r.final.output.title, MEMO.title);
});

test("deadline guard: plenty of time (or no deadline) changes nothing", () => {
  const far = run(pkg(DRAFT_INPUT, { deadline_at: new Date(Date.now() + 3_600_000).toISOString() }), good);
  assert.equal(far.log.length, 5);
  assert.equal(far.final.output.lawyer_notes.skipped.length, 0);
});

test("intake (opt-in): runs first, its brief feeds the write stage, notes carry it, files are read by intake only", () => {
  const body = pkg({ ...DRAFT_INPUT, stages: ["intake"] });
  const seen: string[] = [];
  const r = run(body, (stage, content) => {
    seen.push(stage);
    if (stage === "intake") return j({ brief: "عصارة القضية", facts: ["واقعة"] });
    if (stage === "write") assert.match(content, /<case_brief>\nعصارة القضية\n<\/case_brief>/);
    return good(stage, content);
  });
  assert.deepEqual(seen, ["intake", "write"]);
  assert.equal(r.final.status, "succeeded");
  assert.equal(r.final.output.lawyer_notes.intake.brief, "عصارة القضية");
  assert.equal(r.log[0].step, "reading");
  assert.equal(r.log[0].done, null);
  assert.equal(r.log[1].done.stage, "intake");
  // not asked for: the default pipeline has no intake
  assert.ok(!run(pkg(DRAFT_INPUT), good).log.some((l) => l.stage === "intake"));
});

test("l27 P0 (owner item ٢): files only, no typed facts — the write stage takes the facts from the intake brief, never an empty «»", () => {
  const { issues: _i, defenses: _d, requests: _r, ...rest } = DRAFT_INPUT;
  const body = pkg({ ...rest, facts: "", stages: ["intake", "extraction"] });
  let write = "";
  const r = run(body, (stage, content) => {
    if (stage === "intake") return j({ brief: "عصارة القضية من الملف", facts: ["واقعة"] });
    if (stage === "write") write = content;
    return good(stage, content);
  });
  assert.equal(r.final.status, "succeeded");
  assert.ok(!write.includes("الوقائع كما أكّدها المحامي: «»"), "no empty facts line");
  assert.match(write, /لم يكتب المحامي الوقائع: خذها من <case_brief>/);
  assert.ok(write.includes(["<case_brief>", "عصارة القضية من الملف", "</case_brief>"].join("\n")), "the brief is in the write stage");
});

test("intake failing fails the run (it is never skipped); the deadline guard does not skip write after intake", () => {
  const body = pkg({ ...DRAFT_INPUT, stages: ["intake"], on_stage_error: "skip" });
  const bad = run(body, (s, c) => (s === "intake" ? j({ brief: "" }) : good(s, c)));
  assert.equal(bad.final.status, "failed");
  const late = run(pkg({ ...DRAFT_INPUT, stages: ["intake", "refine"] }, { deadline_at: new Date(Date.now() + 1000).toISOString() }), (s, c) => (s === "intake" ? j({ brief: "ع" }) : good(s, c)));
  assert.equal(late.final.status, "succeeded");
  assert.deepEqual(late.log.map((l) => l.stage), ["intake", "write"]);
  assert.deepEqual(late.final.output.lawyer_notes.skipped.map((x: any) => x.stage), ["refine"]);
});

test("model_tier + tier_models: a tier sets the default model for every stage; models[stage] still wins; unknown tier → built-in", () => {
  const body = pkg(DRAFT_INPUT, { tier_models: { deep: "gemini-long-1", fast: "gemini-fast-1" }, models: { najiz: "gemini-fast-1" } });
  const r = run(body, good);
  assert.deepEqual(r.log.map((l) => l.model), ["models/gemini-long-1", "models/gemini-long-1", "models/gemini-long-1", "models/gemini-long-1", "models/gemini-fast-1"]);
  assert.equal(r.final.output.lawyer_notes.engine.tier, "deep");
  const none = run(pkg(DRAFT_INPUT, { tier_models: { fast: "gemini-fast-1" } }), good);
  assert.ok(none.log.every((l) => l.model === MODEL.modelName));
});

// ── l21 (batch l21, staging/sayegh-v2) ───────────────────────────────────────

test("l21 T11: the admin's model (the app's «model») is every stage's default; models[stage] and tier_models still win; a bad one is ignored", () => {
  const PRO = "models/gemini-3.5-pro";
  const admin = run(pkg(DRAFT_INPUT, { model: PRO }), good);
  assert.deepEqual(admin.log.map((l) => l.model), [PRO, PRO, PRO, PRO, PRO]);
  const staged = run(pkg(DRAFT_INPUT, { model: PRO, models: { najiz: "gemini-3.1-flash-lite" } }), good);
  assert.equal(staged.log[4].model, "models/gemini-3.1-flash-lite", "models[stage] beats the admin's model");
  const tier = run(pkg(DRAFT_INPUT, { model: PRO, model_tier: "deep", tier_models: { deep: "gemini-3.1-flash-lite" } }), good);
  assert.equal(tier.log[0].model, "models/gemini-3.1-flash-lite", "tier_models beats the admin's model");
  for (const bad of ["x; drop table", "models/gpt-x", "claude-haiku-5-5", "gemini-3.5-pro", 7]) {
    const r = run(pkg(DRAFT_INPUT, { model: bad }), good);
    assert.equal(r.log[0].model, MODEL.modelName, String(bad));
  }
  // NEGATIVE CONTROL: without l21's «sent» fallback the first assert reads MODEL.modelName.
});

test("l21 T12: each stage's model and tokens ride usage.stages, and the totals are their sum", () => {
  const um = (stage: string) => ({ usageMetadata: { promptTokenCount: stage === "write" ? 1000 : 100, candidatesTokenCount: 10, thoughtsTokenCount: 5, cachedContentTokenCount: stage === "refine" ? 40 : 0 } });
  const out = run(pkg(DRAFT_INPUT, { models: { refine: "gemini-3.5-pro" } }), good, undefined, undefined, um);
  const u = out.final.usage;
  assert.deepEqual(u.stages.map((s: any) => s.stage), ["write", "extraction", "adversary", "refine", "najiz"]);
  assert.equal(u.stages[3].model, "models/gemini-3.5-pro");
  assert.equal(u.stages[0].input_tokens, 1000);
  assert.equal(u.stages[0].output_tokens, 15, "thinking tokens are billed as output");
  assert.equal(u.input_tokens, 1000 + 4 * 100);
  assert.equal(u.output_tokens, 5 * 15);
  assert.equal(u.cache_read_tokens, 40);
  // a reply with no counts: the stages are listed with 0, honestly
  const bare = run(pkg(DRAFT_INPUT), good);
  assert.equal(bare.final.usage.input_tokens, 0);
  assert.equal(bare.final.usage.stages.length, 5);
});

test("l21 T09: the workflow marks a memo with [....] or [يحتاج تحقق] not court-ready; citations are not blanks", () => {
  const clean = run(pkg(DRAFT_INPUT), good);
  assert.equal(clean.final.output.court_ready, true);
  const blank: Reply = (stage, content) =>
    stage === "refine" ? j({ ...MEMO, requests: ["إلزامه بمبلغ [....]"], changes: [] }) : good(stage, content);
  assert.equal(run(pkg(DRAFT_INPUT), blank).final.output.court_ready, false);
  const najizCheck: Reply = (stage, content) => (stage === "najiz" ? j({ text: "نسخة [يحتاج تحقق]" }) : good(stage, content));
  assert.equal(run(pkg(DRAFT_INPUT), najizCheck).final.output.court_ready, false);
  // a [....] inside the lawyer's internal notes does not block the memo
  const notes: Reply = (stage, content) => (stage === "adversary" ? j({ verdict: "انظر [....]", findings: [] }) : good(stage, content));
  assert.equal(run(pkg(DRAFT_INPUT), notes).final.output.court_ready, true);
});

// ── l26: what the app's sayegh-v2 input makes the workflow do ───────────────
// The studio in /ai/draft sends AI_TOOLS["sayegh-v2"].validateInput's output as `input`.
// Before l26 it carried no phase, and the workflow ran the analysis prompt alone (one stage).

test("l26: the app's sayegh-v2 input runs the five stages, and intake first when files are attached", () => {
  const check = (extra: Record<string, unknown>) => {
    const v = AI_TOOLS["sayegh-v2"].validateInput({ kind: "appeal", client_role: "plaintiff", facts: "وقائع القضية كما رواها المحامي بالتفصيل الكافي", ...extra });
    assert.ok(v.ok, JSON.stringify(extra));
    const r = run(pkg(v.ok ? v.input : {}), (s, c) => (s === "intake" ? j({ brief: "عصارة", facts: ["واقعة"] }) : good(s, c)));
    assert.equal(r.final.status, "succeeded", JSON.stringify(extra));
    return r.log.map((l) => l.stage);
  };
  assert.deepEqual(check({}), ["write", ...V2_STAGES]);
  assert.deepEqual(check({ intake: true }), ["intake", "write", ...V2_STAGES]);
  assert.deepEqual(check({ stage: "draft", intake: true }), ["intake", "write"]);
  assert.deepEqual(check({ stage: "draft" }), ["write"]);
});

// The app's input forces phase "draft" but carries no issues / defenses / requests (the
// studio has no analysis step). The L14 draft task then said «build only on the approved
// defences» over an empty list; with nothing approved those lines give way to one
// instruction to build them from the facts and <sources>.
test("l26: no approved lists → the write prompt builds the issues, grounds and requests from the facts and <sources>", () => {
  const APPROVED_ONLY = [
    /المسائل التي أكّدها المحامي/,
    /الدفوع والأسانيد التي اعتمدها المحامي؛ ابنِ عليها وحدها/,
    /اكتب ما تقتضيه الدفوع المعتمدة وحدها/,
  ];
  const BUILD = "لم يعتمد المحامي مسائل ولا دفوعاً ولا طلبات بعد: استخلص المسائل محل النزاع من الوقائع، وابنِ الأسانيد والدفوع لموكّله على الوقائع وعلى النصوص في <sources> وحدها، ثم اكتب الطلبات التي تقتضيها تلك الأسانيد، بلا مبالغ لم تُذكر.";
  const writePrompt = (body: Record<string, any>) => {
    const w = run(body, good).log[0];
    assert.equal(w.stage, "write");
    return w.content;
  };
  const v = AI_TOOLS["sayegh-v2"].validateInput({ kind: "appeal", client_role: "plaintiff", facts: "وقائع القضية كما رواها المحامي بالتفصيل الكافي" });
  assert.ok(v.ok);
  const appInput = v.ok ? v.input : {};
  for (const [label, body] of [
    ["the app's input", pkg(appInput)],
    ["the app's input under the owner's type prompt", pkg(appInput, { prompts: { draft: "نص برومبت النوع" } })],
    ["explicit empty lists", pkg({ ...DRAFT_INPUT, issues: [], defenses: [], requests: [] })],
  ] as const) {
    const p = writePrompt(body);
    for (const re of APPROVED_ONLY) assert.doesNotMatch(p, re, `${label}: ${re}`);
    assert.ok(p.includes(BUILD), `${label}: the build instruction`);
    assert.match(p, /^الوقائع كما أكّدها المحامي: «/m, `${label}: the facts line stays`);
    assert.match(p, /^الشكل: \{"title":""/m, `${label}: the shape stays`);
  }
  // approved lists → today's lines, untouched, and no build instruction
  const old = writePrompt(pkg(DRAFT_INPUT));
  assert.ok(old.includes("المسائل التي أكّدها المحامي:\n1. الاختصاص — تفصيل"));
  assert.ok(old.includes("الدفوع والأسانيد التي اعتمدها المحامي؛ ابنِ عليها وحدها ولا تضف دفعاً لم يعتمده:\n1. دفع — سند [S2]"));
  assert.ok(old.includes("الطلبات كما حددها المحامي؛ لا تضف طلباً ولا تحذف طلباً ولا تغيّر مبلغاً:\n1. إلغاء الحكم"));
  assert.ok(!old.includes(BUILD));
  // approved defences without requests → today's fallback line, no build instruction
  const noReq = writePrompt(pkg({ ...DRAFT_INPUT, requests: [] }));
  assert.match(noReq, /لم يحدد المحامي طلبات: اكتب ما تقتضيه الدفوع المعتمدة وحدها، بلا مبالغ لم تُذكر\./);
  assert.ok(!noReq.includes(BUILD));
  // the exported file carries the same code (what the user imports)
  const exported = JSON.parse(readFileSync(new URL("../../../n8n/ai/legal-drafter-v2.json", import.meta.url), "utf8")) as { nodes: Node[] };
  assert.ok((exported.nodes.find((n) => n.name === "Next stage")!.parameters.jsCode as string).includes(BUILD));
});

// ── 20 Dec 2026: v2 on Claude, and what the files say fills the memo ────────
// Until now «Next stage» took only Gemini names from the app's `model`, so v2 alone stayed on
// Gemini flash-lite while the setting (and every other tool) was on Claude.

const HAIKU = "models/claude-haiku-5-5";
const nodeOf = (name: string) => wf.nodes.find((n) => n.name === name)!;
const CASE = {
  plaintiff_name: "سالم بن ناصر التجريبي", defendant_name: "أمانة المنطقة التجريبية", court: "المحكمة الإدارية بالمدينة التجريبية",
  case_number: "1234", judgment_number: "88", judgment_date: "1447/03/05هـ", ruling: "رفض الدعوى", reasons: "أسباب الحكم كما وردت",
};

test("20 Dec: a Claude model from the app runs every stage on Claude, with the stage's own request", () => {
  const items: Record<string, any>[] = [];
  const rep: Reply = (s, c) => good(s, c);
  const body = pkg(DRAFT_INPUT, { model: HAIKU });
  const out = run(body, rep, undefined, undefined, undefined, (json) => items.push(json));
  assert.deepEqual(out.log.map((l) => l.model), [HAIKU, HAIKU, HAIKU, HAIKU, HAIKU]);
  for (const it of items) {
    const c = it.claude;
    assert.equal(c.model, "claude-haiku-5-5", it.stage);
    assert.equal(c.system, it.system);
    assert.deepEqual(c.messages, [{ role: "user", content: it.content }]);
    assert.ok(c.max_tokens >= 24000 && c.max_tokens <= 64000, `${it.stage}: room for the answer and the thinking`);
    assert.equal(c.temperature, undefined, "Claude 5.5 refuses a temperature");
    assert.equal(c.thinking, undefined);
    assert.ok(["medium", "high"].includes(c.output_config.effort));
    const f = c.output_config.format;
    assert.equal(f.type, "json_schema", `${it.stage}: the answer's shape is fixed`);
    const walk = (s: any): void => {
      if (s.type === "object") {
        assert.equal(s.additionalProperties, false);
        assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
        Object.values(s.properties).forEach(walk);
      }
      if (s.type === "array") walk(s.items);
      for (const k of ["minLength", "maxLength", "minimum", "maximum", "maxItems", "oneOf"]) assert.equal(s[k], undefined, `${k} is refused by the API`);
    };
    walk(f.schema);
  }
  // NEGATIVE CONTROL: a Gemini model gets no Claude request.
  const gem: Record<string, any>[] = [];
  run(pkg(DRAFT_INPUT), rep, undefined, undefined, undefined, (json) => gem.push(json));
  assert.ok(gem.every((g) => g.claude === undefined));
});

test("20 Dec: one stage may run on another model; a stage that returns one section or the analysis keeps its own shape", () => {
  const out = run(pkg(DRAFT_INPUT, { model: HAIKU, models: { draft: "claude-sonnet-5-5", najiz: "gemini-3.5-flash-lite" } }), good);
  assert.deepEqual(out.log.map((l) => l.model), ["models/claude-sonnet-5-5", HAIKU, HAIKU, HAIKU, "models/gemini-3.5-flash-lite"]);
  const items: Record<string, any>[] = [];
  run(pkg({ phase: "issues", kind: "claim", facts: "وقائع" }, { model: HAIKU }), () => j({ facts_summary: "م", issues: [], defenses: [], requests: [], missing: [], cited: [] }), undefined, undefined, undefined, (json) => items.push(json));
  assert.equal(items[0].claude.output_config.format, undefined, "only the memo's stages have a fixed shape here");
});

test("20 Dec: both calls are switched by the stage's own model, and each side ends the same way", () => {
  for (const name of ["Read", "Write"]) {
    const sw = nodeOf(`Claude? · ${name}`);
    assert.equal(sw.parameters.conditions.conditions[0].leftValue, "={{ String($json.model || '').startsWith('models/claude-') }}", name);
    const [yes, no] = wf.connections[sw.name].main.map((o: { node: string }[]) => o.map((l) => l.node));
    assert.deepEqual(no, [name]);
    assert.deepEqual(yes, name === "Read" ? ["Claude files · Read"] : ["Write (Claude)"]);
    const twin = nodeOf(`${name} (Claude)`);
    assert.equal(twin.parameters.url, "https://api.anthropic.com/v1/messages");
    assert.equal(twin.parameters.jsonBody, "={{ JSON.stringify($json.claude) }}");
    assert.equal(twin.credentials.httpHeaderAuth.id, CREDENTIALS.anthropic.id);
    assert.equal(twin.onError, "continueErrorOutput");
    assert.deepEqual([twin.retryOnFail, twin.maxTries, twin.waitBetweenTries], [true, 2, 3000]);
    assert.deepEqual(wf.connections[twin.name], wf.connections[name]);
    assert.deepEqual(wf.connections[name].main.map((o: { node: string }[]) => o[0].node), ["Absorb", "Model error"]);
    assert.equal(nodeOf(name).parameters.modelId.value, "={{ $json.model }}");
  }
  assert.deepEqual(wf.connections["Read?"].main.map((o: { node: string }[]) => o[0].node), ["Claude? · Read", "Claude? · Write"]);
  assert.deepEqual(wf.connections["Claude files · Read"].main.map((o: { node: string }[]) => o[0].node), ["Read (Claude)", "Model error"]);
});

test("20 Dec: the files go to Claude as blocks before the stage's own text, and the rest of the request is the stage's", async () => {
  const body = pkg(DRAFT_INPUT, { model: HAIKU, files: [{ url: "https://example.invalid/a", name: "حكم.pdf", mime: "application/pdf" }, { url: "https://example.invalid/b", name: "ص.jpg", mime: "image/jpeg" }] });
  const claude = { model: "claude-haiku-5-5", max_tokens: 24000, system: "نظام", messages: [{ role: "user", content: "نص المرحلة" }], output_config: { effort: "medium" } };
  const item = { json: { fields: "file0,file1", prompt: "نص المرحلة", claude }, binary: { file0: { mimeType: "application/octet-stream" }, file1: { mimeType: "image/jpeg" } } };
  const AsyncFn = Object.getPrototypeOf(async () => {}).constructor;
  const fn = new AsyncFn("$", "$json", "$input", nodeOf("Claude files · Read").parameters.jsCode);
  const self = { helpers: { getBinaryDataBuffer: async (_i: number, key: string) => Buffer.from(key) } };
  const out = await fn.call(self, () => ({ first: () => ({ json: { body } }) }), item.json, { first: () => item });
  const sent = out[0].json.claude;
  assert.deepEqual({ ...sent, messages: null }, { ...claude, messages: null });
  const content = sent.messages[0].content;
  assert.deepEqual(content.map((x: { type: string }) => x.type), ["document", "image", "text"]);
  assert.equal(content[0].source.media_type, "application/pdf");
  assert.equal(content[0].title, "حكم.pdf");
  assert.equal(content[2].text, "نص المرحلة");
});

test("20 Dec: a Claude reply is read and counted; a refusal and a cut-off answer are named", () => {
  const claudeReply = (stage: string, text: string) => ({ type: "message", model: "claude-haiku-5-5", stop_reason: "end_turn", content: [{ type: "thinking", thinking: "{\"title\":\"لا\"}" }, { type: "text", text }], usage: { input_tokens: 100, cache_read_input_tokens: 20, output_tokens: stage === "write" ? 50 : 5 } });
  const raw = (edit?: (stage: string, r: any) => any) => (stage: string, text: string) => { const r = claudeReply(stage, text); return edit ? edit(stage, r) : r; };
  const ok = run(pkg(DRAFT_INPUT, { model: HAIKU }), good, undefined, undefined, undefined, undefined, raw());
  assert.equal(ok.final.status, "succeeded", j(ok.final.error));
  assert.equal(ok.final.usage.input_tokens, 5 * 120);
  assert.equal(ok.final.usage.output_tokens, 50 + 4 * 5);
  assert.deepEqual([...new Set(ok.final.usage.stages.map((s: any) => s.model))], [HAIKU]);
  const refused = run(pkg(DRAFT_INPUT, { model: HAIKU }), good, undefined, undefined, undefined, undefined, raw((s, r) => (s === "write" ? { ...r, stop_reason: "refusal" } : r)));
  assert.equal(refused.final.error.code, "model_refused");
  const cut = run(pkg(DRAFT_INPUT, { model: HAIKU }), good, undefined, undefined, undefined, undefined, raw((s, r) => (s === "write" ? { ...r, stop_reason: "max_tokens", content: [{ type: "text", text: "{\"title\":\"لائحة\",\"sections\":[{\"heading\":\"أ\"}" }] } : r)));
  assert.equal(cut.final.error.code, "output_truncated");
});

test("20 Dec: a stage that thinks its whole room away is asked once more with little thinking, then it fails", () => {
  const reply = (stage: string, text: string, cutOff: boolean) => ({
    type: "message", model: "claude-haiku-5-5", stop_reason: cutOff ? "max_tokens" : "end_turn",
    // The first live run: 40,000 tokens of thinking and not one word of the memo.
    content: cutOff ? [{ type: "thinking", thinking: "" }] : [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 7 },
  });
  const calls: { stage: string; effort: string }[] = [];
  const spy = (n: Record<string, any>) => { calls.push({ stage: n.stage, effort: n.claude.output_config.effort }); };
  let cuts = 1;
  const once = run(pkg(DRAFT_INPUT, { model: HAIKU }), good, undefined, undefined, undefined, spy, (s, t) => reply(s, t, s === "write" && cuts-- > 0));
  assert.equal(once.final.status, "succeeded", j(once.final.error));
  assert.deepEqual(calls.slice(0, 3), [{ stage: "write", effort: "medium" }, { stage: "write", effort: "low" }, { stage: "extraction", effort: "medium" }]);
  assert.equal(once.final.usage.stages.length, 6, "both tries are billed, so both are counted");
  assert.equal(once.log[2].done.stage, "write", "the page hears «draft done» once, after the second try");
  assert.equal(once.log[1].done, null);
  calls.length = 0;
  const always = run(pkg(DRAFT_INPUT, { model: HAIKU }), good, undefined, undefined, undefined, spy, (s, t) => reply(s, t, s === "refine"));
  assert.equal(always.final.error.code, "output_truncated");
  assert.equal(calls.filter((c) => c.stage === "refine").length, 2);
});

test("20 Dec: a stage's call ends well inside the run's 20 minutes, its retry included", () => {
  for (const name of ["Read (Claude)", "Write (Claude)"]) {
    const n = wf.nodes.find((x) => x.name === name)! as Node & { maxTries?: number };
    assert.ok((n.parameters.options.timeout as number) * (n.maxTries ?? 1) <= 15 * 60_000, name);
    assert.ok((n.parameters.options.timeout as number) >= 420_000, `${name}: a full answer of a slower model`);
  }
});

test("20 Dec: what the intake stage read from the files fills the names and the judgment in every later stage; what the lawyer typed wins", () => {
  const intake: Reply = (s, c) => (s === "intake" ? j({ brief: "عصارة القضية من الملف", facts: ["تاريخ غير واضح [يحتاج تحقق]"], case: CASE }) : good(s, c));
  const input = { phase: "draft", kind: "appeal", client_role: "plaintiff", facts: "", stages: ["intake", ...V2_STAGES] };
  const out = run(pkg(input), intake);
  assert.equal(out.final.status, "succeeded", j(out.final.error));
  assert.match(out.log[0].content, /"case":\{"plaintiff_name":""/, "the intake stage is asked for them");
  for (const l of out.log.slice(1)) {
    assert.ok(l.content.includes("اسم المدعي: «سالم بن ناصر التجريبي»"), l.stage);
    assert.ok(l.content.includes("اسم المدعى عليه: «أمانة المنطقة التجريبية»"), l.stage);
    assert.ok(l.content.includes("المحكمة مصدرة الحكم: «المحكمة الإدارية بالمدينة التجريبية»"), l.stage);
    assert.ok(l.content.includes("رقم الحكم: «88»") && l.content.includes("رقم القضية: «1234»"), l.stage);
  }
  // The reviewer and the refiner check the memo against the files' facts too.
  for (const s of ["extraction", "adversary", "refine"]) assert.ok(out.log.find((l) => l.stage === s)!.content.includes("عصارة القضية من الملف"), s);
  // The lawyer's report keeps its two known parts only.
  assert.deepEqual(Object.keys(out.final.output.lawyer_notes.intake), ["brief", "facts"]);
  const typed = run(pkg({ ...input, plaintiff_name: "الاسم الذي كتبه المحامي", judgment: { number: "99" } }), intake);
  assert.ok(typed.log[1].content.includes("اسم المدعي: «الاسم الذي كتبه المحامي»"));
  assert.ok(!typed.log[1].content.includes("اسم المدعي: «سالم"));
  assert.ok(typed.log[1].content.includes("رقم الحكم: «99»"));
  assert.ok(typed.log[1].content.includes("تاريخ الحكم: «1447/03/05هـ»"), "what he left empty still comes from the file");
  // An owner's own intake text that returns the old shape still works.
  const old = run(pkg(input), (s, c) => (s === "intake" ? j({ brief: "عصارة" }) : good(s, c)));
  assert.equal(old.final.status, "succeeded");
});

test("20 Dec: the built-in texts ask for the owner's shape — requests apart, one ground a section, no blank for what is known, the right court's law", () => {
  const w = run(pkg(DRAFT_INPUT), good).log[0].content;
  assert.match(w, /لا تجعل للطلبات قسماً داخل sections/);
  assert.match(w, /ومفاد ما تقدم/);
  assert.match(w, /نظام المرافعات أمام ديوان المظالم/);
  assert.match(w, /لا تترك فراغاً لبيان ورد/);
  const own = run(pkg(DRAFT_INPUT, { prompts: { draft: "نص برومبت المالك للصياغة" } }), good).log[0].content;
  assert.ok(own.startsWith("نص برومبت المالك للصياغة"));
  assert.doesNotMatch(own, /ومفاد ما تقدم/, "his own text decides the structure");
  assert.match(own, /لا تجعل للطلبات قسماً داخل sections/, "the requests still have one place: the app shows them apart");
});

test("20 Dec: nothing against the client is written into the memo — an admission or a doubt goes to the lawyer's notes", () => {
  // The live run's refine stage answered the reviewer inside the memo: «ويُقرّ المستأنف بأن النص المذكور لا يوجب صراحةً إنذار الموظف…».
  const log = run(pkg(DRAFT_INPUT), good).log;
  const of = (s: string) => log.find((l) => l.stage === s)!.content;
  for (const s of ["write", "refine"]) assert.match(of(s), /لا تكتب فيها إقراراً على الموكّل/, s);
  assert.match(of("refine"), /ضعف.*اذكره في changes/);
  // «لما كان النظام يجيز… [S2]» said of a regulation's article 226; «[S9]» after a fact of the file; «ويمثله المحامي [....]».
  for (const s of ["write", "refine"]) {
    assert.match(of(s), /اسم النظام أو اللائحة كاملاً ورقم المادة/, s);
    assert.match(of(s), /لا تضع معرّف مصدر بعد واقعة/, s);
    assert.match(of(s), /اسم المحامي/, s);
    assert.match(of(s), /واختصر العنوان المطوّل/, "«… ولائحته التنفيذية والقرارات والتعاميم المرتبطة بهما» is the library's title, not the law's name");
  }
  assert.match(of("write"), /ولا تقوم الجملة بدونه/, "a blank only where the sentence cannot stand without it");
});

test("20 Dec: the lawyer's own requests are never dropped; the ones the drafter wrote may be merged or dropped, with a note", () => {
  // Sonnet's live run kept two requests for a remand, one against the main request, because «never drop a request» held for its own draft too.
  const refineOf = (input: Record<string, any>, over: Record<string, any> = {}) => run(pkg(input, over), good).log.find((l) => l.stage === "refine")!.content;
  const his = refineOf({ ...DRAFT_INPUT, requests: ["إلغاء القرار", "صرف الرواتب"] });
  assert.match(his, /لا تحذف طلباً منها ولا تضف إليها/);
  assert.doesNotMatch(his, /ادمج المكرر منها/);
  const ours = refineOf({ ...DRAFT_INPUT, requests: [] });
  assert.match(ours, /ادمج المكرر منها.*واحذف.*اذكر ذلك في changes/);
  assert.doesNotMatch(ours, /لا تحذف طلباً/);
  const own = refineOf({ ...DRAFT_INPUT, requests: [] }, { prompts: { refine: "نص برومبت المالك للتنقيح" } });
  assert.doesNotMatch(own, /ادمج المكرر منها/, "his own text decides");
  const w = run(pkg({ ...DRAFT_INPUT, requests: [] }), good).log[0].content;
  assert.match(w, /لا تكتب طلباً يناقض طلباً أصلياً/);
});

test("20 Dec: the purity gate and the callback's retries, as on the live workflow", () => {
  const dirty: Reply = (s, c) => (s === "refine" ? j({ ...MEMO, sections: [{ heading: "ملاحظات داخلية", body: "نص" }, MEMO.sections[1]] }) : good(s, c));
  assert.equal(run(pkg(DRAFT_INPUT), dirty).final.error.code, "purity_gate");
  const cb = nodeOf("Callback");
  assert.deepEqual([cb.retryOnFail, cb.maxTries, cb.waitBetweenTries], [true, 5, 5000]);
  for (const n of ["Progress · stage", "Progress · reading"]) assert.equal(nodeOf(n).retryOnFail, undefined, "a progress line is not worth a wait");
});

test("22 Dec: every stage is told today's date when the app sends it", () => {
  const today = "تاريخ اليوم: 22 ديسمبر 2026.";
  const systems = (extra: Record<string, unknown>) => {
    const items: Record<string, any>[] = [];
    run(pkg(DRAFT_INPUT, { model: HAIKU, ...extra }), (s, c) => good(s, c), undefined, undefined, undefined, (json) => items.push(json));
    return items.map((it) => { assert.equal(it.claude.system, it.system); return it.system as string; });
  };
  const dated = systems({ today });
  assert.ok(dated.length >= 5 && dated.every((s) => s.endsWith(`\n${today}`)));
  assert.ok(systems({}).every((s) => !s.includes("\n")));
});
