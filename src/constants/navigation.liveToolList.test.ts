/**
 * navigation.liveToolList.test.ts — l28 Track M fix round 1, finding M1.
 *
 * Item A merged the quick question (quick-answer) and the advanced assistant
 * (assistant) into one row, «المستشار القانوني الذكي» at /ai/assistant. The row
 * was gated on quick-answer alone, so an account for which only the assistant
 * runs (the admin switched quick-answer off, or a role list that has only the
 * assistant) lost the row. The rule pinned here: a row may name several
 * registry tools (`liveToolId` as a list), and it shows when ANY of them is
 * confirmed live; a single id works as before.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.liveToolList.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";

import { comingSoonToolIds, withLiveToolBadges } from "./navigation.comingSoon.ts";
import { FIRM_SIDEBAR, LAWYER_SIDEBAR, getSidebarByUserType } from "./navigation.sidebars.ts";
import type { SidebarGroup, SidebarItem } from "./navigation.types.ts";

const ADVISOR_TOOLS = ["quick-answer", "assistant"];

function rows(groups: SidebarGroup[]): SidebarItem[] {
  return groups.flatMap((g) => g.items);
}

const listRow: SidebarItem = { label: "two", labelEn: "two", href: "/two", icon: "X", badge: "قريباً", liveToolId: ["quick-answer", "assistant"] };
const oneRow: SidebarItem = { label: "one", labelEn: "one", href: "/one", icon: "X", badge: "قيد التفعيل", liveToolId: "simple-contract" };
const groups: SidebarGroup[] = [{ title: "G", items: [listRow, oneRow] }];

test("M1: a row naming several tools drops its badge when ANY of them is live", () => {
  for (const live of [["quick-answer"], ["assistant"], ["assistant", "quick-answer"]]) {
    const out = withLiveToolBadges(groups, new Set(live));
    assert.equal(out[0].items[0].badge, undefined, live.join("+"));
  }
  const none = withLiveToolBadges(groups, new Set(["communicate"]));
  assert.equal(none[0].items[0].badge, "قريباً", "none of its tools live: badge kept");
  assert.equal(none[0], groups[0], "nothing confirmed for these rows: the group is untouched");
});

test("M1: a single id works as before", () => {
  assert.equal(withLiveToolBadges(groups, new Set(["simple-contract"]))[0].items[1].badge, undefined);
  assert.equal(withLiveToolBadges(groups, new Set(["assistant"]))[0].items[1].badge, "قيد التفعيل");
});

test("M1: the sidebar asks about every tool a row names", () => {
  assert.deepEqual(comingSoonToolIds(groups), ["assistant", "quick-answer", "simple-contract"]);
});

test("M1: «المستشار القانوني الذكي» names quick-answer AND assistant in both legal sidebars", () => {
  for (const [name, sidebar] of [["lawyer", LAWYER_SIDEBAR], ["firm", FIRM_SIDEBAR]] as const) {
    const advisor = rows(sidebar).filter((r) => r.href === "/ai/assistant");
    assert.equal(advisor.length, 1, name);
    assert.deepEqual([advisor[0].liveToolId].flat().sort(), [...ADVISOR_TOOLS].sort(), name);
  }
});

test("M1: an account for which only the assistant runs still sees the merged row, without «قريباً»", () => {
  const onlyAssistant = new Set(["assistant"]);
  const lawyer = getSidebarByUserType("lawyer", "full", null, [], null, null, null, false, null, "advocate", null, onlyAssistant);
  const row = rows(lawyer).find((r) => r.href === "/ai/assistant");
  assert.ok(row, "lawyer: the merged row is hidden though the assistant runs");
  assert.equal(row.badge, undefined);
  const firm = getSidebarByUserType("firm", "full", null, [], null, null, "managing_partner", false, null, null, null, onlyAssistant);
  assert.equal(rows(firm).find((r) => r.href === "/ai/assistant")?.badge, undefined);
  assert.ok(rows(firm).some((r) => r.href === "/ai/assistant"), "firm: the merged row is hidden though the assistant runs");
  // Neither live: hidden as before.
  const closed = getSidebarByUserType("lawyer", "full", null, [], null, null, null, false, null, "advocate", null, new Set(["communicate"]));
  assert.equal(rows(closed).some((r) => r.href === "/ai/assistant"), false);
});
