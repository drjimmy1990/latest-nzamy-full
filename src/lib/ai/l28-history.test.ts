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
  AI_HISTORY_EXTRA_TOOLS,
  AI_REOPEN_IN_TOOL,
  AI_REOPEN_INTENT_KEY,
  forgetReopenIntent,
  hasReopenIntent,
  markReopenIntent,
  withoutRunParam,
  AI_RUN_PARAM,
  canOpenFullHistory,
  FULL_HISTORY_PATH,
  historyDrawerTools,
  reopenHref,
  reopenRunIdFrom,
  toolsForPath,
  withRunParam,
} from "./aiToolHistory.ts";
import { AI_HISTORY_DETAIL_MAX, historyDetail, historyToolsFilter } from "./aiHistory.ts";
import { isRouteAllowedFor, routeAccessRuleFor } from "../auth/routeAccess.ts";
import { isConsultantAllowedPath } from "../auth/consultantScope.ts";
import { DB_USER_TYPES } from "../auth/userTypes.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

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
    "/ai/draft": ["brief-check", "legal-drafter", "sayegh-v2"],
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
  // Every tool with a page is found from its page, and from nowhere else (an extra is listed on its page too).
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
  for (const none of ["floating", "library-assistant", "echo-fast", "echo-job", "canvas-card"]) assert.ok(!all.includes(none), none);
});

test("the extra-tools map: «الصائغ القانوني» (sayegh-v2) runs on /ai/draft with no page of its own in the map; its runs open on /ai/runs/<id>", () => {
  assert.deepEqual(AI_HISTORY_EXTRA_TOOLS, { "/ai/draft": ["sayegh-v2"], "/ai/draft/stages": ["sayegh-v2"], "/ai/draft/review": ["brief-check"], "/ai/contracts/negotiate": ["contract-negotiator"] });
  assert.equal(TARGET["sayegh-v2"], null, "not a page of the map: the map is Track M's");
  assert.deepEqual(sorted(toolsForPath("/ai/draft?tab=review", TARGET)), ["brief-check", "legal-drafter", "sayegh-v2"]);
  assert.deepEqual(sorted(toolsForPath("/ai/draft", TARGET, {})), ["brief-check", "legal-drafter"], "sayegh-v2 only through the extra map");
  assert.equal(reopenHref("sayegh-v2", RUN, TARGET), `/ai/runs/${RUN}`);
  // The studio is on that page, and the history route accepts the id.
  assert.ok(read("app/ai/draft/page.tsx").includes("SayeghV2Studio"));
  for (const tools of Object.values(AI_HISTORY_EXTRA_TOOLS)) assert.deepEqual(historyToolsFilter(tools.join(",")), tools);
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

test("reopenHref: a tool on the allow-list opens on its own screen; every other tool, or one with no page, opens /ai/runs/<id>", () => {
  assert.equal(reopenHref("quick-answer", RUN, TARGET), `/ai/assistant?mode=quick&run=${RUN}`);
  assert.equal(reopenHref("simple-contract", RUN, TARGET), `/ai/simple-contract?run=${RUN}`);
  assert.equal(reopenHref("case-brief", RUN, TARGET), `/ai/analyze?run=${RUN}`);
  assert.equal(reopenHref("communicate", RUN, TARGET), `/ai/legal-opinion?type=letter&style=short&run=${RUN}`);
  for (const tool of Object.keys(TARGET)) {
    if (!AI_REOPEN_IN_TOOL.has(tool)) assert.equal(reopenHref(tool, RUN, TARGET), `/ai/runs/${RUN}`, tool);
  }
  for (const tool of ["floating", "library-assistant", "sayegh-v2", "unknown-tool"]) assert.equal(reopenHref(tool, RUN, TARGET), `/ai/runs/${RUN}`, tool);
  // A listed tool whose page is gone opens /ai/runs/<id> too.
  assert.equal(reopenHref("quick-answer", RUN, { ...TARGET, "quick-answer": null }), `/ai/runs/${RUN}`);
  assert.equal(reopenHref("quick-answer", "not-a-run", TARGET), null, "never a link built from a bad id");
});

test("reopen in the tool is an ALLOW-list (review I-3): a new tool page, or one that drops its tool argument, never opens an empty form", () => {
  assert.deepEqual(sorted([...AI_REOPEN_IN_TOOL]), ["analyze-strength", "brief-check", "business-letter", "case-brief", "communicate", "quick-answer", "simple-contract"]);
  assert.equal(reopenHref("new-tool", RUN, { ...TARGET, "new-tool": "/ai/new-tool" }), `/ai/runs/${RUN}`, "not on the list → the run page");
  // The one base page that draws from useAiRun("<tool>") today; the other five are
  // the M-integration edits (a merge blocker, with the wiring test, in the report).
  assert.ok(read("app/ai/simple-contract/_components/SimpleContractTool.tsx").includes('useAiRun("simple-contract")'));
});

test("reopenRunIdFrom: only a run id from `?run=`", () => {
  assert.equal(reopenRunIdFrom(`?run=${RUN}`), RUN);
  assert.equal(reopenRunIdFrom(`?mode=quick&run=${RUN}`), RUN);
  assert.equal(reopenRunIdFrom(`mode=quick&run=${RUN.toUpperCase()}`), RUN.toUpperCase());
  for (const bad of ["", "?run=", "?run=x", `?run=${RUN}x`, "?runs=1", `?run=${RUN}'--`]) assert.equal(reopenRunIdFrom(bad), null, bad);
});

// ── «سجلّي كاملاً» and the drawer ────────────────────────────────────────────

test("«سجلّي كاملاً» (review I-2): the edge's rule for its page (ROUTE_ACCESS) or an admin; never a firm, a provider or an independent consultant", () => {
  assert.equal(FULL_HISTORY_PATH, "/dashboard/lawyer/ai/history");
  assert.ok(routeAccessRuleFor(FULL_HISTORY_PATH), "the edge has a rule for the page");
  for (const t of DB_USER_TYPES) {
    assert.equal(canOpenFullHistory({ userType: t }), isRouteAllowedFor(FULL_HISTORY_PATH, t) || t === "admin", t);
  }
  assert.equal(canOpenFullHistory({ userType: "lawyer" }), true);
  assert.equal(canOpenFullHistory({ userType: "admin" }), true);
  for (const t of ["firm", "provider", "individual", "corporate", "", null, undefined]) {
    assert.equal(canOpenFullHistory({ userType: t as string }), false, String(t));
  }
  // The proxy sends an independent consultant home from /dashboard/lawyer/ai/history (consultantScope).
  assert.equal(isConsultantAllowedPath(FULL_HISTORY_PATH), false);
  assert.equal(canOpenFullHistory({ userType: "lawyer", practiceKind: "consultant", isFirmMember: false }), false);
  assert.equal(canOpenFullHistory({ userType: "lawyer", practiceKind: "consultant", isFirmMember: true }), true, "a firm member keeps his role's pages");
  assert.equal(canOpenFullHistory({ userType: "lawyer", practiceKind: "advocate", isFirmMember: false }), true);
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

test("historyDrawerTools on /ai/analyze (review minor 2): only where the page draws the case brief, never over the mocked SmartAnalyzer", () => {
  const on = (s: Partial<{ userType: string; practiceKind: string; isFirmMember: boolean; simulatesConsultant: boolean }>) =>
    historyDrawerTools({ pathname: "/ai/analyze", loading: false, isLoggedIn: true, ...s }, TARGET);
  for (const userType of ["lawyer", "firm", "admin"]) assert.deepEqual(on({ userType }), ["case-brief"], userType);
  for (const userType of ["individual", "corporate", "business", "micro", "provider", "government", "ngo"]) assert.deepEqual(on({ userType }), [], userType);
  assert.deepEqual(on({ userType: "lawyer", practiceKind: "consultant" }), [], "an independent consultant gets the client analyzer");
  assert.deepEqual(on({ userType: "lawyer", practiceKind: "consultant", isFirmMember: true }), ["case-brief"], "a firm member keeps the studio");
  assert.deepEqual(on({ userType: "admin", simulatesConsultant: true }), [], "the admin's consultant preview");
  // The page's own condition, which this mirrors (it is Track M's file: a change there must be followed here).
  assert.ok(read("app/ai/analyze/page.tsx").includes('!consultantView && (user.userType === "lawyer" || user.userType === "firm" || user.userType === "admin") ? ('));
  assert.ok(read("app/ai/analyze/page.tsx").includes("const consultantView = simulatesConsultant || isIndependentConsultantSession(user.userType, user.practiceKind, !!user.firmMembership);"));
  // Other pages do not depend on the account type here (their tool-status answer decides «قريباً»).
  assert.deepEqual(sorted(historyDrawerTools({ pathname: "/ai/assistant", loading: false, isLoggedIn: true, userType: "individual" }, TARGET)), ["assistant", "quick-answer"]);
});

// ── review minor 3: `run` leaves the address once drawn; a waiting tool draft wins over a carried `run` ──

test("withoutRunParam: only run= leaves (relative or absolute), the rest of the query and the hash stay", () => {
  assert.equal(withoutRunParam(`/ai/simple-contract?run=${RUN}`), "/ai/simple-contract");
  assert.equal(withoutRunParam(`/ai/assistant?mode=quick&run=${RUN}`), "/ai/assistant?mode=quick");
  assert.equal(withoutRunParam(`/ai/assistant?run=${RUN}&mode=quick#top`), "/ai/assistant?mode=quick#top");
  assert.equal(withoutRunParam(`https://nezamy.sa/ai/analyze?run=${RUN}`), "https://nezamy.sa/ai/analyze");
  assert.equal(withoutRunParam("/ai/analyze?runs=1&x=2"), "/ai/analyze?runs=1&x=2", "another name is not run");
  assert.equal(withoutRunParam("/ai/analyze"), "/ai/analyze");
  assert.equal(withoutRunParam(withRunParam("/ai/legal-opinion?type=letter&style=short", RUN)), "/ai/legal-opinion?type=letter&style=short");
});

test("the reopen intent: «افتح النتيجة» marks its run in the tab's session; only that run matches; it can be forgotten; a broken storage is harmless", () => {
  const map = new Map<string, string>();
  const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
  assert.equal(AI_REOPEN_INTENT_KEY, "nzamy:ai-reopen");
  assert.equal(hasReopenIntent(store, RUN), false);
  markReopenIntent(store, RUN);
  assert.equal(map.get(AI_REOPEN_INTENT_KEY), RUN);
  assert.equal(hasReopenIntent(store, RUN), true);
  assert.equal(hasReopenIntent(store, RUN.replace(/1/g, "2")), false, "another run is not the one pressed");
  forgetReopenIntent(store);
  assert.equal(hasReopenIntent(store, RUN), false);
  markReopenIntent(store, "not-a-run");
  assert.equal(map.has(AI_REOPEN_INTENT_KEY), false, "never a bad id");
  const broken = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
  assert.doesNotThrow(() => { markReopenIntent(broken, RUN); forgetReopenIntent(broken); });
  assert.equal(hasReopenIntent(broken, RUN), false);
  assert.equal(hasReopenIntent(null, RUN), false);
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
  // aiHistory.test.ts counts these: one read for GET; for DELETE one update, and the two reads of a memo written stage by stage.
  assert.equal((src.match(/\.eq\("user_id", userId\)/g) ?? []).length, 4);
  assert.equal((src.match(/const userId = auth\.user\.id;/g) ?? []).length, 2);
  assert.ok(src.includes('const tools = historyToolsFilter(params.get("tools"));'));
  assert.ok(src.includes('if (tools) q = q.in("tool", tools);'));
  assert.ok(src.includes('if (one) q = q.eq("id", one);'));
  assert.ok(src.includes('if (withHiddenFilter) q = q.is("user_hidden_at", null);'));
  // A list of only bad ids is an empty list, not every tool (review minor 10: through the same read, which
  // matches no row, so deleteAvailable says whether 20261202_40 ran, as for every other list).
  assert.ok(src.includes("const none = tools !== null && tools.length === 0;"));
  assert.ok(src.includes('if (none) q = q.eq("id", NO_RUN_ID);\n      else if (tools) q = q.in("tool", tools);\n      else if (tool) q = q.eq("tool", tool);'));
  assert.ok(src.includes('const NO_RUN_ID = "00000000-0000-0000-0000-000000000000";'));
  assert.doesNotMatch(src, /deleteAvailable: true \}/, "never a hard-coded yes");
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
