/**
 * A-07 (profile audit 2026-12-10): «+ إضافة سريعة» reads the office gate. On
 * the free side the items the server refuses there (case, client, deadline,
 * ledger) show 🔒 with the plan's name and lead to the plans, instead of a
 * modal whose save is refused. While the gate loads they are not offered.
 * B-05: on the lawyer's own dashboard a firm member whose role does not open
 * «جلسات المكتب» gets no hearing and no deadline item.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QUICK_ADD_ITEMS, quickAddItemState, visibleQuickAddItems } from "./quickAddItems.ts";

const read = (p: string) => readFileSync(join(import.meta.dirname, p), "utf8");

test("the office items: locked on the free side, hidden while the gate loads, open otherwise", () => {
  for (const id of ["case", "client", "deadline", "ledger"] as const) {
    assert.equal(quickAddItemState(id, { locked: true, pending: false }), "locked", id);
    assert.equal(quickAddItemState(id, { locked: false, pending: true }), "hidden", id);
    assert.equal(quickAddItemState(id, { locked: false, pending: false }), "open", id);
  }
  for (const id of ["hearing", "task", "note"] as const) {
    assert.equal(quickAddItemState(id, { locked: true, pending: false }), "open", `${id}: free on a market case / personal`);
    assert.equal(quickAddItemState(id, { locked: false, pending: true }), "open", id);
  }
  assert.equal(QUICK_ADD_ITEMS.length, 7, "no item added or removed");
});

test("B-05: a refused firm role loses hearing and deadline on the lawyer dashboard", () => {
  const ids = (ctx: Parameters<typeof visibleQuickAddItems>[0]) => visibleQuickAddItems(ctx).map((i) => i.id);
  assert.deepEqual(ids({ scope: "lawyer", memberFirmRole: "compliance_manager" }), ["case", "client", "task", "note", "ledger"]);
  assert.deepEqual(ids({ scope: "lawyer", memberFirmRole: "lawyer" }), ["case", "hearing", "client", "task", "deadline", "note", "ledger"]);
  assert.deepEqual(ids({ scope: "lawyer", memberFirmRole: null }), ["case", "hearing", "client", "task", "deadline", "note", "ledger"]);
});

test("QuickAdd draws a locked item as a 🔒 link to the plans", () => {
  const src = read("QuickAdd.tsx");
  assert.match(src, /const officeGate = useOfficeGateFor\("office"\);/);
  assert.match(src, /quickAddItemState\(item\.id, officeGate\)/);
  assert.match(src, /href=\{OFFICE_PLAN_PRICING_HREF\}/);
  assert.match(src, /<OfficeLockChip audience=\{lockAudience\} \/>/);
  assert.match(src, /const memberFirmRole = scope === "lawyer" && user\.affiliation\?\.entityType === "firm" \? user\.affiliation\.role : null;/);
  assert.match(src, /firmMember: !!user\.firmMembership, memberFirmRole,/);
});
