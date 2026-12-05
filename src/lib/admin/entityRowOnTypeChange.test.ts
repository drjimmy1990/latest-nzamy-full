/**
 * l26 (owner B6/B7) — the firm / company row an admin type change creates.
 *
 * ensureEntityRowWith runs against the service client in
 * /api/v1/admin/users/[id] PATCH; here it runs against a recording fake so the
 * read-then-insert order, the idempotency and the failures are pinned without
 * a database. The SQL half (the backfill) is proved in Docker:
 * supabase/tests/rls/l26_entity_rows_backfill.test.sql.
 */
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ensureEntityRowWith,
  entityRowFailedAr,
  entityRowHalfDoneAr,
  memberElsewhereAr,
  memberElsewhereWith,
  membershipCheckFailedAr,
  typeChangeUndo,
} from "./entityRowOnTypeChange.ts";

const USER = "99999999-9999-9999-9999-999999999999";

type Call = { table: string; op: "select" | "insert"; payload?: unknown; filter?: [string, unknown] };

function fakeClient(opts: {
  existing?: unknown[];
  readError?: { code: string; message: string } | null;
  insertError?: { code: string; message: string } | null;
}) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      return {
        select(_cols: string) {
          return {
            eq(column: string, value: unknown) {
              return {
                limit(_n: number) {
                  calls.push({ table, op: "select", filter: [column, value] });
                  return Promise.resolve({ data: opts.readError ? null : opts.existing ?? [], error: opts.readError ?? null });
                },
              };
            },
          };
        },
        insert(payload: unknown) {
          calls.push({ table, op: "insert", payload });
          return Promise.resolve({ data: null, error: opts.insertError ?? null });
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

test("firm without a row: reads by owner, then inserts the sectorRowValuesFor row", async () => {
  const { client, calls } = fakeClient({});
  const out = await ensureEntityRowWith(client, "firm", USER);
  assert.deepEqual(out, { ok: true, table: "firm_profiles", created: true });
  assert.deepEqual(calls, [
    { table: "firm_profiles", op: "select", filter: ["owner_user_id", USER] },
    { table: "firm_profiles", op: "insert", payload: { name_ar: "جهة جديدة", name_en: "New Entity", owner_user_id: USER } },
  ]);
});

test("corporate without a row: business_profiles, the company literals", async () => {
  const { client, calls } = fakeClient({});
  const out = await ensureEntityRowWith(client, "corporate", USER);
  assert.deepEqual(out, { ok: true, table: "business_profiles", created: true });
  assert.deepEqual(calls[1], {
    table: "business_profiles",
    op: "insert",
    payload: { company_name_ar: "شركة جديدة", company_name_en: "New Company", owner_user_id: USER },
  });
});

test("a row already there: nothing is inserted (a retried PATCH makes no second firm)", async () => {
  const { client, calls } = fakeClient({ existing: [{ id: "x" }] });
  const out = await ensureEntityRowWith(client, "firm", USER);
  assert.deepEqual(out, { ok: true, table: "firm_profiles", created: false });
  assert.equal(calls.filter((c) => c.op === "insert").length, 0);
});

test("a failed read is a failure, never «no row» — and nothing is inserted", async () => {
  const { client, calls } = fakeClient({ readError: { code: "57014", message: "timeout" } });
  const out = await ensureEntityRowWith(client, "corporate", USER);
  assert.equal(out.ok, false);
  assert.equal(calls.filter((c) => c.op === "insert").length, 0);
});

test("a failed insert is a failure", async () => {
  const { client } = fakeClient({ insertError: { code: "23502", message: "null value" } });
  const out = await ensureEntityRowWith(client, "firm", USER);
  assert.deepEqual(out, { ok: false, table: "firm_profiles", detail: "23502 null value" });
});

test("every other type: no read, no write", async () => {
  for (const t of ["individual", "lawyer", "provider", "micro", "government", "ngo"]) {
    const { client, calls } = fakeClient({});
    assert.deepEqual(await ensureEntityRowWith(client, t, USER), { ok: true, table: null, created: false }, t);
    assert.deepEqual(calls, [], t);
  }
});

test("the undo puts back exactly the fields the PATCH wrote", () => {
  const prior = { user_type: "individual", metadata: { a: 1 }, verified_at: "2026-11-01T00:00:00.000Z" };
  const typeOnly = typeChangeUndo(prior, { user_type: "firm" });
  assert.equal(typeOnly.user_type, "individual");
  assert.equal("metadata" in typeOnly, false);
  assert.equal("verified_at" in typeOnly, false);
  assert.equal(typeof typeOnly.updated_at, "string");
  const all = typeChangeUndo(prior, { user_type: "corporate", metadata: { b: 2 }, verified: true });
  assert.deepEqual({ ...all, updated_at: "" }, { user_type: "individual", metadata: { a: 1 }, verified_at: "2026-11-01T00:00:00.000Z", updated_at: "" });
  // a column the read did not return goes back to null, never to the new value
  assert.equal(typeChangeUndo({}, { user_type: "firm" }).user_type, null);
});

test("the messages name the record and say what happened to the type", () => {
  assert.match(entityRowFailedAr("firm"), /سجل المكتب/);
  assert.match(entityRowFailedAr("corporate"), /سجل الشركة/);
  assert.match(entityRowFailedAr("firm"), /لم يُغيَّر نوع الحساب/);
  assert.match(entityRowHalfDoneAr("corporate"), /سجل الشركة/);
  assert.match(entityRowHalfDoneAr("firm"), /أعد الحفظ/);
  for (const m of [entityRowFailedAr("firm"), entityRowHalfDoneAr("corporate")]) assert.doesNotMatch(m, /منشأة/);
});

// ── fix round 1: never a second, empty firm / company for a member elsewhere ──
// resolveCallerFirm / resolveCallerBusinessScope prefer an OWNED row, so an
// empty firm made for an active member of another firm would switch its whole
// dashboard to the empty one (the converter refuses the same: firm_membership).

type Q = { table: string; filters: [string, unknown][] };
function membershipClient(opts: {
  owned?: unknown[];
  members?: unknown[];
  ownedError?: { code: string; message: string };
  membersError?: { code: string; message: string };
}) {
  const reads: Q[] = [];
  const client = {
    from(table: string) {
      const q: Q = { table, filters: [] };
      const chain = {
        select(_cols: string) { return chain; },
        eq(column: string, value: unknown) { q.filters.push([column, value]); return chain; },
        limit(_n: number) {
          reads.push(q);
          const isMembers = table.endsWith("_members");
          const error = (isMembers ? opts.membersError : opts.ownedError) ?? null;
          const data = error ? null : (isMembers ? opts.members : opts.owned) ?? [];
          return Promise.resolve({ data, error });
        },
        insert() { throw new Error("the check never writes"); },
        update() { throw new Error("the check never writes"); },
      };
      return chain;
    },
  };
  return { client: client as unknown as SupabaseClient, reads };
}

test("member elsewhere: an active member of another firm, owning none → refused (owner row read first, then the ACTIVE membership)", async () => {
  const { client, reads } = membershipClient({ members: [{ id: "m" }] });
  assert.deepEqual(await memberElsewhereWith(client, "firm", USER), { ok: true, memberElsewhere: true });
  assert.deepEqual(reads, [
    { table: "firm_profiles", filters: [["owner_user_id", USER]] },
    { table: "firm_members", filters: [["user_id", USER], ["status", "active"]] },
  ]);
});

test("member elsewhere: corporate reads business_profiles then business_members", async () => {
  const { client, reads } = membershipClient({ members: [{ id: "m" }] });
  assert.deepEqual(await memberElsewhereWith(client, "corporate", USER), { ok: true, memberElsewhere: true });
  assert.deepEqual(reads.map((r) => r.table), ["business_profiles", "business_members"]);
});

test("member elsewhere: an account that already owns its row is never refused (nothing new would be made)", async () => {
  const { client, reads } = membershipClient({ owned: [{ id: "f" }], members: [{ id: "m" }] });
  assert.deepEqual(await memberElsewhereWith(client, "firm", USER), { ok: true, memberElsewhere: false });
  assert.equal(reads.length, 1, "no membership read once an owned row is found");
});

test("member elsewhere: no membership → allowed; other types → no read at all", async () => {
  assert.deepEqual(await memberElsewhereWith(membershipClient({}).client, "corporate", USER), { ok: true, memberElsewhere: false });
  for (const t of ["individual", "lawyer", "provider", "micro", "government", "ngo"]) {
    const { client, reads } = membershipClient({ members: [{ id: "m" }] });
    assert.deepEqual(await memberElsewhereWith(client, t, USER), { ok: true, memberElsewhere: false }, t);
    assert.equal(reads.length, 0, t);
  }
});

test("member elsewhere: a failed read is a failure, never «not a member»", async () => {
  const a = await memberElsewhereWith(membershipClient({ ownedError: { code: "57014", message: "timeout" } }).client, "firm", USER);
  assert.deepEqual(a, { ok: false, table: "firm_profiles", detail: "57014 timeout" });
  const b = await memberElsewhereWith(membershipClient({ membersError: { code: "42501", message: "denied" } }).client, "corporate", USER);
  assert.deepEqual(b, { ok: false, table: "business_members", detail: "42501 denied" });
});

test("member elsewhere: the refusal says what is wrong and that the type did not change", () => {
  assert.match(memberElsewhereAr("firm"), /عضو نشط في مكتب محاماة آخر/);
  assert.match(memberElsewhereAr("corporate"), /عضو نشط في شركة أخرى/);
  for (const m of [memberElsewhereAr("firm"), memberElsewhereAr("corporate"), membershipCheckFailedAr]) {
    assert.match(m, /لم يُغيَّر نوع الحساب/);
    assert.doesNotMatch(m, /منشأة/);
  }
});
