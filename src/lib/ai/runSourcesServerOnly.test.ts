/**
 * runSourcesServerOnly.test.ts — release 7's REST bypass (G-R1), closed.
 *
 * Owner v3 (09 item 3): an individual must not GET the sources of his AI
 * answers, from any reply he can reach. The server strips them (release 7),
 * but a signed-in session could still read them straight from PostgREST
 * (/rest/v1/ai_runs?select=output,citations and /rest/v1/progress_events):
 * those columns were granted to `authenticated`. Column grants cannot follow
 * the account type, so 20270110_10 takes them from every session, and every
 * server read of them moves to the service client, always inside the caller's
 * own rows (`.eq("user_id", <the verified id>)`, the only guard once RLS is
 * bypassed).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/runSourcesServerOnly.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../../..");
const SRC = join(ROOT, "src");
const API = join(SRC, "app/api/v1");
const read = (rel: string) => readFileSync(join(API, rel), "utf8");
const MIGRATION = join(ROOT, "supabase/migrations/20270110_10_ai_runs_sources_server_only.sql");
const VERIFY = join(ROOT, "supabase/migrations/_verify.sql");
const DOCKER_TEST = join(ROOT, "supabase/tests/rls/ai_runs_sources_server_only.test.sql");

/** The SQL without its comments, so a check reads statements only. */
const sqlCode = (sql: string) => sql.replace(/--[^\n]*/g, "");

test("20270110_10 takes output / citations of ai_runs and all of progress_events from the session roles", () => {
  assert.ok(existsSync(MIGRATION), "the migration file exists");
  const code = sqlCode(readFileSync(MIGRATION, "utf8"));
  assert.match(code, /revoke select \(output, citations\) on public\.ai_runs from authenticated/);
  assert.match(code, /revoke select \(output, citations\) on public\.ai_runs from anon/);
  assert.match(code, /revoke select on public\.progress_events from authenticated/);
  assert.match(code, /revoke select on public\.progress_events from anon/);
  // it grants nothing to a session role, and keeps the service role whole
  assert.doesNotMatch(code, /grant [^;]* to (authenticated|anon|public)/i);
  // its own check refuses to commit while a session can still read them
  assert.match(code, /has_column_privilege\('authenticated', 'public\.ai_runs', c, 'SELECT'\)/);
  assert.match(code, /has_any_column_privilege\('authenticated', 'public\.progress_events', 'SELECT'\)/);
});

test("20270110_10 says it runs AFTER the deploy, and why", () => {
  const sql = readFileSync(MIGRATION, "utf8");
  assert.match(sql, /DEPLOY ORDER — AFTER the deploy/);
  assert.match(sql, /re-running 20261027_10 or 20261103_31/);
});

test("_verify.sql: the new block, and the old blocks no longer demand the session reads", () => {
  const v = readFileSync(VERIFY, "utf8").replace(/\r\n/g, "\n");
  assert.match(v, /-- >>> verify:ai_runs_sources_server_only/);
  assert.match(v, /-- <<< verify:ai_runs_sources_server_only/);
  const block = v.slice(v.indexOf("-- >>> verify:ai_runs_sources_server_only"), v.indexOf("-- <<< verify:ai_runs_sources_server_only"));
  for (const c of ["output", "citations"]) {
    assert.ok(block.includes(`and not has_column_privilege('authenticated', 'public.ai_runs', '${c}', 'SELECT')`), c);
    assert.ok(block.includes(`and has_column_privilege('service_role', 'public.ai_runs', '${c}', 'SELECT')`), c);
  }
  assert.ok(block.includes("and not has_any_column_privilege('authenticated', 'public.progress_events', 'SELECT')"));
  assert.match(block, /Run 20270110_10 AFTER the deploy/);
  // the old ai_runs block is left alone: its message says «re-run 20261027_10», which would grant them back
  assert.match(v, /foreach col in array array\['input','usage','model','source_ids','error_message'\] loop/);
  // the progress_events block no longer raises when a session cannot read a label
  assert.doesNotMatch(v, /authenticated cannot read progress_events\.%: the waiting screen stays empty/);
});

test("a Docker test proves a session gets 42501 on the three reads, and the service role still reads them", () => {
  assert.ok(existsSync(DOCKER_TEST), "the Docker test file exists");
  const t = readFileSync(DOCKER_TEST, "utf8");
  assert.match(t, /20270110_10_ai_runs_sources_server_only\.sql/);
  assert.match(t, /42501/);
  for (const q of ["select output from public.ai_runs", "select citations from public.ai_runs", "select label from public.progress_events"]) {
    assert.ok(t.includes(q), q);
  }
});

test("GET /api/v1/ai/runs: the list is read with the service client, inside the caller's own rows", () => {
  const src = read("ai/runs/route.ts");
  const get = src.slice(src.indexOf("export async function GET"));
  assert.match(get, /const admin = await createServiceClient\(\);/);
  assert.match(get, /admin\s*\.from\("ai_runs"\)\s*\.select\(RUN_COLUMNS\)\s*\.eq\("user_id", auth\.user\.id\)/);
  assert.doesNotMatch(get, /supabase\s*\.from\("ai_runs"\)/);
  // the viewer's own facts stay on his session
  assert.match(get, /readViewerPresentation\(supabase, auth\.user\.id, entityFullAnswersOf\)/);
  assert.match(get, /viewerIsAdmin\(supabase, auth\.user\.id\)/);
});

test("GET /api/v1/ai/runs/<id>: one run with the service client, by id AND the caller's id", () => {
  const src = read("ai/runs/[id]/route.ts");
  assert.match(src, /import \{ createClient, createServiceClient \} from "@\/lib\/supabase\/server";/);
  assert.match(src, /const admin = await createServiceClient\(\);/);
  assert.match(src, /admin\s*\.from\("ai_runs"\)\s*\.select\(\s*"[^"]*output, citations[^"]*",?\s*\)\s*\.eq\("id", id\)\s*\.eq\("user_id", auth\.user\.id\)/);
  assert.doesNotMatch(src, /supabase\s*\.from\("ai_runs"\)/);
  assert.match(src, /readViewerPresentation\(supabase, auth\.user\.id, entityFullAnswersOf\)/);
});

test("the citation sheet: both run lookups use the service client, inside the caller's own rows", () => {
  const src = read("ai/source-preview/route.ts");
  assert.doesNotMatch(src, /supabase\s*\.from\("ai_runs"\)/);
  assert.match(src, /serverOnly\s*\.from\("ai_runs"\)\s*\.select\("id, tool"\)\s*\.eq\("user_id", userId\)\s*\.contains\("citations", citedByFilter\(ref\.kind, ref\.id\)\)/);
  assert.match(src, /serverOnly\s*\.from\("ai_runs"\)\s*\.select\("id, tool"\)\s*\.eq\("user_id", userId\)\s*\.contains\("output", consultedByFilter\(ref\.kind, ref\.id\)\)/);
  // the service client is made only after the caller is verified
  assert.ok(src.indexOf("requireApiUser(") < src.indexOf("createServiceClient()"), "verify first, then the service client");
});

test("the waiting screen by id: the route hands readProgressById the service client, the presentation stays on the session", () => {
  const src = read("ai/runs/[id]/events/route.ts");
  assert.match(src, /import \{ createClient, createServiceClient \} from "@\/lib\/supabase\/server";/);
  assert.match(src, /readProgressById\(await createServiceClient\(\), auth\.user\.id, id, after\)/);
  assert.match(src, /progressBodyFor\(supabase, auth\.user\.id, id, reply\.body, entityFullAnswersOf\)/);
});

/** Every non-test .ts / .tsx under src. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sources(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test(-helper)?\.tsx?$/.test(name) && !name.endsWith(".test-helper.ts")) out.push(p);
  }
  return out;
}

/** `const NAME = "…"` column lists, so `.select(RUN_COLUMNS)` is read as the columns it names. */
const CONST_STRING = /\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*("[^"]*"(?:\s*\+\s*"[^"]*")*)/g;
function columnConstants(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(CONST_STRING)) out.set(m[1], m[2].replace(/"\s*\+\s*"/g, "").replace(/"/g, ""));
  return out;
}

test("no session client anywhere reads ai_runs.output / citations or progress_events (they would fail 42501)", () => {
  const files = sources(SRC);
  const shared = new Map<string, string>();
  for (const file of files) for (const [k, v] of columnConstants(readFileSync(file, "utf8"))) if (!shared.has(k)) shared.set(k, v);
  const hits: string[] = [];
  // a session client is named `supabase` in every route; a chain up to its `;`
  const chain = /\bsupabase\s*\.from\(\s*["'](ai_runs|progress_events)["']\s*\)([\s\S]*?);/g;
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const local = columnConstants(text);
    for (const m of text.matchAll(chain)) {
      const [, table, chained] = m;
      const named = chained.match(/\.select\(\s*([A-Z][A-Z0-9_]*)\s*\)/);
      const rest = named ? `${chained} ${local.get(named[1]) ?? shared.get(named[1]) ?? ""}` : chained;
      if (table === "progress_events" || /\boutput\b|\bcitations\b|\blabel\b/.test(rest)) {
        hits.push(`${file.slice(ROOT.length + 1)}: supabase.from("${table}")${rest.slice(0, 80).replace(/\s+/g, " ")}`);
      }
    }
  }
  assert.deepEqual(hits, []);
});
