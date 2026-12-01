/**
 * n8nNoServiceKey.test.ts — owner package v4.5, file 02 §1 (a red line): the
 * database's full-access key must never be placed in n8n. Every file under
 * n8n/ (workflow JSON, scripts, docs) is scanned for the key's names in any
 * case or spelling; n8n reaches the database only through the platform's
 * protected endpoints.
 *
 * NEGATIVE CONTROL: put back the old README row
 *   | `SUPABASE_SERVICE_KEY` | n8n env | … |
 * in n8n/README.md — this test fails and names the file and line.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/n8nNoServiceKey.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const N8N = join(ROOT, "n8n");

/** service_role / service-role / service role / SERVICE_ROLE_KEY / SUPABASE_SERVICE_KEY … */
export const SERVICE_KEY_NAME = /service[\s_-]?role|supabase[_-]?service[_-]?(?:role[_-]?)?key/i;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else out.push(p);
  }
  return out;
}

test("the pattern catches every spelling of the key name, and nothing harmless", () => {
  for (const hit of ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY", "service_role", "Service Role", "service-role", "$env.SUPABASE_SERVICE_ROLE_KEY"]) {
    assert.ok(SERVICE_KEY_NAME.test(hit), hit);
  }
  for (const miss of ["NZAMY_AI_CALLBACK_KEY", "NZAMY_AI_KEY", "EVOLUTION_API_KEY", "service orders", "role"]) {
    assert.equal(SERVICE_KEY_NAME.test(miss), false, miss);
  }
});

test("no file under n8n/ names the database's full-access key", () => {
  const all = files(N8N);
  assert.ok(all.length >= 20, `only ${all.length} files under n8n/ — the walk is stale`);
  const hits: string[] = [];
  for (const f of all) {
    const lines = readFileSync(f, "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      if (SERVICE_KEY_NAME.test(line)) hits.push(`${relative(ROOT, f)}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, [], "the full-access database key must never be placed in n8n");
});
