/**
 * providerSubRoleMenu.test.ts — profile review 2026-12-10, item E-05, the
 * sidebar: a provider whose sub_role read failed is not drawn the generic
 * provider menu's specialty rows. Every other menu is drawn as built.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/providerSubRoleMenu.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  PROVIDER_UNREAD_MENU_HREFS,
  providerMenuSubRoleUnread,
  withProviderSubRoleMenu,
} from "./providerSubRoleMenu.ts";
import { providerSubRoleUnread } from "../../app/dashboard/provider/homeLinks.ts";
import { getSidebarByUserType } from "../../constants/navigation.sidebars.ts";
import type { SidebarGroup } from "../../constants/navigation.types.ts";
import type { UserType } from "../../hooks/useUser.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const hrefs = (groups: SidebarGroup[]) => groups.flatMap((g) => g.items.flatMap((i) => [i, ...(i.children ?? [])])).map((i) => i.href);

const menu = (type: UserType, subRole: string | null = null) =>
  getSidebarByUserType(type, "full", subRole, [], null, null, null, false, "SA", null, null);

const TYPES: UserType[] = ["lawyer", "firm", "individual", "corporate", "micro", "provider", "government", "ngo", "admin"];

test("E-05: a provider whose sub-role read failed keeps only the home, the notifications and the settings", () => {
  const generic = menu("provider");
  // The generic menu carries specialty rows (the drafting orders) that are not his.
  assert.ok(hrefs(generic).some((h) => h.startsWith("/ai/draft")), "the generic provider menu has drafting rows");
  const drawn = withProviderSubRoleMenu(generic, { sessionUserType: "provider", menuUserType: "provider", subRole: null, loading: false });
  assert.deepEqual(hrefs(drawn), ["/dashboard/provider", "/notifications", "/settings"]);
  for (const h of hrefs(drawn)) assert.ok(PROVIDER_UNREAD_MENU_HREFS.has(h), h);
  // The settings row is still a row in its group, not an empty group.
  assert.equal(drawn.every((g) => g.items.length > 0), true);
});

test("E-05: the provider's own specialty menus, a loading session and the admin's provider view are drawn as built", () => {
  for (const subRole of ["notary", "arbitrator", "bailiff"]) {
    const built = menu("provider", subRole);
    assert.equal(withProviderSubRoleMenu(built, { sessionUserType: "provider", menuUserType: "provider", subRole, loading: false }), built, subRole);
  }
  const generic = menu("provider");
  assert.equal(withProviderSubRoleMenu(generic, { sessionUserType: "provider", menuUserType: "provider", subRole: null, loading: true }), generic, "still loading");
  assert.equal(withProviderSubRoleMenu(generic, { sessionUserType: "admin", menuUserType: "provider", subRole: null, loading: false }), generic, "the admin's view has no sub-role by design");
});

test("E-05: every other account type's menu is the same array, whatever its sub-role field says", () => {
  for (const type of TYPES) {
    if (type === "provider") continue;
    const built = menu(type);
    assert.ok(built.length > 0, `${type}: a menu was built`);
    for (const loading of [false, true]) {
      assert.equal(withProviderSubRoleMenu(built, { sessionUserType: type, menuUserType: type, subRole: null, loading }), built, String(type));
    }
  }
  // A provider session drawn another type's menu is not touched either.
  const lawyer = menu("lawyer");
  assert.equal(withProviderSubRoleMenu(lawyer, { sessionUserType: "provider", menuUserType: "lawyer", subRole: null, loading: false }), lawyer);
});

test("E-05: the sidebar and the provider home read a failed sub-role the same way", () => {
  for (const userType of [...TYPES, null]) {
    for (const subRole of [null, undefined, "", "notary", "arbitrator", "bailiff"]) {
      for (const loading of [false, true]) {
        assert.equal(
          providerMenuSubRoleUnread({ sessionUserType: userType, menuUserType: userType, subRole, loading }),
          providerSubRoleUnread(userType, subRole, loading),
          `${userType} ${String(subRole)} ${loading}`,
        );
      }
    }
  }
});

test("E-05: SharedSidebar applies it to the menu it draws, after every other step", () => {
  const sidebar = read("../../components/dashboard/SharedSidebar.tsx");
  assert.match(sidebar, /import \{ withProviderSubRoleMenu \} from "@\/lib\/nav\/providerSubRoleMenu";/);
  assert.match(sidebar, /const menuShown = withProviderSubRoleMenu\(\s*withJournalMenuRow\(groups, journalStatus\.enabled, userType\),\s*\{ sessionUserType, menuUserType: userType, subRole, loading \},\s*\);/);
  assert.match(sidebar, /if \(!menuShown\.length\) return null;/);
  assert.match(sidebar, /\{menuShown\.map\(\(group, i\) => \(/);
});

test("E-05 (leftovers): the search palette finds only the rows the sidebar draws", () => {
  const search = read("../../components/dashboard/GlobalSearch.tsx");
  assert.match(search, /import \{ withProviderSubRoleMenu \} from "@\/lib\/nav\/providerSubRoleMenu";/);
  assert.match(search, /const allTools = extractTools\(\s*withProviderSubRoleMenu\(shownGroups, \{ sessionUserType, menuUserType: userType, subRole, loading: userLoading \}\),\s*hasClientGroup,\s*\);/);
});
