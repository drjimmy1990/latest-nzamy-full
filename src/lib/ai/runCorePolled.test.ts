/**
 * Owner package 1–2 Dec, item ١٥ (batch l24): the library assistant's
 * question, answered while the page polls. With `poll: true` the run is
 * charged and answered 202 at once; the searches and the n8n call run after
 * the reply (the route's `defer`), and the page polls GET /api/v1/ai/runs/<id>.
 * Without it — the extension, an old page — the answer stays in the request,
 * exactly as before. Every failure after the 202 refunds, once.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/runCorePolled.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { POLLED_DEADLINE_MARGIN_MS, POLLED_FAST_TOOLS, fastAnswerTimeoutMs, startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import type { N8nCall, N8nOutcome } from "./n8nClient.ts";
import type { Retrieved } from "./retrieval.ts";
import { AI_TOOLS, FAST_DEADLINE_SECONDS, FAST_TIMEOUT_MS, LIB_QUERIES_PATH } from "./tools.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const LAWYER: RunActor = { userId: "u-1", userType: "lawyer", practiceKind: "advocate", displayName: null };
const ON = { "library-assistant": { mode: "live" }, "quick-answer": { mode: "live" } };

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
  sources: [{ sid: "S1", kind: "article", title: "نظام العمل — المادة ٨٠", text: "لا يجوز…" }],
  map: { S1: { kind: "article", id: "labor__art-80", title: "نظام العمل — المادة ٨٠", url: "/laws/labor#labor__art-80" } },
};

type Call = Pick<N8nCall, "path" | "mode" | "body" | "timeoutMs">;

/** A fake clock: the search writer takes `searchMs`; `answer` is the tool's reply. */
function harness(opts: { searchMs?: number; answer?: N8nOutcome; defer?: StartRunDeps["defer"] | "capture" | "none" } = {}) {
  let t = 1_000_000;
  const calls: Call[] = [];
  const tasks: Array<() => Promise<void>> = [];
  const defer =
    opts.defer === "none"
      ? undefined
      : opts.defer === "capture" || opts.defer === undefined
        ? (task: () => Promise<void>) => void tasks.push(task)
        : opts.defer;
  const deps: StartRunDeps = {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    clock: () => t,
    now: () => new Date(t),
    n8n: async (call) => {
      calls.push(call);
      if (call.path === LIB_QUERIES_PATH) {
        t += opts.searchMs ?? 0;
        return { kind: "result", result: { run_id: RUN, status: "succeeded", output: { queries: ["فصل العامل"] } } };
      }
      return opts.answer ?? { kind: "result", result: { run_id: RUN, status: "succeeded", output: { reply: "الجواب [S1]" }, citations: ["S1"] } };
    },
    libraryAccess: async () => null,
    retrieve: async () => FOUND,
    ...(defer ? { defer } : {}),
  };
  return { deps, calls, tasks, answerCall: () => calls.find((c) => c.path !== LIB_QUERIES_PATH) };
}

const ask = (over: Record<string, unknown> = {}) => ({
  tool: "library-assistant",
  input: { message: "ما حكم فصل العامل دون إشعار؟" },
  idempotencyKey: "key-libpoll01",
  ...over,
});
const failCodes = (log: FakeQuery[]) =>
  log.filter((q) => q.op === "rpc" && q.table === "ai_fail_run").map((q) => (q.payload as Record<string, unknown>).p_code);
const settled = (log: FakeQuery[]) =>
  log.filter((q) => q.table === "ai_runs" && q.op === "update" && (q.payload as Record<string, unknown> | undefined)?.status === "succeeded");

test("polled: charged, 202 at once, nothing searched or sent before the reply; the run settles after it", async () => {
  const { client, log } = db();
  const h = harness();
  const r = await startRunWith(client as never, h.deps, LAWYER, ask({ poll: true }));
  assert.equal(r.status, 202);
  const { conversationId, ...rest } = r.body as Record<string, unknown>;
  assert.deepEqual(rest, { runId: RUN, status: "running", chargedPoints: 5, creditUsed: false });
  assert.match(String(conversationId), /^[0-9a-f-]{36}$/, "the conversation goes with the 202 (the poll's row has none)");
  assert.equal(h.calls.length, 0, "no search writer, no tool before the reply");
  assert.equal(h.tasks.length, 1);
  await h.tasks[0]();
  assert.deepEqual(h.calls.map((c) => c.path), [LIB_QUERIES_PATH, AI_TOOLS["library-assistant"].n8nPath]);
  assert.equal(h.answerCall()?.mode, "sync", "the tool still answers in its call (no callback)");
  assert.equal(settled(log).length, 1, "the answer is stored on the run for the poll");
  assert.deepEqual(failCodes(log), []);
});

test("polled: the model gets the full wait, cut to end before the run's deadline", async () => {
  // Slow searches (40 s): in the request, the model got only MIN_ANSWER_MS.
  {
    const h = harness({ searchMs: 40_000 });
    await startRunWith(db().client as never, h.deps, LAWYER, ask({ poll: true }));
    await h.tasks[0]();
    assert.equal(h.answerCall()?.timeoutMs, FAST_DEADLINE_SECONDS * 1000 - 40_000 - POLLED_DEADLINE_MARGIN_MS);
  }
  // Fast searches: the same longest wait n8n already answers within — never longer.
  {
    const h = harness({ searchMs: 2_000 });
    await startRunWith(db().client as never, h.deps, LAWYER, ask({ poll: true }));
    await h.tasks[0]();
    assert.equal(h.answerCall()?.timeoutMs, FAST_TIMEOUT_MS);
  }
  // The pure rule: in the request unchanged; polled never past the deadline less the margin.
  assert.equal(fastAnswerTimeoutMs(false, 40_000, 50_000), 15_000);
  assert.equal(fastAnswerTimeoutMs(false, 5_000, 85_000), FAST_TIMEOUT_MS - 5_000);
  assert.equal(fastAnswerTimeoutMs(true, 75_000, 15_000), 5_000);
  assert.equal(fastAnswerTimeoutMs(true, 0, 90_000), FAST_TIMEOUT_MS);
  for (const until of [90_000, 60_000, 30_000, 12_000]) {
    assert.ok(fastAnswerTimeoutMs(true, 0, until) <= until - POLLED_DEADLINE_MARGIN_MS, `${until}: ends before the deadline`);
  }
  assert.ok(FAST_DEADLINE_SECONDS * 1000 - POLLED_DEADLINE_MARGIN_MS >= FAST_TIMEOUT_MS, "a polled run can have the full wait");
});

test("polled: a timeout, an ungrounded answer or a throw after the 202 refunds once (the page reads it on the run)", async () => {
  const cases: Array<[N8nOutcome | "throw", string]> = [
    [{ kind: "failed", code: "timeout", detail: "no answer" }, "timeout"],
    [{ kind: "result", result: { run_id: RUN, status: "succeeded", output: { reply: "من ذاكرتي" }, citations: [] } }, "ungrounded"],
    [{ kind: "failed", code: "n8n_unreachable", detail: "down" }, "n8n_unreachable"],
    ["throw", "internal"],
  ];
  for (const [answer, code] of cases) {
    const { client, log } = db();
    const h = harness(answer === "throw" ? {} : { answer });
    if (answer === "throw") {
      const n8n = h.deps.n8n;
      h.deps.n8n = async (call) => {
        if (call.path !== LIB_QUERIES_PATH) throw new Error("boom");
        return n8n(call);
      };
    }
    const saved = console.error;
    console.error = () => {};
    try {
      assert.equal((await startRunWith(client as never, h.deps, LAWYER, ask({ poll: true }))).status, 202, code);
      assert.deepEqual(failCodes(log), [], `${code}: nothing refunded before the dispatch ran`);
      await h.tasks[0]();
    } finally {
      console.error = saved;
    }
    assert.deepEqual(failCodes(log), [code], `${code}: refunded exactly once`);
    assert.equal(settled(log).length, 0, code);
  }
});

test("not polled: no flag, a flag that is not exactly true, another fast tool, or no defer → the answer in the request", async () => {
  for (const [label, body, defer] of [
    ["no flag", ask(), "capture"],
    ["poll: \"true\"", ask({ poll: "true" }), "capture"],
    ["poll: 1", ask({ poll: 1 }), "capture"],
    ["quick-answer", { tool: "quick-answer", input: { question: "ما أجر العامل عند الفصل؟" }, idempotencyKey: "key-quick0001", poll: true }, "capture"],
    ["no defer (a route without after)", ask({ poll: true }), "none"],
  ] as Array<[string, Record<string, unknown>, "capture" | "none"]>) {
    const h = harness({ searchMs: 40_000, defer: defer, answer: { kind: "result", result: { run_id: RUN, status: "succeeded", output: { reply: "الجواب [S1]", answer: "الجواب [S1]" }, citations: ["S1"] } } });
    const r = await startRunWith(db().client as never, h.deps, LAWYER, body);
    assert.equal(r.status, 200, label);
    assert.equal(h.tasks.length, 0, `${label}: nothing deferred`);
    assert.equal(h.answerCall()?.timeoutMs, 15_000, `${label}: the request's budget (MIN_ANSWER_MS after 40 s of searches)`);
  }
  assert.deepEqual([...POLLED_FAST_TOOLS], ["library-assistant"]);
  assert.equal(AI_TOOLS["library-assistant"].class, "fast", "still a fast tool: the extension's answer stays in its request");
});

test("polled, but `defer` refuses the task: the run goes on in the request, on the request's budget", async () => {
  const h = harness({
    searchMs: 40_000,
    defer: () => {
      throw new Error("after() unavailable");
    },
  });
  const saved = console.error;
  console.error = () => {};
  let r;
  try {
    r = await startRunWith(db().client as never, h.deps, LAWYER, ask({ poll: true }));
  } finally {
    console.error = saved;
  }
  assert.equal(r.status, 200);
  assert.equal(h.answerCall()?.timeoutMs, 15_000, "never the polled wait inside a request");
});
