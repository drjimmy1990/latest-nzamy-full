import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EDGE_LABEL_PRESETS, edgeInFocus, firstNeighbours } from "./_graph-focus.ts";
import { boardShortcut } from "./_graph-clipboard.ts";

const e = (from: string, to: string) => ({ from, to });
// l27: the old canvas (CaseGraphView + _use-case-graph-state) is deleted; the
// same rows are pinned on «خريطة القضية» (src/components/dashboard/caseMap).
const caseMap = (f: string) =>
  readFileSync(new URL(`../../../../components/dashboard/caseMap/${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("row 51: the focused card and its first neighbours, both directions, nothing further", () => {
  const edges = [e("a", "b"), e("c", "a"), e("b", "d")];
  assert.deepEqual([...firstNeighbours(edges, "a")!].sort(), ["a", "b", "c"]);
  assert.deepEqual([...firstNeighbours(edges, "z")!], ["z"], "a lone card is its own focus");
  assert.equal(firstNeighbours(edges, null), null);
  assert.equal(edgeInFocus(e("a", "b"), "a"), true);
  assert.equal(edgeInFocus(e("b", "d"), "a"), false);
  assert.equal(edgeInFocus(e("b", "d"), null), true);
});

test("row 54: the reference's three relation names are offered on every arrow label", () => {
  assert.deepEqual([...EDGE_LABEL_PRESETS], ["يستند إلى", "يؤيد", "يناقض"]);
  const menus = caseMap("CaseMapMenus.tsx");
  assert.match(menus, /EDGE_LABEL_PRESETS/);
  assert.match(menus, /list=\{EDGE_LABEL_LIST_ID\}/);
  assert.match(menus, /<datalist id=\{EDGE_LABEL_LIST_ID\}>/);
});

test("row 56: Ctrl/⌘+A selects every card on any layout; the board ignores it inside a field", () => {
  const k = (code: string, key: string, m: Record<string, boolean> = {}) =>
    ({ code, key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });
  assert.equal(boardShortcut(k("KeyA", "ش", { ctrlKey: true })), "selectAll");
  assert.equal(boardShortcut(k("KeyA", "a", { metaKey: true })), "selectAll");
  assert.equal(boardShortcut(k("KeyA", "a")), null);
  const keys = caseMap("caseMapKeys.ts");
  const canvas = caseMap("StrategicMapCanvas.tsx");
  assert.match(keys, /if \(b === "selectAll"\) return \{ action: "selectAll", prevent: true \};/);
  assert.match(canvas, /case "selectAll":\s*setFlowNodes\(\(ns\) => ns\.map\(\(n\) => \(n\.type === "card" \? \{ \.\.\.n, selected: true \} : n\)\)\);/);
  // The field check runs before any board shortcut.
  assert.ok(keys.indexOf("if (isEditableTarget(ctx.target) || isEditableTarget(ctx.active)) return null;") > 0);
  assert.ok(keys.indexOf("isEditableTarget(ctx.target)") < keys.indexOf("const b = boardShortcut(e)"));
});

test("row 51: the view fades cards and arrows outside the hovered card's neighbourhood", () => {
  const model = caseMap("caseMapModel.ts");
  assert.match(model, /export function hoverFocus\(doc: CaseMapDoc, id: string \| null\): Set<string> \| null \{\s*const near = firstNeighbours\(doc\.edges, id\);/);
  assert.match(caseMap("StrategicMapCanvas.tsx"), /const near = hoverFocus\(doc, hoveredId\);/);
  assert.match(caseMap("CaseMapCard.tsx"), /const faded = !!focus && !focus\.near\.has\(id\);/);
  assert.match(caseMap("CaseMapEdge.tsx"), /const faded = !!focus && source !== focus\.id && target !== focus\.id;/);
});
