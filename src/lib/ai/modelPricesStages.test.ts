/**
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/modelPricesStages.test.ts
 * l21 T12 (owner file 05, «إغلاق فجوة T12 في modelPrices.ts»): a run whose stages ran on
 * different models is priced stage by stage, at each stage's own model; an unpriced model
 * makes the whole run «بلا سعر», never a guess.
 * NEGATIVE CONTROL: aiCost.ts on the pre-l21 code (modelPriceOf(r.model) on the joined
 * "a,b" model name) counts the mixed run as unpriced → the costWindow assert fails.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { MODEL_PRICES, runCostUsd, stagesCostUsd, usageCostUsd } from "./modelPrices.ts";
import { costWindow, type CostRunRow } from "./aiCost.ts";
import { mergeUsage } from "./runCore.ts";

const LITE = "gemini-3.5-flash-lite";
const OLD = "gemini-3.1-flash-lite";
const M = 1_000_000;

test("stagesCostUsd: each stage at its own model, summed", () => {
  const stages = [
    { stage: "write", model: `models/${OLD}`, input_tokens: M, output_tokens: 0 },
    { stage: "refine", model: LITE, input_tokens: 0, output_tokens: M },
    { stage: "najiz", model: LITE, input_tokens: M, cache_read_tokens: M, output_tokens: 0 },
  ];
  const expected =
    usageCostUsd({ input_tokens: M, output_tokens: 0 }, MODEL_PRICES[OLD]) +
    usageCostUsd({ input_tokens: 0, output_tokens: M }, MODEL_PRICES[LITE]) +
    usageCostUsd({ input_tokens: M, cache_read_tokens: M, output_tokens: 0 }, MODEL_PRICES[LITE]);
  assert.ok(Math.abs(stagesCostUsd(stages)! - expected) < 1e-12);
  assert.ok(Math.abs(expected - (0.25 + 2.5 + 0.03)) < 1e-12, "0.25 (3.1 input) + 2.5 (3.5 output) + 0.03 (3.5 cached)");
});

test("stagesCostUsd: an unpriced model with tokens → null (unpriced); a stage without tokens adds nothing", () => {
  assert.equal(stagesCostUsd([{ model: LITE, input_tokens: 10 }, { model: "some-unknown-model", output_tokens: 5 }]), null);
  assert.ok(stagesCostUsd([{ model: LITE, input_tokens: M }, { model: "some-unknown-model", input_tokens: 0, output_tokens: 0 }])! > 0);
  assert.equal(stagesCostUsd([]), null);
  assert.equal(stagesCostUsd("x"), null);
  assert.equal(stagesCostUsd([{ model: LITE }]), null, "no stage reported tokens");
});

test("runCostUsd: per stage when the stages carry tokens, else the one model; null when unknown", () => {
  const single = { input_tokens: M, output_tokens: 0 };
  assert.equal(runCostUsd(single, LITE), 0.3);
  assert.equal(runCostUsd(single, "unknown"), null);
  assert.equal(runCostUsd({ input_tokens: 0, output_tokens: 0 }, LITE), null, "no tokens → unknown");
  // the v2 joined name is not a model: without stages it is unpriced
  assert.equal(runCostUsd(single, `models/${OLD},models/${LITE}`), null);
  const multi = { input_tokens: 2 * M, output_tokens: 0, stages: [{ model: OLD, input_tokens: M }, { model: LITE, input_tokens: M }] };
  assert.ok(Math.abs(runCostUsd(multi, `models/${OLD},models/${LITE}`)! - 0.55) < 1e-12);
  // stages without tokens (the Agent path reports none) fall back to the run's model
  assert.equal(runCostUsd({ ...single, stages: [{ model: OLD, input_tokens: 0 }] }, LITE), 0.3);
});

test("aiCost: a Sayegh v2 run on two models is priced, not filed under «بلا سعر»", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const rows: CostRunRow[] = [
    {
      tool: "sayegh-v2",
      model: `models/${OLD},models/${LITE}`,
      usage: { input_tokens: 2 * M, output_tokens: 0, cache_read_tokens: 0, stages: [{ model: OLD, input_tokens: M }, { model: LITE, input_tokens: M }] } as never,
      status: "succeeded",
      created_at: "2026-12-01T10:00:00Z",
      user_id: "u1",
    },
  ];
  const w = costWindow(rows, new Set(), now, 7);
  assert.equal(w.tools[0].pricedRuns, 1);
  assert.equal(w.tools[0].unpricedRuns, 0);
  assert.ok(Math.abs(w.tools[0].costUsd - 0.55) < 1e-4);
});

test("mergeUsage: the search writer's call joins the stage list, so the stages still add up to the totals", () => {
  const search = { model: LITE, input_tokens: 100, output_tokens: 10, cache_read_tokens: 0 };
  const job = { model: "a,b", input_tokens: 1000, output_tokens: 50, cache_read_tokens: 0, stages: [{ stage: "write", model: OLD, input_tokens: 1000, output_tokens: 50, cache_read_tokens: 0 }] };
  const m = mergeUsage(search, job)!;
  assert.equal(m.input_tokens, 1100);
  const stages = m.stages as Array<Record<string, unknown>>;
  assert.deepEqual(stages.map((s) => s.stage), ["search", "write"]);
  assert.equal(stages.reduce((a, s) => a + (s.input_tokens as number), 0), m.input_tokens);
  // a single-model job keeps its old shape (no stages)
  assert.equal("stages" in mergeUsage(search, { model: LITE, input_tokens: 5, output_tokens: 5, cache_read_tokens: 0 })!, false);
});
