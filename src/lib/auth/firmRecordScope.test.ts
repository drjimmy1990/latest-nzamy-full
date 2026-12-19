/**
 * firmRecordScope.test.ts — owner v10 (19 Dec 2026), R30 Q17: the client card
 * and the contract of a private case are private too.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/firmRecordScope.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  firmForRecord, MEMBERSHIP_UNREAD_AR, privateStatementRefusal, PRIVATE_STATEMENT_AR, SCOPE_UNAUTHORIZED_AR,
} from "./firmRecordScope.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function db(answer: { data: unknown; error: { message: string; code?: string } | null }) {
  const calls: string[] = [];
  const q = {
    select() { return q; },
    eq(col: string, v: string) { calls.push(`${col}=${v}`); return q; },
    limit() { return q; },
    maybeSingle: async () => answer,
  };
  return { calls, from(t: string) { calls.push(t); return q; } } as never as Parameters<typeof firmForRecord>[0] & { calls: string[] };
}
const member = { data: { firm_id: "firm-1" }, error: null };
const none = { data: null, error: null };
const broken = { data: null, error: { message: "boom", code: "XX" } };

test("personal is personal, and reads nothing", async () => {
  const d = db(member);
  assert.deepEqual(await firmForRecord(d, "u", { requestedScope: "personal", userType: "lawyer" }), { ok: true, firmId: null });
  assert.deepEqual(d.calls, []);
});

test("a lawyer member who names no space files his own record", async () => {
  for (const requestedScope of [undefined, null, ""]) {
    assert.deepEqual(await firmForRecord(db(member), "u", { requestedScope, userType: "lawyer" }), { ok: true, firmId: null });
  }
});

test("the firm is given only to an active member, whatever his account type", async () => {
  const d = db(member);
  assert.deepEqual(await firmForRecord(d, "u", { requestedScope: "firm", userType: "lawyer" }), { ok: true, firmId: "firm-1" });
  assert.ok(d.calls.includes("user_id=u") && d.calls.includes("status=active"));
  assert.deepEqual(await firmForRecord(db(member), "u", { requestedScope: "firm", userType: "individual" }), { ok: true, firmId: "firm-1" });
  assert.deepEqual(await firmForRecord(db(none), "u", { requestedScope: "firm", userType: "lawyer" }), { ok: false, status: 403, error: SCOPE_UNAUTHORIZED_AR });
});

test("the firm's own account keeps its firm, whatever space the screen names", async () => {
  for (const requestedScope of [undefined, "", "firm", "personal"]) {
    assert.deepEqual(await firmForRecord(db(member), "u", { requestedScope, userType: "firm" }), { ok: true, firmId: "firm-1" }, String(requestedScope));
  }
});

test("another scope is refused; an unread membership never becomes a silent private record", async () => {
  assert.equal((await firmForRecord(db(member), "u", { requestedScope: "other", userType: "lawyer" }) as { status: number }).status, 400);
  assert.equal((await firmForRecord(db(member), "u", { requestedScope: "business", userType: "lawyer" }) as { status: number }).status, 403);
  const err = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await firmForRecord(db(broken), "u", { requestedScope: "firm", userType: "lawyer" }), { ok: false, status: 503, error: MEMBERSHIP_UNREAD_AR });
    assert.deepEqual(await firmForRecord(db(broken), "u", { requestedScope: undefined, userType: "lawyer" }), { ok: true, firmId: null });
    assert.deepEqual(await firmForRecord(db(broken), "u", { requestedScope: "personal", userType: "firm" }), { ok: false, status: 503, error: MEMBERSHIP_UNREAD_AR });
  } finally { console.error = err; }
});

test("a fee statement of a private record is not issued in the office's name", async () => {
  const CARD = "11111111-2222-4333-8444-555555555555", OFFICE_CARD = "21111111-2222-4333-8444-555555555555",
    MARKET_CARD = "31111111-2222-4333-8444-555555555555", LINKED_CARD = "41111111-2222-4333-8444-555555555555";
  const row = (data: Record<string, unknown>) => ({ data, error: null });
  const rows: Record<string, { data: unknown; error: { message: string } | null }> = {
    "firm_members": member,
    "service_requests:mine": row({ firm_id: null, requester_user_id: "u" }),
    "service_requests:office": row({ firm_id: "firm-1", requester_user_id: "u" }),
    // a platform client's request given to him: no firm, filed by the client
    "service_requests:market": row({ firm_id: null, requester_user_id: "client", lawyer_client_id: LINKED_CARD }),
    "contracts:k-mine": row({ firm_id: null, request_id: null }),
    "contracts:k-on-mine": row({ firm_id: null, request_id: "mine" }),
    "contracts:k-on-office": row({ firm_id: null, request_id: "office" }),
    "contracts:k-on-market": row({ firm_id: null, request_id: "market" }),
    "contracts:k-market-client": row({ firm_id: null, request_id: null, client_user_id: "client" }),
    "contracts:k-office": row({ firm_id: "firm-1", request_id: null }),
    [`lawyer_clients:${CARD}`]: row({ firm_id: null, client_user_id: null }),
    [`lawyer_clients:${OFFICE_CARD}`]: row({ firm_id: "firm-1", client_user_id: null }),
    [`lawyer_clients:${MARKET_CARD}`]: row({ firm_id: null, client_user_id: "client" }),
    [`lawyer_clients:${LINKED_CARD}`]: row({ firm_id: null, client_user_id: null }),
  };
  const admin = (over: typeof rows = {}) => ({
    from(t: string) {
      let id = "";
      const q = {
        select() { return q; }, limit() { return q; },
        eq(col: string, v: string) { if (col === "id") id = v; return q; },
        maybeSingle: async () => ({ ...rows, ...over })[id ? `${t}:${id}` : t] ?? none,
      };
      return q;
    },
  }) as never as Parameters<typeof privateStatementRefusal>[0];
  const refused = { status: 409, error: PRIVATE_STATEMENT_AR };
  const ask = (body: unknown, userType = "lawyer", over = {}) => privateStatementRefusal(admin(over), "u", userType, body);
  assert.deepEqual(await ask({ caseId: "mine" }), refused);
  assert.deepEqual(await ask({ requestId: "mine" }), refused);
  assert.deepEqual(await ask({ contractId: "k-mine" }), refused);
  assert.deepEqual(await ask({ contractId: "k-on-mine" }), refused);
  assert.deepEqual(await ask({ clientId: CARD }), refused);
  // every record named counts, not the first one
  for (const body of [
    { caseId: "office", clientId: CARD }, { caseId: "office", contractId: "k-mine" }, { caseId: "office", requestId: "mine" },
    { caseId: "market", contractId: "k-on-office" }, { contractId: "k-office", clientId: CARD }, { caseId: "market", clientId: CARD }, { caseId: "market", contractId: "k-mine" },
  ]) assert.deepEqual(await ask(body), refused, JSON.stringify(body));
  for (const body of [
    { caseId: "office", clientId: OFFICE_CARD }, { contractId: "k-office" }, { clientId: OFFICE_CARD },
    // a platform client's case assigned to him is billed as before, with that client's card and contract
    { caseId: "market" }, { requestId: "market" }, { caseId: "market", clientId: MARKET_CARD }, { caseId: "market", clientId: LINKED_CARD },
    { contractId: "k-on-market" }, { caseId: "market", contractId: "k-on-market" }, { caseId: "market", contractId: "k-market-client" },
  ]) assert.equal(await ask(body), null, JSON.stringify(body));
  assert.equal(await ask({ client: "اسم", clientType: "individual" }), null, "names no record: as before");
  assert.equal(await ask({ caseId: "unknown" }), null, "the database answers forbidden");
  assert.equal(await ask({ clientId: "not-a-uuid" }), null, "the body check answers");
  assert.equal(await ask({ caseId: "mine" }, "firm"), null, "the firm's own account has one space");
  assert.equal(await ask({ caseId: "mine" }, "lawyer", { firm_members: none }), null, "a lawyer in no firm issues as himself");
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal((await ask({ caseId: "mine" }, "lawyer", { firm_members: broken }))?.status, 503);
    assert.equal((await ask({ caseId: "mine" }, "lawyer", { "service_requests:mine": broken }))?.status, 503);
    assert.equal((await ask({ caseId: "office", clientId: CARD }, "lawyer", { [`lawyer_clients:${CARD}`]: broken }))?.status, 503);
    assert.equal((await ask({ contractId: "k-on-market" }, "lawyer", { "service_requests:market": broken }))?.status, 503);
  } finally { console.error = err; }
  const route = read("app/api/v1/lawyer/finance/route.ts");
  assert.ok(route.indexOf("privateStatementRefusal(service, user.id, auth.userType, body)") > 0);
  assert.ok(route.indexOf("privateStatementRefusal(service,") < route.indexOf("await createInvoiceWith("), "before anything is written");
});

test("wiring: the client card, the contract and what hangs on a case ask, and never take the caller's firm by themselves", () => {
  const base = "app/api/v1/lawyer";
  const clients = read(`${base}/clients/route.ts`);
  assert.match(clients, /const scope = await firmForRecord\(supabase, user\.id, \{ requestedScope: entityScope, userType: auth\.userType \}\);/);
  assert.match(clients, /firm_id: scope\.firmId,/);

  const contracts = read(`${base}/contracts/route.ts`);
  // linked to a case: the case's own firm; else the space of the screen
  assert.match(contracts, /const rowFirm = await resolveCaseFileFirmId\(supabase, user\.id, caseLink\.firmId\);/);
  assert.match(contracts, /firmForRecord\(supabase, user\.id, \{ requestedScope: body\.entityScope, userType: auth\.userType \}\)/);
  const patch = read(`${base}/contracts/[id]/route.ts`);
  assert.match(patch, /if \(current\.firm_id && !caseLink\.firmId\) \{[\s\S]{0,260}if \(own\.firmId !== current\.firm_id\) return NextResponse\.json\(\{ error: CONTRACT_PRIVATE_CASE_AR \}, \{ status: 400 \}\);/);

  const tasks = read(`${base}/tasks/route.ts`);
  assert.match(tasks, /const taskCase = caseId \? await readTaskCase\(supabase, user\.id, caseId\) : null;/);
  // … and with no case the space of the screen, never the member's firm by itself
  assert.match(tasks, /const scope = taskCase\s*\? \{ ok: true as const, firmId: taskCase\.firmId \}\s*: await firmForRecord\(supabase, user\.id, \{ requestedScope: entityScope, userType: auth\.userType \}\);/);
  assert.match(tasks, /if \(namesOther && \(taskCase \? taskCase\.isPrivate : !firmId && !!callerFirmId\)\) return/);
  const hearings = read(`${base}/hearings/route.ts`);
  assert.match(hearings, /const scope = await firmForRecord\(supabase, user\.id, \{ requestedScope: entityScope, userType: auth\.userType \}\);/);
  assert.doesNotMatch(hearings, /readCallerHearingFirmId/);
  // the activity line and the court-role check follow the row's own firm
  assert.match(hearings, /firmId = scope\.firmId;\n\s*workFirmId = firmId;/);
  for (const src of [tasks, hearings]) assert.match(src, /await recordActivity\(\{[\s\S]{0,160}\n\s*firmId,\n/);
  const hearingPatch = read(`${base}/hearings/[id]/route.ts`);
  assert.doesNotMatch(hearingPatch, /readCallerHearingFirmId/, "an unlinked hearing keeps the space it had");
  for (const f of ["tasks/assignees/route.ts", "hearings/assignees/route.ts"]) {
    assert.match(read(`${base}/${f}`), /=== "personal" && auth\.userType !== "firm"/, f);
  }
  for (const f of ["case-graph/[caseId]/route.ts", "case-graph/[caseId]/boards/route.ts"]) {
    const src = read(`${base}/${f}`);
    assert.match(src, /resolveCaseFileFirmId\(supabase, user\.id, /, f);
    assert.doesNotMatch(src, /firm_id: (\(?membership)/, f);
  }
  // a consultation's card follows the consultation
  const convert = read(`${base}/consultations/[id]/convert/route.ts`);
  // the card's firm is the consultation's, or the firm account's own when it has none
  assert.match(convert, /const own = row\.firm_id \? \{ firmId: null \} : await readOwnFirmId\(supabase, callerId\);/);
  assert.match(convert, /const cardFirmId = row\.firm_id \?\? own\.firmId;/);
  assert.match(convert, /firm_id: cardFirmId,\n\s*client_user_id: plan\.clientUserId,/);
  assert.match(convert, /propagateLink\(supabase, \{ id: card\.id as string, firm_id: cardFirmId \}, plan\.clientUserId, userType\)/);
  assert.doesNotMatch(convert, /from\("firm_members"\)/);
});
