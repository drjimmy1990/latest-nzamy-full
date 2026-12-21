import { test } from "node:test";
import assert from "node:assert/strict";
import { stagedMemoWith, STAGED_READ_COPY } from "./sayeghStagedRead.ts";
import { STAGE_REPEATS_MAX, type StagedStage } from "./sayeghStaged.ts";
import { fakeDb, has } from "../payments/fakeDb.test-helper.ts";

const C = "11111111-2222-4333-8444-555555555555";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CASE = { kind: "appeal", client_role: "plaintiff", plaintiff_name: "سالم", facts: "عمل سالم خمس سنوات ثم أُنهي عقده." };
const row = (n: number, stage: StagedStage, input: object, output: unknown, more: object = {}) => ({
  id: id(n), status: "succeeded", input: { path: "staged", stage, phase: "draft", pipeline: "v2", ...input }, output, citations: [], user_hidden_at: null, ...more,
});
const LIB = { kind: "article", id: "labor__art-80", title: "نظام العمل — المادة 80", url: "/laws/labor#80", text: "نص المادة" };
const ROWS = [
  row(1, "issues", CASE, { path: "staged", stage: "issues", issues: [], defenses: [{ title: "أ", basis: "سند [S7]" }] }),
  row(2, "sources", { ...CASE, issues: [{ title: "م", detail: "" }], defenses: [{ title: "أ", basis: "سند [S1] و[S2]" }], requests: ["التعويض"], carry_sids: ["S7", "S3"] }, { path: "staged", stage: "sources" }),
  row(3, "write", { ...CASE, dropped_sids: ["S2"], own_texts: [] }, { path: "staged", stage: "write", title: "لائحة" }, { citations: [{ sid: "S1" }] }),
  row(4, "extraction", CASE, { path: "staged", stage: "extraction" }),
  row(5, "adversary", { ...CASE, dropped_items: [1], gap_texts: [], library_texts: [LIB] }, { path: "staged", stage: "adversary" }),
];
const TEXTS = { S1: { kind: "article", id: "x", title: "نظام العمل — المادة 77", url: "/laws/labor#77", status: "repealed", given: { title: "نظام العمل — المادة 77 (مادة ملغاة)", text: "نص 77" } } };

function read(rows: object[], over: { error?: { code: string }; texts?: unknown } = {}) {
  const db = fakeDb((q) => {
    if (over.error) return { error: over.error };
    if (q.columns === "source_ids") return { data: { source_ids: over.texts ?? TEXTS } };
    return { data: rows };
  });
  return { db, reply: stagedMemoWith(db.client, "u1", C, (s) => `sealed:${s.id}`) };
}

test("a memo opened later shows each stage's result and what he had approved for it", async () => {
  const { db, reply } = read(ROWS);
  const { status, body } = await reply;
  assert.equal(status, 200);
  if (!("stages" in body)) return assert.fail();
  assert.deepEqual(Object.keys(body.stages), ["issues", "sources", "write", "extraction", "adversary"]);
  assert.equal(body.stages.write!.runId, id(3));
  assert.deepEqual(body.stages.write!.citations, [{ sid: "S1" }]);
  assert.equal(body.approved.case.facts, CASE.facts);
  assert.equal((body.approved.analysis!.defenses as Array<{ basis: string }>)[0].basis, "سند [S7] و[S3]", "under the numbers of the analysis he approves them from");
  assert.deepEqual(body.approved.write, { dropped_sids: ["S2"], own_texts: [] });
  assert.deepEqual(body.approved.adversary!.library_texts, [{ ...LIB, token: "sealed:labor__art-80" }]);
  assert.deepEqual(body.sources, [{ sid: "S1", kind: "article", id: "x", title: "نظام العمل — المادة 77", url: "/laws/labor#77", status: "repealed", text: "نص 77" }]);
  assert.equal(body.left.issues, STAGE_REPEATS_MAX - 1);
  assert.equal(body.running, null);
  for (const q of db.log) assert.ok(has(q, "eq", "user_id", "u1"), "his own runs only");
});

test("a stage still at work is named, so its page goes on watching it", async () => {
  const { body } = await read([...ROWS.slice(0, 1), row(9, "sources", CASE, null, { status: "running" })]).reply;
  assert.deepEqual("running" in body && body.running, { runId: id(9), stage: "sources" });
});

test("another's memo, a deleted one and a failed read each say so", async () => {
  assert.deepEqual(await read([]).reply, { status: 404, body: { error: STAGED_READ_COPY.notFound } });
  assert.equal((await read(ROWS.map((r) => ({ ...r, input: null, output: null, user_hidden_at: "2026-12-22" }))).reply).status, 404);
  assert.equal((await read(ROWS, { error: { code: "57014" } }).reply).status, 503);
});
