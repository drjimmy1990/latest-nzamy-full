/**
 * consultedSources.test.ts — l27 P1 (owner item ٥.٣, 6 Dec 2026): the library
 * researcher found three court principles (34188189, 34277360, 34329233) but its
 * answer cited none of them, so «المصادر» — the cited texts only — never showed
 * them (production run 4753f206: 3 principles retrieved, 0 cited). The principles
 * the search found and the answer did not cite are kept on the run's output
 * (`consulted_sources`, library-assistant only), listed under the sources and
 * opened in the side panel through source-preview.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/consultedSources.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { CONSULTED_MAX, consultedSources, startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import type { Retrieved } from "./retrieval.ts";
import { AI_TOOLS, LIB_QUERIES_PATH } from "./tools.ts";
import { runOutputBlocks } from "./runOutputBlocks.ts";
import { consultedByFilter } from "./sourcePreview.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const USER: RunActor = { userId: "u-1", userType: "individual", practiceKind: "advocate", displayName: null };

const pr = (n: string) => ({
  kind: "principle" as const,
  id: `moj-rulings-1434-v16__pr-${n}`,
  title: `مجموعة الأحكام القضائية لعام 1434ه — المبدأ رقم ${n}`,
  url: `/precedents/moj-rulings-1434-v16#moj-rulings-1434-v16__pr-${n}`,
});
const ART = { kind: "article" as const, id: "labor-law__art-80", title: "نظام العمل — الثمانون", url: "/laws/labor-law#labor-law__art-80" };
const MAP = { S1: ART, S7: pr("34188189"), S8: pr("34277360"), S9: pr("34329233") };

test("consultedSources: the principles found and not cited, in the search's order, with their sid; articles and cited ones left out", () => {
  const cited = [{ sid: "S1", ...ART }, { sid: "S8", ...pr("34277360") }];
  assert.deepEqual(consultedSources(MAP, cited), [{ sid: "S7", ...pr("34188189") }, { sid: "S9", ...pr("34329233") }]);
  assert.deepEqual(consultedSources(MAP, []).map((c) => (c as { sid: string }).sid), ["S7", "S8", "S9"]);
  assert.deepEqual(consultedSources({ S1: ART }, []), []);
  const many = Object.fromEntries(Array.from({ length: CONSULTED_MAX + 4 }, (_, n) => [`S${n + 1}`, pr(String(n))]));
  assert.equal(consultedSources(many, []).length, CONSULTED_MAX);
});

test("the registry: only the library assistant keeps them", () => {
  assert.equal(AI_TOOLS["library-assistant"].retrieval?.keepConsulted, true);
  for (const id of ["assistant", "legal-drafter", "quick-answer"]) assert.notEqual(AI_TOOLS[id].retrieval?.keepConsulted, true, id);
});

const FOUND: Retrieved = {
  sources: [
    { sid: "S1", kind: "article", title: ART.title, text: "…" },
    { sid: "S7", kind: "principle", title: pr("34188189").title, text: "…" },
  ],
  map: { S1: ART, S7: pr("34188189") },
};

function deps(): StartRunDeps {
  return {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async (call) =>
      call.path === LIB_QUERIES_PATH
        ? { kind: "result", result: { run_id: RUN, status: "succeeded", output: { queries: ["فصل العامل"] } } }
        : { kind: "result", result: { run_id: RUN, status: "succeeded", output: { reply: "يجوز في حالات [S1]" }, citations: ["S1"] } },
    libraryAccess: async () => null,
    retrieve: async () => FOUND,
  };
}

function db(tool: string) {
  return fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: { [tool]: { mode: "live" } } } };
    if (q.table === "ai_runs" && q.op === "select") return { data: [] };
    if (q.op === "rpc" && q.table === "ai_start_run") return { data: [{ run_id: RUN, created: true, status: "running", charged: true, charged_points: 5 }] };
    if (q.op === "rpc" && q.table === "ai_fail_run") return { data: true };
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    return {};
  });
}
const stored = (log: FakeQuery[]) =>
  log.filter((q) => q.table === "ai_runs" && q.op === "update").map((q) => q.payload as Record<string, unknown>).find((p) => p.status === "succeeded");

test("a library-assistant answer keeps the principle it was given and did not cite; the citations are unchanged", async () => {
  const { client, log } = db("library-assistant");
  const r = await startRunWith(client as never, deps(), USER, { tool: "library-assistant", input: { message: "ما حكم فصل العامل؟" }, idempotencyKey: "key-abcdef01" });
  assert.equal(r.status, 200);
  const row = stored(log)!;
  assert.deepEqual((row.output as Record<string, unknown>).consulted_sources, [{ sid: "S7", ...pr("34188189") }]);
  assert.deepEqual((row.citations as Array<{ sid: string }>).map((c) => c.sid), ["S1"]);
});

test("the generic result page never shows them as a block of the answer", () => {
  const blocks = runOutputBlocks({ reply: "الجواب", consulted_sources: [{ sid: "S7", ...pr("34188189") }] });
  assert.deepEqual(blocks.map((b) => b.heading).length, 1);
  assert.ok(!JSON.stringify(blocks).includes("34188189"));
});

test("source-preview: a principle the caller's own run consulted is found by containment on the output", () => {
  assert.equal(consultedByFilter("principle", "x__pr-1"), JSON.stringify({ consulted_sources: [{ kind: "principle", id: "x__pr-1" }] }));
  const route = readFileSync(join(process.cwd(), "src/app/api/v1/ai/source-preview/route.ts"), "utf8");
  assert.ok(route.includes('.contains("output", consultedByFilter(ref.kind, ref.id))'), "the second lookup reads the caller's own runs (RLS client)");
});
