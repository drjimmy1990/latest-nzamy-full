/**
 * basisAlertsResolveWhere.test.ts — contract for 20261226_50: every UPDATE in
 * library_basis_alerts_resolve() has a WHERE.
 *
 * Why: PostgREST's role loads pg_safeupdate, which refuses an UPDATE with no
 * WHERE («UPDATE requires a WHERE clause»), even on a temp table. The 20261220_71
 * body ended with one such UPDATE, so scripts/library-basis-alerts.mjs failed at
 * its resolve step and the alerts were resolved by hand in psql (2026-12-05).
 * 20261226_50 re-creates the function with `where true` on that statement and
 * nothing else changed.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (name: string) => readFileSync(join(ROOT, "supabase", "migrations", name), "utf8").replace(/\r\n/g, "\n");
const ORIGINAL = read("20261220_71_l21_basis_alerts.sql");
const FIX = read("20261226_50_basis_alerts_resolve_where_true.sql");

/** The `create or replace function public.library_basis_alerts_resolve()` block, up to its closing `$$;`. */
function resolveBlock(sql: string): string {
  const start = sql.indexOf("create or replace function public.library_basis_alerts_resolve()");
  assert.ok(start >= 0, "the resolve function is defined");
  const end = sql.indexOf("\n$$;\n", start);
  assert.ok(end > start, "the resolve function block ends with $$;");
  return sql.slice(start, end + "\n$$;".length);
}

/** Its SQL statements, comments dropped, whitespace collapsed. */
function statements(block: string): string[] {
  const body = block.slice(block.indexOf("begin\n"), block.lastIndexOf("end;"));
  return body
    .replace(/--[^\n]*/g, "")
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean);
}

test("20261226_50: every UPDATE in library_basis_alerts_resolve has a WHERE (pg_safeupdate)", () => {
  const updates = statements(resolveBlock(FIX)).filter((s) => /(^|\) )update /.test(s) || s.startsWith("update "));
  assert.ok(updates.length >= 10, `found ${updates.length} UPDATE statements`);
  for (const s of updates) assert.match(s, /\bwhere\b/, `UPDATE without WHERE: ${s.slice(0, 120)}`);
});

test("20261226_50: the 20261220_71 body had exactly one UPDATE without a WHERE (the failure this fixes)", () => {
  const bare = statements(resolveBlock(ORIGINAL)).filter((s) => s.startsWith("update ") && !/\bwhere\b/.test(s));
  assert.equal(bare.length, 1);
  assert.match(bare[0], /^update pg_temp\.basis_alert_resolution set status = coalesce\(status,/);
});

test("20261226_50: the function is the 20261220_71 body with only `where true` added", () => {
  const added = "\n   where true;  -- pg_safeupdate (PostgREST) refuses an UPDATE with no WHERE";
  assert.ok(resolveBlock(FIX).includes(added));
  assert.equal(resolveBlock(FIX).replace(added, ";"), resolveBlock(ORIGINAL));
});

test("20261226_50: one transaction, a verify block, no grant / role / data change", () => {
  assert.match(FIX, /^begin;$/m);
  assert.match(FIX, /^commit;$/m);
  assert.ok(FIX.indexOf("raise notice 'basis_alerts_resolve_where verify: OK'") < FIX.indexOf("\ncommit;"));
  assert.match(FIX, /notify pgrst, 'reload schema';/);
  const code = FIX.replace(/--[^\n]*/g, "");
  assert.doesNotMatch(code, /\b(grant|revoke)\b\s/i);
  assert.doesNotMatch(code, /\balter\s+(role|table)\b/i);
  assert.doesNotMatch(code, /\b(insert into|delete from|truncate)\b/i);
});
