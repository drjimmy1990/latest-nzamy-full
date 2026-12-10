/**
 * B-04 — «مغادرة المكتب» lives where every active non-owner member goes:
 * /settings, «الملف الشخصي» tab (every settings policy shows it), outside the
 * firm dashboard's route and office-plan locks.
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/firm/leaveFirm.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { canLeaveFirm } from "./leaveFirm.ts";
import { getSettingsRolePolicy } from "../../constants/settingsReadiness.ts";
import { officePageNeed } from "../auth/officePages.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const ROLES = [
  "managing_partner", "partner", "senior_lawyer", "lawyer", "trainee",
  "legal_secretary", "office_admin", "finance_manager", "hr_manager",
  "compliance_manager", "external_of_counsel", "legal_consultant", "in_house_counsel",
] as const;

test("every active non-owner member may leave; the firm account, an admin and a non-member may not", () => {
  for (const userType of ["lawyer", "individual"]) {
    for (const role of ROLES) {
      assert.equal(canLeaveFirm({ userType, affiliation: { entityType: "firm", role } }), true, `${userType} ${role}`);
    }
  }
  assert.equal(canLeaveFirm({ userType: "firm", affiliation: { entityType: "firm", role: "managing_partner" } }), false);
  assert.equal(canLeaveFirm({ userType: "admin", affiliation: { entityType: "firm", role: "lawyer" } }), false);
  assert.equal(canLeaveFirm({ userType: "lawyer", affiliation: undefined }), false);
  assert.equal(canLeaveFirm({ userType: "corporate", affiliation: { entityType: "corporate", role: "lawyer" } }), false);
});

test("the profile tab is in every member's settings, and /settings is no office-plan page", () => {
  for (const userType of ["lawyer", "individual"] as const) {
    for (const role of ROLES) {
      const tabs = getSettingsRolePolicy({ userType, affiliation: { entityType: "firm", role } } as never).visibleTabs;
      assert.ok(tabs.includes("profile"), `${userType} ${role}`);
    }
  }
  assert.equal(officePageNeed("firm", "/settings"), null);
  assert.equal(officePageNeed("lawyer", "/settings"), null);
  for (const file of ["../../app/settings/page.tsx", "../../app/settings/layout.tsx"]) {
    assert.doesNotMatch(read(file), /OfficePlanGuard|EntityRouteGuard|UserTypeGuard|SubscriptionGuard/, file);
  }
});

test("the profile tab renders the card for canLeaveFirm(user)", () => {
  const tab = read("../../app/settings/components/tabs/ProfileTab.tsx");
  assert.match(tab, /import LeaveFirmCard from "@\/components\/dashboard\/firm\/LeaveFirmCard";/);
  assert.match(tab, /import \{ canLeaveFirm \} from "@\/lib\/firm\/leaveFirm";/);
  assert.match(tab, /\{canLeaveFirm\(user\) && \(\s*<LeaveFirmCard\s/);
});

test("the card moved out of the team page (an office-plan page 10 of 13 roles cannot open)", () => {
  assert.equal(existsSync(new URL("../../app/dashboard/firm/team/_components/LeaveFirmCard.tsx", import.meta.url)), false);
  assert.equal(existsSync(new URL("../../components/dashboard/firm/LeaveFirmCard.tsx", import.meta.url)), true);
  assert.doesNotMatch(read("../../app/dashboard/firm/team/page.tsx"), /LeaveFirmCard/);
  const card = read("../../components/dashboard/firm/LeaveFirmCard.tsx");
  assert.match(card, /fetch\("\/api\/v1\/me\/firm\/leave"/);
});
