/**
 * companySpace.test.ts — owner v9 (16 Dec 2026), rule ح١٧.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/companySpace.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { companySpaceOptions } from "./companySpace.ts";
import { businessLandingFor, defaultDashboardPathFor, memberLandingFor, memberLandingFrom } from "../auth/firmLanding.ts";
import { dashboardLandingFor } from "../auth/dashboardLanding.ts";
import { sessionResponseFor } from "../auth/sessionResponse.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("a company member starts on the company's dashboard; everyone else is unchanged", () => {
  for (const t of ["individual", "lawyer"]) {
    assert.equal(businessLandingFor(t, true), "/dashboard/business", t);
    assert.equal(businessLandingFor(t, false), null, t);
    assert.equal(memberLandingFor(t, true, true), "/dashboard/firm", "the firm first");
    assert.equal(dashboardLandingFor({ userType: t, onboardingCompleted: true, phone: "0500000000", isActiveFirmMember: false, isActiveBusinessMember: true }), "/dashboard/business");
    assert.equal(sessionResponseFor("ok", "u", { user_type: t }, false, true).body.defaultDashboardPath, "/dashboard/business");
  }
  for (const t of ["corporate", "admin", "firm", "provider", null]) assert.equal(businessLandingFor(t, true), null, String(t));
  assert.equal(defaultDashboardPathFor("individual", false), "/dashboard/client");
  assert.equal(dashboardLandingFor({ userType: "individual", onboardingCompleted: false, phone: null, isActiveFirmMember: false, isActiveBusinessMember: true }), "/onboarding");
});

test("the browser follows only the two landings the server sends", () => {
  assert.equal(memberLandingFrom("/dashboard/business"), "/dashboard/business");
  assert.equal(memberLandingFrom("/dashboard/firm"), "/dashboard/firm");
  for (const v of ["/dashboard/admin", "https://evil.example", null, undefined, 1]) assert.equal(memberLandingFrom(v), null);
});

test("the switch: both spaces for a member, none for an owner or a stranger", () => {
  const base = { isCompanyMember: true, isFirmMember: false, menuUserType: "corporate" };
  assert.deepEqual(companySpaceOptions({ ...base, sessionUserType: "individual" }), [
    { href: "/dashboard/business", label: "لوحة الشركة", current: true },
    { href: "/dashboard/client", label: "مساحتي الشخصية", current: false },
  ]);
  assert.deepEqual(companySpaceOptions({ ...base, sessionUserType: "lawyer", menuUserType: "lawyer" }).map((o) => [o.href, o.current]), [
    ["/dashboard/business", false],
    ["/dashboard/lawyer", true],
  ]);
  assert.equal(companySpaceOptions({ ...base, sessionUserType: "lawyer", isFirmMember: true })[1].href, "/dashboard/firm");
  assert.deepEqual(companySpaceOptions({ ...base, sessionUserType: "corporate" }), [], "the company account has no second space");
  assert.deepEqual(companySpaceOptions({ ...base, sessionUserType: "individual", isCompanyMember: false }), []);
});

test("wiring: the menu draws it, and every sign-in ends on the same answer", () => {
  assert.ok(read("../../components/dashboard/SharedSidebar.tsx").includes("<CompanySpaceSwitch"));
  assert.ok(read("../../app/auth/callback/route.ts").includes('(stashed ?? "/dashboard")'));
  for (const f of ["../../app/dashboard/route.ts", "../../app/api/v1/auth/session/route.ts"]) {
    assert.match(read(f), /\.from\("business_members"\)\.select\("id"\)\.eq\("user_id", user\.id\)\.eq\("status", "active"\)/, f);
    assert.doesNotMatch(read(f), /createServiceClient/, f);
  }
  assert.match(read("../../components/HomeRedirectGuard.tsx"), /user\.firmMembership \|\| user\.businessMembership \? "\/dashboard"/);
});
