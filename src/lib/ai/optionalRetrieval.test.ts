/**
 * optionalRetrieval.test.ts — l28 Track M fix round 1, item 11 (owner ٩:
 * «إمدادهما بالجراف والمكتبة»): «تقييم قوة الموقف السريع» (analyze-strength) is
 * supplied library and graph texts, as a bonus that never costs the lawyer a run.
 *
 * `retrieval.optional` (tools.ts) makes the library search a help, not a gate:
 *   - the library's own gate (the Pro tier, the closed switch) refusing the
 *     account → the run goes on WITHOUT library texts (the paywalled texts never
 *     reach an account the library refuses), never a refusal;
 *   - no searches written, nothing found, the sources not stored → the run goes
 *     on without them, never no_queries / no_sources / store_failed;
 *   - an answer citing none of the texts → kept (citationsOptional), never
 *     refunded as ungrounded.
 * The price is unchanged (75). A tool without the flag keeps every refusal.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/optionalRetrieval.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { callbackWith, startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import type { N8nOutcome } from "./n8nClient.ts";
import type { Retrieved } from "./retrieval.ts";
import { AI_TOOLS, ANALYZE_STRENGTH_PRICE, LIB_QUERIES_PATH } from "./tools.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const LAWYER: RunActor = { userId: "u-1", userType: "lawyer", practiceKind: "advocate", displayName: null };
const SUMMARY = "فُصل الموظف بعد سبع سنوات دون إنذار ودون صرف مستحقاته";
const strength = { role: "defendant", case_summary: SUMMARY };
const STRENGTH_PATH = "nzamy-ai/analyze-strength";

const FOUND: Retrieved = {
  sources: [{ sid: "S1", kind: "article", title: "نظام العمل — المادة الثمانون", text: "لا يجوز لصاحب العمل فسخ العقد دون مكافأة أو إشعار العامل أو تعويضه إلا في الحالات الآتية…" }],
  map: { S1: { kind: "article", id: "labor__art-80", title: "نظام العمل — المادة الثمانون", url: "/laws/labor#labor__art-80" } },
};
const TIER_REFUSAL = { status: 403, body: { error: "Pro", code: "library_tier" } };

function db(tool: string, o: { failSourceStore?: boolean } = {}) {
  return fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: { [tool]: { mode: "live" } } } };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      const p = q.payload as Record<string, unknown>;
      return { data: [{ run_id: RUN, created: true, status: "running", charged: true, charged_points: p.p_price }] };
    }
    if (q.op === "rpc" && q.table === "ai_fail_run") return { data: true };
    if (q.table === "ai_runs" && q.op === "update") {
      const p = q.payload as Record<string, unknown>;
      if (o.failSourceStore && "source_ids" in p) return { error: { code: "XX000", message: "down" } };
      return { data: [{ id: RUN }] };
    }
    return {};
  });
}

type Call = { path: string; mode: string; body: Record<string, unknown> };

function deps(
  calls: Call[],
  o: { access?: StartRunDeps["libraryAccess"] | null; found?: Retrieved; queries?: string[]; retrieved?: unknown[] } = {},
): StartRunDeps {
  const d: StartRunDeps = {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async (call): Promise<N8nOutcome> => {
      calls.push(call as Call);
      if (call.path === LIB_QUERIES_PATH) {
        return { kind: "result", result: { run_id: RUN, status: "succeeded", output: { queries: o.queries ?? ["فصل العامل دون إنذار"] } } };
      }
      return { kind: "accepted" };
    },
    libraryAccess: o.access === null ? undefined : (o.access ?? (async () => null)),
    retrieve: async (...args) => {
      o.retrieved?.push(args);
      return o.found ?? FOUND;
    },
  };
  return d;
}

const rpcs = (log: FakeQuery[]) => log.filter((q) => q.op === "rpc").map((q) => q.table);
const price = (log: FakeQuery[]) => (log.find((q) => q.table === "ai_start_run")!.payload as Record<string, unknown>).p_price;

test("item 11: analyze-strength is supplied the library (laws, the graph through the query embedding), optionally; its price is unchanged", () => {
  const t = AI_TOOLS["analyze-strength"];
  assert.deepEqual(t.retrieval, { from: "case_summary", laws: 6, principles: 0, optional: true });
  assert.equal(t.citationsOptional?.(strength), true, "an answer citing no text is never refunded");
  assert.equal(ANALYZE_STRENGTH_PRICE, 75);
  assert.equal(t.price(strength, { pages: null }), 75);
});

test("SIM-2: the full simulation is supplied the library the same way; its price is unchanged", () => {
  const t = AI_TOOLS.wargaming;
  assert.deepEqual(t.retrieval, { from: "case_summary", laws: 6, principles: 0, optional: true });
  assert.equal(t.citationsOptional?.({}), true, "a simulation citing no text is never refunded");
  assert.equal(t.price({ targets: ["opponent"] }, { pages: null }), 75);
  assert.equal(t.price({ targets: ["opponent", "court"] }, { pages: null }), 150);
});

test("item 11: an account the library admits — searched after the charge, the texts in the package", async () => {
  const { client, log } = db("analyze-strength");
  const calls: Call[] = [];
  const r = await startRunWith(client as never, deps(calls), LAWYER, { tool: "analyze-strength", input: strength, idempotencyKey: "key-abcdef01" });
  assert.equal(r.status, 202);
  assert.equal(price(log), 75);
  assert.deepEqual(calls.map((c) => c.path), [LIB_QUERIES_PATH, STRENGTH_PATH]);
  assert.deepEqual(calls[1].body.sources, FOUND.sources);
  assert.ok(log.some((q) => q.table === "ai_runs" && q.op === "update" && "source_ids" in (q.payload as object)), "the sources are stored for the callback");
});

test("item 11: the library gate refusing the account runs the tool WITHOUT library texts — never a refusal, never a search", async () => {
  const { client, log } = db("analyze-strength");
  const calls: Call[] = [];
  const retrieved: unknown[] = [];
  const r = await startRunWith(client as never, deps(calls, { access: async () => TIER_REFUSAL, retrieved }), LAWYER, {
    tool: "analyze-strength", input: strength, idempotencyKey: "key-abcdef02",
  });
  assert.equal(r.status, 202, "not the gate's 403");
  assert.equal(price(log), 75);
  assert.equal(retrieved.length, 0, "the paywalled texts are never read for an account the library refuses");
  assert.deepEqual(calls.map((c) => c.path), [STRENGTH_PATH], "no search writer either");
  assert.deepEqual(calls[0].body.sources, []);
  assert.ok(!rpcs(log).includes("ai_fail_run"));
});

test("item 11: a library tool WITHOUT the flag keeps the gate's refusal (legal-opinion-consult)", async () => {
  const { client, log } = db("legal-opinion-consult");
  const calls: Call[] = [];
  const r = await startRunWith(client as never, deps(calls, { access: async () => TIER_REFUSAL }), LAWYER, {
    tool: "legal-opinion-consult", input: { question: "استقلت من عملي بعد ست سنوات، فهل أستحق مكافأة نهاية الخدمة؟" }, idempotencyKey: "key-abcdef03",
  });
  assert.equal(r.status, 403);
  assert.equal(r.body.code, "library_tier");
  assert.deepEqual(rpcs(log), []);
  assert.equal(calls.length, 0);
});

test("item 11: no libraryAccess / retrieve wired (a caller without the library) — the run goes on without texts, not 503", async () => {
  const { client } = db("analyze-strength");
  const calls: Call[] = [];
  const d = deps(calls, { access: null });
  delete (d as Partial<StartRunDeps>).retrieve;
  const r = await startRunWith(client as never, d, LAWYER, { tool: "analyze-strength", input: strength, idempotencyKey: "key-abcdef04" });
  assert.equal(r.status, 202);
  assert.deepEqual(calls.map((c) => c.path), [STRENGTH_PATH]);
  assert.deepEqual(calls[0].body.sources, []);
});

test("item 11: no searches, nothing found, or the sources not stored — the run goes on without texts", async () => {
  const cases: [string, Parameters<typeof deps>[1], Parameters<typeof db>[1]][] = [
    ["no searches", { queries: [] }, {}],
    ["nothing found", { found: { sources: [], map: {} } }, {}],
    ["store failed", {}, { failSourceStore: true }],
  ];
  for (const [name, o, dbo] of cases) {
    const { client, log } = db("analyze-strength", dbo);
    const calls: Call[] = [];
    const r = await startRunWith(client as never, deps(calls, o), LAWYER, { tool: "analyze-strength", input: strength, idempotencyKey: "key-abcdef05" });
    assert.equal(r.status, 202, name);
    assert.ok(!rpcs(log).includes("ai_fail_run"), `${name}: not refunded`);
    const sent = calls.find((c) => c.path === STRENGTH_PATH);
    assert.ok(sent, `${name}: the tool was called`);
    assert.deepEqual(sent.body.sources, [], name);
  }
});

function callbackDb(sourceIds: Record<string, unknown> | null, stored: Array<Record<string, unknown>>, failed: Array<Record<string, unknown>>) {
  const { client } = fakeDb((q: FakeQuery) => {
    if (q.table === "ai_runs" && q.op === "select") {
      return { data: { id: RUN, tool: "analyze-strength", status: "running", class: "job", source_ids: sourceIds, input: strength } };
    }
    if (q.table === "platform_settings") return { data: { value: { "analyze-strength": { mode: "live" } } } };
    if (q.op === "rpc" && q.table === "ai_fail_run") {
      failed.push(q.payload as Record<string, unknown>);
      return { data: true };
    }
    if (q.table === "ai_runs" && q.op === "update") {
      stored.push(q.payload as Record<string, unknown>);
      return { data: [{ id: RUN }] };
    }
    return {};
  });
  return Object.assign(client, {
    schema: () => ({
      from: (table: string) =>
        table === "laws"
          ? { select: () => ({ ilike: () => ({ limit: async () => ({ data: [{ slug: "labor", title: "نظام العمل", status: "active" }], error: null }) }) }) }
          : { select: () => ({ in: () => ({ in: async () => ({ data: [{ id: "labor__art-80", number: 80, status: "active", law_slug: "labor" }], error: null }) }) }) },
    }),
  });
}

const OUTPUT = (summary: string, strengths: string[] = []) => ({
  grounds: { level: "medium", summary, strengths, weaknesses: [], recommendations: [] },
  opponent: [{ kind: "attack", move: "سيدفع الخصم بأن الفصل مشروع [S1، S2]", counter: "الرد" }],
  cited: [{ law: "نظام العمل", article: 80, as_written: "المادة (80)" }],
});

test("item 11: callback — an answer citing no text is kept (not ungrounded); one citing a text it was sent keeps the citation", async () => {
  const stored: Array<Record<string, unknown>> = [];
  const failed: Array<Record<string, unknown>> = [];
  const none = await callbackWith(callbackDb({}, stored, failed) as never, { run_id: RUN, status: "succeeded", output: OUTPUT("متوسطة"), citations: [] });
  assert.equal(none.body.final, "succeeded");
  assert.equal(failed.length, 0);

  const stored2: Array<Record<string, unknown>> = [];
  const failed2: Array<Record<string, unknown>> = [];
  const cited = await callbackWith(callbackDb(FOUND.map, stored2, failed2) as never, {
    run_id: RUN, status: "succeeded", output: OUTPUT("الأسانيد متوسطة [S1]"), citations: ["S1", "S2"],
  });
  assert.equal(cited.body.final, "succeeded");
  const row = stored2.find((s) => s.output)!;
  assert.deepEqual(row.citations, [{ sid: "S1", ...FOUND.map.S1 }], "S2 was never sent");
  const out = row.output as Record<string, any>;
  assert.equal(out.grounds.summary, "الأسانيد متوسطة [S1]");
  assert.equal(out.opponent[0].move, "سيدفع الخصم بأن الفصل مشروع [S1][S2]", "a variant marker in a nested field is read as [S1] too");
  assert.equal(out.ungrounded, undefined);
});

test("item 11: callback — a run that never stored sources (refused by the library, or the store failed) still succeeds; a stray marker cites nothing", async () => {
  // The row as the gate's refusal leaves it: source_ids never written (null).
  const stored: Array<Record<string, unknown>> = [];
  const failed: Array<Record<string, unknown>> = [];
  const r = await callbackWith(callbackDb(null, stored, failed) as never, {
    run_id: RUN, status: "succeeded", output: OUTPUT("الأسانيد متوسطة [S1]"), citations: ["S1"],
  });
  assert.equal(r.body.final, "succeeded");
  assert.equal(failed.length, 0, "not refunded, not failed");
  const row = stored.find((s) => s.output)!;
  assert.deepEqual(row.citations, [], "an id the app never sent resolves to nothing");
  assert.equal((row.output as Record<string, any>).ungrounded, undefined, "no ungrounded flag on an optional tool");
});

test("item 11: the output caps are the text's, not its markers' — a line at its cap with a marker is kept", () => {
  const v = AI_TOOLS["analyze-strength"].validateOutput;
  const line = "ق".repeat(500);
  const summary = "م".repeat(2000);
  const out = v(OUTPUT(`${summary} [S1]`, [`${line} [S1][S2]`]), strength) as Record<string, any>;
  assert.ok(out, "the summary at its cap plus a marker is not refused");
  assert.deepEqual(out.grounds.strengths, [`${line} [S1][S2]`]);
  assert.equal(v(OUTPUT(`${summary}م [S1]`), strength), null, "over the cap without the marker is still refused");
  const long = v(OUTPUT("متوسطة", [`${line}ق`]), strength) as Record<string, any>;
  assert.deepEqual(long.grounds.strengths, [], "a line over its cap is still dropped");
});

test("l28 integration (re-review N1): the library access check THROWING runs an optional-retrieval tool without texts — never a 500", async () => {
  const { client, log } = db("analyze-strength");
  const calls: Call[] = [];
  const retrieved: unknown[] = [];
  const r = await startRunWith(client as never, deps(calls, { access: async () => { throw new Error("library gate down"); }, retrieved }), LAWYER, {
    tool: "analyze-strength", input: strength, idempotencyKey: "key-abcdef09",
  });
  assert.equal(r.status, 202);
  assert.equal(price(log), 75);
  assert.equal(retrieved.length, 0, "no texts are read when the gate could not answer");
  assert.deepEqual(calls.map((c) => c.path), [STRENGTH_PATH]);
  assert.deepEqual(calls[0].body.sources, []);
});
