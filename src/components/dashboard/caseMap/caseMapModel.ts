/**
 * caseMapModel — ENH-15: the case map's saved document (GraphNode / GraphEdge
 * / NodeGroup, exactly as public.case_graphs and canvas_boards hold them) seen
 * as @xyflow/react nodes and edges, and back.
 *
 * The saved shape is frozen: the business case page still opens the same rows
 * in the old canvas. So a flow node CARRIES its GraphNode untouched in
 * `data.node`; only `pos` ever changes from the canvas (withPositions).
 */
import type { Edge, Node } from "@xyflow/react";
import type { EdgeType, GraphEdge, GraphNode, NodeGroup, Point } from "../../../app/dashboard/business/kanban/_graph-model";
import { colorKeyOf, type CaseMapColorKey } from "../../../lib/services/caseMapColors.ts";
import { firstNeighbours } from "../../../app/dashboard/business/kanban/_graph-focus.ts";

export {
  CASE_MAP_COLORS,
  CASE_MAP_COLOR_KEYS,
  colorHex,
  colorKeyOf,
  customColorFor,
  isCaseMapColorKey,
  type CaseMapColor,
  type CaseMapColorKey,
} from "../../../lib/services/caseMapColors.ts";

export interface CaseMapDoc {
  nodes: GraphNode[];
  edges: GraphEdge[];
  groups: NodeGroup[];
}

export const EMPTY_CASE_MAP: CaseMapDoc = { nodes: [], edges: [], groups: [] };

/** Arabic names of the three arrow styles (the old canvas's legend words). */
export const EDGE_TYPE_LABELS: Record<EdgeType, string> = {
  support: "علاقة داعمة",
  conflict: "تعارض",
  neutral: "محايدة",
};

/** The old canvas's default card size (CaseGraphView / _graph-layout). */
export const CARD_W = 220;
export const CARD_H = 120;
/** The old canvas's smallest card (_use-case-graph-state resize). */
export const CARD_MIN_W = 180;
export const CARD_MIN_H = 90;
/** A group's frame is drawn as the flow node `frame:<group id>`. */
export const FRAME_PREFIX = "frame:";

export type CaseMapCardData = { node: GraphNode; colorKey: CaseMapColorKey | null };
export type CaseMapCardNode = Node<CaseMapCardData, "card">;
export type CaseMapEdgeData = { edge: GraphEdge };
export type CaseMapFlowEdge = Edge<CaseMapEdgeData, "caseEdge">;

export function toFlowNodes(doc: CaseMapDoc): CaseMapCardNode[] {
  return doc.nodes.map((node) => ({
    id: node.id,
    type: "card" as const,
    position: { x: node.pos.x, y: node.pos.y },
    // the card fills its node, so a resize (NodeResizer) shows while it happens
    width: node.w ?? CARD_W,
    data: { node, colorKey: colorKeyOf(node.customColor) },
  }));
}

export function toFlowEdges(doc: CaseMapDoc): CaseMapFlowEdge[] {
  return doc.edges.map((edge) => ({
    id: edge.id,
    type: "caseEdge" as const,
    source: edge.from,
    target: edge.to,
    data: { edge },
  }));
}

export function withPositions(doc: CaseMapDoc, moved: Record<string, Point>): CaseMapDoc {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      const p = moved[n.id];
      return p ? { ...n, pos: { x: p.x, y: p.y } } : n;
    }),
  };
}

export interface GroupFrame {
  id: string;
  label: string;
  color: string;
  locked: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function groupFrames(doc: CaseMapDoc, pad = 24): GroupFrame[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const out: GroupFrame[] = [];
  for (const g of doc.groups) {
    const members = g.nodeIds.map((id) => byId.get(id)).filter((n): n is GraphNode => !!n);
    if (members.length === 0) continue;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of members) {
      minX = Math.min(minX, n.pos.x);
      minY = Math.min(minY, n.pos.y);
      maxX = Math.max(maxX, n.pos.x + (n.w ?? CARD_W));
      maxY = Math.max(maxY, n.pos.y + (n.h ?? CARD_H));
    }
    out.push({
      id: g.id,
      label: g.label,
      color: g.color,
      locked: g.locked,
      x: minX - pad,
      y: minY - pad,
      w: maxX - minX + 2 * pad,
      h: maxY - minY + 2 * pad,
    });
  }
  return out;
}

/**
 * What a drag of `flowId` carries along: a frame (`frame:<id>`) or a card of a
 * LOCKED group moves every card of its group, as on the old canvas
 * (_use-case-graph-state: "dragged node is in a locked group → move whole
 * group"). Null: the card moves on its own (no group, or an unlocked one).
 * The map holds each member's position before the drag.
 */
export function lockedDragMembers(doc: CaseMapDoc, flowId: string): Map<string, Point> | null {
  const group = flowId.startsWith(FRAME_PREFIX)
    ? doc.groups.find((g) => FRAME_PREFIX + g.id === flowId)
    : doc.groups.find((g) => g.locked && g.nodeIds.includes(flowId));
  if (!group) return null;
  const ids = new Set(group.nodeIds);
  const members = new Map(doc.nodes.filter((n) => ids.has(n.id)).map((n) => [n.id, n.pos] as const));
  return members.size > 0 ? members : null;
}

/**
 * Owner row 51 (file 11), kept from the old canvas: while the pointer rests on
 * a card, it and the cards one arrow away stay full strength and the rest
 * fades. A card with no arrows has no neighbourhood: null, nothing fades.
 */
export function hoverFocus(doc: CaseMapDoc, id: string | null): Set<string> | null {
  const near = firstNeighbours(doc.edges, id);
  return near && near.size > 1 ? near : null;
}

/** A finished resize → the card's saved box: whole pixels, never under 180 × 90. */
export function resizePatch(p: { x: number; y: number; width: number; height: number }): { pos: Point; w: number; h: number } {
  return {
    pos: { x: Math.round(p.x), y: Math.round(p.y) },
    w: Math.max(CARD_MIN_W, Math.round(p.width)),
    h: Math.max(CARD_MIN_H, Math.round(p.height)),
  };
}
