/**
 * adminDirectWrites.test.ts — release 30, M4 (with L1 of the same review): the
 * permissions of the team panel are asked on the server, so a table behind one of
 * them takes no direct write from an administrator's session (20270119_53), and the
 * admin pages must not need one. This proves the second half: no admin route, admin
 * page or admin library writes one of those tables with a session client.
 * RUN: node --test src/lib/auth/adminDirectWrites.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const sql = readFileSync(join(ROOT, "supabase/migrations/20270119_53_admin_direct_writes.sql"), "utf8");
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** The tables the migration narrows, read from its own lists. */
const TABLES = [...sql.matchAll(/^ {6}\('([a-z_]+)',\s+'[^']+'(?:,|\))/gm)].map((m) => m[1]);

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

test("the list is the migration's: money, entitlements, licences and what stands behind a switch", () => {
  assert.equal(TABLES.length, 17);
  for (const t of ["entitlement_requests", "invitations", "lawyer_profiles", "provider_profiles", "case_disbursements", "court_cost_notices", "library_issue_reports", "feature_requests"]) {
    assert.ok(TABLES.includes(t), t);
  }
});

test("no admin route, page or library writes a narrowed table with a session client", () => {
  const dirs = ["src/app/api/v1/admin", "src/app/dashboard/admin", "src/components/admin", "src/lib/admin"];
  let checked = 0;
  for (const p of dirs.flatMap((d) => files(join(ROOT, d)))) {
    const s = code(readFileSync(p, "utf8"));
    // the variables that hold the caller's own client in this file
    const session = [...s.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?createClient\(\)/g)].map((m) => m[1]);
    const gateClient = /\bsupabase\b[^;\n]*=\s*(?:auth|gate)\b/.test(s);
    assert.ok(!gateClient, `${relative(ROOT, p)} takes a session client from its gate: check its writes by hand`);
    for (const v of session) {
      for (const t of TABLES) {
        checked++;
        assert.doesNotMatch(
          s,
          new RegExp(`\\b${v}\\s*\\.from\\("${t}"\\)\\s*\\.(?:insert|update|upsert|delete)\\(`),
          `${relative(ROOT, p)} writes ${t} with the caller's session`,
        );
      }
    }
  }
  assert.ok(checked > 0, "no session client found at all: the pattern no longer matches this code");
});

test("L1: the library error reports are read and saved with the server's key, after the permission check", () => {
  for (const f of ["library-issue-reports/route.ts", "library-issue-reports/[id]/route.ts", "feature-requests/[id]/route.ts"]) {
    const s = code(readFileSync(join(ROOT, "src/app/api/v1/admin", f), "utf8"));
    assert.doesNotMatch(s, /\bcreateClient\(\)/, f);
    assert.ok(s.indexOf("await requireStaff(") < s.indexOf("await createServiceClient()"), f);
  }
});
