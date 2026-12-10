/**
 * sessionMenuAccess.test.ts — profile review 2026-12-10, items G-01, G-11 (= D-08)
 * and B-12: a menu row, a search result or a shortcut is drawn only when the
 * SESSION may open its page — the edge table for the session's own account type
 * (an active membership opening its entity's dashboard), the lawyer-only tools,
 * and the firm / company page guards for the member's role. When the role is
 * unknown the menu takes the guards' own default, never the owner's.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/sessionMenuAccess.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  menuEntityRoles,
  sessionAccessOf,
  sessionMayOpen,
  withSessionMenuRules,
  withSessionShortcuts,
  type SessionAccess,
} from "./sessionMenuAccess.ts";
import { FIRM_ROLE_ALLOWED_HREFS, getSidebarByUserType } from "../../constants/navigation.sidebars.ts";
import { getBusinessRouteDecision, getFirmRouteDecision } from "../../constants/entityRouteAccess.ts";
import { mergeMembershipReads } from "../auth/entityMembership.ts";
import type { SidebarGroup } from "../../constants/navigation.types.ts";
import type { AffiliationRole, BusinessRole } from "../../hooks/useUser.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const hrefs = (groups: SidebarGroup[]) => groups.flatMap((g) => g.items.flatMap((i) => [i, ...(i.children ?? [])])).map((i) => i.href);
const pathOf = (href: string) => href.split(/[?#]/)[0];

const FIRM_ROLES = Object.keys(FIRM_ROLE_ALLOWED_HREFS).filter((r) => r !== "default") as AffiliationRole[];
const BUSINESS_ROLES: BusinessRole[] = ["owner", "legal_manager", "legal_staff", "compliance_officer", "seconded", "department_head", "hr_manager", "finance_manager", "employee"];
/** The five lawyer-and-firm-only AI pages a firm menu can carry (lawyerOnlyTools.ts). */
const LAWYER_ONLY_PATHS = new Set(["/ai/legal-opinion", "/ai/najiz-optimizer", "/ai/wargaming", "/ai/contract-drafter", "/ai/contracts"]);

const firmMenu = (role: AffiliationRole | null, member = role !== null && role !== "managing_partner") =>
  getSidebarByUserType("firm", "full", null, [], null, null, role, false, "SA", null, null, null, member);
const corporateMenu = (role: BusinessRole | null | undefined) =>
  getSidebarByUserType("corporate", "full", null, [], null, role, null, false, null, null, null, null);

// ─── The rule, path by path ──────────────────────────────────────────────────

test("sessionMayOpen: the edge table for the session's own type, membership, lawyer-only tools, the entity guards", () => {
  const individualMember: SessionAccess = { userType: "individual", firmMember: true, firmRole: "partner" };
  assert.equal(sessionMayOpen("/ai/wargaming", individualMember), false, "lawyer-only page, individual session");
  assert.equal(sessionMayOpen("/ai/legal-opinion?type=letter&style=short", individualMember), false, "query does not hide the path");
  assert.equal(sessionMayOpen("/ai/draft?tab=review", individualMember), false, "lawyer-only tab");
  assert.equal(sessionMayOpen("/ai/draft", individualMember), true);
  assert.equal(sessionMayOpen("/dashboard/firm/cases", individualMember), true, "membership opens the firm dashboard");
  assert.equal(sessionMayOpen("/dashboard/firm/cases", { userType: "individual", firmMember: false, firmRole: "partner" }), false);
  assert.equal(sessionMayOpen("/ai/wargaming", { userType: "lawyer", firmMember: true, firmRole: "lawyer" }), true);
  assert.equal(sessionMayOpen("/ai/wargaming", { userType: "firm", firmRole: "managing_partner" }), true);

  // The firm page guard reads the member's role; no role known = every firm page refused.
  assert.equal(sessionMayOpen("/dashboard/firm/team/workload", { userType: "firm", firmRole: "partner" }), false);
  assert.equal(sessionMayOpen("/dashboard/firm/team/workload", { userType: "firm", firmRole: "managing_partner" }), true);
  assert.equal(sessionMayOpen("/dashboard/firm", { userType: "firm", firmRole: null }), false);

  // The company guard defaults to employee, as EntityRouteGuard does.
  assert.equal(sessionMayOpen("/dashboard/business/cases", { userType: "corporate", businessRole: null }), false);
  assert.equal(sessionMayOpen("/dashboard/business/cases", { userType: "corporate", businessRole: "owner" }), true);
  assert.equal(sessionMayOpen("/dashboard/client/services", { userType: "lawyer", businessMember: true, businessRole: "employee" }), true, "shared intake via membership");
  assert.equal(sessionMayOpen("/ai/corp/hr", { userType: "individual", businessMember: true, businessRole: "hr_manager" }), false, "company tools are the corporate type's");

  // The admin is answered first; external and anchor links are never refused.
  assert.equal(sessionMayOpen("/dashboard/firm/team/workload", { userType: "admin" }), true);
  assert.equal(sessionMayOpen("https://example.com", { userType: "individual" }), true);
  assert.equal(sessionMayOpen("#top", { userType: "individual" }), true);
});

test("sessionAccessOf reads the firm role exactly as EntityRouteGuard does", () => {
  assert.deepEqual(
    sessionAccessOf({ userType: "individual", affiliation: { entityType: "firm", role: "partner" }, firmMembership: { role: "partner" } }),
    { userType: "individual", firmMember: true, businessMember: false, firmRole: "partner", businessRole: null },
  );
  assert.deepEqual(
    sessionAccessOf({ userType: "corporate", businessRole: "hr_manager", businessMembership: { role: "hr_manager" } }),
    { userType: "corporate", firmMember: false, businessMember: true, firmRole: null, businessRole: "hr_manager" },
  );
  assert.equal(sessionAccessOf({ userType: "lawyer", affiliation: { entityType: "corporate", role: "lawyer" } }).firmRole, null);
});

test("an owned firm and an owned company reach the rule as managing partner and owner (the session's own shape)", () => {
  const none = { failed: false, summary: null };
  const merged = mergeMembershipReads({
    firmMember: none,
    ownedFirm: { failed: false, summary: { entityId: "f1", entityName: "مكتب", role: "managing_partner" } },
    businessMember: none,
    ownedBusiness: { failed: false, summary: { entityId: "b1", entityName: "شركة", role: "owner" } },
  });
  assert.equal(merged.status, "found");
  const memberships = merged.status === "found" ? merged.memberships : {};
  // userSession.ts builds affiliation and businessRole from these reads, as pinned below.
  const session = sessionAccessOf({
    userType: "firm",
    affiliation: memberships.firm ? { entityType: "firm", role: memberships.firm.role } : undefined,
    firmMembership: memberships.firm,
    businessRole: memberships.business?.role,
    businessMembership: memberships.business,
  });
  assert.equal(session.firmRole, "managing_partner");
  assert.equal(session.businessRole, "owner");
  const owner = firmMenu("managing_partner", false);
  assert.deepEqual(withSessionMenuRules(owner, session), owner, "the firm owner's menu is whole");
  assert.deepEqual(menuEntityRoles("firm", session.businessRole, session.firmRole), { businessRole: "owner", firmRole: "managing_partner" });

  const builder = read("../../hooks/userSession.ts");
  assert.match(builder, /affiliation: memberships\.firm\s*\?\s*\{\s*entityName: memberships\.firm\.entityName,\s*entityType: "firm",\s*role: memberships\.firm\.role as AffiliationRole,/);
  assert.match(builder, /businessRole: memberships\.business\?\.role as BusinessRole \| undefined,/);
  assert.match(builder, /role: "managing_partner",/);
  assert.match(builder, /role: "owner",/);
});

// ─── G-01: the firm menu drawn for each kind of session ──────────────────────

test("G-01: an individual firm member's menu has no lawyer-only tool and keeps every firm row, for every role", () => {
  for (const role of FIRM_ROLES) {
    const menu = firmMenu(role);
    const drawn = hrefs(withSessionMenuRules(menu, { userType: "individual", firmMember: true, firmRole: role }));
    const expected = hrefs(menu).filter((h) => !LAWYER_ONLY_PATHS.has(pathOf(h)));
    assert.deepEqual(drawn, expected, role);
    assert.ok(drawn.includes("/dashboard/firm"), `${role}: the firm home stays`);
  }
  // Pinned for two roles, so a change in the lists themselves is seen here too.
  assert.deepEqual(hrefs(withSessionMenuRules(firmMenu("lawyer"), { userType: "individual", firmMember: true, firmRole: "lawyer" })), [
    "/dashboard/firm", "/dashboard/firm/cases", "/dashboard/firm/graph", "/dashboard/firm/hearings", "/dashboard/firm/contracts",
    "/dashboard/firm/clients", "/dashboard/firm/consultations", "/ai/analyze", "/ai/draft", "/ai/procedures", "/ai/fee-calculator",
    "/dashboard/firm/circuits-emails", "/blog", "/laws", "/notifications", "/settings",
  ]);
  const partner = hrefs(withSessionMenuRules(firmMenu("partner"), { userType: "individual", firmMember: true, firmRole: "partner" }));
  for (const gone of LAWYER_ONLY_PATHS) assert.equal(partner.some((h) => pathOf(h) === gone), false, gone);
});

test("G-01: a lawyer member's and the firm owner's menus are unchanged", () => {
  for (const role of FIRM_ROLES) {
    const menu = firmMenu(role);
    assert.deepEqual(withSessionMenuRules(menu, { userType: "lawyer", firmMember: true, firmRole: role }), menu, role);
  }
  const owner = firmMenu("managing_partner", false);
  assert.deepEqual(withSessionMenuRules(owner, { userType: "firm", firmMember: true, firmRole: "managing_partner" }), owner);
  assert.deepEqual(withSessionMenuRules(firmMenu(null), { userType: "admin" }), firmMenu(null), "the admin's view");
});

test("G-01: every known firm and company role's own menu has no row its page guard refuses (the filter is a no-op there)", () => {
  for (const role of FIRM_ROLES) {
    const menu = firmMenu(role);
    for (const h of hrefs(menu)) if (h.startsWith("/dashboard/firm")) assert.ok(getFirmRouteDecision(h, role).allowed, `${role} ${h}`);
    assert.deepEqual(withSessionMenuRules(menu, { userType: "firm", firmMember: true, firmRole: role }), menu, role);
  }
  for (const role of BUSINESS_ROLES) {
    const menu = corporateMenu(role);
    for (const h of hrefs(menu)) if (h.startsWith("/dashboard/business")) assert.ok(getBusinessRouteDecision(h, role).allowed, `${role} ${h}`);
    assert.deepEqual(withSessionMenuRules(menu, { userType: "corporate", businessMember: true, businessRole: role }), menu, role);
  }
});

// ─── G-11 / D-08: the role could not be read ─────────────────────────────────

test("G-11: an unknown role takes the guards' default — employee for a company, no firm page for a firm — never the owner's", () => {
  assert.deepEqual(menuEntityRoles("corporate", undefined, undefined), { businessRole: "employee", firmRole: "trainee" });
  assert.deepEqual(menuEntityRoles("firm", null, null), { businessRole: "employee", firmRole: "trainee" });
  assert.deepEqual(menuEntityRoles("individual", "hr_manager", "partner"), { businessRole: "hr_manager", firmRole: "partner" });
  // The admin keeps today's full views (the guards let him through every page).
  assert.deepEqual(menuEntityRoles("admin", undefined, undefined), { businessRole: undefined, firmRole: undefined });

  const roles = menuEntityRoles("corporate", undefined, undefined);
  const company = withSessionMenuRules(corporateMenu(roles.businessRole), { userType: "corporate", businessRole: null });
  assert.deepEqual(hrefs(company), hrefs(corporateMenu("employee")), "the employee's menu");
  for (const h of hrefs(company)) if (h.startsWith("/dashboard/business")) assert.ok(getBusinessRouteDecision(h, null).allowed, h);
  for (const refused of ["/dashboard/business/cases", "/dashboard/business/hearings", "/dashboard/business/team"]) {
    assert.ok(hrefs(corporateMenu(undefined)).includes(refused), `the owner's menu had ${refused}`);
    assert.equal(hrefs(company).includes(refused), false, refused);
  }

  const firmRoles = menuEntityRoles("firm", undefined, undefined);
  const firm = hrefs(withSessionMenuRules(firmMenu(firmRoles.firmRole as AffiliationRole), { userType: "firm", firmRole: null }));
  assert.deepEqual(firm, ["/ai/draft", "/ai/procedures", "/ai/fee-calculator", "/laws", "/notifications", "/settings"]);
  assert.equal(firm.some((h) => h.startsWith("/dashboard/firm")), false, "the guard refuses every firm page without a role");
});

// ─── B-12: shortcuts ─────────────────────────────────────────────────────────

test("B-12: shortcuts drop what the session cannot open and keep cards with no link", () => {
  const rows = [
    { key: "a", href: "/dashboard/firm/team/workload" },
    { key: "b", href: "/ai/contracts" },
    { key: "c", href: "/dashboard/firm/marketplace" },
    { key: "d" },
  ];
  assert.deepEqual(withSessionShortcuts(rows, { userType: "firm", firmRole: "partner" }).map((r) => r.key), ["b", "c", "d"]);
  assert.deepEqual(withSessionShortcuts(rows, { userType: "firm", firmRole: "managing_partner" }), rows, "nothing goes: the same array");
  assert.deepEqual(withSessionShortcuts(rows, { userType: "firm", firmRole: null }).map((r) => r.key), ["b", "d"]);
  assert.deepEqual(withSessionShortcuts(rows, { userType: "individual", firmMember: true, firmRole: "managing_partner" }).map((r) => r.key), ["a", "c", "d"]);
});

// ─── The surfaces that draw them ─────────────────────────────────────────────

test("the sidebar and the search palette both apply the session's rule and the guards' default roles", () => {
  const sidebar = read("../../components/dashboard/SharedSidebar.tsx");
  assert.match(sidebar, /const sessionAccess = sessionAccessOf\(\{ userType: sessionUserType, affiliation, businessRole, firmMembership, businessMembership \}\);/);
  assert.match(sidebar, /const menuRoles = menuEntityRoles\(sessionUserType, businessRole, affiliation\?\.role\);/);
  assert.match(sidebar, /simId \? simId\.governmentRole : governmentRole, menuRoles\.businessRole,\s*simId \? simId\.affiliationRole : menuRoles\.firmRole,/);
  assert.match(sidebar, /const sessionGroups = withSessionMenuRules\(roleGroups, sessionAccess\);/);
  assert.match(sidebar, /withoutLibraryItems\(sessionGroups\) : sessionGroups;/);

  const search = read("../../components/dashboard/GlobalSearch.tsx");
  assert.match(search, /const menuRoles = menuEntityRoles\(sessionUserType, businessRole, affiliation\?\.role\);/);
  assert.match(search, /simId \? simId\.governmentRole : governmentRole, menuRoles\.businessRole,\s*simId \? simId\.affiliationRole : menuRoles\.firmRole,/);
  assert.match(search, /withSessionMenuRules\(groups, sessionAccessOf\(\{ userType: sessionUserType, affiliation, businessRole, firmMembership, businessMembership \}\)\)/);
});

test("B-12: the firm home's AI tiles and the contracts page's AI link follow the session's type", () => {
  const home = read("../../app/dashboard/firm/page.tsx");
  assert.match(home, /AI_QUICK_ACCESS\.filter\(\(action\) => sessionMayOpen\(action\.href, \{ userType \}\)\)/);
  assert.match(home, /const \{ name, userType \} = useUser\(\);/);
  const contracts = read("../../app/dashboard/firm/contracts/page.tsx");
  assert.match(contracts, /\{sessionMayOpen\("\/ai\/contracts", \{ userType \}\) && \(\s*<Link\s+href="\/ai\/contracts"/);
});
