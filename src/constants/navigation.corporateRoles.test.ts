/**
 * navigation.corporateRoles.test.ts — profile review 2026-12-10, items D-04,
 * D-05 and D-06: the company menu, per company role, against the rule the
 * company pages apply (BUSINESS_ROUTE_RULES, EntityRouteGuard).
 *
 *   D-04  the six roles the vault route admits have a menu row to it;
 *   D-05  legal_manager, who may read the roster, has the «إدارة الفريق» row;
 *   D-06  the overview's vault card is drawn only for a role the vault admits.
 *
 * The menu is built for every company role, then drawn for a member session
 * (an individual account with an active company membership) the way the
 * sidebar draws it (withSessionMenuRules).
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.corporateRoles.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { getSidebarByUserType } from "./navigation.sidebars.ts";
import { getBusinessRouteDecision } from "./entityRouteAccess.ts";
import { BUSINESS_ROLE_VALUES } from "../lib/auth/businessMembershipAccess.ts";
import { sessionMayOpen, withSessionMenuRules } from "../lib/nav/sessionMenuAccess.ts";
import type { SidebarGroup } from "./navigation.types.ts";
import type { BusinessRole } from "@/hooks/useUser";

const VAULT = "/dashboard/business/documents";
const TEAM = "/dashboard/business/team";

function hrefs(groups: SidebarGroup[]): string[] {
  return groups.flatMap((g) => g.items.map((i) => i.href));
}

function memberMenu(role: BusinessRole): string[] {
  const built = getSidebarByUserType("corporate", "full", undefined, [], undefined, role);
  return hrefs(withSessionMenuRules(built, { userType: "individual", businessMember: true, businessRole: role }));
}

test("D-04: every company role the vault route admits has the vault row; the two it refuses do not", () => {
  for (const role of BUSINESS_ROLE_VALUES) {
    const allowed = getBusinessRouteDecision(VAULT, role).allowed;
    assert.equal(memberMenu(role).includes(VAULT), allowed, `${role}: vault row ${allowed ? "missing" : "shown to a refused role"}`);
  }
  for (const role of ["legal_manager", "legal_staff", "department_head", "hr_manager", "finance_manager", "employee"] as const) {
    assert.ok(memberMenu(role).includes(VAULT), role);
  }
  for (const role of ["compliance_officer", "seconded"] as const) assert.ok(!memberMenu(role).includes(VAULT), role);
});

test("D-05: every company role the roster route admits has the «إدارة الفريق» row; no other role has it", () => {
  for (const role of BUSINESS_ROLE_VALUES) {
    const allowed = getBusinessRouteDecision(TEAM, role).allowed;
    assert.equal(memberMenu(role).includes(TEAM), allowed, `${role}: team row`);
  }
  assert.ok(memberMenu("legal_manager").includes(TEAM));
});

test("every row of every company role's built menu is a page that role may open", () => {
  for (const role of BUSINESS_ROLE_VALUES) {
    const built = hrefs(getSidebarByUserType("corporate", "full", undefined, [], undefined, role));
    for (const href of built.filter((h) => h.startsWith("/dashboard/business"))) {
      assert.ok(getBusinessRouteDecision(href, role).allowed, `${role}: ${href} is in the menu but refused`);
    }
  }
});

test("D-06: the overview's vault card is drawn only when the session may open the vault", () => {
  const page = readFileSync(new URL("../app/dashboard/business/page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(page, /import \{ sessionAccessOf, sessionMayOpen \} from "@\/lib\/nav\/sessionMenuAccess";/);
  assert.match(page, /const canOpenVault = sessionMayOpen\("\/dashboard\/business\/documents", sessionAccessOf\(user\)\);/);
  assert.match(page, /\{canOpenVault && \(\n\s*<motion\.div[\s\S]{0,400}?خزنة وثائق الشركة/);
  // Every link into the vault sits inside that block.
  const block = page.slice(page.indexOf("{canOpenVault && ("));
  const vaultLinks = (page.match(/href="\/dashboard\/business\/documents"/g) ?? []).length;
  assert.equal((block.match(/href="\/dashboard\/business\/documents"/g) ?? []).length, vaultLinks);
  // The rule it reads: the vault refuses the compliance officer and the seconded counsel.
  for (const role of ["compliance_officer", "seconded"] as const) {
    assert.equal(sessionMayOpen(VAULT, { userType: "corporate", businessMember: true, businessRole: role }), false, role);
  }
  assert.equal(sessionMayOpen(VAULT, { userType: "corporate", businessMember: true, businessRole: "owner" }), true);
});
