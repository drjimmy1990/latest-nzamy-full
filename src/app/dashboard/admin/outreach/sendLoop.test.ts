/**
 * sendLoop.test.ts — the outreach campaign send loop (plan R3, UI §3).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/outreach/sendLoop.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INITIAL_LOOP_STATE,
  LOOP_LIMITS,
  STOP_REASON_AR,
  claimLoop,
  clampWait,
  decideStep,
  isLoopActive,
  parseSendNext,
  releaseLoop,
  runSendLoop,
  stopShouldPauseServer,
  type HttpResult,
  type LoopEvent,
} from "./sendLoop.ts";

const ok = (body: unknown): HttpResult => ({ kind: "response", status: 200, body });
const sent = (id: string, status: "sent" | "failed", remaining: number, waitMs = 2500, error?: string) =>
  ok({ sent: { id, status, ...(error ? { error } : {}) }, remaining, waitMs });

/** Runs the loop over a scripted list of answers; sleeps are recorded, not waited. */
async function script(answers: HttpResult[], opts: { abortAfterCalls?: number; abortDuringSleep?: number } = {}) {
  const events: LoopEvent[] = [];
  const sleeps: number[] = [];
  let calls = 0;
  let aborted = false;
  const result = await runSendLoop({
    post: async () => {
      const a = answers[calls];
      calls += 1;
      if (opts.abortAfterCalls !== undefined && calls >= opts.abortAfterCalls) aborted = true;
      if (!a) throw new Error("script ran out of answers");
      return a;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
      if (opts.abortDuringSleep !== undefined && sleeps.length >= opts.abortDuringSleep) aborted = true;
    },
    aborted: () => aborted,
    onEvent: (e) => events.push(e),
  });
  return { result, events, sleeps, calls };
}

test("parseSendNext reads every answer of the contract", () => {
  assert.deepEqual(parseSendNext({ done: true }), { kind: "done" });
  assert.deepEqual(parseSendNext({ dailyLimit: true, sent24h: 250, limit: 250 }), { kind: "dailyLimit", sent24h: 250, limit: 250 });
  assert.deepEqual(parseSendNext({ stopped: "paused" }), { kind: "stopped", status: "paused" });
  assert.deepEqual(parseSendNext({ stopped: "cancelled" }), { kind: "stopped", status: "cancelled" });
  assert.deepEqual(parseSendNext({ waitMs: 1200 }), { kind: "wait", waitMs: 1200 });
  assert.deepEqual(parseSendNext({ sent: { id: "m1", status: "sent" }, remaining: 9, waitMs: 2500 }), {
    kind: "sent", id: "m1", ok: true, error: null, remaining: 9, waitMs: 2500,
  });
  assert.deepEqual(parseSendNext({ sent: { id: "m2", status: "failed", error: "bad number" }, remaining: 8, waitMs: 2500 }), {
    kind: "sent", id: "m2", ok: false, error: "bad number", remaining: 8, waitMs: 2500,
  });
});

test("a re-queued row (R3: Zernio 429 / 5xx) reported with its waitMs is pacing, not a result", () => {
  assert.deepEqual(parseSendNext({ sent: { id: "m1", status: "queued", error: "429" }, remaining: 5, waitMs: 30000 }), { kind: "wait", waitMs: 30000 });
  assert.deepEqual(parseSendNext({ waitMs: 10000 }), { kind: "wait", waitMs: 10000 });
  assert.deepEqual(parseSendNext({ sent: { id: "m1", status: "queued" } }), { kind: "invalid" });
});

test("parseSendNext calls anything outside the contract invalid", () => {
  for (const b of [null, undefined, "done", [], {}, { sent: null }, { sent: { id: 1, status: "sent" } }, { sent: { id: "x", status: "queued" } }, { waitMs: "2500" }, { stopped: "" }]) {
    assert.deepEqual(parseSendNext(b), { kind: "invalid" }, JSON.stringify(b));
  }
});

test("clampWait keeps a server wait between the floor and the ceiling", () => {
  assert.equal(clampWait(0), LOOP_LIMITS.minWaitMs);
  assert.equal(clampWait(-5), LOOP_LIMITS.minWaitMs);
  assert.equal(clampWait(30_000), 30_000);
  assert.equal(clampWait(10 * 60_000), LOOP_LIMITS.maxWaitMs);
  assert.equal(clampWait(undefined), LOOP_LIMITS.defaultWaitMs);
  assert.equal(clampWait(Number.NaN), LOOP_LIMITS.defaultWaitMs);
  // a sent answer with no waitMs still waits the default interval
  const p = parseSendNext({ sent: { id: "m", status: "sent" }, remaining: 1 });
  assert.equal(p.kind === "sent" && p.waitMs, LOOP_LIMITS.defaultWaitMs);
});

test("the loop honours waitMs from every answer, then stops on done", async () => {
  const { result, sleeps, events } = await script([
    sent("m1", "sent", 2, 2500),
    ok({ waitMs: 1700 }), // another tab holds the interval: normal pacing
    sent("m2", "sent", 1, 3000),
    sent("m3", "failed", 0, 2500, "rejected by WhatsApp"),
    ok({ waitMs: 900 }),
    ok({ done: true }),
  ]);
  assert.deepEqual(result, { reason: "done", serverError: null });
  assert.deepEqual(sleeps, [2500, 1700, 3000, 2500, 900]);
  const results = events.filter((e) => e.type === "result");
  assert.equal(results.length, 6);
  assert.equal(events.at(-1)?.type, "stopped");
});

test("dailyLimit, paused and cancelled stop the loop at once", async () => {
  for (const [body, reason] of [
    [{ dailyLimit: true, sent24h: 250, limit: 250 }, "dailyLimit"],
    [{ stopped: "paused" }, "paused"],
    [{ stopped: "cancelled" }, "cancelled"],
  ] as const) {
    const { result, sleeps, calls } = await script([sent("m1", "sent", 5), ok(body)]);
    assert.equal(result.reason, reason);
    assert.equal(calls, 2);
    assert.deepEqual(sleeps, [2500]);
  }
});

test("pressing pause during a wait stops before the next call", async () => {
  const { result, calls } = await script([sent("m1", "sent", 5), sent("m2", "sent", 4)], { abortDuringSleep: 1 });
  assert.equal(result.reason, "user");
  assert.equal(calls, 1);
});

test("a call in flight when pause is pressed is recorded, then the loop stops", async () => {
  const { result, calls, events, sleeps } = await script([sent("m1", "sent", 5), sent("m2", "sent", 4)], { abortAfterCalls: 1 });
  assert.equal(result.reason, "user");
  assert.equal(calls, 1);
  assert.equal(sleeps.length, 0);
  const r = events.find((e) => e.type === "result");
  assert.ok(r && r.type === "result" && r.outcome.kind === "sent" && r.outcome.id === "m1");
});

test("a transient error is retried with growing waits, and a good answer resets the count", async () => {
  const net: HttpResult = { kind: "network" };
  const { result, sleeps, events } = await script([
    net,
    { kind: "response", status: 502, body: null }, // nginx's HTML page: no JSON

    sent("m1", "sent", 1),
    net,
    ok({ done: true }),
  ]);
  assert.equal(result.reason, "done");
  assert.deepEqual(sleeps, [3000, 8000, 2500, 3000]);
  const retries = events.filter((e) => e.type === "retry");
  assert.deepEqual(retries.map((e) => e.type === "retry" && e.attempt), [1, 2, 1]);
});

test("a thrown post counts as a network error, not a crash", async () => {
  let n = 0;
  const result = await runSendLoop({
    post: async () => {
      n += 1;
      if (n === 1) throw new TypeError("Failed to fetch");
      return ok({ done: true });
    },
    sleep: async () => {},
    aborted: () => false,
    onEvent: () => {},
  });
  assert.equal(result.reason, "done");
});

test("after three retries a fourth failure stops the loop as network (and asks for a server pause)", async () => {
  const net: HttpResult = { kind: "network" };
  const { result, sleeps, calls } = await script([net, net, net, net, sent("never", "sent", 0)]);
  assert.equal(result.reason, "network");
  assert.equal(calls, 4);
  assert.deepEqual(sleeps, [...LOOP_LIMITS.retryDelaysMs]);
  assert.equal(stopShouldPauseServer("network"), true);
});

test("our proxy's 429 waits at least Retry-After", async () => {
  const d = decideStep({ kind: "response", status: 429, body: { error: "طلبات كثيرة" }, retryAfterMs: 45_000 }, INITIAL_LOOP_STATE);
  assert.equal(d.decision.next, "retry");
  assert.equal(d.decision.next === "retry" && d.decision.waitMs, 45_000);
  const noHeader = decideStep({ kind: "response", status: 429, body: null }, INITIAL_LOOP_STATE);
  assert.equal(noHeader.decision.next === "retry" && noHeader.decision.waitMs, LOOP_LIMITS.rateLimitedMinMs);
});

test("401 / 403 / 404 / 409 stop at once with the server's message, no retry", async () => {
  for (const status of [400, 401, 403, 404, 409]) {
    const { result, calls, sleeps } = await script([{ kind: "response", status, body: { error: "لا تملك الصلاحية" } }]);
    assert.equal(result.reason, "rejected", String(status));
    assert.equal(result.serverError, "لا تملك الصلاحية");
    assert.equal(calls, 1);
    assert.equal(sleeps.length, 0);
  }
  assert.equal(stopShouldPauseServer("rejected"), false);
});

test("a 5xx carrying the route's own error stops at once and pauses (never keeps sending unrecorded)", async () => {
  const { result, calls, sleeps } = await script([
    sent("m1", "sent", 5),
    { kind: "response", status: 500, body: { error: "أُرسلت الرسالة لكن تعذّر تسجيلها. أوقف الإرسال وراجع السجل." } },
    sent("never", "sent", 4),
  ]);
  assert.equal(result.reason, "server");
  assert.match(result.serverError ?? "", /أوقف الإرسال/);
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [2500]);
  assert.equal(stopShouldPauseServer("server"), true);
  // the same status from a gateway (no JSON body) is retried
  assert.equal(decideStep({ kind: "response", status: 503, body: null }, INITIAL_LOOP_STATE).decision.next, "retry");
  assert.equal(decideStep({ kind: "response", status: 504, body: "<html>" }, INITIAL_LOOP_STATE).decision.next, "retry");
});

test("the network stop carries the last route error of a retried 429", async () => {
  const r429: HttpResult = { kind: "response", status: 429, body: { error: "طلبات كثيرة — حاول بعد قليل." }, retryAfterMs: 1000 };
  const { result } = await script([r429, r429, r429, r429]);
  assert.equal(result.reason, "network");
  assert.equal(result.serverError, "طلبات كثيرة — حاول بعد قليل.");
});

test("a 2xx outside the contract stops as invalid", async () => {
  const { result } = await script([ok({ hello: "world" })]);
  assert.equal(result.reason, "invalid");
  assert.equal(stopShouldPauseServer("invalid"), true);
});

test("five failed messages in a row stop the loop; a sent one in between resets the streak", async () => {
  const f = (id: string) => sent(id, "failed", 10, 2500, "template paused");
  const mixed = await script([f("a"), f("b"), f("c"), f("d"), sent("e", "sent", 9), f("g"), ok({ done: true })]);
  assert.equal(mixed.result.reason, "done");
  const streak = await script([f("a"), f("b"), f("c"), f("d"), f("e"), sent("never", "sent", 0)]);
  assert.equal(streak.result.reason, "failStreak");
  assert.equal(streak.calls, LOOP_LIMITS.failStreakLimit);
  // the fifth failure is still reported to the page before the stop
  const results = streak.events.filter((e) => e.type === "result");
  assert.equal(results.length, LOOP_LIMITS.failStreakLimit);
  assert.equal(stopShouldPauseServer("failStreak"), true);
});

test("an abort before the first call sends nothing", async () => {
  let calls = 0;
  const result = await runSendLoop({
    post: async () => {
      calls += 1;
      return ok({ done: true });
    },
    sleep: async () => {},
    aborted: () => true,
    onEvent: () => {},
  });
  assert.equal(result.reason, "user");
  assert.equal(calls, 0);
});

test("one loop per campaign per tab", () => {
  assert.equal(claimLoop("c1"), true);
  assert.equal(isLoopActive("c1"), true);
  assert.equal(claimLoop("c1"), false, "a second loop for the same campaign is refused");
  assert.equal(claimLoop("c2"), true, "another campaign is its own slot");
  releaseLoop("c1");
  assert.equal(isLoopActive("c1"), false);
  assert.equal(claimLoop("c1"), true, "free again after the first loop ends");
  releaseLoop("c1");
  releaseLoop("c2");
});

test("every stop reason has Arabic copy", () => {
  for (const r of ["done", "dailyLimit", "paused", "cancelled", "user", "network", "failStreak", "rejected", "server", "invalid"] as const) {
    assert.ok(STOP_REASON_AR[r] && STOP_REASON_AR[r].length > 5, r);
  }
});
