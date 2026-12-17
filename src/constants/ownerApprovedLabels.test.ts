/**
 * ownerApprovedLabels.test.ts — owner question ح١٩ (package v3, 11 Dec 2026):
 * the approved labels are «مراجع حكومي»، «جمعية خيرية»، «لوحة التحكم».
 *
 *   - the ngo account type is «جمعية خيرية», not «منظمة غير ربحية» /
 *     «جهة غير ربحية» / «جمعية / منظمة», wherever a screen names the type;
 *   - the service provider's home row is «لوحة التحكم» (it read «نظرة عامة»),
 *     as the provider's top bar already says;
 *   - the bailiff sub-role keeps «مراجع حكومي».
 *
 * Labels only: no stored value or id changes (user_type 'ngo', sub_role
 * 'bailiff', the card id 'tracker' stay as they are).
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/ownerApprovedLabels.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ARBITRATOR_SIDEBAR, GOV_REVIEWER_SIDEBAR, getSidebarByUserType } from "./navigation.sidebars.ts";
import { CORPORATE_SIDEBAR, GOVERNMENT_SIDEBAR, MICRO_SIDEBAR, NGO_SIDEBAR, PROVIDER_SIDEBAR } from "./navigation.sidebars.business.ts";
import { FIRM_SIDEBAR, LAWYER_SIDEBAR } from "./navigation.sidebars.legal.ts";
import { CONSULTANT_SIDEBAR } from "./navigation.sidebars.consultant.ts";
import { INDIVIDUAL_SIDEBAR } from "./navigation.sidebars.primary.ts";
import { ADMIN_NAV_SECTIONS } from "./adminNavItems.ts";
import * as navbar from "./navigation.navbar.ts";
import type { SidebarGroup } from "./navigation.types.ts";
import { providerRoleLabel } from "../app/dashboard/provider/homeLinks.ts";
import { CONVERT_TARGET_LABEL_AR, accountTypeLabelAr, baseAccountTypeLabelAr } from "../lib/admin/accountTypeConvert.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const OLD_NGO_LABELS = /منظمة غير ربحية|جهة غير ربحية|جمعية \/ منظمة|المنظمات غير الربحية/;

test("ح١٩: the ngo account type is «جمعية خيرية» on every screen that names it", () => {
  const onboarding = read("../app/onboarding/page.tsx");
  assert.match(onboarding, /\{ id: "ngo",\s+icon: Handshake,\s+label: "جمعية خيرية",\s+desc: "جمعية خيرية أو أهلية" \}/);

  const registerClient = read("../app/register/client/data.ts");
  assert.match(registerClient, /id: "ngo" as ClientType,\n\s+icon: Handshake,\n\s+label: "جمعية خيرية",\n\s+desc: "دعم قانوني للجمعيات الخيرية",/);

  const ngoHome = read("../app/dashboard/ngo/page.tsx");
  assert.match(ngoHome, /<ShieldChevron size=\{14\} weight="duotone" \/>\n\s+جمعية خيرية\n/);

  const serviceOrders = read("../app/dashboard/admin/service-orders/page.tsx");
  assert.match(serviceOrders, /ngo:\s+\{ label: "جمعية خيرية",/);

  const paymentRules = read("../app/dashboard/admin/settings/_components/PaymentRulesCard.tsx");
  assert.match(paymentRules, /\["ngo", "جمعية خيرية"\]/);

  const banner = read("../components/OnboardingBanner.tsx");
  assert.match(banner, /headline: "أهلاً بك في منصة نظامي للجمعيات الخيرية"/);

  for (const [name, src] of Object.entries({ onboarding, registerClient, ngoHome, serviceOrders, paymentRules, banner })) {
    assert.doesNotMatch(src, OLD_NGO_LABELS, name);
  }
});

function homeRow(menu: SidebarGroup[]) {
  return menu.flatMap((g) => g.items).find((i) => i.href === "/dashboard/provider");
}

test("ح١٩: the service provider's home row is «لوحة التحكم» in all three provider menus", () => {
  for (const [name, menu] of Object.entries({ PROVIDER_SIDEBAR, ARBITRATOR_SIDEBAR, GOV_REVIEWER_SIDEBAR })) {
    const row = homeRow(menu);
    assert.ok(row, name);
    assert.equal(row.label, "لوحة التحكم", name);
    assert.equal(row.labelEn, "Dashboard", name);
  }
});

test("ح١٩: the bailiff sub-role keeps «مراجع حكومي»", () => {
  assert.equal(providerRoleLabel("bailiff"), "مراجع حكومي");
  assert.equal(CONVERT_TARGET_LABEL_AR.bailiff, "مراجع حكومي");
  assert.match(read("../components/floating/roleContext.ts"), /bailiff: "مراجع حكومي",/);
  assert.match(read("../components/dashboard/SharedSidebar.tsx"), /r === "bailiff"\s+\? "مراجع حكومي" :/);
});

test("ح١٩: the admin screens and receipts name the ngo account type «جمعية خيرية» too", () => {
  assert.equal(baseAccountTypeLabelAr("ngo"), "جمعية خيرية");
  assert.equal(accountTypeLabelAr("ngo", null), "جمعية خيرية");
});

// Owner v9, 16 Dec 2026 (decision 7): «لوحة التحكم» for the first page of every
// account type's dashboard. «نظرة عامة» stays only where it names a section of
// one record (a case, a contract, the wallet, the finance page).
test("v9 decision 7: no menu calls a dashboard's first page «نظرة عامة»", () => {
  const menus: Record<string, { label: string; labelEn?: string; href: string }[]> = {};
  for (const [name, menu] of Object.entries({
    INDIVIDUAL_SIDEBAR, LAWYER_SIDEBAR, CONSULTANT_SIDEBAR, FIRM_SIDEBAR, CORPORATE_SIDEBAR, MICRO_SIDEBAR,
    PROVIDER_SIDEBAR, ARBITRATOR_SIDEBAR, GOV_REVIEWER_SIDEBAR, GOVERNMENT_SIDEBAR, NGO_SIDEBAR,
  })) menus[name] = menu.flatMap((g) => g.items);
  menus.ADMIN_NAV_SECTIONS = ADMIN_NAV_SECTIONS.flatMap((s) => [...s.items]);
  for (const [name, value] of Object.entries(navbar)) {
    if (Array.isArray(value)) menus[name] = value as { label: string; labelEn?: string; href: string }[];
  }
  for (const [name, rows] of Object.entries(menus)) {
    for (const row of rows) assert.notEqual(row.label, "نظرة عامة", `${name} ${row.href}`);
    const home = rows.find((r) => /^\/dashboard\/[a-z]+$/.test(r.href));
    if (home) {
      assert.equal(home.label, "لوحة التحكم", name);
      assert.equal(home.labelEn, "Dashboard", name);
    }
  }
});

test("v9 decision 7: every company role still has its home row (the role lists name rows by the English label)", () => {
  for (const role of ["owner", "legal_manager", "legal_staff", "department_head", "hr_manager", "finance_manager", "compliance_officer", "seconded", "employee"]) {
    const rows = getSidebarByUserType("corporate", "full", undefined, [], undefined, role).flatMap((g) => g.items);
    assert.ok(rows.some((r) => r.href === "/dashboard/business" && r.label === "لوحة التحكم"), role);
  }
});

test("v9 decision 7: the firm's and the administration's home pages say it too", () => {
  assert.match(read("../app/dashboard/firm/page.tsx"), /isAr \? "لوحة تحكم المكتب" : "Firm dashboard"/);
  assert.match(read("../app/dashboard/admin/page.tsx"), /\{id:"overview",\s+label:"لوحة التحكم",/);
});
