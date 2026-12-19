/**
 * extLicenceHandlers.test.ts — review of 2026-12-12: the token door
 * (/api/v1/ext/ai/runs and its /quote, the MCP server) holds the licence rule
 * of owner س٢١٤ (l16) as the website's /api/v1/ai/runs does. Every tool the
 * door runs (EXT_RUN_TOOLS: legal-drafter, contract-drafter, sayegh-v2) is a
 * licenceRequired drafting tool, so an unverified lawyer or firm is refused
 * before any charge, and the quote says so instead of quoting a price.
 *
 * The real handlers run (routeHarness.test-helper.ts); only next/server and
 * the Supabase client are stand-ins, every query recorded and answered here.
 */
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { callRoute, fakeSupabase, loadRoute, type FakeAnswer, type FakeQuery } from "../ai/routeHarness.test-helper.ts";
import {
  LICENCE_REQUIRED_FIRM_AR,
  LICENCE_REQUIRED_TOOLS_AR,
  UNVERIFIED_PROVIDER_CHECK_FAILED_AR,
  UNVERIFIED_PROVIDER_CODE,
} from "../auth/verifiedProvider.ts";
import { EXT_RUN_TOOLS } from "./extRuns.ts";
import { getAiTool } from "../ai/tools.ts";
import { toolNeedsLicence } from "../ai/aiToolsConfig.ts";

const ORIGIN = "https://nezamy.test";
const TOKEN = "Bearer nzy_pat_abcdefghijklmnopqrstuvwx";
const USER = "aaaaaaaa-0000-4000-8000-0000000000e1";
const RUN = "11111111-2222-4333-8444-5555555555e1";

interface Who {
  userType: "lawyer" | "firm";
  /** lawyer_profiles.verification_status (a lawyer) */
  lawyerStatus?: string | null;
  /** firm_profiles.verification_status of the firms he owns (a firm) */
  ownedFirms?: string[];
  /** the licence read fails */
  readFails?: boolean;
  /** public.team_controls.enabled of the caller (undefined: not of the internal team) */
  team?: boolean;
}

/** A charge or a dispatch: anything that spends or writes. */
const SPENDS = (q: FakeQuery) => (q.op === "rpc" && q.table === "ai_start_run") || (q.op !== "select" && q.op !== "rpc");

function db(who: Who): FakeAnswer {
  return (q) => {
    if (q.table === "api_token_lookup") return { data: [{ id: "tok-1", user_id: USER, scopes: ["ai:run"], device_hash: "d" }] };
    if (q.table === "profiles") return { data: { user_type: who.userType, display_name: "م" } };
    if (q.table === "lawyer_profiles") {
      if (who.readFails && q.columns === "verification_status") return { data: null, error: { code: "57014", message: "timeout" } };
      if (q.columns === "practice_kind") return { data: { practice_kind: "advocate" } };
      return { data: { verification_status: who.lawyerStatus ?? null } };
    }
    if (q.table === "firm_profiles") return { data: (who.ownedFirms ?? []).map((s) => ({ verification_status: s })) };
    if (q.table === "firm_members") return { data: [] };
    if (q.table === "team_controls") return { data: who.team === undefined ? null : { enabled: who.team } };
    if (q.table === "platform_settings") return { data: null };
    if (q.table === "points_balance") return { data: 500 };
    if (q.table === "ai_start_run") return { data: { run_id: RUN, charged_points: 0, price_points: 0 } };
    if (q.table === "ai_runs") return { data: null };
    return { data: null };
  };
}

const BODY = { tool: "legal-drafter", input: { facts: "وقائع" }, idempotency_key: "key-abcdef01" };

test("ext: every tool the token door runs is a licenceRequired drafting tool", () => {
  assert.ok(EXT_RUN_TOOLS.size > 0);
  for (const id of EXT_RUN_TOOLS) {
    const spec = getAiTool(id);
    assert.ok(spec, `${id} is a registered tool`);
    assert.equal(toolNeedsLicence(spec), true, `${id} needs a verified licence`);
  }
});

test("ext runs: an unverified lawyer is refused for the licence before any charge", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/route.ts");
  const { log } = fakeSupabase(null, db({ userType: "lawyer", lawyerStatus: "pending" }));
  const { status, body } = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/runs`, {
    headers: { authorization: TOKEN },
    body: BODY,
  });
  assert.equal(status, 403);
  assert.equal(body.code, UNVERIFIED_PROVIDER_CODE);
  assert.equal(body.error, LICENCE_REQUIRED_TOOLS_AR);
  assert.equal(log.some(SPENDS), false, "nothing charged, written or dispatched");
});

test("ext runs: an unverified firm is refused with the firm's own sentence", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/route.ts");
  const { log } = fakeSupabase(null, db({ userType: "firm", ownedFirms: ["pending"] }));
  const { status, body } = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/runs`, {
    headers: { authorization: TOKEN },
    body: { ...BODY, tool: "contract-drafter" },
  });
  assert.equal(status, 403);
  assert.equal(body.code, UNVERIFIED_PROVIDER_CODE);
  assert.equal(body.error, LICENCE_REQUIRED_FIRM_AR);
  assert.equal(log.some(SPENDS), false);
});

test("ext runs: a licence that cannot be read now is a 503, never a pass", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/route.ts");
  const { log } = fakeSupabase(null, db({ userType: "lawyer", readFails: true }));
  const { status, body } = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/runs`, {
    headers: { authorization: TOKEN },
    body: BODY,
  });
  assert.equal(status, 503);
  assert.equal(body.error, UNVERIFIED_PROVIDER_CHECK_FAILED_AR);
  assert.equal(log.some(SPENDS), false);
});

test("ext runs: a verified lawyer passes the licence step (the run goes on to the tool's mode)", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/route.ts");
  fakeSupabase(null, db({ userType: "lawyer", lawyerStatus: "verified" }));
  const { status, body } = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/runs`, {
    headers: { authorization: TOKEN },
    body: BODY,
  });
  // The fake settings leave the tool at its default mode (off): reaching that refusal
  // proves the licence step let him through.
  assert.equal(status, 423);
  assert.equal(body.code, "tool_off");
});

// Release 32 (owner v10, 19 Dec 2026): the enabled lawyers of the internal team.
test("ext runs and quote: an enabled lawyer of the internal team passes the licence step; one switched off does not", async () => {
  for (const [path, body] of [["runs", BODY], ["runs/quote", { tool: "legal-drafter", input: { facts: "وقائع" } }]] as const) {
    const route = await loadRoute(`app/api/v1/ext/ai/${path}/route.ts`);
    fakeSupabase(null, db({ userType: "lawyer", lawyerStatus: "pending", team: true }));
    const on = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/${path}`, { headers: { authorization: TOKEN }, body });
    assert.equal(on.status, 423, `${path}: on to the tool's mode`);
    const { log } = fakeSupabase(null, db({ userType: "lawyer", lawyerStatus: "pending", team: false }));
    const off = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/${path}`, { headers: { authorization: TOKEN }, body });
    assert.equal(off.status, 403, path);
    assert.equal(off.body.code, UNVERIFIED_PROVIDER_CODE, path);
    assert.equal(log.some(SPENDS), false, path);
  }
});

test("ext quote: an unverified lawyer gets the licence refusal, not a price", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/quote/route.ts");
  const { log } = fakeSupabase(null, db({ userType: "lawyer", lawyerStatus: "pending" }));
  const { status, body } = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/runs/quote`, {
    headers: { authorization: TOKEN },
    body: { tool: "legal-drafter", input: { facts: "وقائع" } },
  });
  assert.equal(status, 403);
  assert.equal(body.code, UNVERIFIED_PROVIDER_CODE);
  assert.equal(body.error, LICENCE_REQUIRED_TOOLS_AR);
  assert.equal("price_points" in body, false);
  assert.equal(log.some((q) => q.table === "points_balance"), false, "no balance read for a refused tool");
});

test("ext quote: a licence that cannot be read now is a 503", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/quote/route.ts");
  fakeSupabase(null, db({ userType: "lawyer", readFails: true }));
  const { status, body } = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/runs/quote`, {
    headers: { authorization: TOKEN },
    body: { tool: "legal-drafter", input: { facts: "وقائع" } },
  });
  assert.equal(status, 503);
  assert.equal(body.error, UNVERIFIED_PROVIDER_CHECK_FAILED_AR);
});

test("ext quote: a verified lawyer is not refused for the licence", async () => {
  const route = await loadRoute("app/api/v1/ext/ai/runs/quote/route.ts");
  fakeSupabase(null, db({ userType: "lawyer", lawyerStatus: "verified" }));
  const { status, body } = await callRoute(route, "POST", `${ORIGIN}/api/v1/ext/ai/runs/quote`, {
    headers: { authorization: TOKEN },
    body: { tool: "legal-drafter", input: { facts: "وقائع" } },
  });
  assert.equal(status, 423, "the licence step let him through to the tool's mode");
  assert.equal(body.code, "tool_off");
});

// ── every door into runCore passes the licence check ───────────────────────────
// runCore checks the licence only when deps.verifiedProvider is given (the unit
// tests build deps without it). A new route that calls startRunWith must pass it.
test("every route that starts a run passes verifiedProvider to runCore", () => {
  const SRC = join(import.meta.dirname, "..", "..");
  const routes: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === "route.ts") routes.push(p);
    }
  };
  walk(join(SRC, "app"));
  const callers = routes.filter((p) => /startRunWith\(/.test(readFileSync(p, "utf8")));
  assert.ok(callers.length >= 2, `found ${callers.length} route(s) calling startRunWith`);
  for (const p of callers) {
    assert.match(
      readFileSync(p, "utf8"),
      /verifiedProvider: \(userId, type\) => aiToolLicence\(admin, userId, type\),/,
      `${p} starts a run without the licence check`,
    );
  }
});
