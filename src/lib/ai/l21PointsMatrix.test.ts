/**
 * l21PointsMatrix.test.ts — batch l21 «points», owner P-01 / P-12 / TC-01 / TC-30.
 *
 * With platform_settings.points_enforcement ON (20261220_10), every AI tool in
 * the registry must:
 *   1. charge the registry's price (quick-answer 5 — P-12), > 0;
 *   2. take that price through the path the code really uses (plain debit,
 *      the account's free questions first, a founder credit, the ind-ai month,
 *      an admin-set price, the assistant's first message only);
 *   3. exempt only an admin (runCore `p_exempt: isAdmin`; ai_start_run);
 *   4. answer a short balance with «اشحن رصيدك» where the tool is started:
 *      the /ai layout's top-up modal (useAiRun, or the page dispatching the
 *      same event), or the tool's own link outside /ai.
 * A new tool, or a new place that starts one, must join MATRIX below.
 *
 * NEGATIVE CONTROLS (noted inline, each asserted here):
 *   - `topUpHandled` on the case board's client with its 402 branch cut out
 *     answers false (before this batch the board showed only the sentence);
 *   - the assistant page without its dispatch answers false;
 *   - pointsShort with enforcement OFF, or for an exempt caller, is never short;
 *   - the quick-answer «10 نقاط» guard catches an injected line.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l21PointsMatrix.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { startRunWith, AI_COPY, type RunActor, type StartRunDeps } from "./runCore.ts";
import { AI_TOOLS, LIB_QUERIES_PATH } from "./tools.ts";
import * as display from "./toolPointsDisplay.ts";
import { pointsShort } from "./pointsStanding.ts";
import { planAllowanceKindFor } from "./planAllowance.ts";
import { FOUNDER_DRAFTER_TOOL, FOUNDER_LIBRARY_TOOL, FOUNDER_OUTPUT_TOOLS } from "../membership/founderPlan.ts";

const SRC = join(import.meta.dirname, "..", "..");
const ROOT = join(SRC, "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

type Path = "plain" | "free-question" | "founder-credit" | "plan-allowance" | "admin-price" | "first-message";
type TopUp = "ai-modal" | "own-link" | "page-dispatch";

interface Row {
  price: [number, number];
  /** Every way the charge can be taken before / instead of a plain debit (plain = none). */
  paths: Path[];
  /** Where the tool is started (src-relative) and how a short balance is answered there. */
  starters: Array<[string, TopUp]>;
  /** A fetch helper the starter calls (it POSTs the run; the starter answers the 402). */
  clients?: string[];
}

const MATRIX: Record<string, Row> = {
  // l28 item B (owner ٩): the short message of «الرأي الفصل».
  communicate: { price: [5, 5], paths: ["plain"], starters: [["app/ai/legal-opinion/_components/ShortMessagePanel.tsx", "ai-modal"]] },
  // Owner v9 (16 Dec 2026), rule ح١٢: the company's official letter, at the short message's price.
  "business-letter": { price: [5, 5], paths: ["plain"], starters: [["app/ai/business-letter/_components/BusinessLetterTool.tsx", "ai-modal"]] },
  "najiz-optimizer": { price: [15, 15], paths: ["plain"], starters: [["app/ai/najiz-optimizer/page.tsx", "ai-modal"]] },
  // P-12: 5 points (was 10). An individual's ind-ai month first; the free questions too.
  "quick-answer": { price: [5, 5], paths: ["free-question", "plan-allowance"], starters: [["app/ai/assistant/_QuickAnswerMode.tsx", "ai-modal"]] },
  "library-assistant": {
    price: [5, 5],
    paths: ["free-question", "founder-credit"],
    starters: [["app/laws/[slug]/_library-assistant.ts", "own-link"]],
  },
  assistant: {
    price: [30, 30],
    paths: ["first-message"],
    starters: [["app/ai/assistant/page.tsx", "page-dispatch"]],
    clients: ["app/ai/assistant/_assistant-client.ts"],
  },
  "canvas-card": { price: [10, 10], paths: ["plain"], starters: [["app/dashboard/business/kanban/_graph-ai-card.ts", "own-link"]] },
  "case-brief": { price: [30, 150], paths: ["plain"], starters: [["components/ai/caseBrief/CaseBriefStudio.tsx", "ai-modal"]] },
  // l28 item F (owner ٩): the review tab of «الصائغ القانوني» (the old /ai/brief-check page, moved whole).
  "brief-check": { price: [200, 200], paths: ["plain"], starters: [["app/ai/draft/_BriefReviewTab.tsx", "ai-modal"], ["components/ai/memoReview/MemoReviewStudio.tsx", "ai-modal"]] },
  wargaming: { price: [75, 150], paths: ["founder-credit"], starters: [["app/ai/wargaming/page.tsx", "ai-modal"]] },
  // l28 item C (owner ٩): a path of the simulator.
  "analyze-strength": { price: [75, 75], paths: ["plain"], starters: [["app/ai/wargaming/_StrengthPath.tsx", "ai-modal"]] },
  "contract-drafter": { price: [500, 500], paths: ["plain"], starters: [["app/ai/contract-drafter/page.tsx", "ai-modal"]] },
  "legal-opinion-consult": { price: [100, 100], paths: ["founder-credit"], starters: [["app/ai/legal-opinion/page.tsx", "ai-modal"]] },
  // OP-2: a provisional price; no founder credit (FOUNDER_OUTPUT_TOOLS).
  "legal-research": { price: [100, 100], paths: ["plain"], starters: [["app/ai/legal-opinion/page.tsx", "ai-modal"]] },
  // OP-3: the same.
  "legal-study": { price: [300, 300], paths: ["plain"], starters: [["app/ai/legal-opinion/page.tsx", "ai-modal"]] },
  // OP-4: the same.
  "due-diligence": { price: [300, 300], paths: ["plain"], starters: [["app/ai/legal-opinion/page.tsx", "ai-modal"]] },
  "legal-opinion-letter": {
    price: [50, 50],
    paths: ["founder-credit"],
    starters: [["app/ai/legal-opinion/page.tsx", "ai-modal"], ["app/ai/legal-opinion/_components/LetterWorkflow.tsx", "ai-modal"]],
  },
  // C3: its second stage starts from the page's own useAiRun, in a component, and takes no points.
  "contracts-pro": { price: [1000, 1000], paths: ["founder-credit"], starters: [["app/ai/contracts/page.tsx", "ai-modal"]], clients: ["components/contracts/ContractDealStages.tsx"] },
  "legal-drafter": { price: [200, 1500], paths: ["founder-credit"], starters: [["components/draft/steps/StepAiDraft.tsx", "ai-modal"]] },
  // l23 sayegh (owner س١٢): the super_admin runs it exempt, never charged, while the tool is not «live».
  // l26: its one starter is the studio in /ai/draft (the admin page's test form is gone). Its kinds' prices are the drafter's.
  "sayegh-v2": { price: [200, 1500], paths: ["plain"], starters: [["components/ai/sayegh/SayeghV2Studio.tsx", "ai-modal"]] },
  // C2: its second stage starts from the page's own useAiRun, in a component, and takes no points.
  "contract-review": { price: [250, 250], paths: ["plain"], starters: [["app/ai/contracts/page.tsx", "ai-modal"]], clients: ["components/contracts/ContractReviewStages.tsx"] },
  // l28 item D (owner ٩): «مفاوض العقود» is deleted (308 to /ai/contracts?mode=review): the tool id and its price stay
  // (old runs, the ledger), and no screen starts it any more.
  "contract-negotiator": { price: [150, 150], paths: ["plain"], starters: [["components/contracts/negotiation/NegotiationRoom.tsx", "ai-modal"]] },
  "simple-contract": {
    price: [100, 100],
    paths: ["admin-price", "plan-allowance"],
    starters: [["app/ai/simple-contract/_components/SimpleContractTool.tsx", "ai-modal"]],
  },
};

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.ts$/.test(name) && !/test-helper/.test(name)) out.push(p);
  }
  return out;
}
const rel = (p: string) => relative(SRC, p).split("\\").join("/");
const CLIENT = [...files(join(SRC, "app")), ...files(join(SRC, "components"))].map((p) => ({ rel: rel(p), src: readFileSync(p, "utf8") }));

/** Files that import `rel` (by its extension-less name), for a shared component. */
function importers(target: string): string[] {
  const base = target.replace(/\.tsx?$/, "").split("/").pop()!;
  return CLIENT.filter((f) => f.rel !== target && new RegExp(`from ["'][^"']*/${base}["']`).test(f.src)).map((f) => f.rel);
}

/** How a short balance is answered where the tool starts. Exported shape for the negative controls. */
function topUpHandled(file: string, src: string, how: TopUp): boolean {
  if (how === "own-link") {
    // the 402 branch itself, returning the top-up (TOP_UP = «شحن النقاط», or the board's flag)
    return /code === "insufficient_points"\)\s*\{[\s\S]{0,300}?(\{ \.\.\.TOP_UP \}|topup: true)/.test(src);
  }
  // On every way up, by whatever components stand between, it is a page under /ai.
  const underAi = (f: string, below: string[] = []): boolean =>
    f.startsWith("app/ai/") || (!below.includes(f) && importers(f).length > 0 && importers(f).every((i) => underAi(i, [...below, f])));
  if (!underAi(file)) return false;
  if (how === "ai-modal") return /useAiRun\(/.test(src);
  // page-dispatch: its own client, so it sends the modal's event itself.
  return /INSUFFICIENT_POINTS_CODE/.test(src) && /dispatchEvent\(new CustomEvent\(INSUFFICIENT_POINTS_EVENT/.test(src);
}

test("P-01 matrix: every priced registry tool is in the matrix, at the registry's price, > 0", () => {
  assert.deepEqual(Object.keys(MATRIX).sort(), [...display.PRICED_AI_TOOL_IDS].sort());
  for (const [id, row] of Object.entries(MATRIX)) {
    const range = display.aiToolPointRange(id as display.PricedAiToolId);
    assert.deepEqual([...range], row.price, `${id}: price`);
    assert.ok(range[0] > 0, `${id}: a priced tool charges something once enforcement is on`);
  }
  // P-12 / TC-30
  assert.equal(AI_TOOLS["quick-answer"].price({}, { pages: null }), 5);
  assert.equal(display.aiToolPriceText("quick-answer", "ar"), "٥ نقاط");
  assert.equal(display.aiToolPriceText("quick-answer", "en"), "5 points");
  // the free-questions-only window is never charged, so it needs no top-up
  assert.equal(AI_TOOLS.floating.price({}, { pages: null }), 0);
});

test("P-01 matrix: each tool's charge path is the one the code takes", () => {
  for (const [id, row] of Object.entries(MATRIX)) {
    const t = AI_TOOLS[id];
    const derived = new Set<Path>();
    if (t.freeQuestions) derived.add("free-question");
    if (id === FOUNDER_DRAFTER_TOOL || id === FOUNDER_LIBRARY_TOOL || (FOUNDER_OUTPUT_TOOLS as readonly string[]).includes(id)) derived.add("founder-credit");
    if (planAllowanceKindFor(id)) derived.add("plan-allowance");
    if (t.priceSetting) derived.add("admin-price");
    if (id === "assistant") derived.add("first-message");
    if (derived.size === 0) derived.add("plain");
    assert.deepEqual([...derived].sort(), [...row.paths].sort(), `${id}: charge path`);
  }
  // the assistant: the first message pays for the conversation, the rest are 0
  assert.equal(AI_TOOLS.assistant.price({}, { pages: null, turn: 0 }), 30);
  assert.equal(AI_TOOLS.assistant.price({}, { pages: null, turn: 1 }), 0);
});

test("P-01: the charge rule — enforcement on, not exempt, price > 0 (negative controls: off / admin)", () => {
  for (const [id, row] of Object.entries(MATRIX)) {
    const price = row.price[0];
    assert.equal(pointsShort({ enforced: true, exempt: false, balance: 0, price }), true, `${id}: short at 0`);
    assert.equal(pointsShort({ enforced: true, exempt: false, balance: price, price }), false, `${id}: exactly enough`);
    assert.equal(pointsShort({ enforced: true, exempt: false, balance: price - 1, price }), true, `${id}: one short`);
    // negative controls: the two states in which nothing is ever refused
    assert.equal(pointsShort({ enforced: false, exempt: false, balance: 0, price }), false, `${id}: enforcement off`);
    assert.equal(pointsShort({ enforced: true, exempt: true, balance: 0, price }), false, `${id}: admin exempt`);
  }
  const core = read("lib/ai/runCore.ts");
  assert.match(core, /const isAdmin = actor\.userType === "admin";/);
  assert.match(core, /p_exempt: isAdmin/);
});

test("P-01: every place that starts a priced tool answers a short balance with «اشحن رصيدك»", () => {
  assert.match(read("app/ai/layout.tsx"), /<TopUpModalHost\s*\/>/, "the /ai layout mounts the top-up modal");
  assert.match(read("components/payments/TopUpModalHost.tsx"), /اشحن رصيدك/);
  for (const [id, row] of Object.entries(MATRIX)) {
    for (const [file, how] of row.starters) {
      const src = read(file);
      assert.ok(src.includes(`"${id}"`) || /AI_OPINION_TOOL|TOOL = "library-assistant"|tool: "assistant"/.test(src), `${id}: ${file} names the tool`);
      assert.ok(topUpHandled(file, src, how), `${id}: ${file} (${how}) has no top-up on a short balance`);
    }
  }
});

test("P-01: an ind-ai subscriber whose month is used and whose points are short (402 plan_allowance_used) gets the wallet top-up link", () => {
  // useAiRun opens the modal only on insufficient_points; the two plan-allowance tools answer this code on the page.
  assert.match(read("lib/ai/runCore.ts"), /code: "plan_allowance_used",\s*price,\s*topupHref: PLAN_ALLOWANCE_TOPUP_HREF/);
  for (const page of ["app/ai/assistant/_QuickAnswerMode.tsx", "app/ai/simple-contract/_components/SimpleContractTool.tsx"]) {
    const src = read(page);
    assert.match(src, /plan_allowance_used[\s\S]{0,400}?PLAN_ALLOWANCE_COPY\.topupLink/, page);
  }
  assert.equal(planAllowanceKindFor("quick-answer"), "question");
  assert.equal(planAllowanceKindFor("simple-contract"), "work");
});

test("P-01 negative controls: the case board without its 402 branch, the assistant without its dispatch", () => {
  const board = "app/dashboard/business/kanban/_graph-ai-card.ts";
  const cut = read(board).replace(/\/\/ l21 P-01: not enough points[\s\S]*?\n  \}\r?\n/, "");
  assert.notEqual(cut, read(board), "the cut removed the branch");
  assert.equal(topUpHandled(board, cut, "own-link"), false);
  const page = "app/ai/assistant/page.tsx";
  const noDispatch = read(page).replace(/dispatchEvent\(new CustomEvent\(INSUFFICIENT_POINTS_EVENT/g, "void (0");
  assert.equal(topUpHandled(page, noDispatch, "page-dispatch"), false);
  // a page outside /ai with useAiRun alone gets no modal (the layout is /ai's)
  assert.equal(topUpHandled("app/dashboard/x/page.tsx", "const run = useAiRun();", "ai-modal"), false);
  // the board renders the link (l27: «خريطة القضية»; the old canvas is deleted)
  const canvas = read("components/dashboard/caseMap/StrategicMapCanvas.tsx");
  const toolbar = read("components/dashboard/caseMap/StrategicMapToolbar.tsx");
  assert.match(canvas, /topup: answer\.topup === true/);
  assert.match(canvas, /aiTopup=\{aiCard\.topup === true\}/);
  assert.match(toolbar, /\{p\.aiTopup && \([\s\S]*?href=\{CANVAS_CARD_TOPUP_HREF\}[\s\S]*?اشحن رصيدك/);
});

test("P-01: no client starts a priced tool from a place the matrix does not know", () => {
  const known = new Set(Object.values(MATRIX).flatMap((r) => [...r.starters.map(([f]) => f), ...(r.clients ?? [])]));
  // a client helper is called by its starter
  assert.match(read("app/ai/assistant/page.tsx"), /import \{ askAssistant[^}]*\} from "\.\/_assistant-client";/);
  // the admin's test console runs any tool on demand (exempt, never charged)
  // (l26: the admin sayegh page no longer runs a test memo; the studio in /ai/draft is a starter above)
  const exempt = new Set(["app/dashboard/admin/ai-usage/page.tsx"]);
  const unknown: string[] = [];
  for (const f of CLIENT) {
    if (exempt.has(f.rel) || f.rel.startsWith("app/api/")) continue;
    const posts = f.src.includes("/api/v1/ai/runs") && /method:\s*"POST"/.test(f.src);
    const ids = new Set<string>();
    // .ask: the shared client's one-question form (createRunAsker, 19 Dec 2026)
    for (const m of f.src.matchAll(/\.(?:start|ask)\(\s*"([a-z0-9-]+)"/g)) ids.add(m[1]);
    if (posts) for (const m of f.src.matchAll(/tool:\s*"([a-z0-9-]+)"/g)) ids.add(m[1]);
    for (const id of ids) {
      if (!(id in MATRIX)) continue;
      if (!known.has(f.rel)) unknown.push(`${id} @ ${f.rel}`);
    }
  }
  assert.deepEqual(unknown, []);
});

// ── a run through the pipeline: the price sent, the 402, the admin exemption ──
const RUN = "11111111-2222-4333-8444-555555555555";
const QUESTION = "ما مكافأة نهاية الخدمة للعامل المستقيل؟";
function db(short: boolean) {
  return fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: { "quick-answer": { mode: "live" } } } };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      const p = q.payload as { p_exempt?: boolean };
      // ai_start_run's rule with enforcement on: a non-exempt caller short of the price is refused
      if (short && !p.p_exempt) return { error: { code: "P0001", message: "insufficient_points" } };
      return { data: [{ run_id: RUN, created: true, status: "running", charged: !p.p_exempt, charged_points: p.p_exempt ? 0 : 5 }] };
    }
    if (q.op === "rpc" && q.table === "ai_fail_run") return { data: true };
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    return {};
  });
}
const deps = (): StartRunDeps => ({
  callbackUrl: "https://app.test/api/v1/ai/callback",
  n8n: async (call) =>
    call.path === LIB_QUERIES_PATH
      ? { kind: "result", result: { run_id: RUN, status: "succeeded", output: { queries: ["مكافأة نهاية الخدمة"] } } }
      : { kind: "result", result: { run_id: RUN, status: "succeeded", output: { answer: "يستحق [S1]" }, citations: ["S1"] } },
  libraryAccess: async () => null,
  retrieve: async () => ({
    sources: [{ sid: "S1", kind: "article", title: "نظام العمل — المادة 85", text: "نص" }],
    map: { S1: { kind: "article", id: "labor__art-85", title: "نظام العمل — المادة 85", url: "/laws/labor#labor__art-85" } },
  }),
});
const body = { tool: "quick-answer", input: { question: QUESTION }, idempotencyKey: "key-l21pts01" };

test("TC-01 / TC-30: quick-answer sends price 5; a short individual or lawyer gets 402 insufficient_points; an admin is exempt", async () => {
  for (const userType of ["individual", "lawyer"]) {
    const actor: RunActor = { userId: "u-1", userType, practiceKind: "advocate", displayName: null };
    const { client, log } = db(true);
    const r = await startRunWith(client as never, deps(), actor, body);
    assert.equal(r.status, 402, userType);
    assert.equal(r.body.code, "insufficient_points");
    assert.equal(r.body.error, AI_COPY.points);
    assert.equal(r.body.price, 5);
    const p = log.find((q) => q.table === "ai_start_run")!.payload as Record<string, unknown>;
    assert.equal(p.p_price, 5);
    assert.equal(p.p_exempt, false);
  }
  const { client, log } = db(true);
  const admin: RunActor = { userId: "u-9", userType: "admin", practiceKind: "advocate", displayName: null };
  const r = await startRunWith(client as never, deps(), admin, body);
  assert.notEqual(r.status, 402, "an admin is never refused for points");
  const p = log.find((q) => q.table === "ai_start_run")!.payload as Record<string, unknown>;
  assert.equal(p.p_exempt, true);
  assert.equal(p.p_price, 5);
});

// ── TC-30: no «10 points» left next to the quick answer ─────────────────────
const QA_MENTION = /quick-answer|السؤال القانوني السريع|سؤال قانوني سريع|المجيب القانوني السريع|المجيب السريع/;
const TEN = /(^|[^0-9٠-٩])(10|١٠)\s?(نقاط|نقطة|points?\b)/;
/** Lines that name the quick answer and a 10-point price within the same line or the next two. */
function tenNearQuickAnswer(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const hits: string[] = [];
  lines.forEach((line, i) => {
    if (!QA_MENTION.test(line)) return;
    const window = lines.slice(i, i + 3).join("\n");
    // canvas-card and the lawyer's 10 free questions are other tens
    if (TEN.test(window) && !/canvas-card|أسئلة مجانية|free questions/.test(window)) hits.push(`${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return hits;
}

test("TC-30: no «10 points» beside the quick answer in code, screens or the n8n README (negative control: an injected line)", () => {
  const targets = [
    ...files(join(SRC, "app")),
    ...files(join(SRC, "components")),
    ...files(join(SRC, "lib")),
    ...files(join(SRC, "constants")),
  ].map((p) => ({ name: rel(p), text: readFileSync(p, "utf8") }));
  targets.push({ name: "n8n/ai/README.md", text: readFileSync(join(ROOT, "n8n", "ai", "README.md"), "utf8") });
  const found = targets.flatMap((t) => tenNearQuickAnswer(t.text).map((h) => `${t.name}:${h}`));
  assert.deepEqual(found, []);
  assert.match(readFileSync(join(ROOT, "n8n", "ai", "README.md"), "utf8"), /\| `quick-answer` \(L3\) \| 5 points/);
  // negative control
  assert.equal(tenNearQuickAnswer("| `quick-answer` (L3) | 10 points |").length, 1);
  assert.equal(tenNearQuickAnswer("السؤال القانوني السريع: ١٠ نقاط").length, 1);
});
