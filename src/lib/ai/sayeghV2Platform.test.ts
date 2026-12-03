/**
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/sayeghV2Platform.test.ts
 * l21 stage D (owner file 05 §٢): ai_prompts → the package, the app-side prompt-leak
 * check (T10), stage_done (TC-28) and the free memo's manual / auto switch (TC-11).
 * NEGATIVE CONTROLS: promptLeakIn returning false fails the leak asserts; stageDoneOf
 * accepting any stage fails the unknown-stage assert; freeMemoMode ignoring the flag fails TC-11.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb } from "../payments/fakeDb.test-helper.ts";
import {
  AI_PROMPT_STAGES,
  LEAK_WINDOW,
  STAGE_LABEL_AR,
  freeMemoMode,
  promptLeakIn,
  promptsPackage,
  promptsReady,
  readActivePrompts,
  readSayeghV2Enabled,
  sayeghV2FlagOn,
  stageDoneLineAr,
  stageDoneOf,
} from "./sayeghV2Platform.ts";

const body = (seed: string) => `${seed} — نص المالك الطويل للمرحلة، يشرح طريقة الصياغة والتأصيل والترتيب بلا اختصار، `.repeat(3);

test("promptsPackage: the highest active version per known stage; unknown stages, empty bodies and bad model ids are dropped", () => {
  const pkg = promptsPackage([
    { stage: "draft", version: 1, body: "قديم" },
    { stage: "draft", version: 3, body: "  الأحدث  ", model: "gemini-3.5-pro" },
    { stage: "draft", version: 2, body: "وسط" },
    { stage: "refine", version: 1, body: "منقح", model: "x; drop table" },
    { stage: "nope", version: 9, body: "ليست مرحلة" },
    { stage: "najiz", version: 1, body: "   " },
  ]);
  assert.deepEqual(pkg.prompts, { draft: "الأحدث", refine: "منقح" });
  assert.deepEqual(pkg.models, { draft: "gemini-3.5-pro" });
  assert.deepEqual(promptsPackage(null), { prompts: {}, models: {} });
  assert.deepEqual([...AI_PROMPT_STAGES], ["intake", "draft", "extraction", "adversary", "refine", "najiz"]);
});

test("promptsReady: draft + the four later stages (intake is optional)", () => {
  const all = promptsPackage(["draft", "extraction", "adversary", "refine", "najiz"].map((stage) => ({ stage, version: 1, body: "x" })));
  assert.equal(promptsReady(all), true);
  const missing = promptsPackage(["draft", "extraction", "adversary", "refine"].map((stage) => ({ stage, version: 1, body: "x" })));
  assert.equal(promptsReady(missing), false);
});

test("TC-11: the free memo is manual until the flag is on AND the texts are loaded", () => {
  const ready = promptsPackage(["draft", "extraction", "adversary", "refine", "najiz"].map((stage) => ({ stage, version: 1, body: "x" })));
  assert.equal(freeMemoMode(false, ready), "manual", "flag off (the default)");
  assert.equal(freeMemoMode(true, null), "manual", "texts unreadable");
  assert.equal(freeMemoMode(true, promptsPackage([])), "manual", "texts not loaded");
  assert.equal(freeMemoMode(true, ready), "auto");
});

test("the flag: only JSON true opens it; absent, unreadable or anything else is off", async () => {
  assert.equal(sayeghV2FlagOn(true), true);
  assert.equal(sayeghV2FlagOn("true"), true);
  for (const v of [false, "false", 1, null, undefined, { enabled: true }]) assert.equal(sayeghV2FlagOn(v), false, String(v));
  const on = fakeDb((q) => (q.table === "platform_settings" ? { data: { value: true } } : {}));
  assert.equal(await readSayeghV2Enabled(on.client), true);
  assert.deepEqual(on.log[0].filters, [["eq", "key", "sayegh_v2_enabled"]]);
  const none = fakeDb(() => ({ data: null }));
  assert.equal(await readSayeghV2Enabled(none.client), false);
  const broken = fakeDb(() => ({ error: { code: "42P01", message: "missing" } }));
  assert.equal(await readSayeghV2Enabled(broken.client), false);
});

test("readActivePrompts: the tool's active rows; null on any error (the table missing included)", async () => {
  const ok = fakeDb((q) => (q.table === "ai_prompts" ? { data: [{ stage: "draft", version: 1, body: "x", model: null }] } : {}));
  assert.equal((await readActivePrompts(ok.client, "sayegh-v2"))!.length, 1);
  assert.deepEqual(ok.log[0].filters, [["eq", "tool", "sayegh-v2"], ["eq", "status", "active"]]);
  const missing = fakeDb(() => ({ error: { code: "42P01", message: "relation does not exist" } }));
  assert.equal(await readActivePrompts(missing.client, "sayegh-v2"), null);
});

test("T10 promptLeakIn: a window from the start, the middle or the end of a sent text anywhere in the result is a leak", () => {
  const b = body("المرحلة الثالثة");
  const squash = (s: string) => s.replace(/\s+/g, " ").trim();
  const sq = squash(b);
  const start = sq.slice(0, LEAK_WINDOW);
  const mid = sq.slice(Math.floor((sq.length - LEAK_WINDOW) / 2), Math.floor((sq.length - LEAK_WINDOW) / 2) + LEAK_WINDOW);
  const end = sq.slice(-LEAK_WINDOW);
  for (const quote of [start, mid, end]) {
    assert.equal(promptLeakIn({ sections: [{ heading: "x", body: `مقدمة ${quote} خاتمة` }] }, [b]), true, quote.slice(0, 20));
  }
  // spaces and line breaks in the result do not hide it
  assert.equal(promptLeakIn({ najiz: { text: start.replace(/ /g, "\n  ") } }, [b]), true);
  // red controls
  assert.equal(promptLeakIn({ title: "مذكرة عادية لا تقتبس شيئاً" }, [b]), false);
  assert.equal(promptLeakIn({ title: start.slice(0, LEAK_WINDOW - 1) }, [b]), false, "shorter than the window");
  assert.equal(promptLeakIn({ title: "قصير" }, ["قصير"]), false, "a text under 80 characters is never matched");
  assert.equal(promptLeakIn(null, [b]), false);
});

test("TC-28 stage_done: a known stage, bounded; the screen gets an Arabic line, never the text", () => {
  const d = stageDoneOf({ stage: "extraction", output: { items: [1] } })!;
  assert.deepEqual(d, { stage: "extraction", skipped: false, output: { items: [1] } });
  assert.equal(stageDoneLineAr(d), `اكتملت مرحلة: ${STAGE_LABEL_AR.extraction}`);
  const s = stageDoneOf({ stage: "refine", skipped: true, reason: "deadline" })!;
  assert.deepEqual(s, { stage: "refine", skipped: true, output: null });
  assert.match(stageDoneLineAr(s), /تُجووزت مرحلة: التنقيح/);
  const big = stageDoneOf({ stage: "write", output: { t: "x".repeat(120_000) } })!;
  assert.equal(big.output, null, "too big to keep");
  for (const bad of [null, "write", { stage: "draft" }, { stage: "system" }, {}]) assert.equal(stageDoneOf(bad), null, JSON.stringify(bad));
  for (const label of Object.values(STAGE_LABEL_AR)) assert.ok(!/n8n|Gemini|v2|[A-Za-z]/.test(label), label);
});
