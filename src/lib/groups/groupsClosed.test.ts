/**
 * groupsClosed.test.ts — owner question ح١٤ (package v3, 11 Dec 2026):
 * «الحماية وربعي ليستا للبيع قبل اكتمال السعر والمنافع والتنفيذ».
 *
 * Every «ربعي» (group) entry point shows «قريباً» and none of them buys,
 * creates, joins or invites:
 *   - /dashboard/client/my-group: no prices, no create / join-by-code / invite
 *     controls (an existing member still sees the group's own roster, read-only);
 *   - /group/join/[code]: the invite link reads «قريباً» and joins nothing;
 *   - the menus: the «ربعي» row is a «قريباً» page, dropped from every menu;
 *   - checkout: no payable item for a group;
 *   - the API: POST create, join and invite answer 403 groups_closed before
 *     touching the database.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/groups/groupsClosed.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GROUPS_CLOSED_AR, GROUPS_CLOSED_CODE, GROUPS_OPEN, groupsClosedBody } from "./groupsClosed.ts";
import { isDeadHref } from "../../constants/navigation.deadRoutes.ts";
import { getSidebarByUserType } from "../../constants/navigation.sidebars.ts";
import { PAYABLE_ITEMS } from "../payments/catalog.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const MY_GROUP = "/dashboard/client/my-group";

test("ح١٤: groups are closed, with one Arabic refusal", () => {
  assert.equal(GROUPS_OPEN, false);
  assert.equal(GROUPS_CLOSED_CODE, "groups_closed");
  assert.match(GROUPS_CLOSED_AR, /«ربعي» قريباً/);
  assert.deepEqual(groupsClosedBody(), { error: GROUPS_CLOSED_AR, code: GROUPS_CLOSED_CODE });
});

test("ح١٤: POST create, join and invite refuse before any database work", () => {
  for (const rel of ["../../app/api/v1/groups/route.ts", "../../app/api/v1/groups/join/route.ts", "../../app/api/v1/groups/[id]/invite/route.ts"]) {
    const src = read(rel);
    const post = src.indexOf("export async function POST(");
    assert.ok(post >= 0, rel);
    const body = src.slice(post);
    const guard = body.indexOf("if (!GROUPS_OPEN) return NextResponse.json(groupsClosedBody(), { status: 403 });");
    assert.ok(guard > 0, `${rel}: the guard`);
    for (const work of ["createClient(", ".from(", ".insert(", ".rpc("]) {
      const at = body.indexOf(work);
      if (at >= 0) assert.ok(guard < at, `${rel}: guard before ${work}`);
    }
  }
});

test("ح١٤: «مجموعتي» sells, creates, joins and invites nothing, and says «قريباً»", () => {
  const page = read("../../app/dashboard/client/my-group/page.tsx");
  for (const gone of ["createGroup", "joinGroup", "inviteToGroup", "ر.س", "أنشئ مجموعة", "انضم بكود دعوة", "دعوة عضو", "أضف عضواً جديداً", 'get("action")']) {
    assert.ok(!page.includes(gone), gone);
  }
  assert.match(page, /<DashboardComingSoon\s+title="ربعي — قريباً"/);
  assert.match(page, /if \(!groupInfo\) \{\n\s+return \(\n\s+<div[^>]*>\n\s+<DashboardComingSoon/);
});

test("ح١٤: the invite link joins nothing and says «قريباً»", () => {
  const join = read("../../app/group/join/[code]/page.tsx");
  assert.match(join, /الانضمام إلى المجموعات قريباً/);
  for (const gone of ["fetch(", "joinGroup", "createClient", "apiMutate", "useParams"]) assert.ok(!join.includes(gone), gone);
});

test("ح١٤: no menu offers «ربعي», and checkout has nothing to sell for a group", () => {
  assert.equal(isDeadHref(MY_GROUP, "individual"), true);
  const menu = getSidebarByUserType("individual", "full");
  assert.ok(!menu.flatMap((g) => g.items).some((i) => i.href.startsWith(MY_GROUP)));
  const primary = read("../../constants/navigation.sidebars.primary.ts");
  assert.match(primary, /\{ label: "ربعي",\s+labelEn: "My Group",\s+href: "\/dashboard\/client\/my-group", icon: "UsersThree", badge: "قريباً"/);
  for (const id of Object.keys(PAYABLE_ITEMS)) assert.doesNotMatch(id, /group|rubai|ربعي/i, id);
});
