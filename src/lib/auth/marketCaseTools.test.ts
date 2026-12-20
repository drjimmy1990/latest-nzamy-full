/**
 * marketCaseTools.test.ts — L20-06 (owner ٢٤٩, 28 Nov 2026): an unsubscribed
 * lawyer runs the tools of a market case assigned to him (stages, hearings,
 * notes, board, map, delivery to the client) without «إدارة المكتب»; every
 * other office feature stays locked.
 *
 * The decision (officePages.ts marketCasesExempt / marketCaseExemption) is
 * tested with fakes; the routes import next/server and a Supabase session, so
 * their wiring is pinned by source assertions (the codebase pattern).
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/marketCaseTools.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OFFICE_MARKET_CASE_TOOLS_NOTE_AR, marketCaseExemption, marketCasesExempt } from "./officePages.ts";
import { officeLockContinue } from "../../constants/navigation.officeLock.ts";

const repo = process.cwd();
const read = (rel: string) => readFileSync(join(repo, rel), "utf8").replace(/\r\n/g, "\n");
const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const ME = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

const market = { id: "case-m", assigned_to: ME, requester_user_id: CLIENT };
const selfFiled = { id: "case-s", assigned_to: ME, requester_user_id: ME };
const noRequester = { id: "case-n", assigned_to: ME, requester_user_id: null };
const someoneElses = { id: "case-o", assigned_to: OTHER, requester_user_id: CLIENT };
const ROWS = [market, selfFiled, noRequester, someoneElses];

test("marketCasesExempt: only a case he is assigned and someone else filed; every id must qualify", () => {
  assert.equal(marketCasesExempt(ROWS, ["case-m"], ME), true, "a market case assigned to him");
  assert.equal(marketCasesExempt(ROWS, ["case-s"], ME), false, "a case he filed himself (office)");
  assert.equal(marketCasesExempt(ROWS, ["case-n"], ME), false, "no requester (a lawyer-made case)");
  assert.equal(marketCasesExempt(ROWS, ["case-o"], ME), false, "someone else's case");
  assert.equal(marketCasesExempt(ROWS, ["case-x"], ME), false, "a case the server could not read");
  assert.equal(marketCasesExempt(ROWS, ["case-m", "case-s"], ME), false, "moving a hearing to a non-market case");
  assert.equal(marketCasesExempt(ROWS, ["case-m", "case-m"], ME), true);
  assert.equal(marketCasesExempt(ROWS, [], ME), false, "no case at all");
  assert.equal(marketCasesExempt(ROWS, [null], ME), false, "a hearing linked to no case");
  assert.equal(marketCasesExempt(ROWS, [""], ME), false);
  assert.equal(marketCasesExempt(ROWS, ["case-m"], ""), false, "no user");
  assert.equal(marketCasesExempt(null, ["case-m"], ME), false);
});

function reader(rows: typeof ROWS | null, failed = false) {
  const calls: string[][] = [];
  return {
    calls,
    fn: async (ids: string[]) => {
      calls.push(ids);
      return { rows, failed };
    },
  };
}

test("marketCaseExemption: lifts a 403 only for his market case; a 503 and an empty id are never read", async () => {
  const r = reader(ROWS);
  assert.equal(await marketCaseExemption(null, ["case-m"], ME, r.fn), "go", "not locked: nothing to lift");
  assert.equal(r.calls.length, 0, "nothing read when not locked");
  assert.equal(await marketCaseExemption(403, ["case-m"], ME, r.fn), "go");
  assert.equal(await marketCaseExemption(403, ["case-s"], ME, r.fn), "keep");
  assert.equal(await marketCaseExemption(403, ["case-o"], ME, r.fn), "keep");
  assert.equal(r.calls.length, 3);
  assert.equal(await marketCaseExemption(503, ["case-m"], ME, r.fn), "keep", "a failed plan check stays a 503");
  assert.equal(await marketCaseExemption(403, [null], ME, r.fn), "keep");
  assert.equal(await marketCaseExemption(403, ["case-m", null], ME, r.fn), "keep", "unlinking keeps the lock");
  assert.equal(r.calls.length, 3, "none of those read anything");
  assert.equal(await marketCaseExemption(403, ["case-m"], ME, reader(null, true).fn), "unavailable", "a failed read: fail closed");
  const thrower = async () => {
    throw new Error("network");
  };
  assert.equal(await marketCaseExemption(403, ["case-m"], ME, thrower), "unavailable");
  // negative control: the same market case for ANOTHER lawyer stays locked
  assert.equal(await marketCaseExemption(403, ["case-m"], OTHER, reader(ROWS).fn), "keep");
});

// ─── wiring ──────────────────────────────────────────────────────────────────

const EXEMPT: Array<[string, string[]]> = [
  ["src/app/api/v1/lawyer/case-stages/[caseId]/route.ts", ["POST", "PATCH"]],
  ["src/app/api/v1/lawyer/case-board/[caseId]/route.ts", ["PUT"]],
  ["src/app/api/v1/lawyer/case-graph/[caseId]/route.ts", ["PUT"]],
  ["src/app/api/v1/lawyer/case-graph/[caseId]/boards/route.ts", ["POST"]],
  ["src/app/api/v1/lawyer/case-graph/[caseId]/boards/[boardId]/route.ts", ["PUT", "PATCH"]],
];

function handler(src: string, method: string): string {
  const at = src.indexOf(`export async function ${method}(`);
  assert.ok(at >= 0, `no ${method}`);
  const next = src.indexOf("export async function ", at + 10);
  return src.slice(at, next < 0 ? undefined : next);
}

test("L20-06: the case tools wrap the office gate with the market-case exemption, on the path's case id, before any write", () => {
  for (const [rel, methods] of EXEMPT) {
    const src = code(rel);
    assert.match(src, /import \{ officePlanRefusal, officeRefusalUnlessMarketCase(, officeScopeRefusal)?(, privateRowRefusal)? \} from "@\/lib\/auth\/assertOfficePlan";/, rel);
    for (const m of methods) {
      const h = handler(src, m);
      assert.match(
        h,
        /const officeLocked = await officeRefusalUnlessMarketCase\(\s*await officePlanRefusal\([\w.]+, "cases", [\w.]+\.userType\),\s*[\w.]+\.supabase, [\w.]+\.user\.id, \[(\(await context\.params\)\.caseId|o\.caseId)\]\);\s*if \(officeLocked\) return officeLocked;/,
        `${rel} ${m}`,
      );
      const gate = h.indexOf("officeRefusalUnlessMarketCase(");
      const write = h.search(/\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(/);
      assert.ok(write < 0 || gate < write, `${rel} ${m}: the gate runs after a write`);
    }
  }
});

test("L20-06: hearings — only a hearing of his market case, kept to himself; the PATCH checks the case it is on and the one it moves to", () => {
  const post = handler(code("src/app/api/v1/lawyer/hearings/route.ts"), "POST");
  const block = post.indexOf("if (planLocked) {");
  assert.ok(block > 0);
  const b = post.slice(block, block + 600);
  assert.match(b, /assigneeUserId === undefined \|\| assigneeUserId === null \|\| assigneeUserId === "" \|\| assigneeUserId === user\.id/);
  assert.match(b, /officeRefusalUnlessMarketCase\(planLocked, supabase, user\.id, \[typeof caseRequestId === "string" \? caseRequestId\.trim\(\) : null\]\)/);
  assert.match(b, /: planLocked;\s*if \(locked\) return locked;/);
  assert.ok(block < post.search(/\.insert\(/), "decided before the insert");

  const patch = handler(code("src/app/api/v1/lawyer/hearings/[id]/route.ts"), "PATCH");
  const p = patch.indexOf("if (planLocked) {");
  assert.ok(p > 0);
  const pb = patch.slice(p, p + 700);
  assert.match(pb, /if \(typeof assigneeField === "string" && assigneeField !== "" && assigneeField !== user\.id\) return planLocked;/);
  assert.match(pb, /const caseIds: Array<string \| null> = \[current\.case_request_id \?\? null\];/);
  assert.match(pb, /if \(change\.caseRequestId !== undefined\) caseIds\.push\(change\.caseRequestId\);/);
  assert.match(pb, /officeRefusalUnlessMarketCase\(planLocked, supabase, user\.id, caseIds\)/);
  assert.ok(p < patch.search(/\.update\(/), "decided before the update");
  assert.ok(patch.indexOf("const planLocked = await officePlanRefusal(auth.supabase, \"hearings\", auth.userType);") > 0);
});

test("L20-06: everything outside the market stays locked — the other office writes never call the exemption", () => {
  for (const rel of [
    "src/app/api/v1/lawyer/deadlines/route.ts",
    "src/app/api/v1/lawyer/tasks/route.ts",
    "src/app/api/v1/cases/[id]/team/route.ts",
    "src/app/api/v1/cases/[id]/restriction/route.ts",
    "src/app/api/v1/lawyer/time-entries/route.ts",
    "src/app/api/v1/lawyer/expenses/route.ts",
    "src/app/api/v1/lawyer/contracts/route.ts",
    "src/app/api/v1/lawyer/clients/[id]/route.ts",
    "src/app/api/v1/lawyer/finance/route.ts",
    "src/app/api/v1/share/route.ts",
  ]) {
    const src = code(rel);
    assert.ok(src.includes("officePlanRefusal("), `${rel} keeps its gate`);
    assert.equal(src.includes("officeRefusalUnlessMarketCase"), false, `${rel} must stay locked`);
  }
});

// Owner v9 (16 Dec 2026), rule ح٤: «يُمنح الحد الأدنى اللازم لمتابعة طلب السوق نفسه فقط
// دون فتح ERP أو قضايا خاصة بلا استحقاق».
test("rule ح٤: converting a market consultation is free — its own lawyer, no firm, the market request; before any write", () => {
  const h = handler(code("src/app/api/v1/lawyer/consultations/[id]/convert/route.ts"), "POST");
  assert.match(h, /if \(officeLocked && officeLocked\.status !== 403\) return officeLocked;/);
  assert.match(
    h,
    /const stillLocked = row\.lawyer_user_id === user\.id && !row\.firm_id\s*\? await officeRefusalUnlessMarketCase\(closed, supabase, user\.id, \[row\.request_id\]\)\s*: closed;\s*if \(stillLocked\) return stillLocked;/,
  );
  assert.ok(h.indexOf("if (stillLocked)") < h.search(/\.update\(|\.insert\(/), "decided before any write");
  assert.match(h, /if \(!row\.converted_case_request_id && !officeLocked\)/, "the free side gets no client card from it");
});

test("rule ح٤: on a market case the free side closes or reopens a deadline — and nothing else of it", () => {
  const h = handler(code("src/app/api/v1/lawyer/deadlines/[id]/route.ts"), "PATCH");
  assert.match(h, /if \(officeLocked && officeLocked\.status !== 403\) return officeLocked;/);
  assert.match(h, /const statusOnly = typeof body\.status === "string" && Object\.keys\(body\)\.every\(\(k\) => k === "status" \|\| k === "reason"\);/);
  assert.match(
    h,
    /const stillLocked = statusOnly && existing\.owner_user_id === user\.id\s*\? await officeRefusalUnlessMarketCase\(officeLocked, supabase, user\.id, \[existing\.case_request_id\]\)\s*: officeLocked;\s*if \(stillLocked\) return stillLocked;/,
  );
  assert.ok(h.indexOf("if (stillLocked)") < h.search(/\.update\(/), "decided before the write");
});

test("L20-06: the notes and the delivery to the client were never office-gated (already open for a market case)", () => {
  for (const rel of [
    "src/app/api/v1/cases/[id]/notes/route.ts",
    "src/app/api/v1/cases/[id]/notes/[noteId]/route.ts",
    "src/app/api/v1/cases/[id]/tracking-links/route.ts",
  ]) {
    assert.equal(code(rel).includes("officePlanRefusal("), false, rel);
  }
});

test("L20-06: the case page tells the free side what is open on a market case; the hearings row points to it", () => {
  const page = code("src/app/dashboard/lawyer/cases/[id]/page.tsx");
  const guard = page.indexOf("if ((officeGate.locked || officeGate.pending) && !isMarketClaimedCase(");
  const note = page.indexOf("{officeGate.locked && (");
  assert.ok(guard > 0 && note > guard, "the note is drawn only past the guard (a market case)");
  assert.match(page.slice(note, note + 600), /\{OFFICE_MARKET_CASE_TOOLS_NOTE_AR\}/);
  assert.match(OFFICE_MARKET_CASE_TOOLS_NOTE_AR, /درجات التقاضي والجلسات والملاحظات/);
  assert.match(OFFICE_MARKET_CASE_TOOLS_NOTE_AR, /المهل اليدوية والمهام وفريق القضية والحسابات/);
  assert.doesNotMatch(OFFICE_MARKET_CASE_TOOLS_NOTE_AR, /[0-9٠-٩]/);
  assert.deepEqual(officeLockContinue("/dashboard/lawyer/hearings"), {
    href: "/dashboard/lawyer/cases",
    label: "جلسات قضايا السوق (من صفحة كل قضية)",
  });
  // the diary page itself stays an office page
  assert.equal(officeLockContinue("/dashboard/lawyer/deadlines"), null);
});

test("L20-06: no database guard holds these tables (20261209_91 guards time / expenses / trust / contracts only)", () => {
  const sql = read("supabase/migrations/20261209_91_l19_office_plan_insert_guard.sql");
  for (const t of ["case_stages", "hearings", "case_notes", "canvas_boards", "case_graphs", "case_free_boards"]) {
    assert.doesNotMatch(sql, new RegExp(`on public\\.${t}\\b`), t);
  }
});
