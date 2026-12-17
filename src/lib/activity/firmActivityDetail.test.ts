/**
 * firmActivityDetail.test.ts — owner v9 (16 Dec 2026), rule ح٨.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/activity/firmActivityDetail.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FIRM_ACTIVITY_CASE_ROLES, FIRM_ACTIVITY_FULL_ROLES, maskedActivityTitle, seesActivityDetail, showsActivityLine,
} from "./firmActivityDetail.ts";
import { FIRM_ACTIVITY_PAGE_ROLES, FIRM_ROUTE_RULES } from "../../constants/entityRouteAccess.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const HR = "hr";
const onCase = { kind: "hearing.created", case_request_id: "case-1", actor_user_id: "lawyer", owner_user_id: "lawyer" };
const noCase = { ...onCase, case_request_id: null };
const reader = (role: string | null, cases: string[] = [], over = {}) => ({ uid: HR, isOwner: false, role, readableCaseIds: new Set(cases), ...over });

test("the HR manager reads no case secret: the fact only", () => {
  assert.equal(seesActivityDetail(reader("hr_manager"), onCase), false);
  assert.equal(seesActivityDetail(reader("hr_manager"), noCase), false, "a colleague's line on no case");
  assert.equal(seesActivityDetail(reader("hr_manager"), { ...noCase, actor_user_id: HR }), true, "his own line");
  assert.equal(seesActivityDetail(reader("hr_manager", ["case-1"]), onCase), true, "a case assigned to him");
});

test("the managers of the cases read everything; the lawyers what they can open; an unknown role nothing", () => {
  for (const role of FIRM_ACTIVITY_FULL_ROLES) assert.equal(seesActivityDetail(reader(role), noCase), true, role);
  assert.equal(seesActivityDetail(reader("trainee", [], { isOwner: true }), noCase), true, "the firm account");
  for (const role of FIRM_ACTIVITY_CASE_ROLES) {
    assert.equal(seesActivityDetail(reader(role, ["case-1"]), onCase), true, role);
    assert.equal(seesActivityDetail(reader(role), onCase), false, `${role}: a case he cannot open`);
    assert.equal(seesActivityDetail(reader(role, ["case-1"]), noCase), false, `${role}: a colleague's own item`);
  }
  for (const role of ["office_admin", "compliance_manager", "legal_secretary", "trainee", "finance_manager"]) {
    assert.equal(seesActivityDetail(reader(role), onCase), false, role);
  }
  assert.equal(seesActivityDetail(reader(null, ["case-1"]), onCase), false, "no membership read: nothing");
  assert.equal(seesActivityDetail(reader("partner", [], { uid: "" }), onCase), false, "no user");
});

test("a masked line names the kind of work and nothing else", () => {
  assert.equal(maskedActivityTitle("hearing.status_changed"), "نشاط على جلسة");
  assert.equal(maskedActivityTitle("case_stage.outcome_recorded"), "نشاط على مرحلة قضية");
  assert.equal(maskedActivityTitle("payment.created"), "نشاط مسجَّل", "money is not even named");
  assert.equal(maskedActivityTitle("whatever"), "نشاط مسجَّل");
});

test("the page, its menu and its API let in the same roles", () => {
  const rule = FIRM_ROUTE_RULES.find((r) => r.path === "/dashboard/firm/activity");
  assert.deepEqual([...(rule?.allowedRoles ?? [])], [...FIRM_ACTIVITY_PAGE_ROLES]);
  assert.ok((FIRM_ACTIVITY_PAGE_ROLES as readonly string[]).includes("hr_manager"));
  const route = read("src/app/api/v1/firm/activity/route.ts");
  assert.match(route, /FIRM_ACTIVITY_PAGE_ROLES as readonly string\[\]\)\.includes\(callerFirm\.role\)/);
});

test("both routes decide per line, and a line without details carries no title and no link", () => {
  const firm = read("src/app/api/v1/firm/activity/route.ts");
  assert.ok(firm.includes("seesActivityDetail(") && firm.includes("maskedActivityTitle(row.kind)"));
  assert.ok(firm.includes('.select("id, is_restricted, type")'), "restricted cases and consultations are left out of the masked lines");
  const office = read("src/app/api/v1/lawyer/activity/office/route.ts");
  assert.ok(office.includes("seesActivityDetail("));
});

test("the database holds the same role lists (20270119_21)", () => {
  const sql = read("supabase/migrations/20270119_21_firm_activity_by_role.sql");
  const list = (roles: readonly string[]) => `array[${roles.map((r) => `'${r}'`).join(", ")}]`;
  assert.ok(sql.includes(list(FIRM_ACTIVITY_FULL_ROLES)));
  assert.ok(sql.includes(list(FIRM_ACTIVITY_CASE_ROLES)));
});

test("after review: a masked line is shown only on a case the reader may open", () => {
  const readable = new Set(["open"]);
  const closed = new Set(["secret"]);
  const hr = { uid: "hr", isOwner: false, role: "hr_manager", readableCaseIds: readable };
  const pm = { uid: "pm", isOwner: false, role: "managing_partner", readableCaseIds: readable };
  const line = (c: string | null, actor = "x") => ({ kind: "hearing.created", case_request_id: c, actor_user_id: actor });
  assert.equal(showsActivityLine(hr, line("other"), closed), false, "a case he cannot open: not even the fact");
  assert.equal(showsActivityLine(hr, line("open"), closed), true);
  assert.equal(showsActivityLine(hr, line(null), closed), true, "a line on no case");
  assert.equal(showsActivityLine(hr, line("other", "hr"), closed), true, "his own line");
  assert.equal(showsActivityLine(pm, line("other"), closed), true, "the managers see the firm's cases");
  assert.equal(showsActivityLine(pm, line("secret"), closed), false, "a restricted case or a colleague's consultation: nobody");
  assert.equal(showsActivityLine({ ...hr, isOwner: true, role: null }, line("other"), closed), true, "the firm account");
  const route = read("src/app/api/v1/firm/activity/route.ts");
  assert.ok(route.includes("showsActivityLine(reader, row, closed)"));
});
