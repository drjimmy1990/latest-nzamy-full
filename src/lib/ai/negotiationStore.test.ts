/**
 * What a negotiation's page reads, saves and deletes (negotiationStore.ts), against a small in-memory
 * stand-in for contract_negotiations and ai_runs.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/negotiationStore.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createNegotiation, deleteNegotiation, deleteSheet, listNegotiations, mayNegotiate, NEGOTIATIONS_MAX, readNegotiation, saveNegotiation, STORE_COPY,
} from "./negotiationStore.ts";
import { BLANK_SHEET, roundInput, type Sheet } from "../contracts/negotiation.ts";
import { fakeDb, type FakeError } from "../payments/fakeDb.test-helper.ts";
import { callRoute, fakeSupabase, loadRoute } from "./routeHarness.test-helper.ts";

type Row = Record<string, unknown>;
const ME = "00000000-0000-4000-8000-0000000000aa";
const OTHER = "00000000-0000-4000-8000-0000000000bb";
const SHEET: Sheet = {
  ...BLANK_SHEET, party: "العميل", other: "المورّد",
  issues: [{ id: "a", title: "السقف", text: "سقف المسؤولية شهر", ours: "سنة", theirs: "شهران", priority: "critical", status: "open", owner: "", agreed_text: "", barred: false }],
};

function db(broken: Record<string, FakeError> = {}) {
  const tables: Record<string, Row[]> = { contract_negotiations: [], ai_runs: [], platform_staff: [{ user_id: ME, staff_role: "super_admin" }, { user_id: OTHER, staff_role: "support" }] };
  const { client, log } = fakeDb((q) => {
    if (broken[q.table]) return { error: broken[q.table] };
    const rows = tables[q.table];
    const kept = (r: Row) => q.filters.every(([k, c, v]) =>
      k === "eq" ? r[c] === v : k === "neq" ? r[c] !== v : k === "is" ? (r[c] ?? null) === v : k === "in" ? (v as unknown[]).includes(r[c]) : true);
    if (q.op === "insert") {
      const row = { id: randomUUID(), rev: 1, updated_at: "2026-12-22T00:00:00Z", ...(q.payload as Row) };
      rows.push(row);
      return { data: row };
    }
    const match = rows.filter(kept);
    if (q.op === "update") match.forEach((r) => Object.assign(r, q.payload));
    if (q.op === "delete") tables[q.table] = rows.filter((r) => !kept(r));
    // Read with maybeSingle: the caller's role, and the run a delete from «سجلّي» names.
    const single = q.table === "platform_staff" || q.columns === "tool, conversation_id";
    return { data: single ? (match[0] ?? null) : JSON.parse(JSON.stringify(match)) };
  });
  const round = (conversation: string, n: number, status = "succeeded", sheet = SHEET) => {
    const row: Row = { id: randomUUID(), user_id: ME, tool: "contract-negotiator", conversation_id: conversation, status, input: roundInput(sheet, n, null), output: status === "succeeded" ? { round: n, summary: "خلاصة" } : null, citations: [], user_hidden_at: null };
    tables.ai_runs.push(row);
    return row;
  };
  return { admin: client, tables, log, round };
}
/** An answer's fields, whether it is the thing asked for or why not. */
const told = (reply: { body: object }) => reply.body as Row;
const made = async (d: ReturnType<typeof db>, user = ME) => {
  const reply = await createNegotiation(d.admin, user, { sheet: SHEET });
  assert.equal(reply.status, 201, JSON.stringify(reply));
  return String(told(reply).id);
};

test("the super admin alone negotiates until the owner opens it", async () => {
  const d = db();
  assert.equal(await mayNegotiate(d.admin, ME), true);
  assert.equal(await mayNegotiate(d.admin, OTHER), false);
  assert.equal(await mayNegotiate(d.admin, randomUUID()), false);
});

test("a negotiation is kept as judged, listed without its texts, and is its owner's alone", async () => {
  const d = db();
  const id = await made(d);
  const mine = await readNegotiation(d.admin, ME, id);
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body, { id, sheet: SHEET, rev: 1, rounds: [], running: null, nextRound: 1 });
  assert.equal((await readNegotiation(d.admin, OTHER, id)).status, 404);
  assert.deepEqual((await listNegotiations(d.admin, ME)).body, {
    negotiations: [{ id, party: "العميل", other: "المورّد", contract_type: "", updatedAt: "2026-12-22T00:00:00Z", open: 1, agreed: 0, total: 1 }],
  });
  assert.deepEqual((await listNegotiations(d.admin, OTHER)).body, { negotiations: [] });
  const bad = await createNegotiation(d.admin, ME, { sheet: { ...SHEET, party: "" } });
  assert.equal(bad.status, 422);
  assert.equal(d.tables.contract_negotiations.length, 1);
});

test("an account keeps so many and no more", async () => {
  const d = db();
  for (let n = 0; n < NEGOTIATIONS_MAX; n += 1) await made(d);
  const over = await createNegotiation(d.admin, ME, { sheet: SHEET });
  assert.deepEqual([over.status, told(over).error], [409, STORE_COPY.full]);
  await made(d, OTHER);
});

test("a write names the version it was made on: an older one changes nothing", async () => {
  const d = db();
  const id = await made(d);
  const next = { ...SHEET, mandate: "حتى سنة" };
  const saved = await saveNegotiation(d.admin, ME, id, { sheet: next, rev: 1 });
  assert.deepEqual([saved.status, told(saved).rev], [200, 2]);
  const stale = await saveNegotiation(d.admin, ME, id, { sheet: SHEET, rev: 1 });
  assert.deepEqual([stale.status, told(stale).code], [409, "stale"]);
  assert.equal((d.tables.contract_negotiations[0].sheet as Sheet).mandate, "حتى سنة");
  const gone = await saveNegotiation(d.admin, OTHER, id, { sheet: SHEET, rev: 2 });
  assert.deepEqual([gone.status, told(gone).error, told(gone).code], [404, STORE_COPY.gone, "stale"], "another's, or one deleted in another window: the page is to be loaded again");
  assert.equal((await saveNegotiation(d.admin, ME, id, { sheet: SHEET, rev: "2" })).status, 422);
  assert.equal((await saveNegotiation(d.admin, ME, id, { sheet: { ...next, issues: [{}] }, rev: 2 })).status, 422);
});

test("the page opens with every finished round, what each was asked, and the one at work", async () => {
  const d = db();
  const id = await made(d);
  const first = d.round(id, 1);
  const second = d.round(id, 2, "running");
  d.round(id, 2, "failed");
  d.round(randomUUID(), 1);
  const body = told(await readNegotiation(d.admin, ME, id));
  assert.deepEqual(body.rounds, [{ runId: first.id, round: 1, asked: [{ id: "a", title: "السقف", theirs: "شهران" }], output: first.output, citations: [] }]);
  assert.deepEqual(body.running, { runId: second.id, round: 2 });
  assert.equal(body.nextRound, 2, "a failed round is asked again");
});

test("deleting takes the sheet and the words of its rounds, and waits for one at work", async () => {
  const d = db();
  const id = await made(d);
  const run = d.round(id, 1);
  const working = d.round(id, 2, "running");
  const busy = await deleteNegotiation(d.admin, ME, id);
  assert.deepEqual([busy.status, told(busy).error, d.tables.contract_negotiations.length], [409, STORE_COPY.working, 1]);
  working.status = "succeeded";
  assert.equal((await deleteNegotiation(d.admin, OTHER, id)).status, 404);
  assert.equal(run.user_hidden_at, null);
  assert.equal((await deleteNegotiation(d.admin, ME, id)).status, 200);
  assert.equal(d.tables.contract_negotiations.length, 0);
  assert.ok([run, working].every((r) => r.user_hidden_at && r.input === null && r.output === null));
});

test("from the history the sheet goes with the runs; a sheet already gone, or no table yet, is no error", async () => {
  const d = db();
  const id = await made(d);
  assert.equal(await deleteSheet(d.admin, OTHER, id), true);
  assert.equal(d.tables.contract_negotiations.length, 1, "another's stays");
  assert.equal(await deleteSheet(d.admin, ME, id), true);
  assert.equal(d.tables.contract_negotiations.length, 0);
  assert.equal(await deleteSheet(db({ contract_negotiations: { code: "42P01" } }).admin, ME, id), true);
  assert.equal(await deleteSheet(db({ contract_negotiations: { code: "57014" } }).admin, ME, id), false);
});

test("before the table exists the page is told so; a database that does not answer is another matter", async () => {
  for (const [code, status, error] of [["PGRST205", 503, STORE_COPY.notReady], ["42P01", 503, STORE_COPY.notReady], ["57014", 503, STORE_COPY.loadFailed]] as const) {
    const { admin } = db({ contract_negotiations: { code } });
    const replies = await Promise.all([listNegotiations(admin, ME), readNegotiation(admin, ME, randomUUID())]);
    for (const r of replies) assert.deepEqual([r.status, told(r).error], [status, error], code);
  }
  const { admin } = db({ contract_negotiations: { code: "57014" } });
  assert.equal(told(await createNegotiation(admin, ME, { sheet: SHEET })).error, STORE_COPY.saveFailed);
  assert.equal(told(await saveNegotiation(admin, ME, randomUUID(), { sheet: SHEET, rev: 1 })).error, STORE_COPY.saveFailed);
});

test("rounds that cannot be read are never shown as none: he would be asked to pay for the first again", async () => {
  const d = db({ ai_runs: { code: "57014" } });
  const id = await made(d);
  assert.equal((await readNegotiation(d.admin, ME, id)).status, 503);
});

// ── the routes in front of it, run as they are ───────────────────────────────

const at = (path: string) => `https://nezamy.test/api/v1/ai/${path}`;
/** The real handlers, signed in as `user`, over `d`. */
async function routes(d: ReturnType<typeof db>, user: string | null) {
  const [all, one, history] = [
    await loadRoute("app/api/v1/ai/negotiations/route.ts"), await loadRoute("app/api/v1/ai/negotiations/[id]/route.ts"), await loadRoute("app/api/v1/ai/history/route.ts"),
  ];
  fakeSupabase(user ? { id: user } : null, () => undefined);
  globalThis.__nzRouteHarness!.service = d.admin;
  return {
    list: () => callRoute(all, "GET", at("negotiations")),
    create: (body: unknown) => callRoute(all, "POST", at("negotiations"), { body }),
    read: (id: string) => callRoute(one, "GET", at(`negotiations/${id}`), { params: { id } }),
    save: (id: string, body: unknown) => callRoute(one, "PUT", at(`negotiations/${id}`), { params: { id }, body }),
    remove: (id: string) => callRoute(one, "DELETE", at(`negotiations/${id}`), { params: { id } }),
    forget: (run: string) => callRoute(history, "DELETE", at(`history?id=${run}`)),
  };
}

test("the routes: created, listed, read, saved at its version and deleted", async () => {
  const d = db();
  const api = await routes(d, ME);
  const created = await api.create({ sheet: SHEET });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = String(created.body.id);
  assert.equal((await api.list()).body.negotiations instanceof Array, true);
  assert.deepEqual((await api.read(id.toUpperCase())).body.sheet, SHEET);
  assert.deepEqual(await api.save(id, { sheet: SHEET, rev: 1 }), { status: 200, body: { rev: 2 } });
  assert.equal((await api.save(id, { sheet: SHEET, rev: 1 })).status, 409);
  assert.deepEqual(await api.remove(id), { status: 200, body: { ok: true } });
  assert.equal((await api.read(id)).status, 404);
  assert.equal((await api.read("not-an-id")).status, 404);
});

test("the routes: no session is 401, and an account that may not negotiate gets the 404 of a page that is not there", async () => {
  const d = db();
  const id = await made(d);
  for (const [user, status] of [[null, 401], [OTHER, 404]] as const) {
    const api = await routes(d, user);
    for (const reply of [await api.list(), await api.create({ sheet: SHEET }), await api.read(id), await api.save(id, { sheet: SHEET, rev: 1 }), await api.remove(id)]) {
      assert.equal(reply.status, status);
      assert.ok(reply.body.error);
    }
  }
  assert.deepEqual([d.tables.contract_negotiations.length, d.tables.contract_negotiations[0].rev], [1, 1]);
});

test("a negotiation deleted from «سجلّي» goes whole: its sheet and every round, none while one is at work, none of another's", async () => {
  const d = db();
  const id = await made(d);
  const elsewhere = await made(d);
  const [first, second, other] = [d.round(id, 1), d.round(id, 2, "running"), d.round(elsewhere, 1)];
  const api = await routes(d, ME);
  const busy = await api.forget(String(first.id));
  assert.deepEqual([busy.status, busy.body.error, d.tables.contract_negotiations.length], [409, STORE_COPY.working, 2]);
  second.status = "succeeded";
  assert.equal((await (await routes(d, OTHER)).forget(String(first.id))).status, 404);
  assert.equal(d.tables.contract_negotiations.length, 2);
  assert.equal((await (await routes(d, ME)).forget(String(first.id))).status, 200);
  assert.deepEqual(d.tables.contract_negotiations.map((n) => n.id), [elsewhere]);
  assert.deepEqual([first, second, other].map((r) => r.input === null), [true, true, false]);
});
