/**
 * answerPresentationHandlers.test.ts — G2 of the individual-answer fix pass
 * (owner v3, 09 item 3): the JSON the run-reading routes ACTUALLY return for
 * an individual's row has no sources, no citation link data and no [S#]
 * markers, and a lawyer's row comes back exactly as the route shaped it
 * before. The real handlers run (routeHarness.test-helper.ts); only
 * next/server and the Supabase clients are stand-ins. Each individual case
 * fails if the route hands back the raw row.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/answerPresentationHandlers.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { callRoute, fakeSupabase, loadRoute, type FakeAnswer, type FakeQuery } from "./routeHarness.test-helper.ts";
import { historyDetail, historyItem } from "./aiHistory.ts";
import { toExtRunResponse, type ExtRunRow } from "../ext/extRuns.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const ORIGIN = "https://nezamy.test";
const INDIVIDUAL = { id: "aaaaaaaa-0000-4000-8000-000000000001" };
const LAWYER = { id: "aaaaaaaa-0000-4000-8000-000000000002" };
const TOKEN = "Bearer nzy_pat_abcdefghijklmnopqrstuvwx";

/** A stored quick answer: [S#] markers (plain and the combined form), a source list, a check, citation links. */
const RAW = Object.freeze({
  id: RUN,
  tool: "quick-answer",
  variant: null,
  class: null,
  status: "succeeded",
  price_points: 1,
  charged_points: 1,
  charged: true,
  conversation_id: null,
  input: { question: "هل يحق لي فسخ عقد الإيجار قبل نهايته؟" },
  output: {
    answer: "يحق لك الفسخ بعد إنذار المستأجر كتابةً [S1] ومضي المدة النظامية [S1، S2].",
    sources: [{ sid: "S1", title: "نظام إيجار العقار — المادة 12", url: "/laws/rent#rent__art-12" }],
    citation_check: { ok: true, cited: ["S1", "S2"] },
  },
  citations: [
    { sid: "S1", kind: "law", title: "نظام إيجار العقار — المادة 12", url: "/laws/rent#rent__art-12", id: "rent__art-12", status: "verified" },
    { sid: "S2", kind: "principle", title: "مبدأ قضائي 1440/5", url: "/precedents/p-1440-5", id: "p-1440-5", status: "verified" },
  ],
  error_code: null,
  progress_step: null,
  created_at: "2026-12-12T10:00:00.000Z",
  finished_at: "2026-12-12T10:00:09.000Z",
  refunded_at: null,
});

/** What the raw row would put on the wire. */
const LEAK = /\[S\d|【S|\/laws\/|\/precedents\/|rent__art|p-1440-5|"sid"|citation_check|"sources"|المادة 12|1440\/5/;

const EVENTS = [
  { id: 1, kind: "step", label: "يقرأ السؤال" },
  { id: 2, kind: "law", label: "نظام إيجار العقار — المادة 12" },
  { id: 3, kind: "principle", label: "مبدأ قضائي 1440/5" },
];

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const single = (q: FakeQuery) => q.calls.some(([m]) => m === "maybeSingle" || m === "single");

function db(userType: string, userId: string): FakeAnswer {
  return (q) => {
    if (q.table === "profiles") return { data: { user_type: userType } };
    if (q.table === "api_token_lookup") return { data: [{ id: "tok-1", user_id: userId, scopes: ["ai:run"], device_hash: "d" }] };
    if (q.table === "platform_settings") return { data: null };
    if (q.table === "progress_events") return { data: EVENTS };
    if (q.table === "ai_runs") {
      if (q.columns === "tool") return { data: { tool: RAW.tool } };
      if (q.columns === "id, status, progress_step") return { data: { id: RUN, status: "succeeded", progress_step: null } };
      return { data: single(q) ? plain(RAW) : [plain(RAW)] };
    }
    return { data: null };
  };
}

// ── GET /api/v1/ai/runs/<id> ─────────────────────────────────────────────────

test("runs/[id]: an individual's run comes back practical — no citations, no sources, no markers", async () => {
  const route = await loadRoute("app/api/v1/ai/runs/[id]/route.ts");
  fakeSupabase(INDIVIDUAL, db("individual", INDIVIDUAL.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/runs/${RUN}`, { params: { id: RUN } });
  assert.equal(status, 200);
  const run = body.run as Record<string, unknown>;
  assert.deepEqual(run.citations, []);
  const output = run.output as Record<string, unknown>;
  assert.equal(output.practical, true);
  assert.match(String(output.answer), /يحق لك الفسخ بعد إنذار المستأجر كتابةً/);
  assert.doesNotMatch(JSON.stringify(body), LEAK);
});

test("runs/[id]: a lawyer's run comes back exactly as stored", async () => {
  const route = await loadRoute("app/api/v1/ai/runs/[id]/route.ts");
  fakeSupabase(LAWYER, db("lawyer", LAWYER.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/runs/${RUN}`, { params: { id: RUN } });
  assert.equal(status, 200);
  assert.deepEqual(body.run, plain(RAW));
});

// ── GET /api/v1/ai/history ───────────────────────────────────────────────────

test("history ?id=: an individual's whole answer has no markers", async () => {
  const route = await loadRoute("app/api/v1/ai/history/route.ts");
  fakeSupabase(INDIVIDUAL, db("individual", INDIVIDUAL.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/history?id=${RUN}`);
  assert.equal(status, 200);
  const run = body.run as Record<string, unknown>;
  assert.match(String(run.answer), /يحق لك الفسخ/);
  assert.doesNotMatch(JSON.stringify(body), LEAK);
});

test("history list: an individual's answer excerpt has no markers (the combined [S1، S2] form included)", async () => {
  const route = await loadRoute("app/api/v1/ai/history/route.ts");
  fakeSupabase(INDIVIDUAL, db("individual", INDIVIDUAL.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/history`);
  assert.equal(status, 200);
  const runs = body.runs as Array<Record<string, unknown>>;
  assert.equal(runs.length, 1);
  assert.match(String(runs[0].answer), /يحق لك الفسخ/);
  assert.doesNotMatch(JSON.stringify(body), LEAK);
});

test("history: a lawyer's detail and list come back as before", async () => {
  const route = await loadRoute("app/api/v1/ai/history/route.ts");
  fakeSupabase(LAWYER, db("lawyer", LAWYER.id));
  const one = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/history?id=${RUN}`);
  assert.equal(one.status, 200);
  assert.match(String((one.body.run as Record<string, unknown>).answer), /\[S1\]/, "a lawyer keeps his markers");
  assert.deepEqual(one.body, { run: plain(historyDetail(plain(RAW))), deleteAvailable: true });
  const list = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/history`);
  assert.deepEqual(list.body, { runs: [plain(historyItem(plain(RAW)))], hasMore: false, deleteAvailable: true });
});

// ── GET /api/v1/ai/runs/progress?key= and /api/v1/ai/runs/<id>/events ────────

test("progress (by key): an individual's waiting screen gets no titles of the texts found", async () => {
  const route = await loadRoute("app/api/v1/ai/runs/progress/route.ts");
  fakeSupabase(INDIVIDUAL, db("individual", INDIVIDUAL.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/runs/progress?key=abcdefgh12345678`);
  assert.equal(status, 200);
  assert.deepEqual(body.events, [EVENTS[0]]);
  assert.equal(body.runId, RUN);
  assert.doesNotMatch(JSON.stringify(body), LEAK);
});

test("progress (by key): a lawyer's events come back whole", async () => {
  const route = await loadRoute("app/api/v1/ai/runs/progress/route.ts");
  fakeSupabase(LAWYER, db("lawyer", LAWYER.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/runs/progress?key=abcdefgh12345678`);
  assert.equal(status, 200);
  assert.deepEqual(body, { runId: RUN, status: "succeeded", step: null, events: EVENTS, final: true });
});

test("events (by run id): an individual's waiting screen gets no titles of the texts found", async () => {
  const route = await loadRoute("app/api/v1/ai/runs/[id]/events/route.ts");
  fakeSupabase(INDIVIDUAL, db("individual", INDIVIDUAL.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/runs/${RUN}/events`, { params: { id: RUN } });
  assert.equal(status, 200);
  assert.deepEqual(body.events, [EVENTS[0]]);
  assert.doesNotMatch(JSON.stringify(body), LEAK);
});

test("events (by run id): a lawyer's events come back whole", async () => {
  const route = await loadRoute("app/api/v1/ai/runs/[id]/events/route.ts");
  fakeSupabase(LAWYER, db("lawyer", LAWYER.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ai/runs/${RUN}/events`, { params: { id: RUN } });
  assert.equal(status, 200);
  assert.deepEqual(body, { status: "succeeded", step: null, events: EVENTS, final: true });
});

// ── GET /api/v1/ext/ai/runs/<id> (the add-in / MCP token door) ────────────────

test("ext runs/[id]: an individual's run comes back practical over the token door too", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/[id]/route.ts");
  fakeSupabase(null, db("individual", INDIVIDUAL.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ext/ai/runs/${RUN}`, {
    params: { id: RUN },
    headers: { authorization: TOKEN },
  });
  assert.equal(status, 200);
  assert.deepEqual(body.citations, []);
  assert.equal((body.output as Record<string, unknown>).practical, true);
  assert.match(String((body.output as Record<string, unknown>).answer), /يحق لك الفسخ/);
  assert.doesNotMatch(JSON.stringify(body), LEAK);
});

test("ext runs/[id]: a lawyer's run comes back exactly as toExtRunResponse shapes it", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/[id]/route.ts");
  fakeSupabase(null, db("lawyer", LAWYER.id));
  const { status, body } = await callRoute(route, "GET", `${ORIGIN}/api/v1/ext/ai/runs/${RUN}`, {
    params: { id: RUN },
    headers: { authorization: TOKEN },
  });
  assert.equal(status, 200);
  assert.deepEqual(body, plain(toExtRunResponse(plain(RAW) as unknown as ExtRunRow, String(body.request_id))));
  assert.match(JSON.stringify(body.citations), /\/laws\/rent/, "a lawyer keeps his citation links");
});
