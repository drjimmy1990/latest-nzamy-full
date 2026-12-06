/**
 * caseMapModel.test.ts — ENH-15: the seven card colours and the adapters
 * between the saved case map (GraphNode / GraphEdge, public.case_graphs) and
 * @xyflow/react.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/caseMap/caseMapModel.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import type { GraphNode, NodeType } from "../../../app/dashboard/business/kanban/_graph-model";
import {
  CASE_MAP_COLORS,
  colorKeyOf,
  customColorFor,
  groupFrames,
  hoverFocus,
  lockedDragMembers,
  resizePatch,
  toFlowEdges,
  toFlowNodes,
  withPositions,
  type CaseMapDoc,
} from "./caseMapModel.ts";

test("legacy class strings written by the old canvas map to their colour", () => {
  assert.equal(colorKeyOf("bg-[#1e3a5f] text-white border-blue-400/30"), "blue");
  assert.equal(colorKeyOf("bg-[#114b3a] text-white border-emerald-400/30"), "emerald");
  assert.equal(colorKeyOf("bg-[#5c2424] text-white border-red-400/30"), "red");
  assert.equal(colorKeyOf("bg-[#3d2f00] text-white border-[#C8A762]/30"), "gold");
});

test("the old default swatches, nothing, and junk are «no colour»", () => {
  assert.equal(colorKeyOf("bg-zinc-800 text-white border-zinc-500/30"), null);
  assert.equal(colorKeyOf("bg-white text-zinc-900 border-zinc-300"), null);
  assert.equal(colorKeyOf(undefined), null);
  assert.equal(colorKeyOf("garbage"), null);
});

test("the seven colours, in order, with the reference swatches", () => {
  assert.deepEqual(
    CASE_MAP_COLORS.map((c) => [c.key, c.label, c.hex]),
    [
      ["gold", "ذهبي", "#C8A762"],
      ["red", "أحمر", "#ff4d6d"],
      ["emerald", "زمردي", "#2fd1a0"],
      ["blue", "أزرق", "#38b6ff"],
      ["purple", "بنفسجي", "#b388ff"],
      ["orange", "برتقالي", "#ec7a38"],
      ["grey", "رمادي", "#64748b"],
    ],
  );
});

test("every colour round-trips and writes a value the old canvas renders", () => {
  for (const c of CASE_MAP_COLORS) {
    const stored = customColorFor(c.key);
    assert.equal(colorKeyOf(stored), c.key, c.key);
    assert.ok(stored?.startsWith("bg-["), c.key);
    assert.ok(stored?.includes("text-white"), c.key);
    assert.equal(stored, c.customColor, c.key);
  }
  assert.equal(customColorFor(null), undefined);
});

test("the four colours the old canvas offered keep its exact strings", () => {
  assert.equal(customColorFor("blue"), "bg-[#1e3a5f] text-white border-blue-400/30");
  assert.equal(customColorFor("emerald"), "bg-[#114b3a] text-white border-emerald-400/30");
  assert.equal(customColorFor("red"), "bg-[#5c2424] text-white border-red-400/30");
  assert.equal(customColorFor("gold"), "bg-[#3d2f00] text-white border-[#C8A762]/30");
});

const KINDS: NodeType[] = ["person", "doc", "law", "event", "evidence", "custom", "link", "checklist"];

function fullNode(type: NodeType, i: number): GraphNode {
  return {
    id: `n${i}`,
    type,
    title: `عنوان ${i}`,
    desc: `وصف **${i}**`,
    pos: { x: i * 250, y: i * 40 },
    author: { name: "م. أحمد", color: "#C8A762", role: "lawyer" },
    meta: `meta ${i}`,
    w: 240 + i,
    h: 130 + i,
    customColor: i % 2 ? "bg-[#1e3a5f] text-white border-blue-400/30" : undefined,
    groupId: "g1",
    notes: `ملاحظة ${i}`,
    urgent: i % 3 === 0,
    url: "https://example.com/a",
    checklist: [{ id: `c${i}`, text: "بند", done: i % 2 === 0 }],
    ref: { ref_type: "hearing", ref_id: `h${i}`, label: "جلسة" },
  };
}

function docOf(nodes: GraphNode[]): CaseMapDoc {
  return {
    nodes,
    edges: [{ id: "e1", from: nodes[0].id, to: nodes[1].id, type: "support", label: "يدعم" }],
    groups: [{ id: "g1", label: "مجموعة", color: "#3b82f6", nodeIds: nodes.map((n) => n.id), locked: false }],
  };
}

test("round trip keeps every field of every card kind", () => {
  const nodes = KINDS.map(fullNode);
  const flow = toFlowNodes(docOf(nodes));
  assert.equal(flow.length, nodes.length);
  flow.forEach((f, i) => {
    assert.deepEqual(f.data.node, nodes[i]);
    assert.deepEqual(f.position, nodes[i].pos);
    assert.equal(f.id, nodes[i].id);
    assert.equal(f.type, "card");
  });
  assert.equal(flow[1].data.colorKey, "blue");
  assert.equal(flow[0].data.colorKey, null);
});

test("edges become caseEdge with source/target and keep the saved edge", () => {
  const doc = docOf(KINDS.slice(0, 2).map(fullNode));
  const [e] = toFlowEdges(doc);
  assert.equal(e.type, "caseEdge");
  assert.equal(e.source, "n0");
  assert.equal(e.target, "n1");
  assert.deepEqual(e.data?.edge, doc.edges[0]);
});

test("withPositions moves only the listed cards and keeps the others as they were", () => {
  const doc = docOf(KINDS.slice(0, 3).map(fullNode));
  const next = withPositions(doc, { n1: { x: 5, y: 6 } });
  assert.deepEqual(next.nodes[1].pos, { x: 5, y: 6 });
  assert.equal(next.nodes[0], doc.nodes[0]);
  assert.equal(next.nodes[2], doc.nodes[2]);
  assert.deepEqual({ ...next.nodes[1], pos: doc.nodes[1].pos }, doc.nodes[1]);
  assert.equal(next.edges, doc.edges);
  assert.equal(next.groups, doc.groups);
});

test("groupFrames wraps the members that exist and skips empty groups", () => {
  const a = { ...fullNode("custom", 0), id: "a", pos: { x: 0, y: 0 }, w: undefined, h: undefined };
  const b = { ...fullNode("custom", 1), id: "b", pos: { x: 300, y: 200 }, w: undefined, h: undefined };
  const doc: CaseMapDoc = {
    nodes: [a, b],
    edges: [],
    groups: [
      { id: "g1", label: "أ", color: "#10b981", nodeIds: ["a", "b", "gone"], locked: true },
      { id: "g2", label: "ب", color: "#ef4444", nodeIds: ["gone"], locked: false },
    ],
  };
  assert.deepEqual(groupFrames(doc), [
    { id: "g1", label: "أ", color: "#10b981", locked: true, x: -24, y: -24, w: 300 + 220 + 48, h: 200 + 120 + 48 },
  ]);
});

// ── CP1 review fixes ──────────────────────────────────────────────────────────
function groupDoc(locked: boolean): CaseMapDoc {
  const at = (id: string, x: number, y: number) => ({ ...fullNode("custom", 0), id, pos: { x, y } });
  return {
    nodes: [at("a", 0, 0), at("b", 300, 0), at("c", 600, 0)],
    edges: [],
    groups: [{ id: "g1", label: "أ", color: "#10b981", nodeIds: ["a", "b", "gone"], locked }],
  };
}

test("lockedDragMembers: a locked group's card drags its whole group, like its frame", () => {
  const locked = groupDoc(true);
  const viaCard = lockedDragMembers(locked, "a");
  assert.deepEqual(viaCard && Object.fromEntries(viaCard), { a: { x: 0, y: 0 }, b: { x: 300, y: 0 } });
  const viaFrame = lockedDragMembers(locked, "frame:g1");
  assert.deepEqual(viaFrame && Object.fromEntries(viaFrame), { a: { x: 0, y: 0 }, b: { x: 300, y: 0 } });
  assert.equal(lockedDragMembers(locked, "c"), null, "a card in no group moves alone");
  assert.equal(lockedDragMembers(locked, "frame:nope"), null);
  assert.equal(lockedDragMembers(groupDoc(false), "a"), null, "an unlocked group's card moves alone");
});

test("hoverFocus: the card, its first neighbours both ways; nothing fades for a card with no arrows", () => {
  const doc: CaseMapDoc = {
    nodes: ["a", "b", "c", "d"].map((id, i) => ({ ...fullNode("custom", i), id })),
    edges: [
      { id: "e1", from: "a", to: "b", type: "support", label: "" },
      { id: "e2", from: "c", to: "a", type: "conflict", label: "" },
    ],
    groups: [],
  };
  assert.deepEqual([...(hoverFocus(doc, "a") ?? [])].sort(), ["a", "b", "c"]);
  assert.deepEqual([...(hoverFocus(doc, "b") ?? [])].sort(), ["a", "b"]);
  assert.equal(hoverFocus(doc, "d"), null);
  assert.equal(hoverFocus(doc, null), null);
});

test("resizePatch: whole pixels, never under the old canvas's 180 × 90", () => {
  assert.deepEqual(resizePatch({ x: 10.4, y: -3.6, width: 260.5, height: 140.2 }), { pos: { x: 10, y: -4 }, w: 261, h: 140 });
  assert.deepEqual(resizePatch({ x: 0, y: 0, width: 120, height: 40 }), { pos: { x: 0, y: 0 }, w: 180, h: 90 });
});
