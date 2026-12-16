/**
 * governmentMenuRole.test.ts — profile review 2026-12-10, item E-10, the
 * menus: a government account's sidebar and floating menu are built with the
 * active membership. Missing or unavailable membership supplies no professional tools.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/hooks/governmentMenuRole.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { GOVERNMENT_ROLES, governmentChipParts, governmentMenuRole } from "./governmentRole.ts";
import { getSidebarByUserType } from "../constants/navigation.sidebars.ts";
import type { GovernmentRole } from "./useUser.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** The government menu with its unbuilt rows kept, so the role's own tool section shows. */
const govMenuSections = (role: GovernmentRole | undefined) =>
  getSidebarByUserType("government", "full", null, [], role ?? null, null, null, false, "SA", null, null, null, false, true)
    .map((g) => g.titleEn ?? "");

test("unavailable or absent membership never grants the declared tools", () => {
  for (const declaredRole of [...GOVERNMENT_ROLES, undefined, null]) {
    for (const identity of [null, { memberRole: null }, { memberRole: "" }, { memberRole: "clerk" }]) {
      assert.equal(governmentMenuRole({ declaredRole, identity }), undefined);
    }
  }
  assert.ok(!govMenuSections(undefined).includes("Counsel Tools"));
});

test("the active member role determines the professional menu", () => {
  for (const memberRole of [...GOVERNMENT_ROLES, "counsel"]) {
    for (const declaredRole of [...GOVERNMENT_ROLES, undefined]) {
      assert.equal(governmentMenuRole({ declaredRole, identity: { memberRole } }),
        governmentChipParts({ memberRole, declaredRole, entityName: null }).role);
    }
  }
});

test("E-10: the menu built with it is the member's role's menu, not the signup role's", () => {
  const role = governmentMenuRole({ declaredRole: "gov_counsel", identity: { memberRole: "prosecutor" } });
  const sections = govMenuSections(role);
  assert.ok(sections.includes("Prosecutor Tools"), "the prosecutor's tools");
  assert.equal(sections.includes("Counsel Tools"), false, "not the signup role's tools");
  assert.deepEqual(sections, govMenuSections("prosecutor"));
});

test("E-10: the hook reads only a government session's own row, once per user, and keeps no failure", () => {
  const hook = read("./useGovernmentMenuRole.ts");
  assert.match(hook, /const enabled = isSupabaseMode && !session\.loading && session\.userType === "government" && !!userId;/);
  assert.match(hook, /if \(!enabled \|\| !userId\) return;/);
  assert.match(hook, /readGovernmentIdentity\(createClient\(\), userId\)/);
  assert.match(hook, /\.finally\(\(\) => \{\s*identityReads\.delete\(userId\);/);
  assert.match(hook, /const known = enabled && identity !== null && identity\.userId === userId \? identity : null;/);
  assert.match(hook, /const role = governmentMenuRole\(\{ declaredRole: session\.governmentRole, identity: known \}\);/);
  // The shared session is hydrated as before, for every account.
  assert.match(read("./userSession.ts"), /governmentRole: {5}normalizeGovernmentRole\(meta\.government_role\),/);
});

test("E-10: the sidebar and the floating menu build with it", () => {
  const sidebar = read("../components/dashboard/SharedSidebar.tsx");
  assert.match(sidebar, /active_roles, governmentRole: storedGovernmentRole, businessRole,/);
  assert.match(sidebar, /const governmentRole = useGovernmentMenuRole\(\{ loading, userType: sessionUserType, userId, governmentRole: storedGovernmentRole \}\);/);
  // The menu's argument stays where G-01 / S6-T17 pinned it.
  assert.match(sidebar, /simId \? simId\.governmentRole : governmentRole, menuRoles\.businessRole,/);
  // The stored value reaches the hook only: nothing else in the sidebar reads it.
  assert.equal((sidebar.match(/\bstoredGovernmentRole\b/g) ?? []).length, 2);

  const widget = read("../components/floating/WhatsAppWidget.tsx");
  assert.match(widget, /const sessionUser = useUser\(\);/);
  assert.match(widget, /const menuGovernmentRole = useGovernmentMenuRole\(sessionUser\);/);
  assert.match(widget, /const user = menuGovernmentRole === sessionUser\.governmentRole\s*\? sessionUser\s*: \{ \.\.\.sessionUser, governmentRole: menuGovernmentRole \};/);
  assert.equal((widget.match(/\buseUser\(\)/g) ?? []).length, 1, "one session read");
});

test("E-10 (leftovers): the search palette builds with the same role as the sidebar", () => {
  const search = read("../components/dashboard/GlobalSearch.tsx");
  assert.match(search, /governmentRole: storedGovernmentRole, businessRole,/);
  assert.match(search, /const governmentRole = useGovernmentMenuRole\(\{ loading: userLoading, userType: sessionUserType, userId, governmentRole: storedGovernmentRole \}\);/);
  assert.match(search, /simId \? simId\.governmentRole : governmentRole, menuRoles\.businessRole,/);
  assert.equal((search.match(/\bstoredGovernmentRole\b/g) ?? []).length, 2);
});
