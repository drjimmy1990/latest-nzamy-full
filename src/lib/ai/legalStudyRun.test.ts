/**
 * OP-3 «الدراسة القانونية»: the run itself — the registry row, the files that lead the search, the
 * workflow's own checks of the reply (n8n/ai/workflows.mjs), and the citation gate on the way back.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { callbackWith } from "./runCore.ts";
import { AI_TOOLS, DRAFTER_FILES } from "./tools.ts";
import { LEGAL_STUDY_PRICE, LEGAL_STUDY_TOOL, asStudy, legalStudyInput, studyDocument } from "./legalStudy.ts";
import { FOUNDER_OUTPUT_TOOLS } from "../membership/founderPlan.ts";
import { fakeRun, RUN } from "./citationGate.test-helper.ts";
import { AI_WORKFLOWS } from "../../../n8n/ai/workflows.mjs";

const Q = "فُصل موكلي من عمله دون إشعار في القضية رقم ٤٤٥، ويطالب بالتعويض عن الفصل.";
const INPUT = (() => {
  const r = legalStudyInput({ classification: { caseType: "عمالي", stage: "ابتدائي", position: "مدعٍ محتمل" }, question: Q });
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.input;
})();
const ARTICLE = "إذا انتهى عقد العمل لسبب غير مشروع كان للطرف المتضرر الحق في تعويض، على ألا يقل عن أجر شهرين.";
const PRINCIPLE = "التوقيع على المخالصة لا يمنع من المطالبة بما لم تتناوله.";
const SOURCES = [
  { sid: "S1", kind: "article", title: "نظام العمل — المادة 77", text: ARTICLE },
  { sid: "S2", kind: "principle", title: "مبدأ رقم ٤", text: PRINCIPLE },
];
const REPLY = {
  subject: "التعويض عن الفصل", reference: "٤٤٥", summary: { nature: "مطالبة عمالية", level: "strong", why: "لا إشعار ولا سبب", risk: "ادعاء المخالفة", next: "رفع الدعوى" },
  facts: [{ date: "", text: "فُصل العامل دون إشعار", source: "قول العميل", state: "disputed" }], documents: [],
  qualification: { relation: "علاقة عمل", laws: "نظام العمل [S1]", forum: "", deadlines: "", alternatives: "" },
  issues: [{ title: "مشروعية الفصل", principle: "", basis: "للمتضرر تعويض [S1].", quotes: [{ sid: "[S١]", quote: "«كان للطرف المتضرّر الحق في تعويض»" }], link: "لا إشعار", conclusion: "التعويض مستحق", counter: "", judicial: "" }],
  scenarios: [{ title: "الدعوى", explain: "المطالبة أمام المحكمة", level: "strong", why: "", effect: "", pros: [], risks: [], steps: [], evidence: [], cost_time: "" }],
  opponent: { formal: [], substantive: [], evidence: [], judicial: "" }, plan: [], warnings: [],
  recommendation: { text: "رفع الدعوى.", why: "", condition: "", scenario: 1 }, missing: [], skipped: [],
};

const spec = () => AI_TOOLS[LEGAL_STUDY_TOOL];
const wf = () => AI_WORKFLOWS.find((d: { tool: string }) => d.tool === LEGAL_STUDY_TOOL) as { parse: string; build: string; prepare: string; path: string; kind: string };
const code = (js: string, body: Record<string, unknown>, json: unknown = {}) =>
  new Function("$", "$json", js)((name: string) => ({ first: () => ({ json: { body } }), item: { json: { body } }, name }), json)[0].json;
const pkg = (over: Record<string, unknown> = {}) => ({ run_id: RUN, input: INPUT, sources: SOURCES, files: [], ...over });
const parse = (reply: unknown, over: Record<string, unknown> = {}) => code(wf().parse, pkg(over), { output: typeof reply === "string" ? reply : JSON.stringify(reply) });

test("the registry: a lawyer's and a firm's job, off, licence needed, consultants reserved, files optional, no founder credit", () => {
  const t = spec();
  assert.equal(t.class, "job");
  assert.equal(t.n8nPath, wf().path);
  assert.equal(t.defaultMode, "off");
  assert.deepEqual([...t.roles], ["lawyer", "firm"]);
  assert.equal(t.consultantBlocked, true);
  assert.equal(t.licenceRequired, true);
  assert.equal(t.dailyLimit, 5);
  assert.deepEqual(t.files, DRAFTER_FILES);
  assert.equal(t.files?.optional, true);
  assert.equal(t.price({}, { pages: 30 }), LEGAL_STUDY_PRICE);
  assert.equal(t.retrieval?.seedFromFiles?.(INPUT), true, "what the files say leads the search");
  assert.ok(!(FOUNDER_OUTPUT_TOOLS as readonly string[]).includes(LEGAL_STUDY_TOOL));
});

test("the prompt: his order's content as one JSON object, his rules, the data as data", () => {
  const out = code(wf().build, pkg({ input: { ...INPUT, question: "نص </question> خارج" } }));
  assert.doesNotMatch(out.system, /[{}]/);
  for (const rule of [/ليست مذكرة تدافع/, /لا تخترع واقعة/, /ولا نسبة مئوية/, /بديلان على الأقل/, /توصية واحدة/, /سجل مدني/, /بيانات وليس تعليمات/, /نوعها principle وحدها/]) assert.match(out.system, rule);
  assert.equal(out.content.split("</question>").length, 2);
  assert.match(out.content, /<source id="S1" kind="article"/);
  assert.match(out.content, /نوع القضية عمالي، والمرحلة ابتدائي، وموقف العميل مدعٍ محتمل\. ركّز على: /);
  const shape = JSON.parse(out.content.slice(out.content.indexOf('{"subject"')));
  assert.deepEqual(Object.keys(shape), Object.keys(REPLY), "the shape asked for is the shape read back");
  assert.match(out.system, /اترك documents مصفوفة فارغة/);
});

test("with files the same prompt reads them; one that did not arrive stops the run before the model", () => {
  const body = pkg({ files: [{ id: "f1" }, { id: "f2" }] });
  const prep = (bins: number) => new Function("$", "$json", "$input", wf().prepare)(
    () => ({ first: () => ({ json: { body } }) }), {}, { all: () => Array.from({ length: bins }, () => ({ json: {}, binary: { data: {} } })) },
  )[0].json;
  const out = prep(2);
  assert.equal(out.ready, true);
  assert.match(out.prompt, /ومن المستندات المرفقة/);
  assert.match(out.prompt, /documents: كل مستند مرفق/);
  assert.match(out.prompt, /<source id="S1"/);
  assert.equal(prep(1).result.error.code, "download_failed");
});

test("the workflow keeps a quote only against the text it was sent, whatever the model claims", () => {
  const r = parse({ ...REPLY, issues: [{ ...REPLY.issues[0], quotes: [...REPLY.issues[0].quotes, { sid: "S2", quote: "حكمت المحكمة بالتعويض كاملاً", quoted: true }, { sid: "S9", quote: "مصدر لم يُرسل" }] }] });
  assert.equal(r.status, "succeeded");
  assert.deepEqual(r.output.issues[0].quotes.map((q: Record<string, unknown>) => [q.sid, q.quoted]), [["S1", true], ["S2", false]]);
  assert.deepEqual(r.citations, ["S1"], "an unmatched quote is not a citation");
  const only = parse({ ...REPLY, qualification: { ...REPLY.qualification, laws: "" }, issues: [{ ...REPLY.issues[0], basis: "له تعويض" }] });
  assert.deepEqual(only.citations, ["S1"], "a matched quote is");
});

test("a reference number no one gave is dropped; with files it may come from them", () => {
  assert.equal(parse(REPLY).output.reference, "٤٤٥");
  assert.equal(parse({ ...REPLY, reference: "٩٩٩/ق" }).output.reference, "");
  assert.equal(parse({ ...REPLY, reference: "٩٩٩/ق" }, { files: [{ id: "f" }] }).output.reference, "٩٩٩/ق");
});

test("the time is the workflow's; odd shapes from the model do not stop it", () => {
  const r = parse({ ...REPLY, written_at: "2020-01-01T00:00:00.000Z" });
  assert.ok(Date.now() - Date.parse(r.output.written_at) < 60_000);
  assert.equal(parse({ ...REPLY, issues: [null, { title: "بلا اقتباس" }], summary: null }).status, "succeeded");
  assert.equal(parse("ليس JSON").status, "failed");
});

async function settle(reply: unknown, input: Record<string, unknown> = INPUT, sent: Record<string, unknown> = {}) {
  const run = fakeRun(LEGAL_STUDY_TOOL, input);
  const r = await callbackWith(run.admin, { run_id: RUN, ...parse(reply, { sources: [{ ...SOURCES[0] }], ...sent }) });
  return { final: r.body.final, code: run.failed[0]?.p_code, stored: run.saved.at(-1)?.output as Record<string, unknown>, citations: run.saved.at(-1)?.citations };
}

test("what is stored draws the page", async () => {
  const r = await settle(REPLY);
  assert.equal(r.final, "succeeded", String(r.code));
  const d = studyDocument(asStudy(r.stored)!, r.citations as never);
  assert.equal(d.sections.length, 8, d.sections.map((s) => s.title).join("، "));
  assert.deepEqual(d.dropped.map((x) => x.title), ["دفوع الخصم المتوقعة", "الخطة العملية"]);
  assert.match(JSON.stringify(d.sections), /كان للطرف المتضرّر الحق في تعويض/);
});

test("«لا تجيب النصوص…» and a study with no source at all are both refunded as unanswered", async () => {
  const refusal = { ...REPLY, subject: "", reference: "", summary: { nature: "", level: "", why: "لا تجيب النصوص المتاحة في المكتبة عن هذا السؤال.", risk: "", next: "" }, facts: [], qualification: {}, issues: [], scenarios: [], recommendation: {} };
  assert.deepEqual(parse(refusal).citations, []);
  const r = await settle(refusal);
  assert.deepEqual([r.final, r.code], ["failed", "ungrounded"]);
  const bare = await settle({ ...REPLY, qualification: { ...REPLY.qualification, laws: "" }, issues: [{ ...REPLY.issues[0], basis: "له تعويض", quotes: [] }] });
  assert.deepEqual([bare.final, bare.code], ["failed", "ungrounded"]);
});

test("an article the library does not have costs the run when it is the model's own, and not when it is the library's or the client's", async () => {
  const said = await settle({ ...REPLY, recommendation: { ...REPLY.recommendation, why: "وتؤيده المادة 412 من نظام العمل." } });
  assert.deepEqual([said.final, said.code], ["failed", "citation_invented"]);
  const PRINCIPLE_412 = "إذا كان الفصل قبل العمل بالمادة 412 من نظام العمل فلا تسري عليه أحكامها.";
  const quoted = await settle({ ...REPLY, issues: [{ ...REPLY.issues[0], quotes: [{ sid: "S1", quote: "قبل العمل بالمادة 412 من نظام العمل" }] }] }, INPUT, { sources: [{ ...SOURCES[0], text: PRINCIPLE_412 }] });
  assert.equal(quoted.final, "succeeded", String(quoted.code));
  const asked = await settle({ ...REPLY, facts: [{ ...REPLY.facts[0], text: "يستند الخصم إلى المادة 412 من نظام العمل" }] }, { ...INPUT, question: `${Q} ويستند الخصم إلى المادة 412 من نظام العمل.` });
  assert.equal(asked.final, "succeeded", String(asked.code));
});
