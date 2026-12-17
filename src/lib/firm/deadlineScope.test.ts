/**
 * deadlineScope.test.ts — owner v9 (16 Dec 2026), rules ح٣ and ح٢٣.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/firm/deadlineScope.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEADLINE_MANAGER_ROLES, deadlineClosedBy, managedFirmIds, mayChangeDeadline } from "./deadlineScope.ts";
import { FIRM_ROUTE_RULES } from "../../constants/entityRouteAccess.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SQL = read("../../../supabase/migrations/20270119_23_firm_deadlines_and_court_roles.sql");
const roles = (text: string) => [...text.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };
function fake(tables: Record<string, Answer>, rpc: Answer = { data: false }) {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, ...tables[table] }).then(ok);
      return q;
    },
    rpc: async () => ({ data: null, error: null, ...rpc }),
  } as never;
}
const FIRM = "f1";
const row = { owner_user_id: "L", firm_id: FIRM, case_request_id: "c1", kind: "statutory" };

test("the SQL and the code name the same managers and the same court roles", () => {
  const manager = /function public\.firm_deadline_manager[\s\S]*?m\.role in \(([^)]*)\)/.exec(SQL);
  assert.ok(manager);
  assert.deepEqual(roles(manager[1]), [...DEADLINE_MANAGER_ROLES].sort());
  const court = /function public\.firm_court_role_ok[\s\S]*?m\.role not in \(([^)]*)\)/.exec(SQL);
  assert.ok(court);
  const rule = FIRM_ROUTE_RULES.find((r) => r.path === "/dashboard/firm/hearings");
  assert.deepEqual(roles(court[1]), [...(rule?.allowedRoles ?? [])].sort());
});

test("who manages a firm's deadlines: its account and the managing roles; an unreadable answer manages nothing", async () => {
  assert.deepEqual(await managedFirmIds(fake({ firm_profiles: { data: [{ id: FIRM }] } }), "O"), { ok: true, firmIds: [FIRM] });
  for (const role of DEADLINE_MANAGER_ROLES) {
    assert.deepEqual(await managedFirmIds(fake({ firm_members: { data: [{ firm_id: FIRM, role }] } }), "u"), { ok: true, firmIds: [FIRM] }, role);
  }
  for (const role of ["lawyer", "trainee", "office_admin", "hr_manager", "external_of_counsel"]) {
    assert.deepEqual(await managedFirmIds(fake({ firm_members: { data: [{ firm_id: FIRM, role }] } }), "u"), { ok: true, firmIds: [] }, role);
  }
  assert.deepEqual(await managedFirmIds(fake({ firm_members: { data: null, error: { code: "XX" } } }), "u"), { ok: false, firmIds: [] });
});

test("who changes a firm deadline: its owner, whoever was given its case, a manager", async () => {
  assert.equal(await mayChangeDeadline(fake({}), "L", row), "yes");
  assert.equal(await mayChangeDeadline(fake({}), "M", { ...row, firm_id: null }), "yes", "no firm: RLS alone rules it");
  assert.equal(await mayChangeDeadline(fake({}), "M", { ...row, kind: "contract" }), "yes", "kept by the contract's own page");
  assert.equal(await mayChangeDeadline(fake({}, { data: true }), "T", row), "yes", "the case was given to him");
  assert.equal(await mayChangeDeadline(fake({ firm_members: { data: [{ firm_id: FIRM, role: "partner" }] } }), "PA", row), "yes");
  assert.equal(await mayChangeDeadline(fake({}), "M", row), "no", "a colleague who only opens the case");
  assert.equal(await mayChangeDeadline(fake({ firm_members: { data: [{ firm_id: "f2", role: "partner" }] } }), "P2", row), "no", "a manager of another firm");
  assert.equal(await mayChangeDeadline(fake({}, { data: null, error: { code: "57014" } }), "M", row), "unreadable");
});

test("who closed it: the database's record first, then the history; an open deadline names nobody", () => {
  assert.equal(deadlineClosedBy("done", { status_by: "SL", status_history: [{ to: "done", by: "X" }] }), "SL");
  assert.equal(deadlineClosedBy("done", { status_history: [{ to: "done", by: "A" }, { to: "open", by: "B" }, { to: "done", by: "C" }] }), "C");
  assert.equal(deadlineClosedBy("cancelled", { status_history: [{ to: "done", by: "A" }] }), null);
  assert.equal(deadlineClosedBy("open", { status_by: "SL" }), null);
  assert.equal(deadlineClosedBy("done", null), null);
});

test("the radar asks for «مهلي»; the firm's list is the server's decision; the change is checked before the write", () => {
  const list = read("../../app/api/v1/lawyer/deadlines/route.ts");
  assert.ok(list.includes('supabase.rpc("my_deadlines"'));
  assert.ok(list.includes("managedFirmIds(supabase, user.id)"));
  const one = read("../../app/api/v1/lawyer/deadlines/[id]/route.ts");
  assert.ok(one.indexOf("mayChangeDeadline(supabase, user.id, existing)") > 0);
  assert.ok(one.indexOf("mayChangeDeadline(supabase, user.id, existing)") < one.indexOf(".update(patch)"));
  const panel = read("../../app/dashboard/lawyer/_components/LawyerDeadlinesPanel.tsx");
  assert.ok(panel.includes("مهل المكتب") && panel.includes("مهلي"));
  assert.ok(panel.includes("openRead?.ok && openRead.canSeeFirm") || panel.includes("canSeeFirm &&"));
});

test("after review: the dashboard counts the same «مهلي» as the radar", () => {
  const summary = read("../../app/api/v1/lawyer/dashboard/summary/route.ts");
  const block = summary.slice(summary.indexOf("// 6. Critical deadlines"), summary.indexOf("// 7. CODE-F14"));
  assert.ok(block.includes('supabase.rpc("my_deadlines", {}, { count: "exact" })'), "my_deadlines(), as the radar");
  assert.ok(block.includes('"PGRST202"') && block.includes('"42883"'), "his own alone until the function is there");
});
