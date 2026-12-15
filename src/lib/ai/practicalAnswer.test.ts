import assert from "node:assert/strict";
import test from "node:test";
import { needsPracticalRewrite, legacyPracticalAnswer } from "./practicalAnswer.ts";
import { presentRunFor } from "./answerPresentation.ts";
import { fakeDb } from "../payments/fakeDb.test-helper.ts";
import { startRunWith } from "./runCore.ts";
import { LIB_QUERIES_PATH } from "./tools.ts";

const text = "على صاحب الشأن أن يقدم طلبه كتابة قبل نهاية المهلة";
test("individual presentation preserves advice, quoted ordinary words and professional originals", () => {
  const answer = "تنص المادة ٧ من نظام الاختبار على أن «" + text + "».\nقدّم طلبك اليوم.";
  const run = { output: { answer } };
  assert.ok(needsPracticalRewrite(text.replace("صاحب", "صَاحِب،"), [{ text }]));
  assert.equal(legacyPracticalAnswer("قل «أوافق» وفق المادة ٧."), "قل «أوافق» وفق المادة ٧.");
  assert.doesNotMatch(presentRunFor(run, "quick-answer", "practical").output.answer, /صاحب الشأن/);
  assert.match(presentRunFor(run, "quick-answer", "practical").output.answer, /قدّم/);
  assert.equal(presentRunFor(run, "quick-answer", "full"), run);
  assert.equal(presentRunFor(run, "library-assistant", "practical"), run);
});

for (const repeat of [false, true]) test("one rewrite within the same run, repeated copy refunded: " + repeat, async () => {
  const id = "11111111-2222-4333-8444-555555555555";
  let starts = 0, attempts = 0, refunds = 0;
  const { client } = fakeDb(q => {
    if (q.table === "platform_settings") return { data: { value: { "quick-answer": { mode: "live" } } } };
    if (q.table === "ai_start_run") {
      starts++;
      return { data: [{ run_id: id, created: true, status: "running", charged: true, charged_points: 1 }] };
    }
    if (q.table === "ai_fail_run") refunds++;
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id }] };
    return {};
  });
  const res = await startRunWith(client as never, {
    callbackUrl: "https://example.org/callback",
    libraryAccess: async () => null,
    retrieve: async () => ({ sources: [{ sid: "S1", kind: "article", title: "نظام الاختبار", text }],
      map: { S1: { kind: "article", id: "a", title: "نظام الاختبار", url: "/laws/test#a" } } }),
    n8n: async call => {
      if (call.path === LIB_QUERIES_PATH) return { kind: "result", result: { run_id: id, status: "succeeded", output: { queries: ["تقديم طلب"] } } };
      attempts++;
      const answer = attempts === 1 || repeat ? text : "اكتب طلبك قبل الموعد.";
      return { kind: "result", result: { run_id: id, status: "succeeded", output: { answer: answer + " [S1]" }, citations: ["S1"] } };
    },
  }, { userId: "u", userType: "individual", practiceKind: "advocate", displayName: null },
  { tool: "quick-answer", input: { question: "كيف أقدم الطلب؟" }, idempotencyKey: "quick-answer-r22-check" });
  assert.equal(starts, 1, JSON.stringify(res.body));
  assert.equal(attempts, 2, JSON.stringify(res.body));
  assert.equal(refunds, repeat ? 1 : 0);
  assert.doesNotMatch(JSON.stringify(res.body), /صاحب الشأن/);
  if (!repeat) assert.match(JSON.stringify(res.body), /اكتب طلبك/);
});
