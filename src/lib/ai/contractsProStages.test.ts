/**
 * contractsProStages.test.ts — C3 (owner 20 Dec 2026, contracts.html «مهندس العقود»): the
 * contract drafted in two runs of one conversation. The money (1,000 on «فهمي للصفقة», the
 * draft free and once), what the second run reads (the first one's answers, never the
 * browser's), the day's limit, both outputs, the citation gate, and the workflow's Code nodes.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/contractsProStages.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { AI_WORKFLOWS } from "../../../n8n/ai/workflows.mjs";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { fakeRun, RUN as SETTLED } from "./citationGate.test-helper.ts";
import { callbackWith, startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import { documentQuestion } from "./draftingSources.ts";
import { AI_TOOLS } from "./tools.ts";
import { DEAL_STAGE_COPY } from "../contracts/dealStaging.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const CONV = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const TOOL = AI_TOOLS["contracts-pro"];
const LAWYER: RunActor = { userId: "u-1", userType: "lawyer", practiceKind: "advocate", displayName: null };

const wizard = {
  type: "rent", complexity: "detailed", language: { mode: "ar" },
  parties: [
    { kind: "company", fields: [{ label: "اسم الشركة", value: "شركة الأفق" }] },
    { kind: "individual", fields: [{ label: "الاسم الكامل", value: "خالد" }] },
  ],
  description: "عقد تصميم لمدة ستة أشهر، والسداد على دفعات شهرية",
  court: "المحكمة التجارية",
  clauses: ["بند السرية"],
};
const checked = (raw: unknown): Record<string, unknown> => {
  const r = TOOL.validateInput(raw);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.input;
};
const first = checked({ ...wizard, stage: "deal", side: "second" });
const reply = (over: Record<string, unknown> = {}) => ({
  kind: "عقد خدمات تصميم", role: "المصمم: يقدم التصاميم ويتقاضى مقابلها", value_term: "ستة أشهر، ولم تُذكر القيمة",
  leverage: { level: "weak", why: "البديل متاح للطرف الأول" },
  risks: [{ title: "تأخر السداد", why: "لا جزاء على التأخير" }, { title: "ملكية التصاميم", why: "لم يُذكر متى تنتقل" }],
  quiet: [{ title: "إشعار قبل التعديل", why: "يمنع المفاجأة" }, { title: "حد للمراجعات", why: "" }],
  known: [{ id: "payment", quote: "السداد على دفعات شهرية" }],
  ...over,
});
const deal = TOOL.validateOutput(reply(), first) as Record<string, unknown>;
const decisions = {
  stage: "draft", quiet: [1], note: "لا تذكر اسم المشروع",
  answers: { protection: "max", redlines: ["cap"], flexibility: "no", relation: "first", disputes: "courts", payment: "stated" },
};
const contract = (over: Record<string, unknown> = {}) => ({
  title: "عقد خدمات", preamble: "اتفق الطرفان",
  sections: [
    { heading: "البند الأول: المحل", body: "تصميم الهوية", basis: [{ law: "نظام العمل", article: 80 }, { law: "", article: 2 }, "س"] },
    { heading: "البند الثاني: المدة", body: "ستة أشهر", basis: [] },
  ],
  cited: [{ law: "نظام العمل", article: 80, as_written: "المادة 80 من نظام العمل" }],
  ...over,
});
const row = (over: Record<string, unknown> = {}) => ({ input: first, output: deal, status: "succeeded", price_points: 1000, ...over });

// ── the registry ─────────────────────────────────────────────────────────────

test("one price for the two stages: 1,000 on the understanding, nothing on the draft", () => {
  assert.equal(TOOL.price({}, { pages: null, turn: 0 }), 1000);
  assert.equal(TOOL.price({}, { pages: null }), 1000);
  assert.equal(TOOL.price({}, { pages: null, turn: 1 }), 0);
});

test("the input: the understanding takes the wizard and the side; the draft takes the decisions alone", () => {
  assert.equal(first.stage, "deal");
  assert.equal(first.side, "second");
  assert.equal(first.type_name, "عقد إيجار");
  assert.deepEqual(TOOL.validateInput({ ...wizard, stage: "deal" }), { ok: false, error: DEAL_STAGE_COPY.side });
  assert.equal(TOOL.validateInput({ ...wizard, stage: "deal", side: "third" }).ok, false);
  assert.equal(TOOL.validateInput({ ...wizard, stage: "plan", side: "first" }).ok, false);
  assert.equal(TOOL.validateInput({ ...wizard, stage: "deal", side: "first", description: "عقد" }).ok, false, "the wizard's own checks still hold");
  assert.deepEqual(Object.keys(checked({ ...decisions, description: "غيره", parties: [] })).sort(), ["answers", "note", "quiet", "stage"]);
  const one = checked(wizard);
  assert.equal("stage" in one || "side" in one, false, "a tab opened before the stages still writes its contract in one run");
});

// ── through startRunWith ─────────────────────────────────────────────────────

function db(prior: unknown[]) {
  return fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: { "contracts-pro": { mode: "live", daily_limit: 5 } } } };
    if (q.table === "ai_runs" && q.op === "select") return { data: prior };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      const price = (q.payload as Record<string, unknown>).p_price as number;
      return { data: [{ run_id: RUN, created: true, status: "running", charged: price > 0, charged_points: price }] };
    }
    if (q.op === "rpc" && q.table === "ai_fail_run") return { data: true };
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    return {};
  });
}
function deps() {
  const sent: Array<Record<string, unknown>> = [];
  const d: StartRunDeps = {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async (call) => {
      sent.push((call as { body: Record<string, unknown> }).body);
      return { kind: "accepted" };
    },
  };
  return { d, sent };
}
const body = (input: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ tool: "contracts-pro", input, idempotencyKey: "key-deal-0001", ...over });
const start = (log: FakeQuery[]) => log.find((q) => q.op === "rpc" && q.table === "ai_start_run")?.payload as Record<string, unknown> | undefined;

test("the understanding: 1,000 points, a conversation of its own, and a day's limit that counts contracts", async () => {
  const { client, log } = db([]);
  const r = await startRunWith(client as never, deps().d, LAWYER, body({ ...wizard, stage: "deal", side: "second" }));
  assert.equal(r.status, 202);
  assert.equal(start(log)!.p_price, 1000);
  assert.match(String(start(log)!.p_conversation), /^[0-9a-f-]{36}$/);
  assert.equal(start(log)!.p_daily_limit, 10, "five contracts of two runs each");
});

test("the draft: free, and written from the stored answers — whatever the browser sends", async () => {
  const { client, log } = db([row()]);
  const { d, sent } = deps();
  const r = await startRunWith(client as never, d, LAWYER, body({ ...decisions, description: "عقد آخر", side: "first", deal: { kind: "غيره" } }, { conversationId: CONV }));
  assert.equal(r.status, 202, JSON.stringify(r.body));
  const p = start(log)!;
  assert.equal(p.p_price, 0);
  assert.equal(p.p_conversation, CONV);
  const input = p.p_input as Record<string, any>;
  assert.equal(input.description, wizard.description);
  assert.equal(input.side, "second");
  assert.equal(input.protection, "max");
  assert.equal(input.court, "المحكمة التجارية");
  assert.deepEqual(input.quiet, [{ title: "حد للمراجعات", why: "" }]);
  assert.equal(input.deal.kind, "عقد خدمات تصميم");
  assert.equal(input.answers.length, 6);
  assert.equal(input.answers[5].answer, "السداد على دفعات شهرية", "his own words, from the stored run");
  const pkg = sent.at(-1)!;
  assert.equal(pkg.history === undefined || (pkg.history as unknown[]).length === 0, true, "no chat history");
});

test("refused before anything starts: a draft with no understanding, twice, while running, or unanswered", async () => {
  const cases: Array<[unknown[], string]> = [
    [[], DEAL_STAGE_COPY.firstStep],
    [[row({ status: "running", output: null })], DEAL_STAGE_COPY.waitDeal],
    [[row(), { input: { stage: "draft" }, output: { stage: "draft" }, status: "succeeded" }], DEAL_STAGE_COPY.done],
    [[row(), { input: { stage: "draft" }, output: null, status: "running" }], DEAL_STAGE_COPY.running],
    [[row({ output: contract() })], DEAL_STAGE_COPY.done],
  ];
  for (const [prior, error] of cases) {
    const { client, log } = db(prior);
    const r = await startRunWith(client as never, deps().d, LAWYER, body(decisions, { conversationId: CONV }));
    assert.equal(r.status, 409, error);
    assert.equal(r.body.error, error);
    assert.equal(start(log), undefined);
  }
  const { client, log } = db([row()]);
  const r = await startRunWith(client as never, deps().d, LAWYER, body({ ...decisions, answers: { ...decisions.answers, relation: [] } }, { conversationId: CONV }));
  assert.equal(r.body.error, DEAL_STAGE_COPY.answer("طبيعة العلاقة"));
  assert.equal(start(log), undefined);
});

// ── the outputs ──────────────────────────────────────────────────────────────

test("the understanding's output is stored as read; a percentage the user never stated refuses it", () => {
  assert.equal(deal.stage, "deal");
  assert.equal(deal.side, "second");
  assert.deepEqual((deal.known as Array<{ id: string }>).map((k) => k.id), ["disputes", "payment"], "the wizard's court answers the disputes question");
  assert.equal(TOOL.validateOutput(reply({ leverage: { level: "weak", why: "احتمال الكسب 70%" } }), first), null);
  assert.equal(TOOL.validateOutput(reply({ risks: [] }), first), null);
  assert.equal(TOOL.validateOutput("نص", first), null);
});

test("either order of update: a workflow without stages answers the first run with the whole contract, and it is delivered", () => {
  const out = TOOL.validateOutput(contract(), first) as Record<string, unknown>;
  assert.equal(out.stage, undefined);
  assert.equal((out.sections as unknown[]).length, 2);
});

test("the draft's output: each clause keeps its own articles, bounded; an old contract has none", () => {
  const input = { ...first, stage: "draft", protection: "max" };
  const out = TOOL.validateOutput(contract(), input) as Record<string, any>;
  assert.equal(out.stage, "draft");
  assert.equal(out.protection, "max");
  assert.deepEqual(out.sections.map((s: { basis: unknown }) => s.basis), [[{ law: "نظام العمل", article: 80 }], []]);
  const old = TOOL.validateOutput(contract({ sections: [{ heading: "البند", body: "نص" }, { heading: "بند آخر", body: "نص" }] }), checked(wizard)) as Record<string, any>;
  assert.deepEqual(old.sections[0], { heading: "البند", body: "نص" });
  assert.equal("stage" in old || "protection" in old, false);
});

// ── the library ──────────────────────────────────────────────────────────────

test("the draft searches with the risks and the clauses it must cover; the understanding searches as before", () => {
  const input = { ...first, stage: "draft", deal, quiet: [{ title: "حد للمراجعات", why: "" }] };
  assert.match(documentQuestion("contracts-pro", input, ""), /تأخر السداد[\s\S]*حد للمراجعات/);
  assert.equal(documentQuestion("contracts-pro", first, ""), documentQuestion("contracts-pro", checked(wizard), ""));
  assert.deepEqual(TOOL.retrieval!.limitsFor!(input), { laws: 8, principles: 0 });
  assert.equal(TOOL.retrieval!.limitsFor!(first), null);
});

async function settle(input: Record<string, unknown>, output: Record<string, unknown>) {
  const run = fakeRun("contracts-pro", input);
  const r = await callbackWith(run.admin, { run_id: SETTLED, status: "succeeded", output, citations: [] });
  return { final: r.body.final, code: run.failed[0]?.p_code, stored: run.saved[0]?.output as Record<string, unknown> | undefined };
}

test("the gate: what the first stage wrote is the tool's words — an article only it names is not the client's", async () => {
  const invented = "المادة ٩٩٩ من نظام العمل";
  const input = { ...first, stage: "draft", protection: "strong", deal: { ...deal, role: invented }, quiet: [{ title: invented, why: "" }], answers: [], note: null };
  const out = contract({ sections: [{ heading: "البند الأول", body: `وفق ${invented}`, basis: [] }, { heading: "البند الثاني", body: "نص", basis: [] }] });
  assert.equal((await settle(input, out)).code, "citation_invented");
  assert.equal((await settle({ ...input, note: `اذكر ${invented}` }, out)).final, "succeeded", "his own note is his words");
});

test("both stages are stored; the draft with the library's word on its articles", async () => {
  const one = await settle(first, reply());
  assert.equal(one.final, "succeeded");
  assert.equal(one.stored!.stage, "deal");
  const two = await settle({ ...first, stage: "draft", protection: "strong", deal, quiet: [], answers: [], note: null }, contract());
  assert.equal(two.final, "succeeded");
  assert.deepEqual((two.stored!.citation_check as Array<Record<string, unknown>>).map((c) => [c.article, c.status]), [[80, "ok"]]);
});

// ── the workflow's Code nodes ────────────────────────────────────────────────

type Item = { json: Record<string, any> };
const def = AI_WORKFLOWS.find((d: { tool: string }) => d.tool === "contracts-pro") as unknown as Record<string, string>;
function run(code: string, input: Record<string, unknown>, opts: { json?: Record<string, unknown>; items?: Item[]; nodes?: Record<string, Item[]> } = {}): Item[] {
  const pkg = { v: 1, run_id: RUN, tool: "contracts-pro", class: "job", input, files: [], sources: [] };
  const $ = (name: string) => (name === "Webhook" ? { first: () => ({ json: { body: pkg } }) } : { first: () => opts.nodes![name][0], all: () => opts.nodes![name] });
  return new Function("$", "$json", "$input", code)($, opts.json ?? {}, { all: () => opts.items ?? [], first: () => (opts.items ?? [])[0] }) as Item[];
}
const draftInput = async () => {
  const { client, log } = db([row()]);
  await startRunWith(client as never, deps().d, LAWYER, body(decisions, { conversationId: CONV }));
  return start(log)!.p_input as Record<string, unknown>;
};
const outline = { title: "عقد", preamble: "اتفق", sections: [{ heading: "البند الأول", covers: "المحل" }, { heading: "البند الثاني", covers: "المسؤولية" }] };

test("workflow: the first stage asks for the understanding, and goes back without one clause written", () => {
  const prompt = run(def.build, first)[0].json.content as string;
  assert.match(prompt, /لا تكتب العقد ولا بنوده/);
  assert.match(prompt, /يمثّل الطرف الثاني/);
  assert.match(prompt, /«عقد تصميم لمدة ستة أشهر/);
  assert.doesNotMatch(prompt, /مخطط/);
  const [item] = run(def.plan, first, { json: { output: JSON.stringify(reply()) } });
  assert.equal(item.json.ok, false, "the branch that skips the clauses");
  assert.equal(item.json.result.status, "succeeded");
  assert.ok(TOOL.validateOutput(item.json.result.output, first), "and the app accepts it");
  const [broken] = run(def.plan, first, { json: { output: "ليس JSON" } });
  assert.equal(broken.json.result.status, "failed");
});

test("workflow: the outline and every clause read the decisions, the client's own cap and its exception", async () => {
  const input = await draftInput();
  const plan = run(def.plan, input, { json: { output: JSON.stringify(outline) } });
  assert.equal(plan.length, 2);
  for (const prompt of [run(def.build, input)[0].json.content, ...plan.map((i) => i.json.content)] as string[]) {
    for (const part of [/لا تتجاوز مسؤولية الطرف الثاني إجمالي ما دُفع بموجب العقد خلال الأشهر الثلاثة/, /لا يشمل سقف المسؤولية الغش ولا الخطأ الجسيم/, /طريقة الدفع: «السداد على دفعات شهرية»/, /«حد للمراجعات»/, /«لا تذكر اسم المشروع»/, /«تأخر السداد»/, /لا تذكر رقم مادة إلا إن كان نصها في نصوص المكتبة المرفقة/]) assert.match(prompt, part);
    assert.doesNotMatch(prompt, /إشعار قبل التعديل/, "a clause he took out is not written");
  }
});

test("workflow: a clause keeps the articles its own call listed, and a one-run contract is as it was", async () => {
  const items = outline.sections.map((_, n) => ({ json: { output: JSON.stringify({ body: "نص البند", cited: n ? [] : [{ law: "نظام العمل", article: 80, as_written: "م" }] }) } }));
  const assembled = (input: Record<string, unknown>) =>
    run(def.assemble, input, { items, nodes: { "Plan clauses": run(def.plan, input, { json: { output: JSON.stringify(outline) } }) } })[0].json;
  const input = await draftInput();
  const staged = assembled(input);
  assert.deepEqual(staged.output.sections.map((s: { basis: unknown }) => s.basis), [[{ law: "نظام العمل", article: 80 }], []]);
  assert.ok(TOOL.validateOutput(staged.output, input));
  const plain = checked(wizard);
  assert.equal(assembled(plain).output.sections.some((s: object) => "basis" in s), false);
  const prompt = run(def.build, plain)[0].json.content as string;
  assert.doesNotMatch(prompt, /مستوى الحماية|يمثّل|قرارات المستخدم/);
});
