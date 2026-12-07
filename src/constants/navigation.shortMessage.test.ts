/**
 * navigation.shortMessage.test.ts — l28 Track M fix round 1, finding I1.
 *
 * Item B moved «المتحدث الذكي» (/ai/communicate, a 308 now) into «الرأي الفصل»
 * as its short message (/ai/legal-opinion?type=letter&style=short). The firm
 * menu's role lists name rows by their exact href, and four of the seven lists
 * that had /ai/communicate do not name /ai/legal-opinion, so those members lost
 * their way to the short message. The rule pinned here: every menu that had a
 * communicate row still reaches the short message.
 *
 * Where /ai/communicate was in base 9ee88eba (git grep): the firm sidebar's row
 * «المتحدث الذكي» and the seven firm role lists below, and the admin's AI group
 * (built from the catalog, adminAiTools.ts). No lawyer, business, individual,
 * micro or provider sidebar had a communicate row.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.shortMessage.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";

import { FIRM_ROLE_ALLOWED_HREFS, FIRM_SIDEBAR, getSidebarByUserType, withoutConsultantBlockedItems } from "./navigation.sidebars.ts";
import type { SidebarGroup, SidebarItem } from "./navigation.types.ts";
import type { AffiliationRole } from "@/hooks/useUser";
import { adminAiSidebarGroup } from "../lib/ai/adminAiTools.ts";

const SHORT = "/ai/legal-opinion?type=letter&style=short";

/** The firm role lists that named /ai/communicate in base 9ee88eba. */
const HAD_COMMUNICATE = ["managing_partner", "partner", "senior_lawyer", "lawyer", "legal_consultant", "in_house_counsel", "default"] as const;

function items(groups: SidebarGroup[]): SidebarItem[] {
  const out: SidebarItem[] = [];
  const walk = (list: SidebarItem[]) => {
    for (const item of list) {
      out.push(item);
      if (item.children) walk(item.children);
    }
  };
  for (const group of groups) walk(group.items);
  return out;
}
const hrefs = (groups: SidebarGroup[]) => items(groups).map((i) => i.href);

/** A firm member's menu for his role: written (keepUnbuilt), or drawn with the tools tool-status confirmed. */
function firmMenu(role: AffiliationRole | null, live: ReadonlySet<string> | null = null, keepUnbuilt = true): SidebarGroup[] {
  return getSidebarByUserType("firm", "full", null, [], null, null, role, false, null, null, null, live, false, keepUnbuilt);
}

test("I1: the firm menu has a short-message row on the letters page, shown while communicate runs for the account", () => {
  const row = items(FIRM_SIDEBAR).find((i) => i.href === SHORT);
  assert.ok(row, "no firm row opens the short message");
  assert.equal(row.label, "رسالة قصيرة (بريد / واتساب)");
  assert.equal(row.badge, "قريباً", "hidden until tool-status confirms communicate, as the old row");
  assert.deepEqual([row.liveToolId].flat(), ["communicate"]);
  assert.equal(items(FIRM_SIDEBAR).some((i) => i.href === "/ai/communicate"), false, "the old address stays out");
});

test("I1: every firm role that had /ai/communicate still reaches the short message", () => {
  for (const role of HAD_COMMUNICATE) {
    assert.ok(FIRM_ROLE_ALLOWED_HREFS[role].includes(SHORT), `${role}: the list does not name ${SHORT}`);
    const menuRole = role === "default" ? null : role;
    if (menuRole) assert.ok(hrefs(firmMenu(menuRole)).includes(SHORT), `${role}: no short-message row in the menu`);
    // Drawn for a member once communicate is live for him (badge dropped, row kept).
    const drawn = firmMenu(menuRole ?? "lawyer", new Set(["communicate"]), false);
    const row = items(drawn).find((i) => i.href === SHORT);
    assert.ok(row, `${role}: the row is not drawn when communicate is live`);
    assert.equal(row.badge, undefined);
  }
  // Not live (loading, refused, switched off): hidden, as the old row was.
  assert.equal(hrefs(firmMenu("lawyer", null, false)).includes(SHORT), false);
});

test("I1: no role gets the short message it did not have, and a consultant member keeps it (communicate is not a court tool)", () => {
  const roles = Object.keys(FIRM_ROLE_ALLOWED_HREFS) as Array<keyof typeof FIRM_ROLE_ALLOWED_HREFS>;
  for (const role of roles) {
    if ((HAD_COMMUNICATE as readonly string[]).includes(role)) continue;
    assert.equal(FIRM_ROLE_ALLOWED_HREFS[role].includes(SHORT), false, `${role} gained the short message`);
  }
  assert.ok(hrefs(withoutConsultantBlockedItems(firmMenu("legal_consultant"))).includes(SHORT));
});

test("I1: the other menus that had a communicate row still reach the short message; the rest never had one", () => {
  // The admin's AI group had «المتحدث الذكي» (a catalog row); the catalog row now merges into
  // «الرأي الفصل», whose page holds the short message as one of its four letter options.
  const admin = adminAiSidebarGroup();
  assert.ok(admin.items.some((i) => i.href === "/ai/legal-opinion"), "the admin's AI group lost «الرأي الفصل»");
  // lawyer, business, individual, micro, provider: none had a communicate row in base 9ee88eba,
  // and none links the old address now (proxyRedirects.test.ts scans every file too).
  for (const type of ["lawyer", "corporate", "individual", "micro", "provider"] as const) {
    const menu = getSidebarByUserType(type, "full", null, [], null, null, null, false, null, null, null, null, false, true);
    assert.equal(hrefs(menu).includes("/ai/communicate"), false, type);
  }
});
