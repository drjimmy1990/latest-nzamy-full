/**
 * l28-history-client.test.ts — batch l28 Track H: a tool page opened with
 * `?run=<id>` draws that stored run again, at no charge (aiRunClient.open, read
 * by useAiRun("<tool>") on mount). It hydrates ONLY when every rule holds:
 *
 *   1. the run is the session user's own  — GET /runs/<id> answers 404 otherwise
 *      (pinned in l28-history.test.ts); a 404, like a 401, a 503 or any other
 *      failed read, shows «تعذّر فتح هذه النتيجة الآن» (fix round 1, review
 *      minor 9: never a silent empty form) and draws nothing of the run;
 *   2. it is not hidden                   — the same 404;
 *   3. it succeeded                       — a running or failed run shows a short
 *      Arabic line and is never followed (no timer is left);
 *   4. its tool is the hook's tool        — another tool's run is ignored silently.
 *
 * And nothing is charged: the only request is one GET of the run.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l28-history-client.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createAiRunClient,
  IDLE_RUN,
  RUN_REOPEN_FAILED_AR,
  RUN_REOPEN_RUNNING_AR,
  RUN_REOPEN_UNAVAILABLE_AR,
  RUN_REOPEN_UNAVAILABLE_CODE,
  RUN_STILL_RUNNING_CODE,
  type AiRunState,
} from "./aiRunClient.ts";

const RUN = "0b6d0c4e-1111-4222-8333-444455556666";
const ONE = `/api/v1/ai/runs/${RUN}`;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
};

function harness(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const timers = new Map<number, () => void>();
  let nextId = 1;
  const calls: { url: string; method: string }[] = [];
  const states: AiRunState[] = [];
  const client = createAiRunClient({
    onChange: (s) => states.push(s),
    fetch: ((url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET" });
      return Promise.resolve(handler(url, init));
    }) as unknown as typeof fetch,
    setTimeout: ((fn: () => void) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    }) as never,
    clearTimeout: ((id: number) => timers.delete(id)) as never,
    now: () => 1_000_000,
    newKey: () => "key-0123456789",
  });
  return { client, calls, states, pending: () => timers.size, last: () => states[states.length - 1] ?? IDLE_RUN };
}

const stored = (patch: Record<string, unknown> = {}) => ({
  run: {
    id: RUN, tool: "simple-contract", status: "succeeded", charged_points: 40, charged: true,
    output: { title: "عقد", sections: [{ heading: "البند", body: "النص [S1]" }] },
    citations: [{ sid: "S1", title: "نظام", url: "/laws/x" }],
    ...patch,
  },
});

test("a succeeded own run of the hook's tool: drawn as done, from one GET, no POST, nothing charged on screen", async () => {
  const h = harness(() => json(stored()));
  assert.equal(await h.client.open(RUN, "simple-contract"), "opened");
  const s = h.last();
  assert.equal(s.phase, "done");
  assert.equal(s.runId, RUN);
  assert.equal(s.reopened, true, "the page may say it is an earlier result");
  assert.deepEqual(s.output, stored().run.output);
  assert.deepEqual(s.citations, stored().run.citations);
  assert.equal(s.chargedPoints, 0, "opening it again charges nothing, so the screen says nothing was charged");
  assert.deepEqual(h.calls, [{ url: ONE, method: "GET" }], "one read, never POST /api/v1/ai/runs");
  assert.equal(h.pending(), 0);
});

test("rule 1+2: someone else's run or a deleted one (404), a signed-out read, a server error or a broken reply draws nothing of it, and says so in one line", async () => {
  assert.equal(RUN_REOPEN_UNAVAILABLE_AR, "تعذّر فتح هذه النتيجة الآن");
  for (const reply of [json({ error: "غير موجود" }, 404), json({}, 401), json({}, 403), json({}, 503), json({}, 429), json({ nope: 1 })]) {
    const h = harness(() => reply.clone());
    assert.equal(await h.client.open(RUN, "simple-contract"), "not_ready", String(reply.status));
    const s = h.last();
    assert.equal(s.phase, "error", "never a silent empty form");
    assert.equal(s.code, RUN_REOPEN_UNAVAILABLE_CODE);
    assert.equal(s.error, RUN_REOPEN_UNAVAILABLE_AR);
    assert.equal(s.output, null, "nothing of the run");
    assert.equal(s.reopened, true);
    assert.equal(h.pending(), 0, "and nothing is followed or retried");
    assert.equal(h.calls.length, 1);
  }
  // A network error too.
  const down = harness(() => Promise.reject(new Error("offline")));
  assert.equal(await down.client.open(RUN, "simple-contract"), "not_ready");
  assert.equal(down.last().error, RUN_REOPEN_UNAVAILABLE_AR);
});

test("rule 3: a running run says so in one line and is never followed; a failed one says it has no result", async () => {
  const running = harness(() => json(stored({ status: "running", output: null })));
  assert.equal(await running.client.open(RUN, "simple-contract"), "not_ready");
  assert.equal(running.last().phase, "error");
  assert.equal(running.last().code, RUN_STILL_RUNNING_CODE, "the stage shows the link to follow it on its own page");
  assert.equal(running.last().error, RUN_REOPEN_RUNNING_AR);
  assert.equal(running.last().output, null);
  assert.equal(running.pending(), 0, "no poll was scheduled");
  await settle();
  assert.equal(running.calls.length, 1);

  for (const status of ["failed", "timed_out", "weird"]) {
    const h = harness(() => json(stored({ status, output: null, error_code: "model_error", refunded_at: "2026-12-07T10:00:00Z" })));
    assert.equal(await h.client.open(RUN, "simple-contract"), "not_ready", status);
    assert.equal(h.last().phase, "error", status);
    assert.equal(h.last().error, RUN_REOPEN_FAILED_AR, status);
    assert.equal(h.last().output, null, status);
    assert.equal(h.pending(), 0, status);
  }
  // A held run (review mode, retired) shows the page's own held line, never its output.
  const held = harness(() => json(stored({ status: "review", output: { secret: 1 } })));
  assert.equal(await held.client.open(RUN, "simple-contract"), "not_ready");
  assert.equal(held.last().phase, "review");
  assert.equal(held.last().output, null);
  assert.equal(held.pending(), 0);
  assert.match(RUN_REOPEN_RUNNING_AR, /قيد التنفيذ/);
  assert.match(RUN_REOPEN_FAILED_AR, /لم يكتمل/);
});

test("rule 4: a run of another tool is ignored silently (a page with two hooks opens the run in the right one)", async () => {
  const h = harness(() => json(stored({ tool: "contract-review" })));
  assert.equal(await h.client.open(RUN, "simple-contract"), "ignored");
  assert.equal(h.states.length, 0);
  const missing = harness(() => json(stored({ tool: undefined })));
  assert.equal(await missing.client.open(RUN, "simple-contract"), "ignored");
  assert.equal(missing.states.length, 0);
});

test("a bad id or no tool never reads anything; a run in progress on the page is never replaced", async () => {
  const h = harness(() => json(stored()));
  assert.equal(await h.client.open("x", "simple-contract"), "ignored");
  assert.equal(await h.client.open(RUN, ""), "ignored");
  assert.equal(h.calls.length, 0);

  // The page's own run is on its way: open() leaves it alone.
  let release!: (r: Response) => void;
  const busy = harness((url, init) => (init?.method === "POST" ? new Promise<Response>((r) => (release = r)) : json(stored())));
  void busy.client.start("simple-contract", { type: "x" });
  assert.equal(busy.last().phase, "starting");
  assert.equal(await busy.client.open(RUN, "simple-contract"), "ignored");
  assert.equal(busy.last().phase, "starting");
  release(json({ runId: RUN, output: { title: "ت", sections: [] }, citations: [] }));
  await settle();
  assert.equal(busy.last().phase, "done");
  assert.equal(busy.last().reopened, false);
  busy.client.stop();
});

test("a start, a reset or leaving the page while the run is read wins: its reply is dropped", async () => {
  for (const act of ["reset", "stop"] as const) {
    let release!: (r: Response) => void;
    const h = harness(() => new Promise<Response>((r) => (release = r)));
    const opening = h.client.open(RUN, "simple-contract");
    h.client[act]();
    const before = h.states.length;
    release(json(stored()));
    assert.equal(await opening, "ignored", act);
    assert.equal(h.states.length, before, act);
    assert.notEqual(h.last().phase, "done", act);
  }
});

test("a fresh start clears the reopened mark", async () => {
  const h = harness((url, init) => (init?.method === "POST" ? json({ runId: RUN, output: { a: 1 }, citations: [] }) : json(stored())));
  await h.client.open(RUN, "simple-contract");
  assert.equal(h.last().reopened, true);
  await h.client.start("simple-contract", { type: "x" });
  assert.equal(h.last().reopened, false);
  assert.equal(IDLE_RUN.reopened, false);
  h.client.stop();
});

test("useAiRun(\"<tool>\") reads ?run= on mount from the address, without useSearchParams (no Suspense needed)", () => {
  const hook = readFileSync(new URL("../../hooks/useAiRun.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(hook.includes("export function useAiRun(tool?: string)"), "the tool is optional: a page that passes none is unchanged");
  assert.ok(hook.includes("const runId = reopenRunIdFrom(window.location.search);"));
  assert.ok(hook.includes("if (!tool) return;"));
  // Review minor 3: once drawn, `run` leaves the address (a top-up return or a tab switch never carries it).
  assert.ok(hook.includes("void client.open(runId, tool).then((result) => {\n      if (result === \"ignored\") return;\n      forgetReopenIntent(storage);\n      dropRunParam();\n    });"));
  assert.ok(hook.includes("window.history.replaceState(window.history.state, \"\", withoutRunParam(window.location.href));"));
  // …and a tool draft waiting to be restored (the top-up return) wins, unless «افتح النتيجة» was just pressed for this run.
  assert.ok(hook.includes("if (!hasReopenIntent(storage, runId) && loadToolDraft(storage, tool, Date.now())) {\n      dropRunParam();\n      return;\n    }"));
  assert.doesNotMatch(hook, /useSearchParams/);
  // Nothing on the charge path: open() never POSTs and the hook adds no start() call.
  assert.equal((hook.match(/client\.start\(/g) ?? []).length, 1);
});

test("simple-contract opts in (its result is drawn from the hook's state alone)", () => {
  const page = readFileSync(new URL("../../app/ai/simple-contract/_components/SimpleContractTool.tsx", import.meta.url), "utf8");
  assert.ok(page.includes('const run = useAiRun("simple-contract");'));
  assert.ok(page.includes("const draft = run.phase === \"done\" ? asContractDraft(run.output) : null;"));
});
