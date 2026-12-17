/**
 * consultationPrivacy.test.ts — owner v9 (16 Dec 2026), rule ح٦: a firm
 * member works on his own consultations only, unless one was explicitly shared
 * with him or a task on it was handed to him.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/firm/consultationPrivacy.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { consultationOpenTo, consultationsOrFilter, sharedConsultationRequestIds } from "./consultationPrivacy.ts";

const L = "11111111-1111-4111-8111-111111111111";
const M = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const F = "44444444-4444-4444-8444-444444444444";
const row = { request_id: "req-1", firm_id: F, lawyer_user_id: L, requester_user_id: C };
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("consultationOpenTo: its lawyer, its filer and whoever it was shared with, nobody else in the firm", () => {
  assert.equal(consultationOpenTo(row, L, []), true, "its lawyer");
  assert.equal(consultationOpenTo(row, C, []), true, "who filed it");
  assert.equal(consultationOpenTo(row, M, []), false, "a colleague");
  assert.equal(consultationOpenTo(row, M, ["req-2"]), false, "another one was shared");
  assert.equal(consultationOpenTo(row, M, ["req-1"]), true, "this one was shared");
  assert.equal(consultationOpenTo(row, "", ["req-1"]), false, "no user");
  assert.equal(consultationOpenTo({ ...row, firm_id: null }, M, []), false, "a market consultation of someone else");
  assert.equal(consultationOpenTo({ ...row, lawyer_user_id: null, requester_user_id: null }, M, []), false);
});

test("consultationsOrFilter: own rows, plus the shared requests; nothing unsafe reaches the filter", () => {
  assert.equal(consultationsOrFilter(L, []), `lawyer_user_id.eq.${L},requester_user_id.eq.${L}`);
  assert.equal(consultationsOrFilter(L, ["req-1", "a_b", "x),id.neq.1", "req-1", ""]), `lawyer_user_id.eq.${L},requester_user_id.eq.${L},request_id.in.(req-1,a_b)`);
  assert.equal(consultationsOrFilter(L, ["req-1"], true), `lawyer_user_id.eq.${L},request_id.in.(req-1)`, "the office map: not the ones he booked as a client");
  assert.throws(() => consultationsOrFilter("not-a-uuid", []));
});

type Answer = { data: unknown[] | null; error: { message: string; code?: string } | null };
function db(answers: Record<string, Answer>) {
  const calls: string[] = [];
  return {
    calls,
    from(table: string) {
      const q = {
        select() { return q; },
        eq(col: string, value: string) { calls.push(`${table}.${col}=${value}`); return q; },
        not() { return q; },
        limit() { return Promise.resolve(answers[table]); },
      };
      return q;
    },
  };
}

test("sharedConsultationRequestIds: the team rows and the tasks somebody ELSE handed over", async () => {
  const d = db({
    case_team_members: { data: [{ request_id: "req-1" }], error: null },
    tasks: { data: [{ case_request_id: "req-2", owner_user_id: L }, { case_request_id: "req-3", owner_user_id: M }, { case_request_id: null, owner_user_id: L }], error: null },
  });
  assert.deepEqual(await sharedConsultationRequestIds(d as never, M), ["req-1", "req-2"]);
  assert.ok(d.calls.includes(`case_team_members.user_id=${M}`) && d.calls.includes(`tasks.assignee_user_id=${M}`));
});

test("a failed read shares nothing", async () => {
  const d = db({
    case_team_members: { data: null, error: { message: "boom" } },
    tasks: { data: null, error: { message: "boom" } },
  });
  const err = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await sharedConsultationRequestIds(d as never, M), []);
  } finally { console.error = err; }
});

test("every consultation route asks before it answers or writes", () => {
  const base = "app/api/v1/lawyer/consultations";
  assert.match(read(`${base}/route.ts`), /\.or\(consultationsOrFilter\(user\.id, await sharedConsultationRequestIds\(supabase, user\.id\)\)\)/);
  for (const r of ["[id]/route.ts", "[id]/opinion/route.ts", "[id]/convert/route.ts", "[id]/notes/route.ts"]) {
    const src = read(`${base}/${r}`);
    const handlers = src.split(/export async function /).slice(1);
    for (const h of handlers) assert.match(h, /mayOpenConsultation\(supabase, user\.id, /, `${r}: ${h.slice(0, 8)}`);
  }
  assert.match(read("app/api/v1/lawyer/office-graph/route.ts"), /\.or\(consultationsOrFilter\(uid, sharedConsultations, true\)\)/);
});
