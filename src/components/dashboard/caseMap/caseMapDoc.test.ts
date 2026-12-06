/**
 * caseMapDoc.test.ts — ENH-15: the case map's document reducer (every edit one
 * undo step, loading none) and the «ترتيب» animation frames.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/caseMap/caseMapDoc.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import type { GraphNode } from "../../../app/dashboard/business/kanban/_graph-model";
import {
  arrangeFrames,
  arrangeTargets,
  canRedoMap,
  canUndoMap,
  caseMapReducer,
  initialCaseMapState,
  type CaseMapState,
} from "./caseMapDoc.ts";
import type { CaseMapDoc } from "./caseMapModel.ts";

const card = (id: string, x = 0, y = 0): GraphNode => ({
  id,
  type: "custom",
  title: id,
  desc: "",
  pos: { x, y },
  author: { name: "م", color: "#C8A762", role: "lawyer" },
});

const doc3: CaseMapDoc = {
  nodes: [card("a", 0, 0), card("b", 300, 0), card("c", 600, 0)],
  edges: [{ id: "e1", from: "a", to: "b", type: "support", label: "" }],
  groups: [],
};

function loaded(doc: CaseMapDoc = doc3): CaseMapState {
  return caseMapReducer(initialCaseMapState(), { type: "load", doc });
}

test("loading a saved map is not an undo step", () => {
  const s = loaded();
  assert.deepEqual(s.doc, doc3);
  assert.equal(canUndoMap(s), false);
  assert.equal(canRedoMap(s), false);
});

test("an edit is one undo step, and redo puts it back", () => {
  const s0 = loaded();
  const s1 = caseMapReducer(s0, { type: "addNodes", nodes: [card("d")] });
  assert.equal(s1.doc.nodes.length, 4);
  const s2 = caseMapReducer(s1, { type: "undo" });
  assert.deepEqual(s2.doc, doc3);
  assert.equal(canRedoMap(s2), true);
  const s3 = caseMapReducer(s2, { type: "redo" });
  assert.deepEqual(s3.doc, s1.doc);
});

test("moving three cards at once is ONE undo step", () => {
  const s1 = caseMapReducer(loaded(), { type: "moveNodes", positions: { a: { x: 1, y: 1 }, b: { x: 2, y: 2 }, c: { x: 3, y: 3 } } });
  assert.deepEqual(s1.doc.nodes.map((n) => n.pos), [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]);
  assert.equal(s1.history.past.length, 1);
  assert.deepEqual(caseMapReducer(s1, { type: "undo" }).doc, doc3);
});

test("deleting a card removes its arrows and its place in a group", () => {
  const grouped = caseMapReducer(loaded(), { type: "group", ids: ["a", "b", "c"], groupId: "g1", label: "فريق" });
  assert.equal(grouped.doc.groups[0].label, "فريق");
  const s = caseMapReducer(grouped, { type: "deleteNodes", ids: ["a"] });
  assert.deepEqual(s.doc.nodes.map((n) => n.id), ["b", "c"]);
  assert.deepEqual(s.doc.edges, []);
  assert.deepEqual(s.doc.groups[0].nodeIds, ["b", "c"]);
});

test("connect refuses a self-loop and a duplicate, without an undo step", () => {
  const s0 = loaded();
  const self = caseMapReducer(s0, { type: "connect", edge: { id: "x", from: "a", to: "a", type: "neutral", label: "" } });
  assert.equal(self, s0);
  const dup = caseMapReducer(s0, { type: "connect", edge: { id: "y", from: "a", to: "b", type: "support", label: "" } });
  assert.equal(dup, s0);
  const ok = caseMapReducer(s0, { type: "connect", edge: { id: "z", from: "b", to: "c", type: "neutral", label: "" } });
  assert.equal(ok.doc.edges.length, 2);
  assert.equal(ok.history.past.length, 1);
});

test("updateNode, updateEdge, deleteEdges each record one step", () => {
  let s = loaded();
  s = caseMapReducer(s, { type: "updateNode", id: "a", patch: { title: "جديد", urgent: true } });
  assert.equal(s.doc.nodes[0].title, "جديد");
  assert.equal(s.doc.nodes[0].urgent, true);
  s = caseMapReducer(s, { type: "updateEdge", id: "e1", patch: { type: "conflict", label: "يعارض" } });
  assert.equal(s.doc.edges[0].type, "conflict");
  s = caseMapReducer(s, { type: "deleteEdges", ids: ["e1"] });
  assert.deepEqual(s.doc.edges, []);
  assert.equal(s.history.past.length, 3);
});

test("ungroup and lock toggle", () => {
  let s = caseMapReducer(loaded(), { type: "group", ids: ["a", "b"], groupId: "g1", label: "أ" });
  const locked = s.doc.groups[0].locked;
  s = caseMapReducer(s, { type: "toggleGroupLock", groupId: "g1" });
  assert.equal(s.doc.groups[0].locked, !locked);
  s = caseMapReducer(s, { type: "ungroup", groupId: "g1" });
  assert.deepEqual(s.doc.groups, []);
  assert.ok(s.doc.nodes.every((n) => n.groupId === undefined));
});

test("an edit that changes nothing returns the same state", () => {
  const s0 = loaded();
  assert.equal(caseMapReducer(s0, { type: "updateNode", id: "missing", patch: { title: "x" } }), s0);
  assert.equal(caseMapReducer(s0, { type: "deleteNodes", ids: [] }), s0);
  assert.equal(caseMapReducer(s0, { type: "moveNodes", positions: {} }), s0);
  assert.equal(caseMapReducer(s0, { type: "undo" }), s0);
});

test("replace is an undo step (a restored draft, an import)", () => {
  const s = caseMapReducer(loaded(), { type: "replace", doc: { nodes: [card("z")], edges: [], groups: [] } });
  assert.equal(s.doc.nodes[0].id, "z");
  assert.deepEqual(caseMapReducer(s, { type: "undo" }).doc, doc3);
});

test("the history keeps the last 40 steps", () => {
  let s = loaded();
  for (let i = 0; i < 41; i++) s = caseMapReducer(s, { type: "addNodes", nodes: [card(`n${i}`)] });
  let undos = 0;
  while (canUndoMap(s)) {
    s = caseMapReducer(s, { type: "undo" });
    undos++;
  }
  assert.equal(undos, 40);
});

test("arrange frames: 24 frames, ends exactly on target, never moves away", () => {
  const from = { a: { x: 0, y: 0 }, b: { x: 100, y: 50 } };
  const to = { a: { x: 400, y: 300 }, b: { x: -100, y: 10 } };
  const frames = arrangeFrames(from, to);
  assert.equal(frames.length, 24);
  assert.deepEqual(frames[23], to);
  for (const id of ["a", "b"] as const) {
    let prev = Infinity;
    for (const f of frames) {
      const d = Math.hypot(f[id].x - to[id].x, f[id].y - to[id].y);
      assert.ok(d <= prev + 1e-9, `${id} moved away`);
      prev = d;
    }
  }
  assert.deepEqual(arrangeFrames(from, to, 1), [to]);
});

test("arrange targets are deterministic and cover every card", () => {
  const a = arrangeTargets(doc3);
  const b = arrangeTargets(doc3);
  assert.deepEqual(a, b);
  assert.deepEqual(Object.keys(a).sort(), ["a", "b", "c"]);
});
