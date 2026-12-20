/**
 * What came back to the office when a member left (owner v10, 19 Dec 2026).
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/firm/memberHandover.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupHandover, handoverLineAr, handoverKindLabel } from "./memberHandover.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const MIGRATION = read("supabase/migrations/20270122_50_member_removal_returns_work.sql");

const at = "2026-12-20T10:00:00.123456+00:00";
const row = (member_user_id: string, kind: string, moved: number | string, this_change = true) => ({ member_user_id, kind, moved, moved_at: at, this_change });

test("rows of one kind of work are added up, in the order the office reads them", () => {
  const map = groupHandover([row("a", "case_notes", 2), row("a", "dashboard_notes", "3"), row("a", "service_requests", 4), row("b", "tasks", 1)]);
  assert.deepEqual(map.get("a"), {
    movedAt: at,
    thisChange: true,
    items: [{ label: "القضايا والطلبات", count: 4 }, { label: "الملاحظات", count: 5 }],
  });
  assert.equal(handoverLineAr(map.get("a")!), "القضايا والطلبات: ٤ · الملاحظات: ٥");
  assert.equal(handoverLineAr(map.get("b")!), "المهام: ١");
});

test("a kind the code does not know yet is still counted, never dropped", () => {
  const map = groupHandover([row("a", "some_new_table", 7)]);
  assert.deepEqual(map.get("a")!.items, [{ label: "سجلات أخرى", count: 7 }]);
});

test("a row that cannot be read is no number", () => {
  for (const bad of [null, {}, row("", "tasks", 1), row("a", "tasks", -1), row("a", "tasks", "x"), row("a", "tasks", 0)]) {
    assert.equal(groupHandover([bad as never]).size, 0, JSON.stringify(bad));
  }
  assert.equal(groupHandover(null).size, 0);
});

test("every table the database moves has a name on the page", () => {
  const specs = /create or replace function public\.firm_asset_specs\(\)[\s\S]*?\n\$\$;/.exec(MIGRATION)![0];
  const tables = new Set([...specs.matchAll(/^ {4}\('([a-z_]+)',\s+'[a-z_]+',/gm)].map((m) => m[1]));
  assert.ok(tables.size >= 18, `found ${tables.size}`);
  for (const table of tables) assert.notEqual(handoverKindLabel(table), "سجلات أخرى", table);
});

test("the removal answers with what moved, and never with «the plan is full»", () => {
  const route = read("src/app/api/v1/firm/members/[memberId]/route.ts");
  // the numbers are the caller's own question (his session), after the write
  assert.match(route, /status === "removed" \? await readFirmHandover\(supabase, firm\.id, row\.user_id\) : undefined/);
  assert.ok(route.indexOf("readFirmHandover(supabase") > route.indexOf(".update(patch)"));
  assert.match(route, /const full = status === "removed" \? null : limitRefusal\(error\);/);
  const list = read("src/app/api/v1/firm/members/route.ts");
  assert.match(list, /canManageFirmTeam\(callerFirm\)/);
  const page = read("src/app/dashboard/firm/team/page.tsx");
  assert.match(page, /handoverLineAr\(/);
});
