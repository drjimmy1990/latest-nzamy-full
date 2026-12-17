/**
 * answerPresentationRoutes.test.ts — owner v3 (09 item 3): every route that
 * hands a run to its owner runs it through presentRunFor with the viewer's
 * presentation, so an individual never GETS markers, citations or source lists
 * (hiding them on the screen alone is not enough), while the stored row keeps
 * them for the background check. A professional's reply is unchanged.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/answerPresentationRoutes.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answerPresentationFor, presentRunFor } from "./answerPresentation.ts";
import { runForViewer } from "./runVisibility.ts";
import { historyDetail, historyItem } from "./aiHistory.ts";
import { toExtRunResponse, toExtStartReply } from "../ext/extRuns.ts";

const API = join(import.meta.dirname, "../../app/api/v1");
const read = (rel: string) => readFileSync(join(API, rel), "utf8");

const OLD_ROW = () => ({
  id: "11111111-2222-4333-8444-555555555555",
  tool: "quick-answer",
  status: "succeeded",
  charged: true,
  charged_points: 5,
  created_at: "2026-11-01T10:00:00.000Z",
  input: { question: "متى يحق للمؤجر فسخ عقد الإيجار؟" },
  output: { answer: "يحق للمؤجر الفسخ عند التأخر في السداد [S1] بعد الإنذار [S2، S3]." },
  citations: [
    { sid: "S1", kind: "article", id: "rent__art-12", title: "نظام الإيجار — المادة ١٢", url: "/laws/rent#rent__art-12" },
    { sid: "S2", kind: "principle", id: "p-4", title: "مبدأ ٤", url: "/precedents/c#p-4" },
  ],
});

const LEAK = /\[S\d|【S|rent__art|\/laws\/|\/precedents\/|مبدأ ٤/;

test("POST /api/v1/ai/runs: the fast reply goes through presentRunFor with the caller's type and the tool asked", () => {
  const src = read("ai/runs/route.ts");
  assert.match(src, /from "@\/lib\/ai\/answerPresentation"/);
  assert.match(src, /presentRunFor\(reply\.body, requestedTool\(body\), presentation\)/);
  assert.match(src, /NextResponse\.json\(presented, \{ status: reply\.status/);
});

test("GET /api/v1/ai/runs, /runs/<id> and «سجلّي» read the viewer's presentation and strip every row", () => {
  const list = read("ai/runs/route.ts");
  assert.match(list, /readViewerPresentation\(supabase, auth\.user\.id, entityFullAnswersOf\)/);
  assert.match(list, /runForViewer\(presentRunFor\(r, r\.tool, presentation\), isAdmin\)/);
  const one = read("ai/runs/[id]/route.ts");
  assert.match(one, /readViewerPresentation\(supabase, auth\.user\.id, entityFullAnswersOf\)/);
  assert.match(one, /presentRunFor\(data, data\.tool, presentation\)/);
  const history = read("ai/history/route.ts");
  assert.match(history, /readViewerPresentation\(supabase, userId, entityFullAnswersOf\)/);
  assert.match(history, /presentRunFor\(r, r\.tool, presentation\)/);
});

test("the read routes never write the run: the stored citations stay for the background check", () => {
  for (const rel of ["ai/runs/[id]/route.ts"]) {
    assert.doesNotMatch(read(rel), /\.update\(|\.delete\(/, rel);
  }
  const list = read("ai/runs/route.ts");
  const get = list.slice(list.indexOf("export async function GET"));
  assert.doesNotMatch(get, /\.update\(|\.delete\(/);
});

test("an old individual run with sources stored, read through the run page's server path, carries none", () => {
  const row = OLD_ROW();
  const before = JSON.stringify(row);
  const served = runForViewer(presentRunFor(row, row.tool, answerPresentationFor("individual")), false);
  assert.equal(JSON.stringify(row), before, "the stored row still has them");
  assert.match(before, LEAK, "the fixture really carries sources and markers");
  assert.doesNotMatch(JSON.stringify(served), LEAK);
  assert.deepEqual(served.citations, []);
  assert.equal((served.output as Record<string, unknown>).practical, true);
});

test("the same row for a lawyer or a firm is the stored row, unchanged; a business gets the practical copy (owner v9)", () => {
  for (const t of ["lawyer", "firm"]) {
    const row = OLD_ROW();
    assert.equal(runForViewer(presentRunFor(row, row.tool, answerPresentationFor(t)), false), row, t);
  }
  for (const t of ["corporate", "micro", "government", "ngo", "provider"]) {
    const row = OLD_ROW();
    assert.doesNotMatch(JSON.stringify(runForViewer(presentRunFor(row, row.tool, answerPresentationFor(t)), false)), LEAK, t);
  }
});

test("«سجلّي» ?id=: the whole answer kept its markers before; through the helper it has none", () => {
  const row = OLD_ROW();
  assert.match(historyDetail(row)!.answer, /\[S1\]/, "the leak this closes");
  const p = answerPresentationFor("individual");
  assert.doesNotMatch(historyDetail(presentRunFor(row, row.tool, p))!.answer, /\[S|【S/);
  assert.doesNotMatch(historyItem(presentRunFor(row, row.tool, p))!.answer, /\[S|【S/);
  assert.equal(historyDetail(presentRunFor(row, row.tool, p))!.question, row.input.question, "the question is his own text, kept");
});

test("a fast POST reply body for an individual: no citations, no markers; a job's 202 and a refusal are untouched", () => {
  const body = { runId: "r-1", status: "succeeded", output: OLD_ROW().output, citations: OLD_ROW().citations, chargedPoints: 5 };
  const p = answerPresentationFor("individual");
  const out = presentRunFor(body, "floating", p);
  assert.doesNotMatch(JSON.stringify(out), LEAK);
  assert.equal(out.chargedPoints, 5);
  const accepted = { runId: "r-2", status: "running", chargedPoints: 100 };
  assert.deepEqual(presentRunFor(accepted, "simple-contract", p), accepted);
  const lib = { runId: "r-3", status: "succeeded", output: { reply: "نص [S1]" }, citations: [{ sid: "S1" }] };
  assert.equal(presentRunFor(lib, "library-assistant", p), lib, "the library assistant is its own item");
});

test("the external API (MCP server / Word add-in): GET /ext/ai/runs/<id> strips by the token owner's type; POST never returns output", () => {
  const one = read("ext/ai/runs/[id]/route.ts");
  assert.match(one, /from "@\/lib\/ai\/answerPresentation"/);
  assert.match(one, /readViewerPresentation\(admin, caller\.userId, entityFullAnswersOf\)/);
  assert.match(one, /presentRunFor\(toExtRunResponse\(data as ExtRunRow, rid\), row\.tool, presentation\)/);
  // POST's reply is built by toExtStartReply: run id, status and points only — no output, no citations.
  const start = toExtStartReply({ status: 200, body: { runId: "r-1", status: "succeeded", output: OLD_ROW().output, citations: OLD_ROW().citations } }, "q-1");
  assert.doesNotMatch(JSON.stringify(start), LEAK);
});

test("the external run reply of an individual's stored run carries no sources; a lawyer's keeps them", () => {
  const ind = presentRunFor(toExtRunResponse(OLD_ROW() as never, "q-1"), "quick-answer", answerPresentationFor("individual"));
  assert.doesNotMatch(JSON.stringify(ind), LEAK);
  assert.deepEqual(ind.citations, []);
  const law = presentRunFor(toExtRunResponse(OLD_ROW() as never, "q-1"), "quick-answer", answerPresentationFor("lawyer"));
  assert.match(JSON.stringify(law), /rent__art-12/);
});

test("the citation sheet (source-preview): a practical viewer is answered 404 for a text his practical answers cited", () => {
  const src = read("ai/source-preview/route.ts");
  assert.match(src, /const presentation = await readViewerPresentation\(supabase, userId, entityFullAnswersOf\);/);
  assert.match(src, /if \(!sourcePreviewAllowedFor\(runs, presentation\)\) return NOT_FOUND\(\);/);
  // Only the library assistant's runs count for him, so the library's per-account lock still applies.
  assert.match(src, /if \(presentation === "practical"\) runs = runs\.filter\(\(r\) => isLibraryAiTool\(r\.tool\)\);/);
  const refuse = src.indexOf("sourcePreviewAllowedFor(runs, presentation)");
  assert.ok(refuse > 0 && refuse < src.indexOf("libraryAccountGate()") && refuse < src.indexOf('.from("articles")'), "refused before any text is read");
});

test("the waiting screen: both progress reads pass their reply through progressBodyFor (his own run only)", () => {
  const byKey = read("ai/runs/progress/route.ts");
  assert.match(byKey, /progressBodyFor\(admin, auth\.user\.id, reply\.body\.runId, reply\.body, entityFullAnswersOf\)/);
  const byId = read("ai/runs/[id]/events/route.ts");
  assert.match(byId, /progressBodyFor\(supabase, auth\.user\.id, id, reply\.body, entityFullAnswersOf\)/);
});

test("the fast reply carries sources only in `output` and `citations`, the two keys the strip handles", () => {
  // If runCore ever adds a top-level key to the 200 / 202 / 409 bodies, check it is not a source before passing this.
  const core = readFileSync(join(import.meta.dirname, "runCore.ts"), "utf8");
  assert.match(core, /body: \{ runId: run\.run_id, status: settled\.status, output: settled\.output, citations: settled\.citations, \.\.\.charged \}/);
  assert.match(core, /const chargedBody = \(run: StartedRun, conversationId: string \| null\) => \(\{\r?\n  chargedPoints: run\.charged_points,\r?\n  creditUsed: run\.credit_used === true,\r?\n  \.\.\.\(conversationId \? \{ conversationId \} : \{\}\),\r?\n\}\);/);
  assert.match(core, /code: "duplicate", runId: run\.run_id, status: run\.status \}/);
});
