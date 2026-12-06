/**
 * caseMapDoc — ENH-15: what the case map's cards, arrows and groups are, as a
 * pure reducer with its undo history, plus the «ترتيب» frames.
 *
 * RULES (same as the old canvas, _use-case-graph-state.ts):
 * - Loading a saved map is NOT an undo step (the first Ctrl+Z must never empty
 *   the board, which autosave would then write over the case).
 * - Every other change is exactly ONE undo step, however many cards it touches
 *   (a drag of a selection, an import, the AI cards, an arrange).
 * - A change that changes nothing returns the same state object, so nothing
 *   is recorded and nothing is saved.
 * - The history keeps 40 steps (_graph-history HISTORY_LIMIT).
 */
import type { GraphEdge, GraphNode, Point } from "../../../app/dashboard/business/kanban/_graph-model";
import {
  canRedo,
  canUndo,
  emptyHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type History,
} from "../../../app/dashboard/business/kanban/_graph-history.ts";
import { groupNodes, reconcileGroups, removeNodes } from "../../../app/dashboard/business/kanban/_graph-groups.ts";
import { forceLayout } from "../../../app/dashboard/business/kanban/_graph-layout.ts";
import { EMPTY_CASE_MAP, withPositions, type CaseMapDoc } from "./caseMapModel.ts";

export interface CaseMapState {
  doc: CaseMapDoc;
  history: History<CaseMapDoc>;
}

export type CaseMapAction =
  | { type: "load"; doc: CaseMapDoc }
  | { type: "replace"; doc: CaseMapDoc }
  | { type: "addNodes"; nodes: GraphNode[] }
  | { type: "updateNode"; id: string; patch: Partial<GraphNode> }
  | { type: "moveNodes"; positions: Record<string, Point> }
  | { type: "deleteNodes"; ids: string[] }
  | { type: "connect"; edge: GraphEdge }
  | { type: "updateEdge"; id: string; patch: Partial<GraphEdge> }
  | { type: "deleteEdges"; ids: string[] }
  /** `groupId` comes from the caller so the reducer stays pure. */
  | { type: "group"; ids: string[]; groupId: string; label?: string }
  | { type: "ungroup"; groupId: string }
  | { type: "toggleGroupLock"; groupId: string }
  | { type: "undo" }
  | { type: "redo" };

export function initialCaseMapState(doc: CaseMapDoc = EMPTY_CASE_MAP): CaseMapState {
  return { doc, history: emptyHistory<CaseMapDoc>() };
}

export const canUndoMap = (s: CaseMapState): boolean => canUndo(s.history);
export const canRedoMap = (s: CaseMapState): boolean => canRedo(s.history);

/** Apply a change: null = nothing changed (same state back, nothing recorded). */
function record(state: CaseMapState, next: CaseMapDoc | null): CaseMapState {
  if (next === null || next === state.doc) return state;
  return { doc: next, history: pushHistory(state.history, state.doc) };
}

function edit(doc: CaseMapDoc, action: CaseMapAction): CaseMapDoc | null {
  switch (action.type) {
    case "replace":
      return action.doc;
    case "addNodes": {
      if (action.nodes.length === 0) return null;
      return { ...doc, nodes: [...doc.nodes, ...action.nodes] };
    }
    case "updateNode": {
      if (!doc.nodes.some((n) => n.id === action.id)) return null;
      return { ...doc, nodes: doc.nodes.map((n) => (n.id === action.id ? { ...n, ...action.patch } : n)) };
    }
    case "moveNodes": {
      const ids = Object.keys(action.positions).filter((id) => doc.nodes.some((n) => n.id === id));
      if (ids.length === 0) return null;
      return withPositions(doc, action.positions);
    }
    case "deleteNodes": {
      const ids = action.ids.filter((id) => doc.nodes.some((n) => n.id === id));
      if (ids.length === 0) return null;
      return removeNodes(doc, ids);
    }
    case "connect": {
      const { edge } = action;
      if (edge.from === edge.to) return null;
      const has = (id: string) => doc.nodes.some((n) => n.id === id);
      if (!has(edge.from) || !has(edge.to)) return null;
      const dup = doc.edges.some((e) => e.from === edge.from && e.to === edge.to && e.type === edge.type);
      if (dup) return null;
      return { ...doc, edges: [...doc.edges, edge] };
    }
    case "updateEdge": {
      if (!doc.edges.some((e) => e.id === action.id)) return null;
      return { ...doc, edges: doc.edges.map((e) => (e.id === action.id ? { ...e, ...action.patch } : e)) };
    }
    case "deleteEdges": {
      const gone = new Set(action.ids);
      const edges = doc.edges.filter((e) => !gone.has(e.id));
      return edges.length === doc.edges.length ? null : { ...doc, edges };
    }
    case "group": {
      const made = groupNodes(doc, action.ids, action.groupId);
      if (!made) return null;
      const label = action.label?.trim();
      const groups = label ? made.groups.map((g) => (g.id === action.groupId ? { ...g, label } : g)) : made.groups;
      return { ...doc, nodes: made.nodes, groups };
    }
    case "ungroup": {
      if (!doc.groups.some((g) => g.id === action.groupId)) return null;
      const nodes = doc.nodes.map((n) => {
        if (n.groupId !== action.groupId) return n;
        const copy = { ...n };
        delete copy.groupId;
        return copy;
      });
      return { ...doc, ...reconcileGroups(nodes, doc.groups.filter((g) => g.id !== action.groupId)) };
    }
    case "toggleGroupLock": {
      if (!doc.groups.some((g) => g.id === action.groupId)) return null;
      return { ...doc, groups: doc.groups.map((g) => (g.id === action.groupId ? { ...g, locked: !g.locked } : g)) };
    }
    default:
      return null;
  }
}

export function caseMapReducer(state: CaseMapState, action: CaseMapAction): CaseMapState {
  switch (action.type) {
    case "load":
      return initialCaseMapState(action.doc);
    case "undo": {
      const r = undoHistory(state.history, state.doc);
      return r ? { doc: r.state, history: r.history } : state;
    }
    case "redo": {
      const r = redoHistory(state.history, state.doc);
      return r ? { doc: r.state, history: r.history } : state;
    }
    default:
      return record(state, edit(state.doc, action));
  }
}

/** Where «ترتيب» puts each card: the old canvas's seeded force layout. */
export function arrangeTargets(doc: CaseMapDoc): Record<string, Point> {
  const laid = forceLayout(doc.nodes, doc.edges);
  const out: Record<string, Point> = {};
  for (const [id, p] of laid) out[id] = { x: p.x, y: p.y };
  return out;
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * The positions of each animation frame from `from` to `to` (ease-out). The
 * last frame IS `to`, so the board ends exactly where one undo step puts it.
 */
export function arrangeFrames(
  from: Record<string, Point>,
  to: Record<string, Point>,
  frames = 24,
): Record<string, Point>[] {
  const n = Math.max(1, Math.floor(frames));
  const out: Record<string, Point>[] = [];
  for (let i = 1; i <= n; i++) {
    if (i === n) {
      out.push(to);
      break;
    }
    const t = easeOutCubic(i / n);
    const frame: Record<string, Point> = {};
    for (const id of Object.keys(to)) {
      const a = from[id] ?? to[id];
      const b = to[id];
      frame[id] = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    out.push(frame);
  }
  return out;
}
