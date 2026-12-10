/**
 * homeLinks.test.ts — profile review 2026-12-10, item E-05.
 *
 * provider_profiles.sub_role is NOT NULL with a CHECK (notary, arbitrator,
 * bailiff), so a provider session with no sub-role means the read failed (or
 * the row is not there). The home then offers no specialty cards — the generic
 * provider menu is not this provider's — and says so, with a retry.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/provider/homeLinks.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PROVIDER_HOME_EXTRA, PROVIDER_SUB_ROLE_UNREAD_AR, providerSubRoleUnread } from "./homeLinks.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("E-05: only a loaded provider session with no sub-role is «unread»", () => {
  assert.equal(providerSubRoleUnread("provider", null, false), true);
  assert.equal(providerSubRoleUnread("provider", undefined, false), true);
  assert.equal(providerSubRoleUnread("provider", null, true), false, "still loading");
  for (const sub of ["notary", "arbitrator", "bailiff"]) assert.equal(providerSubRoleUnread("provider", sub, false), false, sub);
  // An admin viewing the provider home has no sub-role by design.
  assert.equal(providerSubRoleUnread("admin", null, false), false);
  assert.equal(providerSubRoleUnread("lawyer", null, false), false);
});

test("E-05: the home shows only the two platform pages and a retry line when the sub-role is unread", () => {
  const page = read("./page.tsx");
  assert.match(page, /const subRoleUnread = providerSubRoleUnread\(user\.userType, user\.subRole, user\.loading\);/);
  assert.match(page, /\(subRoleUnread \? \[\.\.\.PROVIDER_HOME_EXTRA\] : providerHomeLinks\(subRole, user\.active_roles \?\? \[\]\)\)/);
  assert.match(page, /\{subRoleUnread && \(/);
  assert.match(page, /\{PROVIDER_SUB_ROLE_UNREAD_AR\}/);
  assert.match(page, /onClick=\{retrySubRole\}/);
  assert.match(page, /refreshUserSession\(\)/);
  assert.equal(PROVIDER_HOME_EXTRA.length, 2);
  assert.doesNotMatch(PROVIDER_SUB_ROLE_UNREAD_AR, /قريباً|قيد التفعيل|غير متاح|غير مكتمل/);
});
