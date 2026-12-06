/**
 * caseMapDraft — ENH-15: the case map's «مسودة محلية» (CODE-F24), ported from
 * the old canvas (CaseGraphView.tsx, which keeps its own private copy because
 * the business case page still mounts it).
 *
 * A change the server has not confirmed yet is kept in this browser under the
 * user, the case and the board until a save confirms it. The KEY is the old
 * canvas's, so a draft it left behind is offered back by the new map too.
 * Storage is injected (window.localStorage in the browser): private windows
 * and full storage throw, and every access here swallows that.
 */
import type { GraphEdge, GraphNode, NodeGroup, Point } from "../../../app/dashboard/business/kanban/_graph-model";

/** A type alias, not an interface: the save API takes Record<string, unknown>. */
export type SavedViewport = {
  pan: Point;
  scale: number;
  groups?: NodeGroup[];
};

export interface CaseMapPayload {
  nodes: GraphNode[];
  edges: GraphEdge[];
  viewport: SavedViewport;
}

export interface CaseMapDraft {
  payload: CaseMapPayload;
  savedAt: string;
}

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function caseMapDraftKey(userId: string | null | undefined, caseId: string, boardId: string | null): string | null {
  if (!userId || !caseId) return null;
  return `nzamy:case-graph-draft:${userId}:${caseId}${boardId ? `:${boardId}` : ""}`;
}

export function readCaseMapDraft(storage: DraftStorage, key: string): CaseMapDraft | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as CaseMapDraft;
    if (!d || !Array.isArray(d.payload?.nodes) || !Array.isArray(d.payload?.edges)) return null;
    return d;
  } catch {
    return null;
  }
}

export function writeCaseMapDraft(storage: DraftStorage, key: string, payload: CaseMapPayload, savedAt: string): void {
  try {
    storage.setItem(key, JSON.stringify({ payload, savedAt }));
  } catch {
    /* storage full or blocked */
  }
}

export function clearCaseMapDraft(storage: DraftStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* blocked */
  }
}

/**
 * NOTE-08 item 03: groups ride in the viewport jsonb — and only when there are
 * some, so a board without groups saves the same viewport as before.
 */
export function toSavedViewport(view: { pan: Point; scale: number }, groups: NodeGroup[]): SavedViewport {
  return groups.length > 0 ? { pan: view.pan, scale: view.scale, groups } : { pan: view.pan, scale: view.scale };
}

/**
 * The camera a save carries: the one ON SCREEN when the change happens
 * (`live`, read from the board), else the view state. A board opened with no
 * saved camera is fitted to its cards; that fit is not a change and saves
 * nothing, but the first edit after it saves the fitted camera, not {0,0,1}.
 */
export function payloadViewport(
  view: { pan: Point; scale: number },
  live: (() => { pan: Point; scale: number } | null) | undefined,
  groups: NodeGroup[],
): SavedViewport {
  return toSavedViewport(live?.() ?? view, groups);
}
