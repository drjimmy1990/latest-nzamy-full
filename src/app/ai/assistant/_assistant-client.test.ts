/**
 * _assistant-client.test.ts — the advisor's question over the shared run client
 * (owner CHAT-13, 19 Dec 2026): a lost reply is looked for before «حاول مرة
 * أخرى», a message is paid once, and the first message's conversation survives.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/assistant/_assistant-client.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { askAssistant, type AssistantAnswer } from "./_assistant-client.ts";
import { createRunAsker, LOST_POST_WATCH_MS, type AiRunState } from "../../../lib/ai/aiRunClient.ts";
import { RUN_STILL_RUNNING_AR } from "../../../lib/ai/runErrors.ts";
import { fakeClock, runServer } from "../../../lib/ai/lostReply.test-helper.ts";

/** Priced like the tool: the first message pays 30 for its conversation, the next ones 0. */
function chat() {
  const clock = fakeClock();
  const server = runServer({
    output: (run) => ({ reply: `جواب: ${String(run.input.message)} [S1]`, followups: ["هل تسقط الدعوى؟"] }),
    citations: [{ sid: "S1", title: "نظام العمل" }],
    price: (_tool, first) => (first ? 30 : 0),
  });
  const states: AiRunState[] = [];
  const asker = createRunAsker({ fetch: server.fetchImpl, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, onChange: (s) => states.push(s) });
  let conversationId: string | null = null;
  const say = async (message: string, whileWaiting: () => Promise<void> = () => clock.advance(5000)): Promise<AssistantAnswer> => {
    const asked = askAssistant({ message, context: "general", conversationId }, asker);
    await whileWaiting();
    const answer = await asked;
    assert.ok(answer);
    if (answer.conversationId) conversationId = answer.conversationId; // as the page does
    return answer;
  };
  return { clock, server, states, asker, say };
}

test("an answer in the reply reads as before: text, citations, follow-ups, price, conversation", async () => {
  const c = chat();
  const a = await c.say("س");
  assert.equal(a.ok, true);
  assert.equal(a.text, "جواب: س [S1]");
  assert.deepEqual(a.citations, [{ sid: "S1", title: "نظام العمل" }]);
  assert.deepEqual(a.followups, ["هل تسقط الدعوى؟"]);
  assert.equal(a.chargedPoints, 30);
  assert.equal(a.conversationId, c.server.runs[0].conversationId);
  assert.deepEqual(c.server.posts[0].input, { message: "س", context: "general" });
  assert.equal((await c.say("ثم؟")).chargedPoints, 0);
  assert.equal(c.server.paid(), 30);
});

test("CHAT-13: the first reply is lost — the answer still comes, and the next message is in the same paid conversation", async () => {
  const c = chat();
  c.server.lose("reply");
  const a = await c.say("ما مدة التقادم؟", () => c.clock.advance(10_000));
  assert.equal(a.ok, true, a.text);
  assert.equal(a.chargedPoints, 30);
  assert.equal(c.server.posts.length, 1, "asked once");
  assert.ok(c.states.some((s) => s.events.length > 0), "the live steps reach the screen");
  const b = await c.say("وما يقطعه؟");
  assert.equal(b.chargedPoints, 0);
  assert.equal(new Set(c.server.runs.map((r) => r.conversationId)).size, 1);
  assert.equal(c.server.paid(), 30, "the conversation was paid once");
});

test("CHAT-13: offline past the minute — the same message again is the same run; another message joins the paid conversation", async () => {
  for (const next of ["ما مدة التقادم؟", "وما يقطع التقادم؟"]) {
    const c = chat();
    c.server.lose("reply");
    const a = await c.say("ما مدة التقادم؟", async () => {
      await c.clock.settle();
      c.server.goOffline(true);
      await c.clock.advance(LOST_POST_WATCH_MS + 5000);
    });
    assert.equal(a.ok, false);
    assert.match(a.text, /تعذّر الاتصال بالخادم/);
    c.server.goOffline(false);
    const b = await c.say(next, () => c.clock.advance(10_000));
    assert.equal(b.ok, true, next);
    assert.equal(c.server.paid(), 30, `${next}: paid once`);
  }
});

test("a refusal keeps its words: the library gate in this tool's name, sign-in, the server's sentence and its code", async () => {
  const answerTo = async (status: number, body: unknown, userType: string | null = "lawyer") => {
    const asker = createRunAsker({ fetch: (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch });
    return (await askAssistant({ message: "س", context: "general", conversationId: null, userType }, asker))!;
  };
  assert.equal((await answerTo(401, { error: "Unauthorized" })).text, "سجّل الدخول لاستخدام المستشار القانوني الذكي");
  const tier = await answerTo(403, { error: "x", code: "library_tier" });
  assert.match(tier.text, /المستشار القانوني الذكي/);
  const points = await answerTo(402, { error: "رصيدك من النقاط لا يكفي لهذه الأداة", code: "insufficient_points" });
  assert.deepEqual([points.ok, points.text, points.code], [false, "رصيدك من النقاط لا يكفي لهذه الأداة", "insufficient_points"]);
  const cut = await answerTo(502, { error: "انقطع الرد قبل أن يكتمل", code: "output_truncated" });
  assert.equal(cut.text, "انقطع الرد قبل أن يكتمل");
});

test("a run still going when the page stops watching points to its own page, never to «حاول مرة أخرى»", async () => {
  const clock = fakeClock();
  const asker = createRunAsker({
    now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    fetch: (async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(url.includes("/progress") ? { runId: "00000001-1111-4222-8333-444455556666", status: "running", events: [] } : { status: "running", events: [], final: false }), { status: 200 });
    }) as unknown as typeof fetch,
  });
  const asked = askAssistant({ message: "س", context: "general", conversationId: null }, asker);
  await clock.advance(21 * 60 * 1000);
  const a = (await asked)!;
  assert.equal(a.ok, false);
  assert.equal(a.text, RUN_STILL_RUNNING_AR);
});

test("the page left: no answer is written", async () => {
  const c = chat();
  c.server.lose("reply");
  const asked = askAssistant({ message: "س", context: "general", conversationId: null }, c.asker);
  await c.clock.settle();
  c.asker.stop();
  assert.equal(await asked, null);
});
