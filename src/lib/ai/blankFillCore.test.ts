/**
 * blankFillCore.test.ts — owner س١٤ (batch l23 «sayegh»): the blank-fill API's
 * rules, against a recording fake service client.
 *
 *   B1  the owner only: the run is read with user_id = the caller; someone
 *       else's run (no row), a deleted («سجلّي») run and another tool are 404;
 *       a running run or a non-v2 output 409.
 *   B2  GET lists the blanks, empty values before any save, court_ready false;
 *       after a save it hands back the stored values and the filled copy.
 *   B3  PUT checks the values (count, brackets) before anything is written,
 *       stores the filled copy + the values with the caller's user_id, and
 *       answers court_ready true only once no blank is left; the original
 *       output is never written.
 *   B4  the table missing (SQL not run yet) → GET migrationMissing, PUT 503;
 *       the trigger's refusal → 404; a memo without blanks → 409.
 *
 * NEGATIVE CONTROLS (each run once by hand, seen red, restored):
 *   NC1 ownV2Memo without `.eq("user_id", userId)` → B1 fails (the filter is asserted).
 *   NC2 blankFillPutWith writing `checked.values` unchecked (raw body.values) →
 *       B3 fails (a bracket value reaches the table).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/blankFillCore.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { blankFillGetWith, blankFillPutWith, BLANK_FILL_COPY } from "./blankFillCore.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const ME = "u-me";
const MEMO = {
  title: "لائحة اعتراض",
  sections: [{ heading: "الوقائع", body: "في تاريخ [....] أبرم الطرفان عقداً. وبلغت المطالبة [يحتاج تحقق] ريال." }],
  requests: ["إلغاء الحكم"],
  cited: [],
  pipeline: "v2",
  court_ready: false,
  blanks: [{ where: "section:1", marker: "blank" }, { where: "section:1", marker: "needs_check" }],
};

interface Q {
  table: string;
  op: string;
  payload?: unknown;
  filters: Array<[string, unknown]>;
  opts?: unknown;
}
type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };

function fake(handler: (q: Q) => Answer) {
  const log: Q[] = [];
  const from = (table: string) => {
    const q: Q = { table, op: "select", filters: [] };
    const chain = {
      select: () => chain,
      upsert: (payload: unknown, opts: unknown) => { q.op = "upsert"; q.payload = payload; q.opts = opts; return chain; },
      update: (payload: unknown) => { q.op = "update"; q.payload = payload; return chain; },
      insert: (payload: unknown) => { q.op = "insert"; q.payload = payload; return chain; },
      eq: (c: string, v: unknown) => { q.filters.push([c, v]); return chain; },
      maybeSingle: () => chain,
      then: <A>(resolve: (v: { data: unknown; error: unknown }) => A) => {
        log.push(q);
        const r = handler(q);
        return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }).then(resolve);
      },
    };
    return chain;
  };
  return { client: { from } as never, log };
}

interface World {
  run?: Record<string, unknown> | null;
  runError?: { code: string; message: string };
  fill?: Record<string, unknown> | null;
  fillError?: { code: string; message?: string };
  saveError?: { code: string; message?: string };
}

function world(w: World = {}) {
  return fake((q) => {
    if (q.table === "ai_runs" && q.op === "select") {
      if (w.runError) return { error: w.runError };
      const mine = q.filters.some(([c, v]) => c === "user_id" && v === ME);
      return { data: mine ? (w.run === undefined ? { id: RUN, tool: "sayegh-v2", status: "succeeded", output: MEMO, user_hidden_at: null } : w.run) : null };
    }
    if (q.table === "ai_run_blank_fills" && q.op === "select") return w.fillError ? { error: w.fillError } : { data: w.fill ?? null };
    if (q.table === "ai_run_blank_fills" && q.op === "upsert") {
      if (w.saveError) return { error: w.saveError };
      const p = q.payload as Record<string, unknown>;
      return { data: { ...p, updated_at: "2026-12-03T10:00:00Z" } };
    }
    return {};
  });
}

test("B1: the owner only — the run is read by the caller's id; another's, a deleted one, another tool → 404; not finished → 409", async () => {
  const w = world();
  const r = await blankFillGetWith(w.client, ME, RUN);
  assert.equal(r.status, 200);
  const runRead = w.log.find((q) => q.table === "ai_runs")!;
  assert.deepEqual(runRead.filters, [["id", RUN], ["user_id", ME]], "filtered by the caller's own id");
  assert.equal((await blankFillGetWith(world().client, "someone-else", RUN)).status, 404);
  assert.equal((await blankFillPutWith(world().client, "someone-else", RUN, { values: ["x", "y"] })).status, 404);
  assert.equal((await blankFillGetWith(world({ run: { tool: "sayegh-v2", status: "succeeded", output: MEMO, user_hidden_at: "2026-12-01" } }).client, ME, RUN)).status, 404);
  assert.equal((await blankFillGetWith(world({ run: { tool: "legal-drafter", status: "succeeded", output: MEMO } }).client, ME, RUN)).status, 404);
  const running = await blankFillGetWith(world({ run: { tool: "sayegh-v2", status: "running", output: null } }).client, ME, RUN);
  assert.equal(running.status, 409);
  assert.equal(running.body.code, "not_ready");
  assert.equal((await blankFillGetWith(world({ run: { tool: "sayegh-v2", status: "succeeded", output: { title: "x" } } }).client, ME, RUN)).status, 409);
  // the column user_hidden_at missing (older DB): read again without it
  let reads = 0;
  const old = fake((q) => {
    if (q.table === "ai_runs") {
      reads++;
      return reads === 1 ? { error: { code: "42703", message: "column ai_runs.user_hidden_at does not exist" } } : { data: { tool: "sayegh-v2", status: "succeeded", output: MEMO } };
    }
    return { data: null };
  });
  assert.equal((await blankFillGetWith(old.client, ME, RUN)).status, 200);
  assert.equal(reads, 2);
});

test("B2: GET — the blanks with their sentences, nothing saved yet; then the saved values and copy", async () => {
  const r = await blankFillGetWith(world().client, ME, RUN);
  const b = r.body as Record<string, unknown> & { blanks: Array<{ before: string; marker: string }> };
  assert.equal(b.total, 2);
  assert.deepEqual(b.values, [null, null]);
  assert.equal(b.courtReady, false);
  assert.equal(b.left, 2);
  assert.equal(b.filled, null);
  assert.equal(b.blanks[0].before, "في تاريخ ");
  assert.equal(b.blanks[1].marker, "needs_check");
  const saved = await blankFillGetWith(
    world({ fill: { fill_values: ["١٤٤٧/١/١", null], filled: { title: "لائحة اعتراض" }, blanks_total: 2, blanks_left: 1, court_ready: false, updated_at: "t" } }).client,
    ME,
    RUN,
  );
  assert.deepEqual(saved.body.values, ["١٤٤٧/١/١", null]);
  assert.equal(saved.body.left, 1);
  assert.deepEqual(saved.body.filled, { title: "لائحة اعتراض" });
  // a stored row of another length (never expected) is ignored, not trusted
  const odd = await blankFillGetWith(world({ fill: { fill_values: ["a"], filled: {}, blanks_total: 1, blanks_left: 0, court_ready: true, updated_at: "t" } }).client, ME, RUN);
  assert.equal(odd.body.courtReady, false);
  assert.deepEqual(odd.body.values, [null, null]);
});

test("B3: PUT — checked first, then the copy and the values stored for the caller; court_ready only with no blank left", async () => {
  for (const values of [["x"], ["[S1]", "y"], ["a", 3], "x"]) {
    const w = world();
    const r = await blankFillPutWith(w.client, ME, RUN, { values });
    assert.equal(r.status, 422, JSON.stringify(values));
    assert.equal(w.log.filter((q) => q.op === "upsert").length, 0, "nothing written");
  }
  const half = world();
  const r1 = await blankFillPutWith(half.client, ME, RUN, { values: ["١٤٤٧/٠١/٠١", null] });
  assert.equal(r1.status, 200);
  const p1 = half.log.find((q) => q.op === "upsert")!;
  assert.deepEqual(p1.opts, { onConflict: "run_id" });
  const row1 = p1.payload as Record<string, unknown>;
  assert.equal(row1.user_id, ME);
  assert.equal(row1.run_id, RUN);
  assert.deepEqual(row1.fill_values, ["١٤٤٧/٠١/٠١", null]);
  assert.equal(row1.blanks_left, 1);
  assert.equal(row1.court_ready, false);
  assert.equal(r1.body.courtReady, false);
  const full = world();
  const r2 = await blankFillPutWith(full.client, ME, RUN, { values: ["١٤٤٧/٠١/٠١", "٥٠٠٠٠"] });
  const row2 = full.log.find((q) => q.op === "upsert")!.payload as Record<string, unknown>;
  assert.equal(row2.court_ready, true);
  assert.equal(row2.blanks_left, 0);
  assert.equal(r2.body.courtReady, true);
  assert.match(JSON.stringify(row2.filled), /في تاريخ ١٤٤٧\/٠١\/٠١ أبرم الطرفان عقداً\. وبلغت المطالبة ٥٠٠٠٠ ريال\./);
  assert.ok(!full.log.some((q) => q.table === "ai_runs" && q.op !== "select"), "the original memo is never written");
});

test("B4: SQL not run, the trigger's refusal, a memo without blanks, a bad body", async () => {
  const g = await blankFillGetWith(world({ fillError: { code: "42P01" } }).client, ME, RUN);
  assert.equal(g.status, 200);
  assert.equal(g.body.migrationMissing, true);
  const p = await blankFillPutWith(world({ saveError: { code: "PGRST205" } }).client, ME, RUN, { values: ["a", "b"] });
  assert.equal(p.status, 503);
  assert.equal(p.body.code, "migration_missing");
  const t = await blankFillPutWith(world({ saveError: { code: "P0001", message: "blank_fill_not_owner_run" } }).client, ME, RUN, { values: ["a", "b"] });
  assert.equal(t.status, 404);
  const none = await blankFillPutWith(world({ run: { tool: "sayegh-v2", status: "succeeded", output: { ...MEMO, sections: [{ heading: "أ", body: "نص كامل" }] } } }).client, ME, RUN, { values: [] });
  assert.equal(none.status, 409);
  assert.equal((await blankFillPutWith(world().client, ME, RUN, "x")).status, 400);
  assert.equal(BLANK_FILL_COPY.notFound, "غير موجود");
});
