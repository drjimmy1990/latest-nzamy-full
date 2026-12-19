/**
 * libraryAssistant.test.ts — L5 مساعد المكتبة through the run pipeline: open to
 * every account type (the tier rule is the gate), the open article passed to
 * the retrieval, and an open article enough to answer from when the search
 * writer finds nothing.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/libraryAssistant.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import type { N8nOutcome } from "./n8nClient.ts";
import type { Retrieved, RetrievalPin } from "./retrieval.ts";
import { AI_TOOLS, LIB_QUERIES_PATH } from "./tools.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const ON = { "library-assistant": { mode: "live" } };
const actor = (userType: string): RunActor => ({ userId: "u-1", userType, practiceKind: "advocate", displayName: null });

function db() {
  return fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: ON } };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      return { data: [{ run_id: RUN, created: true, status: "running", charged: true, charged_points: 5 }] };
    }
    if (q.op === "rpc" && q.table === "ai_fail_run") return { data: true };
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    return {};
  });
}

const FOUND: Retrieved = {
  sources: [{ sid: "S1", kind: "article", title: "نظام العمل — الثمانون", text: "لا يجوز…", pinned: true }],
  map: { S1: { kind: "article", id: "labor__art-80", title: "نظام العمل — الثمانون", url: "/laws/labor#labor__art-80" } },
};

function deps(queries: N8nOutcome, pins: RetrievalPin[], calls: string[] = []): StartRunDeps {
  return {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async (call) => {
      calls.push(call.path);
      return call.path === LIB_QUERIES_PATH
        ? queries
        : { kind: "result", result: { run_id: RUN, status: "succeeded", output: { reply: "شرح المادة [S1]" }, citations: ["S1"] } };
    },
    libraryAccess: async () => null,
    retrieve: async (_q, _l, pin) => {
      pins.push(pin);
      return FOUND;
    },
  };
}

const queries = (list: string[]): N8nOutcome => ({ kind: "result", result: { run_id: RUN, status: "succeeded", output: { queries: list } } });
const body = (input: Record<string, unknown>) => ({ tool: "library-assistant", input, idempotencyKey: "key-abcdef01" });

test("the registry entry: every account type, 5 points flat, off by default, the open article pinned", () => {
  const t = AI_TOOLS["library-assistant"];
  for (const role of ["individual", "lawyer", "firm", "corporate", "provider", "micro", "government", "ngo"]) assert.ok(t.roles.includes(role), role);
  assert.equal(t.price({}, { pages: null }), 5);
  assert.equal(t.defaultMode, "off");
  assert.equal(t.retrieval?.pinFrom, "article_id");
  assert.equal(t.retrieval?.scopeFrom, "law_slug");
  assert.deepEqual(t.validateInput({ message: "اشرح" }), { ok: true, input: { message: "اشرح", article_id: null, law_slug: null } });
  assert.deepEqual(t.validateInput({ message: "اشرح", article_id: "labor-law__art-80", law_slug: "labor-law" }), {
    ok: true,
    input: { message: "اشرح", article_id: "labor-law__art-80", law_slug: "labor-law" },
  });
  for (const bad of ["../etc", "a b", "x".repeat(201), 7]) {
    assert.equal(t.validateInput({ message: "اشرح", article_id: bad }).ok, false, String(bad));
    assert.equal(t.validateInput({ message: "اشرح", law_slug: bad }).ok, false, String(bad));
  }
  // Owner v9 (OWN15-07 ب): one merged regulation item, only under an article and only by its id.
  const regulation_id = "4a1582fb-eb45-5f95-9288-e743f9161535";
  assert.equal(t.retrieval?.pinRegulationFrom, "regulation_id");
  assert.deepEqual(t.validateInput({ message: "اشرح", article_id: "labor-law__art-80", regulation_id }), {
    ok: true,
    input: { message: "اشرح", article_id: "labor-law__art-80", law_slug: null, regulation_id },
  });
  assert.deepEqual(t.validateInput({ message: "اشرح", regulation_id }), { ok: true, input: { message: "اشرح", article_id: null, law_slug: null } });
  for (const bad of ["1", "x'; drop", 7]) assert.equal(t.validateInput({ message: "اشرح", article_id: "a", regulation_id: bad }).ok, false, String(bad));
  assert.equal(t.validateOutput({ reply: "" }, {}), null);
});

test("owner v9 OWN15-07 ب: «اشرح لي» on a regulation block — its id goes to the retrieval with its article", async () => {
  const pins: RetrievalPin[] = [];
  const { client } = db();
  const regulation_id = "4a1582fb-eb45-5f95-9288-e743f9161535";
  const r = await startRunWith(client as never, deps(queries(["فسخ"]), pins), actor("individual"), body({ message: "اشرح لي النص رقم 4", article_id: "labor__art-80", regulation_id }));
  assert.equal(r.status, 200);
  assert.deepEqual(pins, [{ question: "اشرح لي النص رقم 4", articleId: "labor__art-80", regulationId: regulation_id }]);
});

test("an individual on the library page gets an answer; the open article goes to the retrieval", async () => {
  const pins: RetrievalPin[] = [];
  const { client } = db();
  const r = await startRunWith(client as never, deps(queries(["فسخ عقد العمل"]), pins), actor("individual"), body({ message: "اشرح لي هذه المادة", article_id: "labor__art-80" }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.output, { reply: "شرح المادة [S1]" });
  assert.deepEqual(pins, [{ question: "اشرح لي هذه المادة", articleId: "labor__art-80" }]);
});

test("the law page and the question go to the retrieval (owner's live test 29 Oct)", async () => {
  const pins: RetrievalPin[] = [];
  const { client } = db();
  const r = await startRunWith(client as never, deps(queries(["المستفيد"]), pins), actor("individual"), body({ message: "من هو المستفيد؟", law_slug: "social-security-law" }));
  assert.equal(r.status, 200);
  assert.deepEqual(pins, [{ question: "من هو المستفيد؟", lawSlug: "social-security-law" }]);
});

test("an article the question names is enough to answer from when the search writer finds nothing", async () => {
  for (const input of [{ message: "ما هي المادة الأولى من نظام العمل؟" }, { message: "ما هي المادة الأولى؟", law_slug: "labor-law" }]) {
    const { client, log } = db();
    const r = await startRunWith(client as never, deps(queries([]), []), actor("lawyer"), body(input));
    assert.equal(r.status, 200, input.message);
    assert.ok(!log.some((q) => q.table === "ai_fail_run"));
  }
  // «المادة الأولى» with no law and no law page names nothing.
  const { client, log } = db();
  const r = await startRunWith(client as never, deps(queries([]), []), actor("lawyer"), body({ message: "ما هي المادة الأولى؟" }));
  assert.equal(r.status, 502);
  assert.ok(log.some((q) => q.table === "ai_fail_run"));
});

test("with an open article, a search writer that finds nothing still leads to an answer", async () => {
  const pins: RetrievalPin[] = [];
  const calls: string[] = [];
  const { client, log } = db();
  const r = await startRunWith(client as never, deps({ kind: "failed", code: "timeout", detail: "slow" }, pins, calls), actor("lawyer"), body({ message: "اشرح", article_id: "labor__art-80" }));
  assert.equal(r.status, 200);
  assert.deepEqual(calls, [LIB_QUERIES_PATH, "nzamy-ai/library-assistant"]);
  assert.ok(!log.some((q) => q.table === "ai_fail_run"));
});

test("without an open article, no searches is still a refund", async () => {
  const { client, log } = db();
  const r = await startRunWith(client as never, deps(queries([]), []), actor("lawyer"), body({ message: "سؤال عام" }));
  assert.equal(r.status, 502);
  assert.ok(log.some((q) => q.table === "ai_fail_run"));
});

// The library lock (readQuota.isLibraryAiTool, wired in /api/v1/ai/runs): the
// route's libraryAccess is told which tool is running, and its lock refusal
// stops the run before ai_start_run, so a locked reader is never charged.
const LOCKED = {
  status: 423,
  body: { error: "أُوقفت القراءة في المكتبة القانونية لحسابك مؤقتاً", code: "library_security_lock", reference: "SEC-1", support: "/contact" },
};

test("the library lock refuses before the charge: 423, the lock's own body, no ai_start_run", async () => {
  const asked: string[] = [];
  const calls: string[] = [];
  const { client, log } = db();
  const d: StartRunDeps = {
    ...deps(queries(["فسخ عقد العمل"]), [], calls),
    libraryAccess: async (toolId) => {
      asked.push(toolId);
      return LOCKED;
    },
  };
  const r = await startRunWith(client as never, d, actor("individual"), body({ message: "اشرح لي هذه المادة", article_id: "labor__art-80" }));
  assert.equal(r.status, 423);
  assert.deepEqual(r.body, LOCKED.body);
  assert.deepEqual(asked, ["library-assistant"]);
  assert.ok(!log.some((q) => q.op === "rpc"), "no ai_start_run, no refund: nothing was charged");
  assert.deepEqual(calls, [], "no n8n call either");
});

test("a tool without library retrieval never asks the library lock", async () => {
  const asked: string[] = [];
  const { client, log } = fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: { "echo-fast": { mode: "live" } } } };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      return { data: [{ run_id: RUN, created: true, status: "running", charged: true, charged_points: 1 }] };
    }
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    return {};
  });
  const d: StartRunDeps = {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async () => ({ kind: "result", result: { run_id: RUN, status: "succeeded", output: { echo: "مرحبا" }, citations: [] } }),
    libraryAccess: async (toolId) => {
      asked.push(toolId);
      return LOCKED;
    },
  };
  const r = await startRunWith(client as never, d, actor("lawyer"), { tool: "echo-fast", input: { text: "مرحبا" }, idempotencyKey: "key-abcdef01" });
  assert.equal(r.status, 200);
  assert.deepEqual(asked, []);
  assert.ok(log.some((q) => q.op === "rpc" && q.table === "ai_start_run"));
});

// Owner Q485 (N02-7 / N06-18): the library assistant never drafts. A request
// for a memo / claim / appeal is refused right after the input check: no
// charge, no library search, no n8n call. The drafter is offered only to a
// caller who may run «الصائغ القانوني».
// Owner v10 (19 Dec 2026), changed on purpose: a client is offered a lawyer, not text only.
test("a drafting request is refused before the charge, with the drafter for a lawyer and a lawyer for a client", async () => {
  const DRAFTER = { label: "افتح الصائغ القانوني", href: "/ai/draft" };
  const LAWYER_FORM = { label: "اطلبها من محامٍ", href: "/dashboard/client/requests/new?type=general" };
  const cases: Array<[string, string, { label: string; href: string } | undefined]> = [
    ["lawyer", "advocate", DRAFTER],
    ["firm", "advocate", DRAFTER],
    ["admin", "advocate", DRAFTER],
    ["lawyer", "consultant", undefined],
    ["individual", "advocate", LAWYER_FORM],
    ["corporate", "advocate", LAWYER_FORM],
  ];
  for (const [userType, practiceKind, action] of cases) {
    const calls: string[] = [];
    const pins: RetrievalPin[] = [];
    const { client, log } = db();
    const who: RunActor = { userId: "u-1", userType, practiceKind: practiceKind as RunActor["practiceKind"], displayName: null };
    const r = await startRunWith(client as never, deps(queries(["مذكرة"]), pins, calls), who, body({ message: "اكتب لي مذكرة اعتراضية على الحكم" }));
    assert.equal(r.status, 422, userType);
    assert.equal(r.body.code, "drafting_refused", userType);
    assert.match(String(r.body.error), /لا يكتب المذكرات/);
    assert.deepEqual(r.body.action, action, `${userType}/${practiceKind}`);
    assert.ok(!log.some((q) => q.op === "rpc"), "no ai_start_run: nothing was charged");
    assert.deepEqual(calls, [], "no n8n call");
    assert.deepEqual(pins, [], "no library search");
  }
});

test("a question about a pleading still goes to the assistant", async () => {
  const { client } = db();
  const r = await startRunWith(client as never, deps(queries(["مدة الاستئناف"]), []), actor("lawyer"), body({ message: "ما هي مدة الاستئناف؟" }));
  assert.equal(r.status, 200);
});
