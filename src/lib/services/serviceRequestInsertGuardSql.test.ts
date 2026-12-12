/**
 * serviceRequestInsertGuardSql.test.ts — 20270109_10 mirrors two lists of the
 * create route in SQL: the company roles that file a request in the company's
 * name (BUSINESS_REQUEST_ROLES, read by resolveActiveEntityIds) and the
 * statuses a request may be born with (CREATE_STATUS_ALLOWLIST, createStatusFor).
 * A role or status added in TypeScript only would make the database refuse a
 * row the route writes (42501 → a 500 on POST /api/v1/service-requests), so
 * the two must stay equal. A change to either list needs a new migration that
 * re-creates guard_service_request_session_insert().
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUSINESS_REQUEST_ROLES } from "../../constants/entityRouteAccess.ts";
import { CREATE_STATUS_ALLOWLIST } from "./ownCaseStatus.ts";

const MIGRATION = readFileSync(
  join(import.meta.dirname, "..", "..", "..", "supabase", "migrations", "20270109_10_service_requests_session_insert_guard.sql"),
  "utf8",
);

/** The quoted words of the first `<lead> (...)` list after `anchor`. */
function sqlList(anchor: string, lead: RegExp): string[] {
  const from = MIGRATION.indexOf(anchor);
  assert.ok(from >= 0, `the migration has ${anchor}`);
  const m = lead.exec(MIGRATION.slice(from));
  assert.ok(m, `a list after ${anchor}`);
  return [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!).sort();
}

test("20270109_10: the company roles match BUSINESS_REQUEST_ROLES", () => {
  assert.deepEqual(sqlList("public.business_members m", /m\.role in \(([^)]*)\)/), [...BUSINESS_REQUEST_ROLES].sort());
});

test("20270109_10: the birth statuses match CREATE_STATUS_ALLOWLIST (plus a lawyer's own «assigned»)", () => {
  assert.deepEqual(sqlList("-- the creation status", /new\.status not in \(([^)]*)\)/), [...CREATE_STATUS_ALLOWLIST].sort());
  assert.match(MIGRATION, /if new\.status = 'assigned' then/);
  assert.match(MIGRATION, /p\.user_type in \('lawyer', 'firm'\)/);
});
