/**
 * extPrice.test.ts — the price the token door quotes is the price the run
 * charges (owner package v10, 19 Dec 2026): both read the admin's own prices,
 * and a run that names the quoted price is refused, uncharged, when it changed.
 *
 * The real handlers run (routeHarness.test-helper.ts); only next/server and the
 * Supabase client are stand-ins.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ext/extPrice.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { callRoute, fakeSupabase, loadRoute, type FakeAnswer, type FakeQuery } from "../ai/routeHarness.test-helper.ts";
import { CONTRACT_DRAFT_PRICE } from "../ai/tools.ts";
import { DRAFT_KINDS } from "../ai/draftKinds.ts";

const ORIGIN = "https://nezamy.test";
process.env.NEXT_PUBLIC_SITE_URL = ORIGIN; // a job tool needs its callback address
delete process.env.N8N_AI_BASE_URL; // and nothing here may call the engine
const USER = "aaaaaaaa-0000-4000-8000-0000000000e2";
const RUN = "11111111-2222-4333-8444-5555555555e2";
const CONV = "22222222-3333-4444-8555-6666666666e2";
const CLAIM = 333; // not the code's default
const APPEAL = 1234;

type Opts = { userType?: "lawyer" | "admin"; prices?: unknown; prior?: unknown[] };

const key = (q: FakeQuery) => q.calls.find((c) => c[0] === "eq" && c[1] === "key")?.[2];

function db(o: Opts): FakeAnswer {
  return (q) => {
    if (q.table === "api_token_lookup") return { data: [{ id: "tok-1", user_id: USER, scopes: ["ai:run"], device_hash: "d" }] };
    if (q.table === "profiles") return { data: { user_type: o.userType ?? "lawyer", display_name: "م", tier: "enterprise", subscription_tier: "enterprise" } };
    if (q.table === "lawyer_profiles") return { data: q.columns === "practice_kind" ? { practice_kind: "advocate" } : { verification_status: "verified" } };
    if (q.table === "platform_settings") {
      if (key(q) === "ai_tools") return { data: { value: { "legal-drafter": { mode: "live" }, "contract-drafter": { mode: "live" } } } };
      if (key(q) === "ai_draft_prices") return { data: { value: o.prices ?? { claim: CLAIM, appeal: APPEAL } } };
      return { data: null };
    }
    if (q.table === "points_balance") return { data: 5000 };
    if (q.table === "ai_start_run") return { data: { run_id: RUN, charged_points: 1, price_points: 1 } };
    if (q.table === "ai_runs") return { data: q.op === "select" && q.calls.some((c) => c[0] === "in") ? o.prior ?? [] : null };
    if (q.table === "subscriptions" || q.table === "user_subscriptions") return { data: [{ tier: "enterprise", status: "active" }] };
    return { data: null };
  };
}

const issues = (kind: string) => ({
  phase: "issues", kind, client_role: "plaintiff", branch: null, plaintiff_name: "", defendant_name: "", notes: "",
  judgment: { court: "", number: "", date: "", text: "", reasons: "" },
  facts: "تعاقد الموكل مع المدعى عليه على توريد بضاعة ولم يسدد الثمن بعد التسليم.", facts_in_files: false,
});
const CONTRACT = { type: "rent", fields: [{ label: "المؤجر", value: "س" }, { label: "المستأجر", value: "ص" }, { label: "الموضوع", value: "شقة" }] };

async function call(which: "quote" | "run", o: Opts, body: Record<string, unknown>) {
  const route = await loadRoute(which === "quote" ? "app/api/v1/ext/ai/runs/quote/route.ts" : "app/api/v1/ext/ai/runs/route.ts");
  const { log } = fakeSupabase(null, db(o));
  const error = console.error;
  console.error = () => {}; // the engine is not there to answer: only what was asked of ai_start_run matters
  try {
    const r = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/runs${which === "quote" ? "/quote" : ""}`, {
      headers: { authorization: "Bearer nzy_pat_abcdefghijklmnopqrstuvwx" },
      body: which === "quote" ? body : { idempotency_key: "key-abcdef02", ...body },
    });
    const start = log.find((q) => q.op === "rpc" && q.table === "ai_start_run");
    return { ...r, started: start ? (start.payload as { p_price?: number }) : null };
  } finally {
    console.error = error;
  }
}

test("the quote and the run read the same price: the admin's, not the code's default", async () => {
  for (const [tool, input, price] of [
    ["legal-drafter", issues("claim"), CLAIM],
    ["legal-drafter", issues("reply"), DRAFT_KINDS.reply.price], // left out of the setting: its default
    ["contract-drafter", CONTRACT, CONTRACT_DRAFT_PRICE],
  ] as const) {
    const quote = await call("quote", {}, { tool, input });
    assert.equal(quote.status, 200, JSON.stringify(quote.body));
    assert.equal(quote.body.price_points, price, tool);
    const run = await call("run", {}, { tool, input });
    assert.equal(run.started?.p_price, price, `${tool}: ${JSON.stringify(run.body)}`);
  }
  assert.notEqual(CLAIM, DRAFT_KINDS.claim.price);
});

test("a run that names another price is refused before any charge, and told the price now", async () => {
  const stale = await call("run", {}, { tool: "legal-drafter", input: issues("claim"), expected_price: DRAFT_KINDS.claim.price });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, "price_changed");
  assert.equal(stale.body.price_points, CLAIM);
  assert.match(String(stale.body.error), /السعر/);
  assert.equal(stale.started, null, "nothing started, nothing charged");
  const right = await call("run", {}, { tool: "legal-drafter", input: issues("claim"), expected_price: CLAIM });
  assert.equal(right.started?.p_price, CLAIM);
});

test("an expected price that is not a whole number of points is refused, never ignored", async () => {
  for (const bad of ["333", 33.5, -1, NaN]) {
    const r = await call("run", {}, { tool: "legal-drafter", input: issues("claim"), expected_price: bad });
    // JSON has no NaN: it arrives as null, which is «no expected price»
    if (Number.isNaN(bad)) assert.ok(r.started);
    else assert.deepEqual([r.status, r.body.code, r.started], [422, "validation", null], String(bad));
  }
});

test("an admin is quoted 0 and never charged: the quoted 0 does not refuse his run", async () => {
  const quote = await call("quote", { userType: "admin" }, { tool: "legal-drafter", input: issues("claim") });
  assert.equal(quote.body.price_points, 0);
  const run = await call("run", { userType: "admin" }, { tool: "legal-drafter", input: issues("claim"), expected_price: 0 });
  assert.ok(run.started, JSON.stringify(run.body));
});

test("the draft that follows an analysis is still quoted free", async () => {
  const draft = { ...issues("claim"), phase: "draft", issues: [{ title: "م", detail: "" }], defenses: [{ title: "د", basis: "" }], requests: [] };
  const quote = await call("quote", { prior: [{ id: RUN, input: {}, output: {}, status: "succeeded" }] }, { tool: "legal-drafter", input: draft, conversation_id: CONV });
  assert.equal(quote.body.price_points, 0, JSON.stringify(quote.body));
});
