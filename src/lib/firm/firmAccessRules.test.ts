/**
 * firmAccessRules.test.ts — profile review 2026-12-10, items B-09 and B-10.
 *
 * B-09  the roles screen states the rules the server applies:
 *       - «دعوة أعضاء جدد»: the managing partner (link and e-mail) and the HR
 *         manager (e-mail, below the senior roles) — the members route's rule;
 *       - a team-management row (change a role, suspend, remove): the same two;
 *       - «صفحة قضايا المكتب»: whether the role opens the cases page at all,
 *         beside «قضايا المكتب» (which rows it may read).
 * B-10  the firm layout's access badges come from the route rules and the case
 *       scope, not from the demo role table; the «التحليلات» badge is gone.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/firm/firmAccessRules.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRM_ROLE_ORDER, firmAccessBadgesByRole, firmRoleRules } from "./firmRoleRules.ts";
import { getFirmRouteDecision } from "../../constants/entityRouteAccess.ts";
import { DEFAULT_FIRM_CASE_SCOPE, firmRoleSeesAssignedCasesOnly, parseFirmCaseScope } from "./firmCaseScope.ts";
import { FIRM_TEAM_MANAGE_ROLES, teamMemberWriteRefusal } from "../auth/firmMembershipAccess.ts";

const rule = (role: string, key: string) => firmRoleRules(role).find((r) => r.key === key);

test("B-09: the invite row is the e-mail rule (managing partner, HR manager) — the link rule stays the managing partner's", () => {
  for (const role of FIRM_ROLE_ORDER) {
    const caller = { isOwner: false, role };
    const canInviteSomeone = teamMemberWriteRefusal({ caller, callerUserId: "c", target: null, newRole: "lawyer" }) === null;
    assert.equal(rule(role, "invite")?.allowed, canInviteSomeone, role);
  }
  assert.equal(rule("managing_partner", "invite")?.note, undefined);
  // HR may not invite a partner, finance manager or HR manager (the database's rule).
  assert.equal(teamMemberWriteRefusal({ caller: { isOwner: false, role: "hr_manager" }, callerUserId: "c", target: null, newRole: "partner" }) !== null, true);
  assert.match(rule("hr_manager", "invite")?.note ?? "", /بالبريد/);
  assert.match(rule("hr_manager", "invite")?.note ?? "", /الشريك والمدير المالي ومدير الموارد البشرية/);
});

test("B-09: a team-management row for the roles that change, suspend and remove members", () => {
  for (const role of FIRM_ROLE_ORDER) {
    assert.equal(rule(role, "teamManage")?.allowed, FIRM_TEAM_MANAGE_ROLES.has(role), role);
  }
  assert.match(rule("hr_manager", "teamManage")?.note ?? "", /الشريك المدير/);
  assert.equal(rule("managing_partner", "teamManage")?.note, undefined);
});

test("B-09: «صفحة قضايا المكتب» says whether the role opens the cases page; the assigned-only note is unchanged", () => {
  for (const role of FIRM_ROLE_ORDER) {
    assert.equal(rule(role, "casesPage")?.allowed, getFirmRouteDecision("/dashboard/firm/cases", role).allowed, role);
  }
  // The trainee and the office administrator read their assigned cases elsewhere, not on that page.
  assert.equal(rule("trainee", "cases")?.note, "المسندة إليه فقط");
  assert.equal(rule("trainee", "casesPage")?.allowed, false);
  assert.equal(rule("legal_secretary", "casesPage")?.allowed, true);
  // The managing partner (and so the owner) still holds every rule.
  for (const r of firmRoleRules("managing_partner")) assert.equal(r.allowed, true, r.key);
});

test("B-10: every badge is the route rule and the case scope, for every role and either scope", () => {
  const off = parseFirmCaseScope({ assigned_only_roles: [], finance_manager_no_cases: false });
  for (const scope of [DEFAULT_FIRM_CASE_SCOPE, off]) {
    const byRole = firmAccessBadgesByRole(scope);
    for (const role of FIRM_ROLE_ORDER) {
      const badges = Object.fromEntries(byRole[role].map((b) => [b.key, b.allowed]));
      const casesPage = getFirmRouteDecision("/dashboard/firm/cases", role).allowed;
      assert.deepEqual(Object.keys(badges), ["finance", "allCases", "addCase"], role);
      assert.equal(badges.finance, getFirmRouteDecision("/dashboard/firm/finance", role).allowed, `${role} finance`);
      // «كل القضايا»: the cases page, and not limited to assigned cases under this scope.
      assert.equal(badges.allCases, casesPage && !firmRoleSeesAssignedCasesOnly(role, scope), `${role} all cases`);
      assert.equal(badges.allCases, firmRoleRules(role, scope).find((r) => r.key === "cases")?.note === "كل قضايا المكتب", `${role} matches the roles screen`);
      // «قضية جديدة» is on the cases page for whoever opens it.
      assert.equal(badges.addCase, casesPage, `${role} add case`);
    }
  }
  const d = firmAccessBadgesByRole(DEFAULT_FIRM_CASE_SCOPE);
  const of = (role: string, key: string) => d[role].find((b) => b.key === key)?.allowed;
  assert.equal(of("partner", "finance"), true, "the partner opens /finance");
  assert.equal(of("senior_lawyer", "finance"), false);
  assert.equal(of("office_admin", "allCases"), false, "/cases refuses the office administrator");
  assert.equal(of("legal_secretary", "allCases"), false, "assigned only");
  assert.equal(of("lawyer", "allCases"), true);
  assert.equal(of("legal_secretary", "addCase"), true);
});

test("B-10: the layout draws those badges, reads the case scope, and has no analytics badge", () => {
  const layout = readFileSync(new URL("../../app/dashboard/firm/layout.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(layout, /const caseScope = useFirmCaseScope\(\);/);
  assert.match(layout, /const accessBadges = useMemo\(\(\) => firmAccessBadgesByRole\(caseScope\), \[caseScope\]\);/);
  assert.match(layout, /\(accessBadges\[effectiveRole\] \?\? \[\]\)\.map\(/);
  assert.doesNotMatch(layout, /roleConfig\.can\.(viewFinancials|viewAllCases|viewAnalytics|addNewCase)/);
  assert.doesNotMatch(layout, /"التحليلات"|"Analytics"/);
  // Quick add keeps the session role's own switch.
  assert.match(layout, /canAddCase=\{sessionRoleConfig\.can\.addNewCase\}/);
});
