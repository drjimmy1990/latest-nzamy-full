/**
 * runErrors.test.ts — what a failed run tells its owner. R30 dropped the review
 * polling and the rejected / review_timeout copy (no hold path is built).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/runErrors.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freeStageFailure, mergeProgressEvents, RUN_ERROR_AR, runFailureMessage } from "./runErrors.ts";
import { AI_COPY } from "./runCore.ts";
import { runPageView } from "./runPageView.ts";
import { FOUNDER_CREDIT_REFUNDED_FAILURE } from "../membership/founderPlan.ts";

test("runFailureMessage: refunded, not refunded, and a credit run", () => {
  assert.equal(runFailureMessage("model_error", true, false), "تعذّر إكمال الطلب، وأُعيدت نقاطك");
  assert.equal(runFailureMessage("model_error", false, false), "تعذّر إكمال الطلب");
  assert.equal(runFailureMessage(null, false, false), "تعذّر إكمال الطلب");
  // A credit run gets its credit back, never «أُعيدت نقاطك» (R20), whatever the code.
  assert.equal(runFailureMessage("model_error", true, true), FOUNDER_CREDIT_REFUNDED_FAILURE);
  assert.equal(runFailureMessage(null, false, true), FOUNDER_CREDIT_REFUNDED_FAILURE);
});

test("runFailureMessage: no copy promises a review decision that nothing delivers (R30)", () => {
  for (const code of ["rejected", "review_timeout"]) {
    assert.equal(runFailureMessage(code, true, false), "تعذّر إكمال الطلب، وأُعيدت نقاطك");
  }
});

test("E7: mergeProgressEvents dedupes by id, sorts ascending, keeps the last 60", () => {
  const e = (id: number) => ({ id, kind: "note", label: `e${id}` });
  assert.deepEqual(mergeProgressEvents([e(2)], [e(1), e(2)]).map((x) => x.id), [1, 2]);
  const many = Array.from({ length: 70 }, (_, i) => e(i + 1));
  const kept = mergeProgressEvents([], many);
  assert.equal(kept.length, 60);
  assert.equal(kept[0].id, 11);
  assert.deepEqual(mergeProgressEvents([], []), []);
});

test("E7: a job's failure keeps its specific message", () => {
  assert.equal(runFailureMessage("no_sources", true, false), RUN_ERROR_AR.no_sources);
});

test("useAiRun: a failed poll reads the one message, and its review branch is unchanged (R30)", () => {
  const hook = readFileSync(join(process.cwd(), "src", "lib", "ai", "aiRunClient.ts"), "utf8");
  assert.match(hook, /runFailureMessage\(/);
  assert.doesNotMatch(hook, /"تعذّر إكمال الطلب، وأُعيدت نقاطك"/, "no second copy of the sentence");
  assert.doesNotMatch(hook, /reviewPollDelay/);
});

test("a free later stage claims neither a refund nor that nothing was charged: the first stage's points stay taken", () => {
  for (const text of [...Object.values(RUN_ERROR_AR), AI_COPY.failed, AI_COPY.timeout, AI_COPY.truncated]) {
    const said = freeStageFailure(text);
    assert.doesNotMatch(said, /نقاط|حصت|أُعيد/, text);
    assert.doesNotMatch(said, /[،\s]$|\s{2}/, text);
    assert.equal(said.slice(0, 12), text.slice(0, 12), "the reason stays");
  }
  assert.equal(freeStageFailure(AI_COPY.failed), "تعذّر إكمال الطلب");
  assert.equal(freeStageFailure(AI_COPY.citationInvented), "تضمّنت النتيجة إحالة نظامية لا نجدها في مكتبتنا ولا في نص مستندك، فلم نسلّمها — أعد المحاولة");
  assert.equal(freeStageFailure(AI_COPY.daily), AI_COPY.daily, "any other message is left as it is");
});

test("a free stage that ended names why by its code: no refund is stored for it, so its sentence alone is the general one", () => {
  const ended = runFailureMessage("citation_invented", false, false);
  assert.equal(freeStageFailure(ended, "citation_invented"), freeStageFailure(AI_COPY.citationInvented));
  assert.equal(freeStageFailure(ended, "model_error"), ended);
  assert.equal(freeStageFailure(ended, "constructor"), ended);
  assert.equal(freeStageFailure(AI_COPY.daily, "daily_limit"), AI_COPY.daily);
});

test("E4: a refunded run names its failure; the copies equal their AI_COPY twins", () => {
  assert.equal(RUN_ERROR_AR.no_sources, AI_COPY.noSources);
  assert.equal(RUN_ERROR_AR.ungrounded, AI_COPY.ungrounded);
  assert.equal(RUN_ERROR_AR.timeout, AI_COPY.timeout);
  for (const code of ["no_queries", "store_failed", "bad_reply", "model_error", "unreachable", "internal"]) {
    assert.equal(RUN_ERROR_AR[code], AI_COPY.failed, code);
  }
  assert.equal(runFailureMessage("no_sources", true, false), AI_COPY.noSources);
  assert.equal(runFailureMessage("ungrounded", true, false), AI_COPY.ungrounded);
  assert.equal(runFailureMessage("timeout", true, false), AI_COPY.timeout);
});

test("E4: no refund is claimed unless it happened, a credit run keeps its own sentence, and a strange code is generic", () => {
  // v14 (25 Dec 2026): a run that took no points names its cause as well, without a word on points.
  assert.equal(runFailureMessage("no_sources", false, false), "لم أجد في مكتبة الأنظمة نصوصاً تتعلق بسؤالك — جرّب صياغة أخرى");
  assert.equal(runFailureMessage("schema_invalid", false, false), "وصل الرد ناقصاً أو بصيغة لا يمكن عرضها، فلم نسلّمه — أعد المحاولة");
  for (const code of Object.keys(RUN_ERROR_AR)) if (code !== "output_truncated") assert.doesNotMatch(runFailureMessage(code, false, false), /نقاط|أُعيد/, code);
  assert.equal(runFailureMessage("constructor", false, false), "تعذّر إكمال الطلب");
  assert.equal(runFailureMessage("no_sources", true, true), FOUNDER_CREDIT_REFUNDED_FAILURE);
  assert.equal(runFailureMessage("constructor", true, false), AI_COPY.failed);
  assert.equal(runFailureMessage("__proto__", true, false), AI_COPY.failed);
  assert.equal(runFailureMessage(null, true, false), AI_COPY.failed);
});

test("CHAT-13: a cut reply says it was cut and not counted, whatever paid for it", () => {
  assert.equal(RUN_ERROR_AR.output_truncated, AI_COPY.truncated);
  // A free question, the yearly allowance: nothing was charged, so refunded_at is null.
  assert.equal(runFailureMessage("output_truncated", false, false), AI_COPY.truncated);
  assert.equal(runFailureMessage("output_truncated", true, false), AI_COPY.truncated);
  assert.equal(runFailureMessage("output_truncated", false, true), AI_COPY.truncated);
  assert.equal(runPageView({ status: "failed", error_code: "output_truncated", refunded_at: null }).message, AI_COPY.truncated);
});

test("E4: the run page shows the same specific failure", () => {
  assert.equal(runPageView({ status: "failed", error_code: "no_sources", refunded_at: "2026-11-05T00:00:00Z" }).message, AI_COPY.noSources);
});

test("E4: the client copy imports nothing from runCore, so no server code reaches the bundle", () => {
  const src = readFileSync(join(process.cwd(), "src", "lib", "ai", "runErrors.ts"), "utf8");
  assert.doesNotMatch(src, /from "\.\/runCore/);
});
