/**
 * navigation.firmRoles.test.ts — the law-firm sidebar per firm role
 * (owner package 13 Nov 2026: N06-26, N06-28/29, N06-30, N04-31).
 *
 * The firm's role allowlists used to name rows by their English label, so a
 * renamed row («عصارة المرفقات», once "Doc Analyzer" / "ParaLegal (AI
 * Briefing)") silently disappeared for every role that still listed the old
 * string. They now name rows by href. This file fails the moment an allowlist
 * names an href no FIRM_SIDEBAR row carries — the drift that hid the analyzer.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.firmRoles.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";

import { FIRM_ROLE_ALLOWED_HREFS, FIRM_SIDEBAR, getSidebarByUserType } from "./navigation.sidebars.ts";
import { getFirmRouteDecision } from "./entityRouteAccess.ts";
import type { SidebarGroup, SidebarItem } from "./navigation.types.ts";
import type { AffiliationRole } from "@/hooks/useUser";

function hrefsOf(groups: SidebarGroup[]): string[] {
  const out: string[] = [];
  const walk = (items: SidebarItem[]) => {
    for (const item of items) {
      out.push(item.href);
      if (item.children) walk(item.children);
    }
  };
  for (const group of groups) walk(group.items);
  return out;
}

// The role lists are checked on the menu WITH its «قريباً» rows (keepUnbuilt):
// owner ق٢٦-١ hides those from the menu drawn (navigation.comingSoon.test.ts),
// which is a separate rule from which rows a role may have.
function firmSidebar(role: AffiliationRole | null): string[] {
  return hrefsOf(getSidebarByUserType("firm", "full", null, [], null, null, role, false, null, null, null, null, false, true));
}

const ROLES = Object.keys(FIRM_ROLE_ALLOWED_HREFS).filter((r) => r !== "default") as AffiliationRole[];
const FIRM_HREFS = new Set(hrefsOf(FIRM_SIDEBAR));

test("every href on every firm role's allowlist is a row FIRM_SIDEBAR actually has", () => {
  const stale: string[] = [];
  for (const [role, hrefs] of Object.entries(FIRM_ROLE_ALLOWED_HREFS)) {
    for (const href of hrefs) if (!FIRM_HREFS.has(href)) stale.push(`${role}: ${href}`);
  }
  assert.deepEqual(stale, []);
});

test("no allowlist names the same href twice", () => {
  for (const [role, hrefs] of Object.entries(FIRM_ROLE_ALLOWED_HREFS)) {
    assert.equal(new Set(hrefs).size, hrefs.length, role);
  }
});

// l28 item E (owner ٩): the row is now «إحاطة القضية وطلبات الموكل» (same href).
test("N06-28/29: every role that had the attachment analyzer still sees «إحاطة القضية وطلبات الموكل»", () => {
  // The roles whose label lists named "Doc Analyzer" or "ParaLegal (AI Briefing)".
  const analyzerRoles: AffiliationRole[] = [
    "managing_partner", "partner", "senior_lawyer", "lawyer",
    "legal_consultant", "in_house_counsel", "external_of_counsel",
  ];
  for (const role of analyzerRoles) {
    assert.ok(firmSidebar(role).includes("/ai/analyze"), `${role} lost /ai/analyze`);
  }
  // An unknown role falls back to the default list, which had it too.
  assert.ok(FIRM_ROLE_ALLOWED_HREFS.default.includes("/ai/analyze"));
});

test("roles that never had the analyzer still do not get it", () => {
  for (const role of ["legal_secretary", "office_admin", "finance_manager", "hr_manager", "compliance_manager", "trainee"] as AffiliationRole[]) {
    assert.ok(!firmSidebar(role).includes("/ai/analyze"), role);
  }
});

test("N04-31: the cancelled conflict-of-interest check is in no firm sidebar", () => {
  assert.ok(!FIRM_HREFS.has("/dashboard/firm/compliance/conflict"));
  for (const role of ROLES) {
    assert.ok(!firmSidebar(role).some((h) => h.startsWith("/dashboard/firm/compliance/conflict")), role);
  }
});

test("N06-30: no corporate-only /ai/corp/* tool in the firm sidebar, for any role", () => {
  assert.deepEqual([...FIRM_HREFS].filter((h) => h.startsWith("/ai/corp/")), []);
  for (const role of ROLES) {
    assert.deepEqual(firmSidebar(role).filter((h) => h.startsWith("/ai/corp/")), [], role);
  }
});

test("N06-26: one contracts row — no «مراجع العقود» duplicate that 301s onto /ai/contracts", () => {
  const rows = hrefsOf(FIRM_SIDEBAR);
  assert.equal(rows.filter((h) => h === "/ai/contracts").length, 1);
  assert.equal(rows.filter((h) => h === "/ai/contract-reviewer").length, 0);
});

test("the firm sidebar keys rows by href, so no href appears twice", () => {
  const rows = hrefsOf(FIRM_SIDEBAR);
  assert.equal(new Set(rows).size, rows.length);
});

test("roles kept their non-AI rows: spot checks against the old label lists", () => {
  assert.deepEqual(firmSidebar("finance_manager"), [
    "/dashboard/firm", "/dashboard/firm/clients", "/dashboard/firm/finance", "/dashboard/firm/fees",
    "/dashboard/firm/finance/reports", "/dashboard/firm/analytics", "/ai/fee-calculator",
    "/notifications", "/settings",
  ]);
  assert.ok(firmSidebar("office_admin").includes("/dashboard/firm/vault?tab=branding"));
  assert.ok(firmSidebar("compliance_manager").includes("/dashboard/firm/governance?tab=matrix"));
});

test("N06-32: the four lawyer-and-firm tools are firm rows, the court ones for litigation roles only", () => {
  // l28 items B and C (owner ٩): /ai/communicate and /ai/analyze-strength are
  // gone from the list on purpose — they run inside «الرأي الفصل»
  // (/ai/legal-opinion) and «المحاكي الشامل للقضايا» (/ai/wargaming), firm rows already.
  // l28 item F (owner ٩): /ai/brief-check is gone on purpose too — it is the
  // review tab of «الصائغ القانوني» (/ai/draft), a row for these roles already.
  for (const href of ["/ai/contract-drafter", "/ai/legal-opinion", "/ai/draft", "/ai/wargaming"]) {
    assert.ok(FIRM_HREFS.has(href), `FIRM_SIDEBAR has no ${href}`);
    assert.ok(firmSidebar("managing_partner").includes(href), `managing_partner lacks ${href}`);
  }
  assert.ok(!FIRM_HREFS.has("/ai/brief-check"), "no row for the old page");
  for (const role of ["partner", "senior_lawyer", "lawyer"] as AffiliationRole[]) {
    assert.ok(firmSidebar(role).includes("/ai/draft"), `${role} lacks /ai/draft`);
    assert.ok(firmSidebar(role).includes("/ai/contract-drafter"), `${role} lacks /ai/contract-drafter`);
  }
  // Art. 18: no court tool for a consultant, in-house or of-counsel member, nor for non-legal roles.
  for (const role of ["legal_consultant", "in_house_counsel", "external_of_counsel", "legal_secretary",
                      "office_admin", "finance_manager", "hr_manager", "compliance_manager", "trainee"] as AffiliationRole[]) {
    for (const href of ["/ai/brief-check", "/ai/draft?tab=review", "/ai/wargaming"]) {
      assert.ok(!firmSidebar(role).includes(href), `${role} got ${href}`);
    }
  }
  assert.ok(!FIRM_ROLE_ALLOWED_HREFS.default.includes("/ai/brief-check"));
  assert.ok(!FIRM_ROLE_ALLOWED_HREFS.default.includes("/ai/wargaming"));
});

// Owner v9 (16 Dec 2026), rule ح١٠: «تعرض القائمة ما يحق للدور فتحه فعلاً بالخادم، ولا تمنح
// القائمة صلاحية جديدة».
const NOT_LISTED: Record<string, string> = {
  // the page opens, but the server gives this role nothing on it
  "office_admin /dashboard/firm/finance": "can_read_firm_finance: owner, managing partner, partner, finance manager",
  "office_admin /dashboard/firm/finance/reports": "the same",
  "office_admin /dashboard/firm/fees": "firm_fee_statement_reader: owner, managing partner, finance manager",
  "office_admin /dashboard/firm/reviews": "the page lists the reader's own reviews; his role receives none",
  // pages not built yet that carry no «قريباً» badge
  "partner /dashboard/firm/governance?tab=matrix": "not built outside the demo",
  "senior_lawyer /dashboard/firm/governance?tab=matrix": "not built outside the demo",
  "partner /dashboard/firm/secondment/new": "not built (UnfinishedModuleNote)",
};

test("rule ح١٠: the firm menu of every role is exactly the firm pages its role opens", () => {
  const wrong: string[] = [];
  for (const role of ROLES) {
    const listed = new Set(FIRM_ROLE_ALLOWED_HREFS[role]);
    for (const href of [...FIRM_HREFS].filter((h) => h.startsWith("/dashboard/firm"))) {
      const open = getFirmRouteDecision(href, role).allowed;
      const excepted = `${role} ${href}` in NOT_LISTED;
      if (listed.has(href) && !open) wrong.push(`${role}: ${href} is listed but refused`);
      if (!listed.has(href) && open && !excepted) wrong.push(`${role}: ${href} opens but is not listed`);
      if (listed.has(href) && excepted) wrong.push(`${role}: ${href} is listed and excepted`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("rule ح١٠: the owner's two examples, and the trainee's cases (rule ح٩) and the HR manager's log (rule ح٨)", () => {
  for (const href of ["/dashboard/firm/cases", "/dashboard/firm/contracts"]) assert.ok(firmSidebar("legal_secretary").includes(href), href);
  assert.ok(firmSidebar("trainee").includes("/dashboard/firm/cases"));
  assert.ok(firmSidebar("hr_manager").includes("/dashboard/firm/activity"));
});
