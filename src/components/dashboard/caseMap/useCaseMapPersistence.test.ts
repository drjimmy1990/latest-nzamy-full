/**
 * useCaseMapPersistence.test.ts — ENH-15: the case map's saving rules, ported
 * 1:1 from the old canvas (CaseGraphView.tsx, CODE-F24 / l24). The local
 * draft helpers are tested for real; the hook's wiring (which only shows in
 * source, like _canvas-wiring.test.ts) is pinned by reading it.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/caseMap/useCaseMapPersistence.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  caseMapDraftKey,
  clearCaseMapDraft,
  readCaseMapDraft,
  payloadViewport,
  toSavedViewport,
  writeCaseMapDraft,
  type DraftStorage,
} from "./caseMapDraft.ts";

const here = dirname(fileURLToPath(import.meta.url));
const hook = readFileSync(join(here, "useCaseMapPersistence.ts"), "utf8");

function memoryStorage(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}
const throwing: DraftStorage = {
  getItem: () => { throw new Error("blocked"); },
  setItem: () => { throw new Error("full"); },
  removeItem: () => { throw new Error("blocked"); },
};

test("the draft key is the old canvas's, so a draft left by it is still offered", () => {
  assert.equal(caseMapDraftKey("u1", "REQ-1", null), "nzamy:case-graph-draft:u1:REQ-1");
  assert.equal(caseMapDraftKey("u1", "REQ-1", "b9"), "nzamy:case-graph-draft:u1:REQ-1:b9");
  assert.equal(caseMapDraftKey(null, "REQ-1", null), null);
});

test("a draft is written, read back and cleared; junk reads as none", () => {
  const s = memoryStorage();
  const payload = { nodes: [], edges: [], viewport: { pan: { x: 1, y: 2 }, scale: 1.5 } };
  writeCaseMapDraft(s, "k", payload, "2026-12-06T10:00:00.000Z");
  assert.deepEqual(readCaseMapDraft(s, "k"), { payload, savedAt: "2026-12-06T10:00:00.000Z" });
  s.setItem("bad", "{not json");
  assert.equal(readCaseMapDraft(s, "bad"), null);
  s.setItem("shape", JSON.stringify({ payload: { nodes: 1 } }));
  assert.equal(readCaseMapDraft(s, "shape"), null);
  clearCaseMapDraft(s, "k");
  assert.equal(readCaseMapDraft(s, "k"), null);
});

test("blocked or full storage never throws", () => {
  assert.equal(readCaseMapDraft(throwing, "k"), null);
  writeCaseMapDraft(throwing, "k", { nodes: [], edges: [], viewport: { pan: { x: 0, y: 0 }, scale: 1 } }, "t");
  clearCaseMapDraft(throwing, "k");
});

test("groups ride in the viewport only when there are some", () => {
  assert.deepEqual(toSavedViewport({ pan: { x: 1, y: 2 }, scale: 1 }, []), { pan: { x: 1, y: 2 }, scale: 1 });
  const g = [{ id: "g", label: "أ", color: "#10b981", nodeIds: ["a", "b"], locked: true }];
  assert.deepEqual(toSavedViewport({ pan: { x: 0, y: 0 }, scale: 2 }, g), { pan: { x: 0, y: 0 }, scale: 2, groups: g });
});

// ── wiring (source) ──────────────────────────────────────────────────────────

test("autosave is created only after the read succeeded", () => {
  assert.match(hook, /if \(loadState !== "ready"\) return;[\s\S]*new GraphAutosave/);
});

test("every load path skips the autosave that seeding would trigger", () => {
  const skips = hook.match(/skipNextAutosave\.current = true;\s*\n\s*onLoadedRef\.current\(/g) ?? [];
  assert.ok(skips.length >= 2, `found ${skips.length}`);
});

test("a failed read leaves autosave off and can be retried", () => {
  assert.match(hook, /setLoadState\("readError"\)/);
  assert.match(hook, /\[caseId, loadTry\]/);
  assert.match(hook, /retryLoad: \(\) => setLoadTry\(\(n\) => n \+ 1\)/);
});

test("leaving the page keeps the draft and asks while anything is unsaved", () => {
  assert.match(hook, /addEventListener\("pagehide"/);
  assert.match(hook, /removeEventListener\("pagehide"/);
  assert.match(hook, /addEventListener\("beforeunload"/);
  assert.match(hook, /removeEventListener\("beforeunload"/);
  assert.match(hook, /void ctl\.dispose\(\)/);
});

test("the change effect sends groups through toSavedViewport (via payloadViewport)", () => {
  assert.match(hook, /viewport: payloadViewport\(viewport, readViewportRef\.current, doc\.groups\)/);
  const g = [{ id: "g", label: "x", color: "#C8A762", nodeIds: ["a"], locked: true }];
  assert.deepEqual(payloadViewport({ pan: { x: 0, y: 0 }, scale: 1 }, () => ({ pan: { x: 5, y: 6 }, scale: 2 }), g), { pan: { x: 5, y: 6 }, scale: 2, groups: g });
});

test("a draft is offered back, never applied silently", () => {
  assert.match(hook, /setOfferedDraft\(d\)/);
  assert.match(hook, /onLoadedRef\.current\(board, vp, true\)/);
});

test("the saved camera is the one on screen when the change happens (a fitted, never-panned board saves its fit)", () => {
  const state = { pan: { x: 0, y: 0 }, scale: 1 };
  const onScreen = { pan: { x: 140, y: 60 }, scale: 0.8 };
  assert.deepEqual(payloadViewport(state, () => onScreen, []), { pan: { x: 140, y: 60 }, scale: 0.8 });
  assert.deepEqual(payloadViewport(state, () => null, []), { pan: { x: 0, y: 0 }, scale: 1 }, "no board on screen yet → the state's camera");
  assert.deepEqual(payloadViewport(state, undefined, []), { pan: { x: 0, y: 0 }, scale: 1 });
});

test("opening a board never writes: the fitted camera reaches the payload only with a change", () => {
  // the controller is fed from ONE effect on [loadState, doc, viewport]; the
  // live camera is read inside it, never stored in state on open
  assert.match(hook, /autosave\.current\?\.change\(\{ nodes: doc\.nodes, edges: doc\.edges, viewport: payloadViewport\(viewport, readViewportRef\.current, doc\.groups\) \}\)/);
  assert.match(hook, /\}, \[loadState, doc, viewport\]\);/);
});
