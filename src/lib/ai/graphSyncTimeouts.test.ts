/**
 * graphSyncTimeouts.test.ts — contract for 20261226_40: the graph watchdog's
 * RPCs get a function-level statement_timeout that PostgREST hoists.
 *
 * Why: the watchdog calls these functions through PostgREST, where the
 * `authenticator` role caps every statement at 8s. On the live library the
 * pass-end steps take longer (relink_vault 22.6s, resolve_owner_edges 27.5s,
 * measured 2026-12-05), so every pass since 2026-11-18 but one failed, `dirty`
 * never cleared, and graph_rag_retrieve answered `ready: false` to every AI
 * run. PostgREST (v12+, db-hoisted-tx-settings) applies a function's own
 * statement_timeout before the call; a plain psql call is not bounded by it.
 * Every value stays under Kong's 60s upstream read timeout for /rest/v1, so the
 * database cancels first and the watchdog sees a clean 57014, not a 504.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const PATH = join(ROOT, "supabase", "migrations", "20261226_40_graph_sync_statement_timeouts.sql");

/** The watchdog's RPCs (scripts/graph-watchdog.mjs) with their signatures. */
const SYNC_RPCS = [
  "graph_rag_status()",
  "graph_rag_sync_control(text, jsonb)",
  "graph_rag_upsert_nodes(jsonb, timestamptz)",
  "graph_rag_upsert_edges(jsonb, timestamptz)",
  "graph_rag_prune_stale(timestamptz)",
  "graph_rag_relink_vault(text)",
  "graph_rag_missing_embeddings(text, text, integer)",
  "graph_rag_store_embeddings(text, jsonb)",
  "graph_rag_resolve_owner_edges()",
] as const;

/** Kong's default upstream read timeout for the rest-v1 service. */
const KONG_READ_TIMEOUT_S = 60;

const read = () => readFileSync(PATH, "utf8").replace(/\r\n/g, "\n");

test("20261226_40 is one transaction, reloads PostgREST, ends with `as ok`", () => {
  assert.ok(existsSync(PATH), "migration 20261226_40_graph_sync_statement_timeouts.sql must exist");
  const sql = read();
  assert.equal((sql.match(/^begin;$/gm) ?? []).length, 1, "exactly one top-level begin;");
  assert.equal((sql.match(/^commit;$/gm) ?? []).length, 1, "exactly one top-level commit;");
  const afterCommit = sql.slice(sql.lastIndexOf("commit;"));
  assert.match(afterCommit, /notify pgrst, 'reload schema';/, "PostgREST must re-read proconfig to hoist the new timeouts");
  assert.match(afterCommit, /\bas ok\s*;/);
});

test("20261226_40 sets a statement_timeout under Kong's 60s on every watchdog RPC", () => {
  const sql = read();
  for (const sig of SYNC_RPCS) {
    const escaped = sig.replace(/[()]/g, "\\$&");
    const m = sql.match(new RegExp(`^alter function public\\.${escaped} set statement_timeout = '(\\d+)s';$`, "m"));
    assert.ok(m, `missing: alter function public.${sig} set statement_timeout = '<n>s';`);
    const seconds = Number(m[1]);
    assert.ok(seconds > 8, `${sig}: ${seconds}s must lift the 8s authenticator cap`);
    assert.ok(seconds < KONG_READ_TIMEOUT_S, `${sig}: ${seconds}s must stay under Kong's ${KONG_READ_TIMEOUT_S}s`);
  }
});

test("20261226_40 changes settings only: no function bodies, no grants, no data", () => {
  const sql = read();
  assert.doesNotMatch(sql, /create or replace function/i);
  assert.doesNotMatch(sql, /^\s*grant\b/im);
  assert.doesNotMatch(sql, /^\s*(update|delete|insert|truncate)\b/im);
  assert.doesNotMatch(sql, /alter role/i, "the 8s cap stays for every other caller");
});

test("the verify block checks each signature it sets", () => {
  const sql = read();
  const verify = sql.slice(sql.indexOf("do $verify$"));
  assert.ok(verify.length > 100, "a do $verify$ block follows the alters");
  for (const sig of SYNC_RPCS) {
    assert.ok(verify.includes(`public.${sig}`), `verify names public.${sig}`);
  }
});
