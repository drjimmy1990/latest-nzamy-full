/**
 * runCoreSayeghV2.test.ts — l21 (branch staging/sayegh-v2): Sayegh v2 through the
 * real pipeline (startRunWith / callbackWith) against a recording fake client.
 *
 *   T13   a non-admin is refused 423 with no money function and no n8n call;
 *   stage D  a drafting-work credit may run it while staff-only once
 *         sayegh_v2_enabled is on — only as a credit run;
 *   T14   the admin's ai_draft_prices reach the charge;
 *   stage D  the stage texts (ai_prompts) ride the package, never ai_runs.input;
 *   T08 / T10  the purity gate and both prompt-leak checks refund the run;
 *   TC-28 stage_done is stored server-side and the screen gets one Arabic line.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/runCoreSayeghV2.test.ts
 * NEGATIVE CONTROLS (each noted at its assert): drop sayegh-v2 from PURITY_GATED_TOOLS,
 * remove the staffCreditRun clause, or restore `spec.id === "legal-drafter"` on the
 * draft-prices read → the matching test fails.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { callbackWith, startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import { LIB_QUERIES_PATH } from "./tools.ts";
import type { Retrieved } from "./retrieval.ts";
import type { ProgressEvent } from "./progressEvents.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const LAWYER: RunActor = { userId: "u-1", userType: "lawyer", practiceKind: "advocate", displayName: null };
const ADMIN: RunActor = { ...LAWYER, userType: "admin" };
const FACTS = "وقائع القضية كما رواها المحامي بالتفصيل ".repeat(4);
const INPUT = { kind: "appeal", client_role: "plaintiff", facts: FACTS };
const LONG_PROMPT = "نص المالك لمرحلة الصياغة: اكتب المذكرة بالترتيب المعتمد، وابدأ بالوقائع ثم الأسانيد ثم الطلبات، دون أي اختصار أو حذف لما ورد.";
const PROMPT_ROWS = [
  { stage: "draft", version: 2, body: LONG_PROMPT, model: "gemini-3.5-pro" },
  { stage: "refine", version: 1, body: "منقح قصير", model: null },
];
/** Every stage a free memo needs (draft + the four later ones). */
const READY_ROWS = [
  ...PROMPT_ROWS,
  { stage: "extraction", version: 1, body: "استخراج", model: null },
  { stage: "adversary", version: 1, body: "فاحص", model: null },
  { stage: "najiz", version: 1, body: "ناجز", model: null },
];
const FOUND: Retrieved = {
  sources: [{ sid: "S1", kind: "article", title: "نظام المرافعات — الأولى", text: "…" }],
  map: { S1: { kind: "article", id: "mur__art-1", title: "نظام المرافعات — الأولى", url: "/laws/mur#mur__art-1" } },
};

interface DbOpts {
  tools?: unknown;
  flag?: unknown;
  prices?: unknown;
  prompts?: unknown[] | "error";
  run?: unknown;
  credit?: { data?: unknown; error?: { code?: string; message?: string } };
}

const keyOf = (q: FakeQuery) => q.filters.find(([k, c]) => k === "eq" && c === "key")?.[2];

function sayeghDb(o: DbOpts = {}) {
  return fakeDb((q) => {
    if (q.table === "platform_settings") {
      const key = keyOf(q);
      if (key === "ai_tools") return { data: o.tools === undefined ? null : { value: o.tools } };
      if (key === "sayegh_v2_enabled") return { data: o.flag === undefined ? null : { value: o.flag } };
      if (key === "ai_draft_prices") return { data: o.prices === undefined ? null : { value: o.prices } };
      return { data: null };
    }
    if (q.table === "ai_prompts") return o.prompts === "error" ? { error: { code: "42P01", message: "missing" } } : { data: o.prompts ?? PROMPT_ROWS };
    // l23 (owner س١٢): ADMIN is the owner's super_admin (the other roles: sayeghV2Gate.test.ts)
    if (q.table === "platform_staff") return { data: { staff_role: "super_admin" } };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      const price = (q.payload as Record<string, unknown>).p_price as number;
      return { data: [{ run_id: RUN, created: true, status: "running", charged: price > 0, charged_points: price }] };
    }
    if (q.op === "rpc" && q.table === "ai_start_run_with_credit") {
      return o.credit ?? { data: [{ run_id: RUN, created: true, status: "running", charged: false, charged_points: 0, credit_used: true }] };
    }
    if (q.op === "rpc" && q.table === "ai_fail_run") return { data: true };
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    if (q.table === "ai_runs" && q.op === "select") return { data: o.run ?? null };
    if (q.table === "ai_run_stages") return { data: null };
    return {};
  });
}

function sayeghDeps(calls: Array<{ path: string; body: Record<string, unknown> }> = []): StartRunDeps {
  return {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async (call) => {
      calls.push(call as never);
      return call.path === LIB_QUERIES_PATH
        ? { kind: "result", result: { run_id: RUN, status: "succeeded", output: { queries: ["اختصاص محكمة الاستئناف"] } } }
        : { kind: "accepted" };
    },
    libraryAccess: async () => null,
    retrieve: async () => FOUND,
    resolveFiles: async () => ({ ok: true, files: [], pages: 0 }) as never,
  };
}

const body = (over: Record<string, unknown> = {}) => ({ tool: "sayegh-v2", input: INPUT, idempotencyKey: "key-sayegh-01", ...over });
const rpcs = (log: FakeQuery[]) => log.filter((q) => q.op === "rpc").map((q) => q.table);
const payloadOf = (log: FakeQuery[], fn: string) => log.find((q) => q.op === "rpc" && q.table === fn)?.payload as Record<string, unknown> | undefined;

// ── T13 ─────────────────────────────────────────────────────────────────────

test("T13: staff-only by default — a lawyer gets 423 tool_off; no money function ran and n8n was not called", async () => {
  const { client, log } = sayeghDb();
  const calls: unknown[] = [];
  const r = await startRunWith(client as never, sayeghDeps(calls as never), LAWYER, body());
  assert.equal(r.status, 423);
  assert.equal(r.body.code, "tool_off");
  assert.deepEqual(rpcs(log), [], "nothing charged");
  assert.equal(calls.length, 0);
  // RED CONTROL: the same lawyer with the tool opened ("live") passes the gate and is charged.
  const open = sayeghDb({ tools: { "sayegh-v2": { mode: "live" } } });
  const r2 = await startRunWith(open.client as never, sayeghDeps(), LAWYER, body());
  assert.equal(r2.status, 202);
  assert.deepEqual(rpcs(open.log), ["ai_start_run"]);
});

test("T13: the admin runs it on production, exempt, on the v2 workflow — the stage texts ride the package only", async () => {
  const { client, log } = sayeghDb();
  const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
  const r = await startRunWith(client as never, sayeghDeps(calls), ADMIN, body());
  assert.equal(r.status, 202);
  const start = payloadOf(log, "ai_start_run")!;
  assert.equal(start.p_exempt, true);
  const call = calls.find((c) => c.path === "nzamy-ai/legal-drafter-v2")!;
  assert.ok(call, "dispatched to the v2 workflow");
  assert.deepEqual(call.body.prompts, { draft: LONG_PROMPT, refine: "منقح قصير" });
  assert.deepEqual(call.body.models, { draft: "gemini-3.5-pro" });
  assert.ok(!JSON.stringify(start.p_input).includes(LONG_PROMPT), "never stored on the run");
  // texts unreadable → none sent (the workflow's stand-ins run and say so)
  const broken = sayeghDb({ prompts: "error" });
  const calls2: Array<{ path: string; body: Record<string, unknown> }> = [];
  assert.equal((await startRunWith(broken.client as never, sayeghDeps(calls2), ADMIN, body())).status, 202);
  const v2 = calls2.find((c) => c.path === "nzamy-ai/legal-drafter-v2")!;
  assert.equal("prompts" in v2.body, false);
  assert.equal("models" in v2.body, false);
});

// ── stage D: the credit run while staff-only ────────────────────────────────

test("stage D (l23: not in this build): flag on + useCredit → a lawyer is still 423, nothing spent", async () => {
  // l23 (owner س١٢): the owner tries v2 alone first; SAYEGH_V2_LAWYER_PATH_BUILT is false,
  // so the l21 credit run below (ai_start_run_with_credit, drafting_work) waits for the
  // batch that builds the lawyers' screens. NEGATIVE CONTROL: the constant set to true →
  // this run is 202 through ai_start_run_with_credit (the l21 behaviour).
  const { client, log } = sayeghDb({ flag: true, prompts: READY_ROWS });
  const r = await startRunWith(client as never, sayeghDeps(), LAWYER, body({ useCredit: true }));
  assert.equal(r.status, 423);
  assert.equal(r.body.code, "tool_off");
  assert.deepEqual(rpcs(log), [], "no credit, no points");
});

test("stage D: the staff gate opens for a credit run only — flag off, no useCredit, a turned-off tool, texts not loaded or no credit stay closed", async () => {
  const cases: Array<[string, DbOpts, Record<string, unknown>, number, string]> = [
    ["flag off (the default)", { prompts: READY_ROWS }, { useCredit: true }, 423, "tool_off"],
    ["flag false", { flag: false, prompts: READY_ROWS }, { useCredit: true }, 423, "tool_off"],
    ["flag on, points asked", { flag: true, prompts: READY_ROWS }, {}, 423, "tool_off"],
    ["flag on, tool turned off by the admin", { flag: true, prompts: READY_ROWS, tools: { "sayegh-v2": { mode: "off" } } }, { useCredit: true }, 423, "tool_off"],
    ["flag on, the owner's texts not all loaded (never the placeholders)", { flag: true }, { useCredit: true }, 423, "tool_off"],
    ["flag on, texts unreadable", { flag: true, prompts: "error" }, { useCredit: true }, 423, "tool_off"],
    // l23: with the lawyers' path not built, «no credit left» never reaches the credit function either
    ["flag on, no credit left", { flag: true, prompts: READY_ROWS, credit: { error: { code: "P0001", message: "no_credit" } } }, { useCredit: true }, 423, "tool_off"],
  ];
  for (const [name, opts, over, status, code] of cases) {
    const { client, log } = sayeghDb(opts);
    const r = await startRunWith(client as never, sayeghDeps(), LAWYER, body(over));
    assert.equal(r.status, status, name);
    assert.equal(r.body.code, code, name);
    assert.ok(!rpcs(log).includes("ai_start_run"), `${name}: never charged points`);
  }
});

// ── T14 ─────────────────────────────────────────────────────────────────────

test("T14: the admin's ai_draft_prices reach the charge (900, not the default 800)", async () => {
  const { client, log } = sayeghDb({ tools: { "sayegh-v2": { mode: "live" } }, prices: { appeal: 900 } });
  const r = await startRunWith(client as never, sayeghDeps(), LAWYER, body());
  assert.equal(r.status, 202);
  assert.equal(payloadOf(log, "ai_start_run")!.p_price, 900);
  // NEGATIVE CONTROL: with the pre-l21 read (legal-drafter only) p_price is 800.
  const def = sayeghDb({ tools: { "sayegh-v2": { mode: "live" } } });
  await startRunWith(def.client as never, sayeghDeps(), LAWYER, body());
  assert.equal(payloadOf(def.log, "ai_start_run")!.p_price, 800);
});

// ── settle: T08 / T10 / T09 ─────────────────────────────────────────────────

const RUNNING = { id: RUN, user_id: "u-1", tool: "sayegh-v2", status: "running", class: "job", source_ids: FOUND.map, input: INPUT, usage: null };
const MEMO = {
  title: "لائحة اعتراض", requests: ["إلغاء الحكم"], cited: [],
  sections: [{ heading: "الوقائع", body: "نص الوقائع [S1]" }, { heading: "الأسانيد", body: "نص الأسانيد [S1]" }],
};
const reply = (output: unknown, over: Record<string, unknown> = {}) => ({
  run_id: RUN, status: "succeeded", output, citations: ["S1"], usage: { model: "g", input_tokens: 10, output_tokens: 5 }, ...over,
});
const failCode = (log: FakeQuery[]) => payloadOf(log, "ai_fail_run")?.p_code;

test("T08: a v2 memo that fails the purity gate is refunded (purity_blocked), its Najiz copy included", async () => {
  for (const output of [
    { ...MEMO, sections: [{ heading: "أ", body: "<thinking>خطة</thinking>" }, { heading: "ب", body: "نص" }] },
    { ...MEMO, najiz: { text: "Here is the memo" } },
  ]) {
    const { client, log } = sayeghDb({ run: RUNNING });
    const r = await callbackWith(client as never, reply(output));
    assert.equal(r.body.final, "failed");
    assert.equal(failCode(log), "purity_blocked");
  }
  // NEGATIVE CONTROL: without sayegh-v2 in PURITY_GATED_TOOLS both runs succeed.
});

test("T10: n8n's prompt_leak and the app's own check both refund the run as output_blocked", async () => {
  {
    const { client, log } = sayeghDb({ run: RUNNING });
    await callbackWith(client as never, { run_id: RUN, status: "failed", error: { code: "prompt_leak", message: "x" } });
    assert.equal(failCode(log), "output_blocked", "the workflow's refusal");
  }
  {
    const leaked = { ...MEMO, sections: [{ heading: "أ", body: `مقدمة ${LONG_PROMPT.slice(0, 90)} خاتمة` }, { heading: "ب", body: "نص [S1]" }] };
    const { client, log } = sayeghDb({ run: RUNNING });
    const r = await callbackWith(client as never, reply(leaked));
    assert.equal(r.body.final, "failed");
    assert.equal(failCode(log), "output_blocked", "the app's check against the texts it sent");
  }
  {
    // texts unreadable at settle → the app's check is skipped (n8n's ran first); a clean memo succeeds
    const { client } = sayeghDb({ run: RUNNING, prompts: "error" });
    assert.equal((await callbackWith(client as never, reply(MEMO))).body.final, "succeeded");
  }
});

test("T09: the stored v2 result carries court_ready and blanks; the library verdict is added (T05)", async () => {
  const { client, log } = sayeghDb({ run: RUNNING });
  const r = await callbackWith(client as never, reply({ ...MEMO, requests: ["إلزامه بمبلغ [....]"] }));
  assert.equal(r.body.final, "succeeded");
  const stored = log.find((q) => q.table === "ai_runs" && q.op === "update")!.payload as Record<string, any>;
  assert.equal(stored.output.court_ready, false);
  assert.deepEqual(stored.output.blanks, [{ where: "request:1", marker: "blank" }]);
  assert.ok("citation_check" in stored.output, "enrichBriefCheck ran (sayegh-v2 in OUTPUT_ENRICHERS)");
});

test("T12: the stored usage keeps each stage's model and tokens", async () => {
  const { client, log } = sayeghDb({ run: RUNNING });
  await callbackWith(client as never, reply(MEMO, {
    usage: { model: "models/a,models/b", input_tokens: 30, output_tokens: 3, cache_read_tokens: 0, stages: [
      { stage: "write", model: "models/a", input_tokens: 10, output_tokens: 1 },
      { stage: "refine", model: "models/b", input_tokens: 20, output_tokens: 2, extra: "dropped" },
    ] },
  }));
  const stored = log.find((q) => q.table === "ai_runs" && q.op === "update")!.payload as Record<string, any>;
  assert.deepEqual(stored.usage.stages, [
    { stage: "write", model: "models/a", input_tokens: 10, output_tokens: 1, cache_read_tokens: 0 },
    { stage: "refine", model: "models/b", input_tokens: 20, output_tokens: 2, cache_read_tokens: 0 },
  ]);
});

// ── 20 Dec 2026: the search v2 asks for ─────────────────────────────────────

test("20 Dec: v2's search asks for the articles of a regulation the case names; a tool that does not ask sends no such limit", async () => {
  const limits: Record<string, unknown>[] = [];
  const deps = { ...sayeghDeps(), retrieve: async (_q: string[], l: object) => (limits.push({ ...l }), FOUND) } as StartRunDeps;
  assert.equal((await startRunWith(sayeghDb().client as never, deps, ADMIN, body())).status, 202);
  assert.deepEqual(limits, [{ laws: 12, principles: 6, regulations: 6 }]);
  limits.length = 0;
  await startRunWith(sayeghDb().client as never, deps, ADMIN, body({ tool: "quick-answer", input: { question: "ما مدة الاعتراض على الحكم الإداري؟" } }));
  assert.ok(limits.length === 1 && !("regulations" in limits[0]), JSON.stringify(limits));
});

// ── TC-28: stage_done ───────────────────────────────────────────────────────

test("TC-28: stage_done is stored server-side (ai_run_stages) and the screen gets one Arabic line, never the text", async () => {
  const events: ProgressEvent[][] = [];
  const progress = (_r: string, _u: string, e: ProgressEvent[]) => void events.push(e);
  const { client, log } = sayeghDb({ run: RUNNING });
  const r = await callbackWith(client as never, {
    run_id: RUN, status: "progress", step: "reviewing", kind: "note", detail: "الفحص العدائي",
    stage_done: { stage: "extraction", output: { items: [{ sid: "S1", verbatim: "سر المرحلة" }] } },
  }, { progress });
  assert.equal(r.status, 200);
  const ins = log.find((q) => q.table === "ai_run_stages" && q.op === "insert")!;
  assert.deepEqual(ins.payload, { run_id: RUN, stage: "extraction", skipped: false, output: { items: [{ sid: "S1", verbatim: "سر المرحلة" }] } });
  const lines = events.flat().map((e) => (e as { label?: string }).label);
  assert.ok(lines.includes("اكتملت مرحلة: الاستخراج من المكتبة"));
  assert.ok(!JSON.stringify(events).includes("سر المرحلة"), "the stage's text never reaches the screen");
  // another tool's progress post never writes a stage; an unknown stage is ignored
  for (const [run, done] of [[{ ...RUNNING, tool: "legal-drafter" }, { stage: "extraction" }], [RUNNING, { stage: "system" }]] as const) {
    const other = sayeghDb({ run });
    await callbackWith(other.client as never, { run_id: RUN, status: "progress", step: "drafting", stage_done: done });
    assert.equal(other.log.filter((q) => q.table === "ai_run_stages").length, 0);
  }
});
