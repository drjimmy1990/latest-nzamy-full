/**
 * Owner package 1–2 Dec, item ١٥ (batch l24): the library assistant's question
 * is asked once with `poll: true`; a 202 is followed on GET
 * /api/v1/ai/runs/<id> until the run ends. Its reply and citations, or the
 * failure the server recorded (refunded), reach the chat; nothing is asked
 * twice; a server that still answers in the request (200) reads as before.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test "src/app/laws/*\/library-assistant-poll.test.ts"
 */
import test from "node:test";
import assert from "node:assert/strict";
import { EXTRACTION_REFUSAL_AR, LIBRARY_POLL_LIMIT_MS, askLibrary } from "./_library-assistant.ts";
import { EXTRACTION_REFUSAL_TEXT } from "../../../lib/ai/extractionGuard.ts";
import { FAST_DEADLINE_SECONDS } from "../../../lib/ai/tools.ts";
import { JOB_POLL_MS, KEY_POLL_MS, LOST_POST_WATCH_MS } from "../../../lib/ai/aiRunClient.ts";
import { runServer } from "../../../lib/ai/lostReply.test-helper.ts";
import { RUN_ERROR_AR, RUN_NOT_FOUND_AR, RUN_SESSION_LOST_AR, RUN_STILL_RUNNING_AR } from "../../../lib/ai/runErrors.ts";
import { FOUNDER_CREDIT_REFUNDED_FAILURE } from "../../../lib/membership/founderPlan.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const CONV = "22222222-3333-4444-8555-666666666666";

type Answer = { status: number; body?: unknown } | "network";

/** POST answers `start`; each GET answers the next of `polls` (the last one repeats). */
function server(start: { status: number; body: unknown }, polls: Answer[]) {
  const posts: Array<Record<string, unknown>> = [];
  const gets: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(start.body), { status: start.status, headers: { "Content-Type": "application/json" } });
    }
    gets.push(url);
    const a = polls[Math.min(gets.length - 1, polls.length - 1)];
    if (a === "network") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetchImpl, posts, gets };
}

/** A clock that moves only when the poll sleeps. */
function clock() {
  let t = 0;
  const slept: number[] = [];
  return { wait: { now: () => t, sleep: async (ms: number) => void (slept.push(ms), (t += ms)) }, slept };
}

const accepted = (over: Record<string, unknown> = {}) => ({
  status: 202,
  body: { runId: RUN, status: "running", chargedPoints: 5, creditUsed: false, conversationId: CONV, ...over },
});
const running = { status: 200, body: { run: { id: RUN, status: "running", output: null, citations: null, error_code: null, refunded_at: null } } };
const done = {
  status: 200,
  body: { run: { id: RUN, status: "succeeded", output: { reply: "الجواب [S1]" }, citations: [{ sid: "S1", title: "نظام العمل — المادة ٨٠" }], error_code: null } },
};
const failed = (code: string, refunded = true) => ({
  status: 200,
  body: { run: { id: RUN, status: "failed", output: null, citations: null, error_code: code, refunded_at: refunded ? "2026-12-03T10:00:00Z" : null } },
});

test("the question asks to be polled, once; a 202 is followed until the answer, which keeps its citations and conversation", async () => {
  const s = server(accepted(), [running, "network", { status: 503, body: { error: "x" } }, running, done]);
  const c = clock();
  const a = await askLibrary({ message: "ما حكم الفصل؟", conversationId: null }, "/laws/labor-law", s.fetchImpl, undefined, c.wait);
  assert.deepEqual(a, { text: "الجواب [S1]", citations: [{ sid: "S1", title: "نظام العمل — المادة ٨٠" }], conversationId: CONV });
  assert.equal(s.posts.length, 1, "asked once, never again while polling");
  assert.equal(s.posts[0].poll, true);
  assert.equal(s.posts[0].tool, "library-assistant");
  assert.deepEqual(s.gets, Array(5).fill(`/api/v1/ai/runs/${RUN}`), "a network error and a 503 are read again, not a failure");
  assert.ok(c.slept.every((ms) => ms === JOB_POLL_MS), "the job tools' interval");
});

test("a failure after the 202 is the server's recorded one, refunded (or the founder credit given back)", async () => {
  const cases: Array<[ReturnType<typeof failed>, boolean, string]> = [
    [failed("ungrounded"), false, RUN_ERROR_AR.ungrounded],
    [failed("no_sources"), false, RUN_ERROR_AR.no_sources],
    [failed("timeout"), false, RUN_ERROR_AR.timeout],
    [failed("n8n_unreachable"), false, "تعذّر إكمال الطلب، وأُعيدت نقاطك"],
    [failed("ungrounded"), true, FOUNDER_CREDIT_REFUNDED_FAILURE],
    [failed("internal", false), false, "تعذّر إكمال الطلب"],
  ];
  for (const [poll, creditUsed, text] of cases) {
    const s = server(accepted({ creditUsed }), [running, poll]);
    const a = await askLibrary({ message: "س" }, "/laws/a", s.fetchImpl, undefined, clock().wait);
    assert.deepEqual(a, { text, citations: [], refused: true }, JSON.stringify(poll.body.run.error_code));
  }
});

test("an answer the output filter blocked reads as the extraction refusal (pinned to the server's sentence)", async () => {
  assert.equal(EXTRACTION_REFUSAL_AR, EXTRACTION_REFUSAL_TEXT);
  const s = server(accepted(), [failed("output_blocked")]);
  const a = await askLibrary({ message: "س" }, "/laws/a", s.fetchImpl, undefined, clock().wait);
  assert.deepEqual(a, { text: EXTRACTION_REFUSAL_TEXT, citations: [], refused: true });
});

test("signed out or gone ends the wait; past the limit the page says it may still be running, with the run's page", async () => {
  const lost = await askLibrary({ message: "س" }, "/laws/a", server(accepted(), [running, { status: 401 }]).fetchImpl, undefined, clock().wait);
  assert.deepEqual(lost, { text: RUN_SESSION_LOST_AR, citations: [], refused: true });
  const gone = await askLibrary({ message: "س" }, "/laws/a", server(accepted(), [{ status: 404 }]).fetchImpl, undefined, clock().wait);
  assert.deepEqual(gone, { text: RUN_NOT_FOUND_AR, citations: [], refused: true });

  const s = server(accepted(), [running]);
  const c = clock();
  const late = await askLibrary({ message: "س" }, "/laws/a", s.fetchImpl, undefined, c.wait);
  assert.deepEqual(late, { text: RUN_STILL_RUNNING_AR, citations: [], action: { label: "افتح صفحة الطلب", href: `/ai/runs/${RUN}` }, refused: true });
  assert.equal(s.posts.length, 1, "never asked again");
  assert.equal(s.gets.length, Math.ceil(LIBRARY_POLL_LIMIT_MS / JOB_POLL_MS));
  assert.ok(LIBRARY_POLL_LIMIT_MS > FAST_DEADLINE_SECONDS * 1000 + 30_000, "followed well past the run's own end (its deadline), so only a run cut off by a restart is left to the page");
});

// CHAT-13 (19 Dec 2026), changed on purpose: a 202 that arrived cut is a lost reply, so the run is looked for by its key.
test("a 202 without a run id is looked for by its key, never polled as a run; a server answering in the request (200) reads as before", async () => {
  const bad = server({ status: 202, body: { status: "running" } }, [done]);
  const a = await askLibrary({ message: "س" }, "/laws/a", bad.fetchImpl, undefined, clock().wait);
  assert.equal(a.refused, true);
  assert.ok(bad.gets.every((u) => u.includes("/api/v1/ai/runs/progress?key=")), "no run id, no run read");

  const sync = server({ status: 200, body: { output: { reply: "فوري [S1]" }, citations: [{ sid: "S1" }], conversationId: CONV } }, []);
  const b = await askLibrary({ message: "س" }, "/laws/a", sync.fetchImpl, undefined, clock().wait);
  assert.deepEqual(b, { text: "فوري [S1]", citations: [{ sid: "S1" }], conversationId: CONV });
  assert.equal(sync.gets.length, 0);
});

test("l27 P1: the court principles the search found and the answer did not cite come back with the answer", async () => {
  const consulted = [{ sid: "S7", kind: "principle", id: "moj__pr-1", title: "المبدأ رقم 1", url: "/precedents/moj#moj__pr-1" }];
  const withConsulted = {
    status: 200,
    body: { run: { id: RUN, status: "succeeded", output: { reply: "الجواب [S1]", consulted_sources: consulted }, citations: [], error_code: null } },
  };
  const s = server(accepted(), [withConsulted]);
  const a = await askLibrary({ message: "ما حكم الفصل؟", conversationId: null }, "/laws/labor-law", s.fetchImpl, undefined, clock().wait);
  assert.deepEqual(a.consulted, consulted);
  const direct = server({ status: 200, body: { output: { reply: "الجواب", consulted_sources: consulted }, citations: [] } }, []);
  assert.deepEqual((await askLibrary({ message: "س" }, "/laws/labor-law", direct.fetchImpl)).consulted, consulted);
});

// ── CHAT-13 (owner v10, 19 Dec 2026): a lost connection never charges twice ──

const lostServer = () => runServer({ output: (run) => ({ reply: `جواب: ${String(run.input.message)}` }), price: () => 5 });

test("CHAT-13: the reply to the question was lost — the run is found by its key and read, with the conversation of a first question", async () => {
  for (const how of ["reply", "half"] as const) {
    const s = lostServer();
    s.lose(how);
    const c = clock();
    const keys: string[] = [];
    const a = await askLibrary({ message: `س ${how}` }, "/laws/a", s.fetchImpl, (k) => keys.push(k), c.wait);
    assert.deepEqual(a, { text: `جواب: س ${how}`, citations: [], conversationId: s.runs[0].conversationId }, how);
    assert.equal(s.posts.length, 1, "asked once");
    assert.equal(keys.length, 1, "and the page keeps following the same key");
    assert.deepEqual(c.slept, [KEY_POLL_MS, JOB_POLL_MS]);
  }
});

test("CHAT-13: a gateway's error page (502, no answer of ours) is a lost reply too; a refusal of ours is not", async () => {
  const s = lostServer();
  let cut = true;
  const gateway = (async (url: string, init?: RequestInit) => {
    const res = await s.fetchImpl(url, init);
    if (init?.method !== "POST" || !cut) return res;
    cut = false;
    return new Response("<html>502 Bad Gateway</html>", { status: 502 });
  }) as unknown as typeof fetch;
  assert.equal((await askLibrary({ message: "س بوابة" }, "/laws/a", gateway, undefined, clock().wait)).text, "جواب: س بوابة");
  const refused = server({ status: 502, body: { error: "تعذّر إكمال الطلب، وأُعيدت نقاطك", code: "tool_failed" } }, []);
  await askLibrary({ message: "س" }, "/laws/a", refused.fetchImpl, undefined, clock().wait);
  assert.equal(refused.gets.length, 0);
});

test("CHAT-13: offline past the minute — «حاول مرة أخرى», and the same question again is the same run, paid once", async () => {
  const s = lostServer();
  s.lose("reply");
  const c = clock();
  const down = (async (url: string, init?: RequestInit) => {
    if (!init?.method) throw new TypeError("Failed to fetch");
    return s.fetchImpl(url, init);
  }) as unknown as typeof fetch;
  const a = await askLibrary({ message: "س ثابت" }, "/laws/a", down, undefined, c.wait);
  assert.equal(a.refused, true);
  assert.match(a.text, /تعذّر الاتصال بالخادم/);
  const waited = c.slept.reduce((n, ms) => n + ms, 0);
  assert.ok(waited >= LOST_POST_WATCH_MS && waited <= LOST_POST_WATCH_MS + KEY_POLL_MS, `${waited} ms`);

  const b = await askLibrary({ message: "س ثابت" }, "/laws/a", s.fetchImpl, undefined, clock().wait);
  assert.equal(b.text, "جواب: س ثابت");
  assert.equal(s.posts[0].idempotencyKey, s.posts[1].idempotencyKey);
  assert.equal(s.paid(), 5);
  // answered: the same words later are a new question; another law's page is another question too
  await askLibrary({ message: "س ثابت" }, "/laws/a", s.fetchImpl, undefined, clock().wait);
  assert.equal(s.paid(), 10);
});

test("CHAT-13: signed out meanwhile ends the minute at once", async () => {
  const c = clock();
  const out = (async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }) as unknown as typeof fetch;
  const a = await askLibrary({ message: "س خروج" }, "/laws/a", out, undefined, c.wait);
  assert.equal(a.refused, true);
  assert.equal(c.slept.length, 1);
});
