/**
 * firmRecordScope.test.ts — owner v10 (19 Dec 2026), R30 Q17: the client card
 * and the contract of a private case are private too.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/firmRecordScope.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CARD_NOT_OFFICE_AR, CARD_NOT_PRIVATE_AR, cardSpaceRefusal,
  firmForRecord, MEMBERSHIP_UNREAD_AR, privateRow, privateStatementRefusal, storedPrivateRow, PRIVATE_STATEMENT_AR, SCOPE_UNAUTHORIZED_AR,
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

test("a record and the client card it names are in one space", () => {
  const office = { status: 409, error: CARD_NOT_OFFICE_AR }, own = { status: 409, error: CARD_NOT_PRIVATE_AR };
  // a member's private card on the office's record, and the reverse
  assert.deepEqual(cardSpaceRefusal(null, "firm-1", "lawyer"), office);
  assert.deepEqual(cardSpaceRefusal("firm-1", null, "lawyer"), own);
  assert.deepEqual(cardSpaceRefusal("firm-2", "firm-1", "lawyer"), office);
  for (const t of ["individual", "admin", null, undefined]) assert.deepEqual(cardSpaceRefusal(null, "firm-1", t), office, String(t));
  // the same space; a column the row does not carry is no firm
  assert.equal(cardSpaceRefusal("firm-1", "firm-1", "lawyer"), null);
  // a lawyer outside any office has this pair and no other
  assert.equal(cardSpaceRefusal(null, null, "lawyer"), null);
  assert.equal(cardSpaceRefusal(undefined, null, "lawyer"), null);
  // the firm account has one space: its older cards and its platform cases carry no firm
  for (const [card, row] of [[null, "firm-1"], ["firm-1", null], [null, null], ["firm-1", "firm-1"]]) {
    assert.equal(cardSpaceRefusal(card, row, "firm"), null);
  }
  // each says what to do next, in his words
  assert.match(CARD_NOT_OFFICE_AR, /اختر بطاقة من موكلي المكتب، أو أضف الموكّل من لوحة المكتب/);
  assert.match(CARD_NOT_PRIVATE_AR, /اختر بطاقة من موكليك، أو أضف الموكّل في مساحتك الشخصية/);
});

test("wiring: every route that links a card to a record asks before it writes", () => {
  const base = "app/api/v1/lawyer";
  const inOrder = (src: string, f: string, ...parts: string[]) => {
    let at = -1;
    for (const p of parts) {
      const next = src.indexOf(p, at + 1);
      assert.ok(next > at, `${f}: «${p}» in its place`);
      at = next;
    }
  };
  // a new case, and a booking
  inOrder(read("app/api/v1/service-requests/route.ts"), "service-requests POST",
    "const { firmId, businessId } = entityScope;", '.from("lawyer_clients")\n        .select("id, firm_id")',
    "const otherSpace = cardSpaceRefusal(clientRow.firm_id, firmId, actorProfile?.user_type);",
    "lawyerClientId = clientRow.id as string;", ".insert({");
  // a new contract: its firm is known only after its case is
  const contracts = read(`${base}/contracts/route.ts`);
  inOrder(contracts.slice(contracts.indexOf("export async function POST")), "contracts POST",
    '.select("id, client_user_id, firm_id")', "firmId = scope.firmId;",
    "const otherSpace = lawyerClientId ? cardSpaceRefusal(cardFirmId, firmId, auth.userType) : null;",
    "officeScopeRefusal(", ".insert({");
  // the parties sent with it: a card of another space is dropped, as a card he cannot read is
  assert.match(contracts, /\.select\("id, firm_id"\)\.in\("id", requestedClientIds\)/);
  assert.match(contracts, /\.filter\(\(r\) => !cardSpaceRefusal\(r\.firm_id, firmId, userType\)\)/);
  assert.match(contracts, /await insertParties\(supabase, row\.id, body\.parties, firmId, auth\.userType\);/);
  // an edited contract: only when the card, or the case, changes
  const contract = read(`${base}/contracts/[id]/route.ts`);
  inOrder(contract, "contracts PATCH", '.select("id, client_user_id, firm_id")',
    "const otherSpace = clientRow.id === current.lawyer_client_id ? null : cardSpaceRefusal(clientRow.firm_id, current.firm_id, auth.userType);",
    "lawyerClientId = clientRow.id as string;", ".update(patch)");
  inOrder(contract, "contracts PATCH, the case", "if ((current.firm_id ?? null) !== caseLink.firmId) {",
    "if (own.firmId !== (current.firm_id ?? caseLink.firmId)) {", "current.firm_id ? CONTRACT_PRIVATE_CASE_AR : CONTRACT_OFFICE_CASE_AR", ".update(patch)");
  for (const f of ["contracts/[id]/parties/route.ts", "contracts/[id]/parties/[pid]/route.ts"]) {
    inOrder(read(`${base}/${f}`), f, '.select("id, firm_id")', "cardSpaceRefusal(clientRow.firm_id, contract.firm_id, auth.userType)", '.from("contract_parties")');
  }
  // an edited consultation
  inOrder(read(`${base}/consultations/[id]/route.ts`), "consultations PATCH", '.select("id, firm_id")',
    "const otherSpace = clientRow.id === row.lawyer_client_id ? null : cardSpaceRefusal(clientRow.firm_id, row.firm_id, auth.userType);",
    "patch.lawyer_client_id = clientRow.id;", ".update(patch)");
  // a consultation turned into a case keeps its card only when the two are in one space
  const convert = read(`${base}/consultations/[id]/convert/route.ts`);
  inOrder(convert, "convert", "await storedCard(supabase, row, auth.userType)", "await resolveClientCard(", "insertCase: async () =>");
  assert.match(convert, /cardSpaceRefusal\(data\.firm_id, row\.firm_id, userType\)/);
  assert.match(convert, /let cardId: string \| null = stored\.id;/);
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
  assert.match(patch, /if \(\(current\.firm_id \?\? null\) !== caseLink\.firmId\) \{[\s\S]{0,260}if \(own\.firmId !== \(current\.firm_id \?\? caseLink\.firmId\)\) \{\n\s*return NextResponse\.json\(\{ error: current\.firm_id \? CONTRACT_PRIVATE_CASE_AR : CONTRACT_OFFICE_CASE_AR \}, \{ status: 400 \}\);/);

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

// Release 33, track D, item 2 (owner v10, 19 Dec 2026, R30 Q17): an edit asks
// the same question as an addition, of the row as it is stored.
function tables(rows: Record<string, unknown>, failing?: string) {
  const read: string[] = [];
  const client = {
    from(t: string) {
      read.push(t);
      const q = {
        select() { return q; },
        eq() { return q; },
        maybeSingle: async () => t === failing ? { data: null, error: { message: "boom", code: "XX" } } : { data: rows[t] ?? null, error: null },
      };
      return q;
    },
  };
  return { read, ...client } as never as Parameters<typeof firmForRecord>[0] & { read: string[] };
}

test("privateRow: no firm on it, and the case it is on, if any, is one he filed in no firm", async () => {
  const mine = { firm_id: null, requester_user_id: "u" };
  // an office row is never his private one, and nothing is read for it
  const office = tables({ service_requests: mine });
  assert.equal(await privateRow(office, "u", { firmId: "firm-1", caseId: "c" }), "no");
  assert.deepEqual(office.read, []);
  assert.equal(await privateRow(tables({}), "u", { firmId: null }), "yes", "a contract, a card or an appointment on no case");
  assert.equal(await privateRow(tables({ service_requests: mine }), "u", { firmId: null, caseId: "c" }), "yes");
  // a platform client's case, his or the firm account's, and an office case
  assert.equal(await privateRow(tables({ service_requests: { firm_id: null, requester_user_id: "client" } }), "u", { firmId: null, caseId: "c" }), "no");
  assert.equal(await privateRow(tables({ service_requests: { firm_id: "firm-1", requester_user_id: "u" } }), "u", { firmId: null, caseId: "c" }), "no");
  // a case he does not read opens nothing, and a failed read is not a "no"
  assert.equal(await privateRow(tables({}), "u", { firmId: null, caseId: "c" }), "yes");
  assert.equal(await privateRow(tables({}, "service_requests"), "u", { firmId: null, caseId: "c" }), "unread");
});

test("storedPrivateRow: reads the stored row first; a row he does not read is the route's own 404", async () => {
  const mine = { firm_id: null, requester_user_id: "u" };
  assert.equal(await storedPrivateRow(tables({ time_entries: { firm_id: null, case_request_id: "c" }, service_requests: mine }), "u", "time_entries", "t"), "yes");
  assert.equal(await storedPrivateRow(tables({ time_entries: { firm_id: "firm-1", case_request_id: "c" } }), "u", "time_entries", "t"), "no");
  assert.equal(await storedPrivateRow(tables({ time_entries: { firm_id: null, case_request_id: null } }), "u", "time_entries", "t"), "yes", "on his private card");
  assert.equal(await storedPrivateRow(tables({}), "u", "time_entries", "t"), "no");
  assert.equal(await storedPrivateRow(tables({}, "time_entries"), "u", "time_entries", "t"), "unread");
  // a contract is the plan's even on a platform client's case, as when it is added
  const contracts = tables({ contracts: { firm_id: null, request_id: "c" }, service_requests: { firm_id: null, requester_user_id: "client" } });
  assert.equal(await storedPrivateRow(contracts, "u", "contracts", "k"), "yes");
  assert.deepEqual(contracts.read, ["contracts"]);
});

test("every route that changes a stored row asks for a private one, before it writes", () => {
  const api = "app/api/v1/lawyer/";
  const inOrder = (src: string, name: string, ...parts: string[]) => {
    let at = 0;
    for (const p of parts) { const i = src.indexOf(p, at); assert.ok(i >= at && i >= 0, `${name}: ${p}`); at = i + p.length; }
  };
  const from = (src: string, method: string) => src.slice(src.indexOf(`export async function ${method}(`));
  const who = "{ id: user.id, userType: auth.userType }";
  const closed = "if (closed) return closed;";
  for (const [file, method, feature, table, write] of [
    ["time-entries/[id]", "PATCH", "finance", "time_entries", ".update(patch)"],
    ["expenses/[id]", "PATCH", "finance", "lawyer_expenses", ".update(patch)"],
    ["expenses/[id]/receipt", "POST", "finance", "lawyer_expenses", ".upload("],
    ["trust/[id]", "PATCH", "finance", "client_trust_ledger", ".update({"],
    ["ledger/[id]", "PATCH", "finance", "legal_ledger_entries", ".update("],
    ["contracts/[id]/parties", "POST", "contracts", "contracts", ".insert("],
    ["contracts/[id]/parties/[pid]", "PATCH", "contracts", "contracts", ".update("],
    ["contracts/[id]/obligations", "POST", "contracts", "contracts", ".insert("],
    ["contracts/[id]/obligations/[oid]", "PATCH", "contracts", "contracts", ".update("],
    ["contracts/[id]/payments", "POST", "contracts", "contracts", ".insert("],
    ["contracts/[id]/payments/[pid]", "PATCH", "contracts", "contracts", ".update("],
    ["contracts/[id]/versions", "POST", "contracts", "contracts", ".insert("],
    ["clients/[id]/notes", "POST", "clients", "lawyer_clients", ".insert("],
  ]) {
    inOrder(from(read(`${api}${file}/route.ts`), method), file, "officePlanRefusal(",
      `const closed = await storedRowRefusal(supabase, ${who}, "${feature}", "${table}", id);`, closed, write);
  }
  inOrder(from(read(`${api}contracts/[id]/party-id/route.ts`), "PUT"), "party-id", "officePlanRefusal(",
    'const closed = await storedRowRefusal(gate.supabase, { id: gate.uid, userType: gate.userType }, "contracts", "contracts", id);', closed, ".upsert(");
  // the routes that have read the row already
  inOrder(from(read(`${api}contracts/[id]/route.ts`), "PATCH"), "contracts PATCH",
    `const closed = await privateRowRefusal(supabase, ${who}, "contracts", { firmId: current.firm_id });`, closed, ".update(patch)");
  inOrder(from(read(`${api}clients/[id]/route.ts`), "PATCH"), "clients PATCH",
    `const closed = await privateRowRefusal(supabase, ${who}, "clients", { firmId: existingBase.firm_id });`, closed, ".update(");
  // a deadline on no case and no contract belongs to neither space, as when it is added
  inOrder(from(read(`${api}deadlines/[id]/route.ts`), "PATCH"), "deadlines PATCH", "if (stillLocked) return stillLocked;",
    "const closed = existing.case_request_id || existing.contract_id",
    `? await privateRowRefusal(supabase, ${who}, "deadlines", { firmId: existing.firm_id, caseId: existing.case_request_id }) : null;`, closed, ".update(patch)");
  // a hearing: the space it is in, and the one it is moved to
  inOrder(from(read(`${api}hearings/[id]/route.ts`), "PATCH"), "hearings PATCH",
    `const closed = await privateRowRefusal(supabase, ${who}, "hearings", { firmId: current.firm_id, caseId: current.case_request_id });`, closed,
    "if (change.caseRequestId !== undefined && !nextFirmId) {",
    `await privateRowRefusal(supabase, ${who}, "hearings", { firmId: null, caseId: change.caseRequestId });`, ".update(");
  // the case's quick board, its saved maps and its stages: the case's own space
  const onCase = `const closed = await privateRowRefusal(supabase, ${who}, "cases", { firmId: null, caseId });`;
  inOrder(from(read(`${api}case-board/[caseId]/route.ts`), "PUT"), "case-board", onCase, closed, ".update(");
  inOrder(from(read(`${api}case-graph/[caseId]/route.ts`), "PUT"), "case-graph", onCase, closed, ".update(");
  inOrder(from(read(`${api}case-stages/[caseId]/route.ts`), "PATCH"), "case-stages", onCase, closed, ".update(");
  const board = read(`${api}case-graph/[caseId]/boards/[boardId]/route.ts`);
  for (const m of ["PUT", "PATCH"]) {
    inOrder(from(board, m), `board ${m}`, 'const closed = await privateRowRefusal(o.auth.supabase, { id: o.auth.user.id, userType: o.auth.userType }, "cases", { firmId: null, caseId: o.caseId });', closed, ".update(");
  }
  // the answer itself: the plan of his own space, 503 when a read failed
  const helper = read("lib/auth/assertOfficePlan.ts");
  assert.match(helper, /if \(answer === "no"\) return null;/);
  assert.match(helper, /if \(answer === "unread"\) return NextResponse\.json\(\{ error: OFFICE_PLAN_UNAVAILABLE_AR \}, \{ status: 503,/);
  assert.match(helper, /return officeScopeRefusal\(supabase, user, feature, null\);/);
});
