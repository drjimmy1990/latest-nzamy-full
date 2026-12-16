/**
 * settingsRoleLabels.test.ts — profile review 2026-12-10, items G-07 and G-10.
 *
 *   G-07  confirmed ownership permits management even without a professional role.
 *   G-10  «صلاحياتي» names the account holder's own role: a firm's owner is
 *         not «موظف», a company's owner is not «موظف شركة», and an unknown
 *         government role is not named «مستشار حكومي».
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/settingsRoleLabels.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { getSettingsRolePolicy } from "./settingsReadiness.ts";
import { BUSINESS_ROLE_LABEL, BUSINESS_ROLE_VALUES } from "../lib/auth/businessMembershipAccess.ts";
import type { UserSession } from "../hooks/useUser.ts";

function session(over: Partial<UserSession>): UserSession {
  return { userType: "individual", tier: "free", membershipState: "ok", ...over } as UserSession;
}

test("G-07: only a confirmed owner or a verified counsel manages the entity", () => {
  const user = session({ userType: "government", governmentRole: "gov_counsel" });
  const owner = getSettingsRolePolicy(user, { isOwner: true });
  const counsel = getSettingsRolePolicy(user, { role: "gov_counsel", isOwner: false });
  assert.deepEqual(owner.visibleTabs, counsel.visibleTabs);
  for (const tab of ["entity", "team", "delegation", "compliance"] as const) {
    assert.ok(owner.visibleTabs.includes(tab));
    assert.ok(!getSettingsRolePolicy(user).visibleTabs.includes(tab));
  }
  assert.equal(getSettingsRolePolicy(user).canManageEntity, false);
  assert.equal(getSettingsRolePolicy(user, { role: "judge", isOwner: false }).canManageEntity, false);
});

test("G-10: the government label names a known role and invents none", () => {
  assert.equal(getSettingsRolePolicy(session({ userType: "government", governmentRole: undefined }), { role: "judge", isOwner: false }).roleLabel, "قاضي");
  assert.equal(getSettingsRolePolicy(session({ userType: "government", governmentRole: undefined }), { role: "gov_counsel", isOwner: false }).roleLabel, "مستشار حكومي");
  assert.equal(getSettingsRolePolicy(session({ userType: "government", governmentRole: undefined })).roleLabel, "حساب جهة حكومية");
});

test("G-10: a firm's owner (managing partner, or no role read) is not labelled an employee", () => {
  const mp = getSettingsRolePolicy(session({ userType: "firm", affiliation: { entityType: "firm", entityId: "f", entityName: "م", role: "managing_partner" } as UserSession["affiliation"] }));
  assert.equal(mp.roleLabel, "مالك الحساب — الشريك المدير");
  assert.equal(getSettingsRolePolicy(session({ userType: "firm" })).roleLabel, "مالك الحساب — الشريك المدير");
  const lawyer = getSettingsRolePolicy(session({ userType: "firm", affiliation: { entityType: "firm", entityId: "f", entityName: "م", role: "lawyer" } as UserSession["affiliation"] }));
  assert.equal(lawyer.roleLabel, "عضو مكتب محاماة");
  assert.doesNotMatch(mp.roleLabel + lawyer.roleLabel, /موظف/);
});

test("G-10: a company account is named by its company role (BUSINESS_ROLE_LABEL)", () => {
  for (const role of BUSINESS_ROLE_VALUES) {
    assert.equal(getSettingsRolePolicy(session({ userType: "corporate", businessRole: role })).roleLabel, BUSINESS_ROLE_LABEL[role], role);
  }
  assert.equal(getSettingsRolePolicy(session({ userType: "corporate", businessRole: "owner" })).roleLabel, "مالك الحساب");
  assert.equal(getSettingsRolePolicy(session({ userType: "corporate", businessRole: undefined })).roleLabel, "عضو شركة تجارية");
});
