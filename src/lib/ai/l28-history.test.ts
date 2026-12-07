/**
 * l28-history.test.ts — batch l28 Track H (owner item ٨: «سجل أعمالك السابقة في
 * هذه الأداة»): a tool page's own runs, read back from the server and opened
 * again at no charge.
 *
 *   - which tools a page runs (toolsForPath), against the page map Track M
 *     lands (`TARGET` below, stubbed here so this file does not depend on M);
 *   - the link that opens a run in its tool (`&run=` / `?run=`), or on
 *     /ai/runs/<id> for the tools whose screen cannot be drawn from one run;
 *   - «سجلّي كاملاً» only for the accounts its page admits;
 *   - GET /api/v1/ai/history ?tools= / ?id=, GET /api/v1/ai/runs and
 *     GET /api/v1/ai/runs/<id>: own rows only, never a hidden one.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l28-history.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AI_REOPEN_FALLBACK,
  AI_RUN_PARAM,
  canOpenFullHistory,
  FULL_HISTORY_ACCOUNT_TYPES,
  historyDrawerTools,
  reopenHref,
  reopenRunIdFrom,
  toolsForPath,
  withRunParam,
} from "./aiToolHistory.ts";
import { AI_HISTORY_DETAIL_MAX, historyDetail, historyToolsFilter } from "./aiHistory.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

/** AI_TOOL_PAGES as Track M leaves it (the brief's target map). */
const TARGET: Readonly<Record<string, string | null>> = {
  "echo-fast": null,
  "echo-job": null,
  communicate: "/ai/legal-opinion?type=letter&style=short",
  "najiz-optimizer": "/ai/najiz-optimizer",
  "quick-answer": "/ai/assistant?mode=quick",
  floating: null,
  "library-assistant": null,
  assistant: "/ai/assistant?mode=chat",
  "canvas-card": null,
  "case-brief": "/ai/analyze",
  "brief-check": "/ai/draft?tab=review",
  wargaming: "/ai/wargaming?path=full",
  "analyze-strength": "/ai/wargaming?path=strength",
  "contract-drafter": "/ai/contract-drafter",
  "simple-contract": "/ai/simple-contract",
  "contracts-pro": "/ai/contracts",
  "contract-review": "/ai/contracts?mode=review",
  "contract-negotiator": "/ai/contracts?mode=review",
  "legal-opinion-consult": "/ai/legal-opinion",
  "legal-opinion-letter": "/ai/legal-opinion",
  "legal-drafter": "/ai/draft",
  "sayegh-v2": null,
};

const sorted = (xs: string[]) => [...xs].sort();

// ── a page's tools ──────────────────────────────────────────────────────────

test("toolsForPath: each merged page lists every one of its tools (the target map, query stripped on both sides)", () => {
  const expected: Record<string, string[]> = {
    "/ai/assistant": ["assistant", "quick-answer"],
    "/ai/wargaming": ["analyze-strength", "wargaming"],
    "/ai/contracts": ["contract-negotiator", "contract-review", "contracts-pro"],
    "/ai/legal-opinion": ["communicate", "legal-opinion-consult", "legal-opinion-letter"],
    "/ai/draft": ["brief-check", "legal-drafter"],
    "/ai/analyze": ["case-brief"],
    "/ai/najiz-optimizer": ["najiz-optimizer"],
    "/ai/contract-drafter": ["contract-drafter"],
    "/ai/simple-contract": ["simple-contract"],
  };
  for (const [path, tools] of Object.entries(expected)) {
    assert.deepEqual(sorted(toolsForPath(path, TARGET)), sorted(tools), path);
    // The address the person is on may carry its own query, a hash or a trailing slash.
    assert.deepEqual(sorted(toolsForPath(`${path}?mode=quick&run=${RUN}`, TARGET)), sorted(tools), `${path}?…`);
    assert.deepEqual(sorted(toolsForPath(`${path}/`, TARGET)), sorted(tools), `${path}/`);
  }
  // Every tool with a page is found from its page, and from nowhere else.
  for (const [tool, page] of Object.entries(TARGET)) {
    if (!page) continue;
    assert.ok(toolsForPath(page, TARGET).includes(tool), tool);
  }
});

test("toolsForPath: the hub, a page with no tool of its own, a sub-page and nothing at all list no tool", () => {
  for (const path of ["/ai", "/ai/", "/ai/inheritance", "/ai/legal-translate", "/ai/runs/" + RUN, "/ai/assistantx", "/ai/contracts/x", "/laws/research", "", null, undefined]) {
    assert.deepEqual(toolsForPath(path as string, TARGET), [], String(path));
  }
  // A tool with no page (floating, the library assistant, the test echo tools) is never a page's.
  const all = Object.values(TARGET).filter((p): p is string => !!p).flatMap((p) => toolsForPath(p, TARGET));
  for (const none of ["floating", "library-assistant", "echo-fast", "echo-job", "canvas-card", "sayegh-v2"]) assert.ok(!all.includes(none), none);
});

test("toolsForPath defaults to the live AI_TOOL_PAGES", async () => {
  const { AI_TOOL_PAGES } = await import("./toolLabels.ts");
  for (const [tool, page] of Object.entries(AI_TOOL_PAGES)) {
    if (page) assert.ok(toolsForPath(page).includes(tool), tool);
  }
});

// ── the link that opens a run ───────────────────────────────────────────────

test("withRunParam: `?run=` on a bare page, `&run=` when the page already has a query", () => {
  assert.equal(withRunParam("/ai/simple-contract", RUN), `/ai/simple-contract?run=${RUN}`);
  assert.equal(withRunParam("/ai/assistant?mode=quick", RUN), `/ai/assistant?mode=quick&run=${RUN}`);
  assert.equal(withRunParam("/ai/legal-opinion?type=letter&style=short", RUN), `/ai/legal-opinion?type=letter&style=short&run=${RUN}`);
  // An old run= is replaced, never doubled; a hash stays last.
  assert.equal(withRunParam(`/ai/analyze?run=${"0".repeat(8)}-0000-4000-8000-000000000000&x=1`, RUN), `/ai/analyze?x=1&run=${RUN}`);
  assert.equal(withRunParam("/ai/analyze#top", RUN), `/ai/analyze?run=${RUN}#top`);
  assert.equal(AI_RUN_PARAM, "run");
});

test("reopenHref: a tool that redraws its own screen opens there; a fallback tool or a tool with no page opens /ai/runs/<id>", () => {
  assert.equal(reopenHref("quick-answer", RUN, TARGET), `/ai/assistant?mode=quick&run=${RUN}`);
  assert.equal(reopenHref("simple-contract", RUN, TARGET), `/ai/simple-contract?run=${RUN}`);
  assert.equal(reopenHref("case-brief", RUN, TARGET), `/ai/analyze?run=${RUN}`);
  assert.equal(reopenHref("communicate", RUN, TARGET), `/ai/legal-opinion?type=letter&style=short&run=${RUN}`);
  for (const tool of Object.keys(AI_REOPEN_FALLBACK)) assert.equal(reopenHref(tool, RUN, TARGET), `/ai/runs/${RUN}`, tool);
  for (const tool of ["floating", "library-assistant", "sayegh-v2", "unknown-tool"]) assert.equal(reopenHref(tool, RUN, TARGET), `/ai/runs/${RUN}`, tool);
  assert.equal(reopenHref("quick-answer", "not-a-run", TARGET), null, "never a link built from a bad id");
});

test("the fallback list: each tool says why its screen cannot be drawn from one stored run", () => {
  const expected = [
    "assistant", "contract-drafter", "contract-negotiator", "contract-review", "contracts-pro",
    "legal-drafter", "legal-opinion-consult", "legal-opinion-letter", "najiz-optimizer", "wargaming",
  ];
  assert.deepEqual(sorted(Object.keys(AI_REOPEN_FALLBACK)), expected);
  for (const [tool, why] of Object.entries(AI_REOPEN_FALLBACK)) assert.ok(why.length > 20, tool);
  // The tools that DO redraw are the ones whose result is the hook's own state.
  for (const tool of ["quick-answer", "communicate", "analyze-strength", "brief-check", "case-brief", "simple-contract"]) {
    assert.ok(!(tool in AI_REOPEN_FALLBACK), tool);
  }
});

test("reopenRunIdFrom: only a run id from `?run=`", () => {
  assert.equal(reopenRunIdFrom(`?run=${RUN}`), RUN);
  assert.equal(reopenRunIdFrom(`?mode=quick&run=${RUN}`), RUN);
  assert.equal(reopenRunIdFrom(`mode=quick&run=${RUN.toUpperCase()}`), RUN.toUpperCase());
  for (const bad of ["", "?run=", "?run=x", `?run=${RUN}x`, "?runs=1", `?run=${RUN}'--`]) assert.equal(reopenRunIdFrom(bad), null, bad);
});

// ── «سجلّي كاملاً» and the drawer ────────────────────────────────────────────

test("«سجلّي كاملاً»: only the account types its page admits (dashboard/lawyer/layout.tsx)", () => {
  const layout = read("app/dashboard/lawyer/layout.tsx");
  const m = /<UserTypeGuard allowedTypes=\{\[([^\]]+)\]\}>/.exec(layout);
  assert.ok(m, "the lawyer layout's guard");
  const admitted = [...m![1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);
  assert.deepEqual(sorted([...FULL_HISTORY_ACCOUNT_TYPES]), sorted(admitted));
  for (const t of admitted) assert.equal(canOpenFullHistory(t), true, t);
  for (const t of ["individual", "corporate", "business", "micro", "government", "ngo", "", null, undefined]) {
    assert.equal(canOpenFullHistory(t as string), false, String(t));
  }
});

test("historyDrawerTools: nothing on /ai, for a visitor, while the session loads, or on a page with no tool", () => {
  const on = (pathname: string, extra: Partial<{ loading: boolean; isLoggedIn: boolean }> = {}) =>
    historyDrawerTools({ pathname, loading: false, isLoggedIn: true, ...extra }, TARGET);
  assert.deepEqual(sorted(on("/ai/assistant")), ["assistant", "quick-answer"]);
  assert.deepEqual(on("/ai"), []);
  assert.deepEqual(on("/ai/assistant", { loading: true }), []);
  assert.deepEqual(on("/ai/assistant", { isLoggedIn: false }), []);
  assert.deepEqual(on("/ai/transcriber"), [], "a «قريباً» page");
  assert.deepEqual(on("/ai/inheritance"), [], "a calculator");
});

// ── GET /api/v1/ai/history ?tools= / ?id= ───────────────────────────────────

test("historyToolsFilter: each id checked against the labels; absent → no filter; none valid → an empty list, never every tool", () => {
  assert.equal(historyToolsFilter(null), null);
  assert.equal(historyToolsFilter(undefined), null);
  assert.deepEqual(historyToolsFilter("assistant,quick-answer"), ["assistant", "quick-answer"]);
  assert.deepEqual(historyToolsFilter(" assistant , assistant ,quick-answer,"), ["assistant", "quick-answer"], "trimmed, each once");
  assert.deepEqual(historyToolsFilter("assistant,echo-fast,x'; drop"), ["assistant"]);
  assert.deepEqual(historyToolsFilter(""), []);
  assert.deepEqual(historyToolsFilter("echo-fast,nope"), []);
  assert.ok((historyToolsFilter(Array(40).fill("assistant").map((t, i) => (i % 2 ? t : "quick-answer")).join(",")) ?? []).length <= 12);
});

test("historyDetail: the whole question and the whole answer (a held or failed run shows no answer)", () => {
  const long = "سؤال طويل ".repeat(100);
  const row = {
    id: RUN, tool: "quick-answer", status: "succeeded", charged: true, charged_points: 5, refunded_at: null,
    input: { question: long }, output: { answer: "جواب [S1] مفصّل ".repeat(60) }, created_at: "2026-12-07T10:00:00Z",
  };
  const d = historyDetail(row)!;
  assert.equal(d.question, long.trim(), "not the 300-character excerpt");
  assert.ok(d.answer.length > 400, "not the 400-character excerpt");
  assert.ok(d.answer.includes("[S1]"), "the answer as stored (its markers kept for the reader)");
  assert.equal(d.href, `/ai/runs/${RUN}`);
  assert.equal(historyDetail({ ...row, status: "failed" })!.answer, "");
  assert.equal(historyDetail({ ...row, status: "review" })!.answer, "");
  assert.equal(historyDetail({ ...row, id: "x" }), null);
  assert.ok(historyDetail({ ...row, input: { question: "س".repeat(AI_HISTORY_DETAIL_MAX + 50) } })!.question.length <= AI_HISTORY_DETAIL_MAX);
});

test("the history route: ?tools= and ?id= inside the ONE read, still only the session user's rows and never a hidden one", () => {
  const src = read("app/api/v1/ai/history/route.ts");
  // aiHistory.test.ts counts these: one read for GET, one update for DELETE.
  assert.equal((src.match(/\.eq\("user_id", userId\)/g) ?? []).length, 2);
  assert.equal((src.match(/const userId = auth\.user\.id;/g) ?? []).length, 2);
  assert.ok(src.includes('const tools = historyToolsFilter(params.get("tools"));'));
  assert.ok(src.includes('if (tools) q = q.in("tool", tools);'));
  assert.ok(src.includes('if (one) q = q.eq("id", one);'));
  assert.ok(src.includes('if (withHiddenFilter) q = q.is("user_hidden_at", null);'));
  // A list of only bad ids is an empty list, not every tool.
  assert.match(src, /if \(tools && tools\.length === 0\) return NextResponse\.json\(\{ runs: \[\], hasMore: false/);
  // ?id=: a bad id or nobody's row is 404, the user's own row is its detail.
  assert.match(src, /if \(oneParam !== null && !one\) return NextResponse\.json\(\{ error: "غير موجود" \}, \{ status: 404/);
  assert.ok(src.includes("const run = rows.length > 0 ? historyDetail(rows[0]) : null;"));
  assert.doesNotMatch(src, /searchParams\.get\("user/);
});

test("GET /api/v1/ai/runs (the unused list) skips the runs the user deleted from «سجلّي»", () => {
  const src = read("app/api/v1/ai/runs/route.ts");
  const get = src.slice(src.indexOf("export async function GET"));
  assert.ok(get.includes('.eq("user_id", auth.user.id)'));
  assert.ok(get.includes('if (skipHidden) q = q.is("user_hidden_at", null);'));
  // Before 20261202_40 there is no column: the list still answers, as the run page does.
  assert.ok(get.includes("if (error && isMissingHiddenColumn(error)) ({ data, error } = await list(false));"));
});

test("GET /api/v1/ai/runs/<id> (what a reopened run reads): the session user's own row, never a hidden one, with its tool", () => {
  const src = read("app/api/v1/ai/runs/[id]/route.ts");
  assert.ok(src.includes('.eq("user_id", auth.user.id)'), "own row: someone else's run is 404");
  assert.ok(src.includes('if (skipHidden) q = q.is("user_hidden_at", null);'), "a deleted run is 404");
  assert.ok(src.includes("let { data, error } = await read(true);"), "the hidden filter is on by default");
  assert.match(src, /\.select\(\s*"id, tool, /, "the tool, so the page can refuse a run of another tool");
  assert.ok(src.includes('if (!data) return NextResponse.json({ error: "غير موجود" }, { status: 404'));
  const select = /\.select\(\s*"([^"]+)"/.exec(src)![1];
  assert.doesNotMatch(select, /\binput\b|usage|model|source_ids/, "never the question");
});
