"use client";

/**
 * CaseMapEdge — ENH-15: an arrow of the strategic case map. It leaves the
 * side of one card that faces the other and ends on the facing side of that
 * card («border to border»), with the old canvas's curve (_graph-geometry
 * edgeCurve on each card's REAL measured box), so it does not matter which of
 * the four dots the person dragged from.
 *
 * Styles are the old canvas's: support solid green, conflict red dashed
 * «6 4», neutral grey dotted «2 4». A click on the line opens its menu (the
 * canvas's onEdgeClick); the label lets clicks through to the line.
 */
import { createContext, memo, useContext } from "react";
import { BaseEdge, EdgeLabelRenderer, useInternalNode, type EdgeProps, type InternalNode } from "@xyflow/react";
import { EDGE_CONFIG } from "@/app/dashboard/business/kanban/_graph-model";
import { curveMidpoint, curvePath, edgeCurve, type Box } from "@/app/dashboard/business/kanban/_graph-geometry";
import { CARD_H, CARD_W, type CaseMapFlowEdge } from "./caseMapModel";

/**
 * The hovered card and its first neighbours (owner row 51, kept from the old
 * canvas): cards outside `near` and arrows not touching `id` fade. Null: no
 * card hovered, or one with no arrows — nothing fades.
 */
export type CaseMapFocus = { id: string; near: Set<string> } | null;
export const CaseMapFocusContext = createContext<CaseMapFocus>(null);
export const FADED_OPACITY = 0.25;

function boxOf(n: InternalNode | undefined): Box | null {
  if (!n) return null;
  const p = n.internals.positionAbsolute;
  return { x: p.x, y: p.y, w: n.measured?.width ?? CARD_W, h: n.measured?.height ?? CARD_H };
}

const CaseMapEdge = memo(function CaseMapEdge({ id, source, target, data, selected, markerEnd }: EdgeProps<CaseMapFlowEdge>) {
  const from = boxOf(useInternalNode(source));
  const to = boxOf(useInternalNode(target));
  const focus = useContext(CaseMapFocusContext);
  if (!from || !to || !data) return null;
  const faded = !!focus && source !== focus.id && target !== focus.id;
  const edge = data.edge;
  const cfg = EDGE_CONFIG[edge.type] ?? EDGE_CONFIG.neutral;
  const curve = edgeCurve(from, to);
  const mid = curveMidpoint(curve);
  const width = (edge.width ?? 2) + (selected ? 1.5 : 0);
  return (
    <>
      <BaseEdge
        id={id}
        path={curvePath(curve)}
        markerEnd={markerEnd}
        interactionWidth={20}
        style={{ stroke: edge.color ?? cfg.color, strokeWidth: width, strokeDasharray: cfg.dash || undefined, opacity: faded ? FADED_OPACITY : 1, transition: "opacity 150ms" }}
      />
      {edge.label && (
        <EdgeLabelRenderer>
          <div
            dir="auto"
            className="pointer-events-none absolute max-w-[180px] truncate transition-opacity rounded-md border border-zinc-200 bg-white/95 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700 shadow-sm dark:border-white/10 dark:bg-zinc-900/95 dark:text-zinc-300"
            style={{ transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)`, opacity: faded ? FADED_OPACITY : 1 }}
          >
            {edge.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

export default CaseMapEdge;
