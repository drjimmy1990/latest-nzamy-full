/**
 * consultationPrivacy.test.ts — owner v9 (16 Dec 2026), rule ح٦: a firm
 * member works on his own consultations only, unless one was explicitly shared
 * with him or a task on it was handed to him. Owner v10 (19 Dec 2026, R30 Q14):
 * the firm account and the managing partner READ every consultation of the
 * firm; they change none.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/firm/consultationPrivacy.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONSULTATION_READ_ONLY_AR, consultationAccess, consultationOpenTo, consultationRequestRefusal, consultationsOrFilter,
  consultationWriteRefusal, managedConsultationFirmIds, sharedConsultationRequestIds,
} from "./consultationPrivacy.ts";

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

test("consultationsOrFilter: the firms he manages add their consultations, and nothing unsafe", () => {
  assert.equal(consultationsOrFilter(L, [], false, [F, "x),id.neq.1", F]), `lawyer_user_id.eq.${L},requester_user_id.eq.${L},firm_id.in.(${F})`);
  assert.equal(consultationsOrFilter(L, ["req-1"], true, [F]), `lawyer_user_id.eq.${L},request_id.in.(req-1),firm_id.in.(${F})`);
  assert.equal(consultationsOrFilter(L, [], false, []), consultationsOrFilter(L, []), "a colleague manages none: as before");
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
        maybeSingle() { const a = answers[table]; return Promise.resolve({ data: a.data?.[0] ?? null, error: a.error }); },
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

const none = { data: [], error: null };
/** M's answers: shares, then the firm he owns and the one he is an active managing partner of. */
const people = (over: Record<string, Answer> = {}) =>
  db({ case_team_members: none, tasks: none, firm_profiles: none, firm_members: none, ...over });

test("managedConsultationFirmIds: the firm he owns and the one he is an ACTIVE managing partner of", async () => {
  const d = people({ firm_profiles: { data: [{ id: F }], error: null }, firm_members: { data: [{ firm_id: F }, { firm_id: null }], error: null } });
  assert.deepEqual(await managedConsultationFirmIds(d as never, M), [F]);
  for (const c of [`firm_profiles.owner_user_id=${M}`, `firm_members.user_id=${M}`, "firm_members.status=active", "firm_members.role=managing_partner"]) {
    assert.ok(d.calls.includes(c), c);
  }
});

test("consultationAccess: its people edit, the firm's management reads, a colleague gets nothing", async () => {
  const owner = people({ firm_profiles: { data: [{ id: F }], error: null } });
  const manager = people({ firm_members: { data: [{ firm_id: F }], error: null } });
  assert.equal(await consultationAccess(people() as never, L, row), "edit", "its lawyer");
  assert.equal(await consultationAccess(people({ case_team_members: { data: [{ request_id: "req-1" }], error: null } }) as never, M, row), "edit", "a colleague it was shared with");
  assert.equal(await consultationAccess(owner as never, M, row), "read", "the firm account");
  assert.equal(await consultationAccess(manager as never, M, row), "read", "the managing partner");
  assert.equal(await consultationAccess(people({ ...{ firm_members: { data: [{ firm_id: F }], error: null } }, case_team_members: { data: [{ request_id: "req-1" }], error: null } }) as never, M, row), "edit", "a managing partner it was shared with");
  assert.equal(await consultationAccess(people() as never, M, row), "none", "a colleague, a partner, the office manager");
  const other = "55555555-5555-4555-8555-555555555555";
  assert.equal(await consultationAccess(people({ firm_profiles: { data: [{ id: other }], error: null } }) as never, M, row), "none", "the owner of another firm");
  // a member's personal consultation is in no firm: nobody's management reads it
  assert.equal(await consultationAccess(owner as never, M, { ...row, firm_id: null }), "none");
  assert.equal(await consultationAccess(manager as never, M, { ...row, firm_id: null }), "none");
  assert.equal(await consultationAccess(owner as never, "", row), "none", "no user");
});

test("a failed membership read manages nothing", async () => {
  const failed = { data: null, error: { message: "boom" } };
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(await consultationAccess(people({ firm_profiles: failed, firm_members: failed }) as never, M, row), "none");
  } finally { console.error = err; }
});

test("consultationWriteRefusal: reading is not changing", () => {
  assert.equal(consultationWriteRefusal("edit"), null);
  assert.deepEqual(consultationWriteRefusal("read"), { status: 403, error: CONSULTATION_READ_ONLY_AR });
  assert.equal(consultationWriteRefusal("none")?.status, 404, "he is not told that it exists");
});

test("consultationRequestRefusal: what hangs on a consultation is refused to whoever only reads it", async () => {
  const request = { id: "req-1", firm_id: F, assigned_to: L, requester_user_id: C };
  const owner = { firm_profiles: { data: [{ id: F }], error: null } };
  const asked = people({ service_requests: { data: [request], error: null }, ...owner });
  assert.deepEqual(await consultationRequestRefusal(asked as never, M, "req-1"), { status: 403, error: CONSULTATION_READ_ONLY_AR });
  assert.ok(asked.calls.includes("service_requests.id=req-1") && asked.calls.includes("service_requests.type=consultation"), "only a consultation is asked about");
  assert.equal(await consultationRequestRefusal(asked as never, L, "req-1"), null, "its lawyer");
  const shared = people({ service_requests: { data: [request], error: null }, ...owner, case_team_members: { data: [{ request_id: "req-1" }], error: null } });
  assert.equal(await consultationRequestRefusal(shared as never, M, "req-1"), null, "the manager it was shared with");
  // a case, or a request he does not read: the route's own rules decide
  assert.equal(await consultationRequestRefusal(people({ service_requests: none, ...owner }) as never, M, "case-1"), null);
  const unread = people({ service_requests: none });
  assert.equal(await consultationRequestRefusal(unread as never, M, null), null, "no request at all");
  assert.deepEqual(unread.calls, [], "… asks nothing");
  const err = console.error;
  console.error = () => {};
  try {
    const failed = await consultationRequestRefusal(people({ service_requests: { data: null, error: { message: "boom" } } }) as never, M, "req-1");
    assert.equal(failed?.status, 503, "an unread request is never an open one");
  } finally { console.error = err; }
});

/** [route, handler, the call that must stand before its first write or service-client use] */
const CHILD_WRITES: ReadonlyArray<readonly [string, string, RegExp]> = [
  ...(["parties/route.ts POST", "parties/[pid]/route.ts PATCH", "parties/[pid]/route.ts DELETE", "obligations/route.ts POST", "obligations/[oid]/route.ts PATCH",
    "obligations/[oid]/route.ts DELETE", "payments/route.ts POST", "payments/[pid]/route.ts PATCH", "payments/[pid]/route.ts DELETE", "versions/route.ts POST",
    "versions/[vid]/route.ts DELETE"].map((r) => [`lawyer/contracts/[id]/${r.split(" ")[0]}`, r.split(" ")[1], /await refuseContractWrite\(supabase, user\.id, id\)/] as const)),
  ["lawyer/contracts/[id]/party-id/route.ts", "PUT", /await refuseContractWrite\(gate\.supabase, gate\.uid, id\)/],
  ["lawyer/contracts/[id]/party-id/route.ts", "DELETE", /await refuseContractWrite\(gate\.supabase, gate\.uid, id\)/],
  ["lawyer/contracts/[id]/route.ts", "PATCH", /await refuseConsultationWrite\(supabase, user\.id, current\.request_id\)/],
  ["lawyer/time-entries/[id]/route.ts", "PATCH", /await refuseEntryWrite\(supabase, user\.id, "time_entries", id\)/],
  ["lawyer/expenses/[id]/route.ts", "PATCH", /await refuseEntryWrite\(supabase, user\.id, "lawyer_expenses", id\)/],
  ["lawyer/trust/[id]/route.ts", "PATCH", /await refuseEntryWrite\(supabase, user\.id, "client_trust_ledger", id\)/],
  ["lawyer/trust/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, input\.caseRequestId\)/],
  ["lawyer/ledger/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, input\.caseRequestId\)/],
  ["lawyer/time-entries/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, input\.caseRequestId\)/],
  ["lawyer/expenses/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, input\.caseRequestId\)/],
  ["lawyer/tasks/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, caseId\)/],
  ["lawyer/hearings/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, linkedCaseId\)/],
  ["lawyer/hearings/[id]/route.ts", "PATCH", /await refuseConsultationWrite\(supabase, user\.id, /],
  ["lawyer/deadlines/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, /],
  ["lawyer/deadlines/[id]/route.ts", "PATCH", /await refuseConsultationWrite\(supabase, user\.id, existing\.case_request_id\)/],
  ["lawyer/case-stages/[caseId]/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, caseId\)/],
  ["lawyer/case-stages/[caseId]/route.ts", "PATCH", /await refuseConsultationWrite\(supabase, user\.id, caseId\)/],
  ["lawyer/case-graph/[caseId]/route.ts", "PUT", /await refuseConsultationWrite\(supabase, user\.id, caseId\)/],
  ["lawyer/case-graph/[caseId]/boards/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, caseId\)/],
  ["lawyer/case-board/[caseId]/route.ts", "PUT", /await refuseConsultationWrite\(supabase, user\.id, caseId\)/],
  ["cases/[id]/notes/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, id\)/],
  ["cases/[id]/team/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, id\)/],
  ["cases/[id]/tracking-links/route.ts", "POST", /await refuseConsultationWrite\(supabase, user\.id, id\)/],
  ["cases/[id]/tracking-links/[linkId]/route.ts", "PATCH", /await refuseConsultationWrite\(supabase, user\.id, id\)/],
];

test("every route that writes on what hangs on a consultation answers 403 before it writes or reaches storage", () => {
  for (const [route, handler, asks] of CHILD_WRITES) {
    const src = read(`app/api/v1/${route}`);
    const body = src.split(/export async function /).find((h) => h.startsWith(`${handler}(`)) ?? "";
    const at = body.search(asks);
    assert.ok(at > 0, `${route} ${handler} asks`);
    const first = body.search(/\.(update|insert|upsert|delete|remove)\(|createServiceClient\(\)|\.storage\b|rpc\("tracking_link_/);
    assert.ok(first === -1 || at < first, `${route} ${handler} asks before it writes`);
    assert.match(body.slice(at), /^[^\n]*\n\s*if \(\w+\) return \w+;/, `${route} ${handler} returns the answer`);
  }
  // linking a contract to a consultation goes through one place
  const link = read("app/api/v1/lawyer/contracts/_shared.ts");
  assert.ok(link.indexOf("await consultationRequestRefusal(supabase, userId, requestId)") > link.indexOf("export async function resolveCaseLink"));
});

test("every consultation route asks before it answers or writes", () => {
  const base = "app/api/v1/lawyer/consultations";
  const list = read(`${base}/route.ts`);
  assert.match(list, /searchParams\.get\("view"\) === "office" \? managedConsultationFirmIds\(supabase, user\.id\) : Promise\.resolve\(\[\]\)/);
  assert.match(list, /\.or\(consultationsOrFilter\(user\.id, shared, false, managed\)\)/);
  assert.match(list, /canEdit: consultationOpenTo\(r, user\.id, shared\)/);
  for (const r of ["[id]/route.ts", "[id]/opinion/route.ts", "[id]/convert/route.ts", "[id]/notes/route.ts"]) {
    const handlers = read(`${base}/${r}`).split(/export async function /).slice(1);
    assert.ok(handlers.length > 0, r);
    for (const h of handlers) {
      // A read asks for any access; a write is refused to whoever only reads.
      const asks = h.startsWith("GET")
        ? /await consultationAccess\(supabase, user\.id, \w+\)/
        : /const refused = consultationWriteRefusal\(await consultationAccess\(supabase, user\.id, \w+\)\);\n\s*if \(refused\) return /;
      const at = h.search(asks);
      assert.ok(at > 0, `${r}: ${h.slice(0, 8)}`);
      const firstWrite = h.search(/\.(update|insert|upsert|delete)\(/);
      assert.ok(firstWrite === -1 || at < firstWrite, `${r}: ${h.slice(0, 8)} asks before it writes`);
    }
  }
  assert.match(read("app/api/v1/lawyer/office-graph/route.ts"), /\.or\(consultationsOrFilter\(uid, sharedConsultations, true, managedFirmIds\)\)/);
});

test("a reader cannot hand the consultation to another lawyer", () => {
  const src = read("app/api/v1/firm/cases/[id]/assign/route.ts");
  const post = src.slice(src.indexOf("export async function POST"));
  assert.ok(post.indexOf("if (consultationOfOthers(row, user.id)) return") > 0);
  assert.ok(post.indexOf("consultationOfOthers(row, user.id)") < post.indexOf(".update("));
  assert.match(src, /const canAssign = !consultationOfOthers\(row, user\.id\) && /);
});

test("the screens say who reads it, and offer a reader no change", () => {
  const page = read("app/dashboard/firm/consultations/page.tsx");
  assert.match(page, /getLawyerConsultations\(\{ status: "all", limit: LIST_LIMIT, office: true \}\)/);
  assert.match(page, /c\.canEdit === false \? \[\] : quickActionsFor\(c\)/);
  assert.match(page, /ويطّلع عليها حساب المكتب والشريك المدير للإشراف/);
  assert.doesNotMatch(read("app/dashboard/lawyer/consultations/page.tsx"), /office: true/, "the personal page never asks for the office's");
  const panel = read("app/dashboard/lawyer/_components/consultations/ConsultationSharePanel.tsx");
  assert.match(panel, /يطّلع حساب المكتب والشريك المدير على استشارات المكتب للإشراف دون تعديل/);
  assert.doesNotMatch(panel, /ولا مدير المكتب/);
  const detail = read("app/dashboard/lawyer/_components/consultations/ConsultationDetail.tsx");
  assert.match(detail, /const readOnly = consultation\.canEdit === false;/);
  for (const a of ["showSchedule", "showComplete", "showNoShow", "showCancel", "showOpinionAction", "showConvertAction"]) {
    assert.match(detail, new RegExp(`const ${a} = !readOnly && `), a);
  }
  assert.match(detail, /\{!readOnly && <div [\s\S]{0,200}<textarea/, "no note form");
  assert.match(detail, /وإدارة المكتب \(حساب المكتب والشريك المدير\)/, "the note says who reads it");
});
