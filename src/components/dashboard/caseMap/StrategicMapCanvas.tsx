"use client";

/**
 * StrategicMapCanvas — ENH-15: «خريطة استراتيجية», the strategic case map of
 * one case file, on @xyflow/react (the library the office map and the quick
 * board already use). It replaces the hand-drawn CaseGraphView on the lawyer
 * and firm case files; the business case page keeps the old one, and both read
 * and write the SAME saved rows (case_graphs / canvas_boards).
 *
 * WHO OWNS WHAT
 * - The document (cards, arrows, groups) lives in caseMapReducer: every
 *   change is one undo step, a load is none.
 * - xyflow holds only what is on screen: positions during a drag, selection,
 *   measured sizes. A drag is recorded ONCE, when it ends (moveNodes).
 * - Saving is useCaseMapPersistence: the same rules as the old canvas
 *   (nothing saves before the read succeeded; drafts are offered back;
 *   a colleague's newer save stops the autosave and asks).
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type OnMoveEnd,
  type OnNodeDrag,
  type XYPosition,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowClockwise, CheckCircle, CircleNotch, Crosshair, Warning } from "@phosphor-icons/react";
import { EDGE_CONFIG, TYPE_CONFIG, type GraphEdge, type GraphNode, type NodeType, type Point } from "@/app/dashboard/business/kanban/_graph-model";
import { copySelection, pasteClipboard, type BoardClipboard } from "@/app/dashboard/business/kanban/_graph-clipboard";
import { removeNodes } from "@/app/dashboard/business/kanban/_graph-groups";
import { candidatesToNodes, type ImportCandidate } from "@/app/dashboard/business/kanban/_graph-import";
import { askCanvasCard, suggestionsToNodes } from "@/app/dashboard/business/kanban/_graph-ai-card";
import { createRunAsker } from "@/lib/ai/aiRunClient";
import CaseImportDrawer from "@/app/dashboard/business/kanban/CaseImportDrawer";
import { canSeeLawyerTools } from "@/lib/ai/lawyerOnlyTools";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { useUser } from "@/hooks/useUser";
import {
  CARD_H,
  CARD_W,
  colorKeyOf,
  customColorFor,
  FRAME_PREFIX,
  groupFrames,
  hoverFocus,
  lockedDragMembers,
  toFlowEdges,
  toFlowNodes,
  type CaseMapCardNode,
  type CaseMapDoc,
  type CaseMapFlowEdge,
  type GroupFrame,
} from "./caseMapModel";
import {
  arrangeFrames,
  arrangeTargets,
  canRedoMap,
  canUndoMap,
  caseMapReducer,
  initialCaseMapState,
  type CaseMapAction,
} from "./caseMapDoc";
import { useCaseMapPersistence, type CaseMapView } from "./useCaseMapPersistence";
import CaseMapCard, { CaseMapCardContext, type CaseMapCardActions } from "./CaseMapCard";
import CaseMapEdge, { CaseMapFocusContext, type CaseMapFocus } from "./CaseMapEdge";
import { boardKey } from "./caseMapKeys";
import CaseMapGroupFrame, { CaseMapFrameContext, FRAME_HANDLE_CLASS, type CaseMapFrameActions, type CaseMapFrameNode } from "./CaseMapGroupFrame";
import { CardMenu, EdgeMenu, GroupMenu, PaneMenu } from "./CaseMapMenus";
import StrategicMapToolbar, { StrategicMapLegend } from "./StrategicMapToolbar";
import { CaseMapToolbarPortal } from "./CaseMapToolbarSlot";

type FlowNode = CaseMapCardNode | CaseMapFrameNode;
type At = { x: number; y: number };
type Menu =
  | { kind: "pane"; at: At; flow: XYPosition }
  | { kind: "card"; at: At; id: string }
  | { kind: "edge"; at: At; id: string }
  | { kind: "group"; at: At; id: string }
  | null;

const nodeTypes = { card: CaseMapCard, frame: CaseMapGroupFrame };
const edgeTypes = { caseEdge: CaseMapEdge };
const GRID = 8;
const PASTE_OFFSET: Point = { x: 32, y: 32 };
const DEFAULT_VIEW: CaseMapView = { pan: { x: 0, y: 0 }, scale: 1 };
const OPEN_FIT = { padding: 0.2, maxZoom: 1 };

let idSeq = 0;
function newId(prefix: string): string {
  idSeq += 1;
  return `${prefix}_${Date.now().toString(36)}${idSeq.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

const snap = (v: number) => Math.round(v / GRID) * GRID;

function newCard(kind: NodeType, pos: Point): GraphNode {
  return {
    id: newId("n"),
    type: kind,
    title: kind === "custom" ? "" : TYPE_CONFIG[kind].label,
    desc: "",
    pos,
    author: { name: "انت", role: "المحامي", color: "bg-blue-600" },
    ...(kind === "checklist" ? { checklist: [] } : {}),
    ...(kind === "link" ? { url: "" } : {}),
  };
}

function frameNode(f: GroupFrame): CaseMapFrameNode {
  return {
    id: `${FRAME_PREFIX}${f.id}`,
    type: "frame",
    position: { x: f.x, y: f.y },
    data: { frame: f },
    draggable: f.locked,
    selectable: false,
    connectable: false,
    focusable: false,
    zIndex: -1,
    dragHandle: `.${FRAME_HANDLE_CLASS}`,
    style: { pointerEvents: "none" },
  };
}

function withMarker(e: CaseMapFlowEdge): CaseMapFlowEdge {
  const edge = e.data?.edge;
  const color = edge?.color ?? EDGE_CONFIG[edge?.type ?? "neutral"]?.color ?? EDGE_CONFIG.neutral.color;
  return { ...e, markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 } };
}

export default function StrategicMapCanvas(props: { caseId: string; boardId: string | null; isDark: boolean; enableCaseImport: boolean }) {
  return (
    <ReactFlowProvider>
      <StrategicMapInner {...props} />
    </ReactFlowProvider>
  );
}

function StrategicMapInner({ caseId, boardId, isDark, enableCaseImport }: { caseId: string; boardId: string | null; isDark: boolean; enableCaseImport: boolean }) {
  const rf = useReactFlow<FlowNode, CaseMapFlowEdge>();
  const [state, dispatch] = useReducer(caseMapReducer, undefined, () => initialCaseMapState());
  const doc = state.doc;
  const docRef = useRef(doc);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);
  const [view, setView] = useState<CaseMapView>(DEFAULT_VIEW);
  const [hasSavedView, setHasSavedView] = useState(false);
  const flowReady = useRef(false);
  const flowArea = useRef<HTMLDivElement>(null);
  // A board opened with cards and no saved camera is fitted ONCE, when the
  // flow starts (onInit) — never by a prop that flips when the first card of
  // an empty board arrives. The fit is not a change: it saves nothing.
  const firstLoad = useRef(true);
  const fitOnOpen = useRef(false);

  // ── persistence ─────────────────────────────────────────────────────────
  const onLoaded = useCallback(
    (loaded: CaseMapDoc, vp: CaseMapView | null, recorded: boolean) => {
      dispatch(recorded ? { type: "replace", doc: loaded } : { type: "load", doc: loaded });
      const first = firstLoad.current;
      firstLoad.current = false;
      if (!vp) {
        if (first && loaded.nodes.length > 0) fitOnOpen.current = true;
        return;
      }
      setView(vp);
      setHasSavedView(true);
      if (flowReady.current) void rf.setViewport({ x: vp.pan.x, y: vp.pan.y, zoom: vp.scale });
    },
    [rf],
  );
  // The camera a save carries is the one on screen at the change, so the first
  // edit of a fitted, never-panned board saves its fit, not {0,0,1}.
  const readLiveViewport = useCallback((): CaseMapView | null => {
    if (!flowReady.current) return null;
    const vp = rf.getViewport();
    return { pan: { x: vp.x, y: vp.y }, scale: vp.zoom };
  }, [rf]);
  const persist = useCaseMapPersistence({ caseId, boardId, doc, viewport: view, readViewport: readLiveViewport, onLoaded });
  const { loadState, saveState, saveMessage, offeredDraft } = persist;

  // ── what xyflow draws: derived from the document, keeping on-screen state ─
  const frames = useMemo(() => groupFrames(doc), [doc]);
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [flowEdges, setFlowEdges, onEdgesChange] = useEdgesState<CaseMapFlowEdge>([]);
  const selectNext = useRef<Set<string> | null>(null);

  useEffect(() => {
    const pick = selectNext.current;
    selectNext.current = null;
    setFlowNodes((prev) => {
      const before = new Map(prev.map((n) => [n.id, n]));
      const next: FlowNode[] = [...frames.map(frameNode), ...toFlowNodes(doc)];
      return next.map((n) => {
        const p = before.get(n.id);
        const selected = pick ? pick.has(n.id) : (p?.selected ?? false);
        return p ? ({ ...n, selected, measured: p.measured } as FlowNode) : ({ ...n, selected } as FlowNode);
      });
    });
    setFlowEdges((prev) => {
      const sel = new Set(prev.filter((e) => e.selected).map((e) => e.id));
      return toFlowEdges(doc).map((e) => withMarker({ ...e, selected: sel.has(e.id) }));
    });
  }, [doc, frames, setFlowNodes, setFlowEdges]);

  const selectedCardIds = useMemo(
    () => flowNodes.filter((n) => n.type === "card" && n.selected).map((n) => n.id),
    [flowNodes],
  );
  const selectedEdgeIds = useMemo(() => flowEdges.filter((e) => e.selected).map((e) => e.id), [flowEdges]);

  // ── menus ──────────────────────────────────────────────────────────────
  const [menu, setMenu] = useState<Menu>(null);
  const [notesOpenId, setNotesOpenId] = useState<string | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const cardActions = useMemo<CaseMapCardActions>(
    () => ({
      isDark,
      update: (id, patch) => dispatch({ type: "updateNode", id, patch }),
      resize: (id, box) => dispatch({ type: "updateNode", id, patch: { pos: box.pos, w: box.w, h: box.h } }),
      openMenu: (id, at) => setMenu({ kind: "card", id, at }),
      notesOpenId,
      setNotesOpenId,
    }),
    [isDark, notesOpenId],
  );
  const frameActions = useMemo<CaseMapFrameActions>(
    () => ({ isDark, openGroupMenu: (id, at) => setMenu({ kind: "group", id, at }) }),
    [isDark],
  );

  // ── adding, deleting, copying ──────────────────────────────────────────
  const addCardAt = useCallback((kind: NodeType, flow: XYPosition) => {
    const card = newCard(kind, { x: snap(flow.x - CARD_W / 2), y: snap(flow.y - CARD_H / 2) });
    selectNext.current = new Set([card.id]);
    dispatch({ type: "addNodes", nodes: [card] });
  }, []);

  const deleteSelection = useCallback(
    (cardIds: string[], edgeIds: string[]) => {
      if (cardIds.length > 0 && edgeIds.length > 0) {
        const gone = new Set(edgeIds);
        const rest = removeNodes(doc, cardIds);
        dispatch({ type: "replace", doc: { ...rest, edges: rest.edges.filter((e) => !gone.has(e.id)) } });
      } else if (cardIds.length > 0) {
        dispatch({ type: "deleteNodes", ids: cardIds });
      } else if (edgeIds.length > 0) {
        dispatch({ type: "deleteEdges", ids: edgeIds });
      }
    },
    [doc],
  );

  const clipboard = useRef<BoardClipboard | null>(null);
  const paste = useCallback(() => {
    const clip = clipboard.current;
    if (!clip) return;
    const made = pasteClipboard(clip, (kind) => newId(kind === "node" ? "n" : "e"), PASTE_OFFSET);
    selectNext.current = new Set(made.nodes.map((n) => n.id));
    dispatch({ type: "replace", doc: { ...doc, nodes: [...doc.nodes, ...made.nodes], edges: [...doc.edges, ...made.edges] } });
    clipboard.current = { nodes: made.nodes, edges: made.edges };
  }, [doc]);

  const group = useCallback((ids: string[]) => {
    if (ids.length < 2) return;
    dispatch({ type: "group", ids, groupId: newId("grp") });
  }, []);

  const clearSelection = useCallback(() => {
    setFlowNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setFlowEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
  }, [setFlowNodes, setFlowEdges]);

  // ── keyboard: read on the whole page, as the old canvas did ─────────────
  // (CaseGraphView: window keydown), so the shortcuts work before the board is
  // clicked and after a toolbar button. boardKey leaves text fields alone and
  // never stops the page's own Ctrl+C, nor Ctrl+V / Delete with nothing to do.
  const [importOpen, setImportOpen] = useState(false);
  const onPageKey = (e: KeyboardEvent) => {
    if (importOpen) return;
    const k = boardKey(e, {
      target: e.target as HTMLElement | null,
      active: document.activeElement as HTMLElement | null,
      hasSelection: selectedCardIds.length > 0 || selectedEdgeIds.length > 0,
      hasClipboard: clipboard.current !== null,
    });
    if (!k) return;
    if (k.prevent) e.preventDefault();
    switch (k.action) {
      case "undo":
      case "redo":
        dispatch({ type: k.action });
        return;
      case "copy":
        clipboard.current = copySelection(doc.nodes, doc.edges, new Set(selectedCardIds)) ?? clipboard.current;
        return;
      case "paste":
        paste();
        return;
      case "group":
        group(selectedCardIds);
        return;
      case "selectAll":
        setFlowNodes((ns) => ns.map((n) => (n.type === "card" ? { ...n, selected: true } : n)));
        return;
      case "delete":
        deleteSelection(selectedCardIds, selectedEdgeIds);
        return;
      case "escape":
        setMenu(null);
        clearSelection();
    }
  };
  const pageKey = useRef(onPageKey);
  useEffect(() => {
    pageKey.current = onPageKey;
  });
  useEffect(() => {
    if (loadState !== "ready") return;
    const h = (e: KeyboardEvent) => pageKey.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [loadState]);

  // ── dragging: local while it moves, ONE moveNodes when it ends ──────────
  // A frame, or a card of a LOCKED group, carries its whole group (old canvas
  // parity): xyflow moves what it drags; the rest of the group — and the
  // group's frame — follow by the same offset; ONE moveNodes at the end.
  const groupDrag = useRef<{
    dragged: string;
    origin: XYPosition;
    members: Map<string, Point>;
    frame: { id: string; origin: XYPosition } | null;
  } | null>(null);

  const onNodeDragStart: OnNodeDrag<FlowNode> = useCallback(
    (_e, node) => {
      const members = lockedDragMembers(doc, node.id);
      if (!members) {
        groupDrag.current = null;
        return;
      }
      const g = node.type === "card" ? doc.groups.find((x) => x.locked && x.nodeIds.includes(node.id)) : undefined;
      const frameNodeId = g ? `${FRAME_PREFIX}${g.id}` : null;
      const frameAt = frameNodeId ? rf.getNode(frameNodeId)?.position : undefined;
      groupDrag.current = {
        dragged: node.id,
        origin: node.position,
        members,
        frame: frameNodeId && frameAt ? { id: frameNodeId, origin: frameAt } : null,
      };
    },
    [doc, rf],
  );

  const onNodeDrag: OnNodeDrag<FlowNode> = useCallback(
    (_e, node, moving) => {
      const d = groupDrag.current;
      if (!d || node.id !== d.dragged) return;
      const dx = node.position.x - d.origin.x;
      const dy = node.position.y - d.origin.y;
      const byFlow = new Set(moving.map((n) => n.id));
      setFlowNodes((ns) =>
        ns.map((n) => {
          if (byFlow.has(n.id)) return n;
          if (d.frame && n.id === d.frame.id) return { ...n, position: { x: d.frame.origin.x + dx, y: d.frame.origin.y + dy } };
          const p = d.members.get(n.id);
          return p ? { ...n, position: { x: p.x + dx, y: p.y + dy } } : n;
        }),
      );
    },
    [setFlowNodes],
  );

  const onNodeDragStop: OnNodeDrag<FlowNode> = useCallback(
    (_e, node, dragged) => {
      const positions: Record<string, Point> = {};
      for (const n of dragged) if (n.type === "card") positions[n.id] = { x: n.position.x, y: n.position.y };
      const d = groupDrag.current;
      groupDrag.current = null;
      if (d && node.id === d.dragged) {
        const dx = node.position.x - d.origin.x;
        const dy = node.position.y - d.origin.y;
        for (const [id, p] of d.members) if (!(id in positions)) positions[id] = { x: p.x + dx, y: p.y + dy };
      }
      const byId = new Map(doc.nodes.map((n) => [n.id, n.pos]));
      for (const [id, p] of Object.entries(positions)) {
        const was = byId.get(id);
        if (was && was.x === p.x && was.y === p.y) delete positions[id];
      }
      if (Object.keys(positions).length > 0) dispatch({ type: "moveNodes", positions });
    },
    [doc],
  );

  // ── hover: the card and its first neighbours stay, the rest fades ───────
  // (owner row 51, kept from the old canvas; off while an arrow is drawn)
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const focus = useMemo<CaseMapFocus>(() => {
    if (connecting || !hoveredId) return null;
    const near = hoverFocus(doc, hoveredId);
    return near ? { id: hoveredId, near } : null;
  }, [doc, hoveredId, connecting]);

  // ── connecting, menus from the board ────────────────────────────────────
  const onConnect = useCallback((c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    dispatch({ type: "connect", edge: { id: newId("e"), from: c.source, to: c.target, type: "neutral", label: "" } });
  }, []);

  const onMoveEnd: OnMoveEnd = useCallback((event, vp) => {
    // Only a person's pan / zoom is a change to save; fitting the view on open is not.
    if (!event) return;
    setView({ pan: { x: vp.x, y: vp.y }, scale: vp.zoom });
  }, []);

  // ── the toolbar ─────────────────────────────────────────────────────────
  const syncView = useCallback(() => {
    const vp = rf.getViewport();
    setView({ pan: { x: vp.x, y: vp.y }, scale: vp.zoom });
  }, [rf]);
  const zoomIn = () => void rf.zoomIn({ duration: 200 }).then(syncView);
  const zoomReset = () => void rf.zoomTo(1, { duration: 200 }).then(syncView);
  const zoomOut = () => void rf.zoomOut({ duration: 200 }).then(syncView);
  const fit = () => void rf.fitView({ ...OPEN_FIT, duration: 300 }).then(syncView);

  const addCardInView = (kind: NodeType) => {
    const r = flowArea.current?.getBoundingClientRect();
    const centre = r ? rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 0, y: 0 };
    const step = (doc.nodes.length % 6) * 24;
    addCardAt(kind, { x: centre.x + step, y: centre.y + step });
  };

  // «استيراد من القضية» (N3.5): the chosen rows of the case file → cards, ONE undo step.
  const canImport = enableCaseImport && !!caseId;
  const importCandidates = (chosen: ImportCandidate[]) => {
    if (chosen.length === 0) return;
    const stamp = Date.now();
    let i = 0;
    const made = candidatesToNodes(chosen, docRef.current.nodes, () => `n_${stamp}_${i++}`);
    if (made.length === 0) return;
    selectNext.current = new Set(made.map((n) => n.id));
    dispatch({ type: "addNodes", nodes: made });
  };

  // «اقترح سنداً نظامياً» (plan §5 L6, owner ٢٩١): the selected cards → up to
  // three law cards built from library texts the server sent; ONE undo step.
  const { userType } = useUser();
  const canSuggest = canImport && canSeeLawyerTools(userType);
  const [aiCard, setAiCard] = useState<{ busy: boolean; note: string | null; topup?: boolean }>({ busy: false, note: null });
  const [lawCardRuns] = useState(() => createRunAsker());
  useEffect(() => () => lawCardRuns.stop(), [lawCardRuns]);
  const suggestLawCards = async () => {
    if (aiCard.busy) return;
    const picked = new Set(selectedCardIds);
    const chosen = docRef.current.nodes.filter((n) => picked.has(n.id));
    if (chosen.length === 0) {
      setAiCard({ busy: false, note: "اختر بطاقة أو أكثر من اللوحة أولاً، ثم اضغط «اقترح سنداً نظامياً»." });
      return;
    }
    setAiCard({ busy: true, note: null });
    const answer = await askCanvasCard(chosen.slice(0, 8), lawCardRuns, userType);
    if (!answer) return; // the board was left
    if (!answer.ok) {
      setAiCard({ busy: false, note: answer.error ?? null, topup: answer.topup === true });
      return;
    }
    const stamp = Date.now();
    let i = 0;
    const made = suggestionsToNodes(answer.suggestions, docRef.current.nodes, picked, () => `n_ai_${stamp}_${i++}`, window.location.origin);
    if (made.length > 0) dispatch({ type: "addNodes", nodes: made });
    const paid = answer.chargedPoints ? ` · خُصمت ${toArabicDigits(answer.chargedPoints)} نقاط` : "";
    setAiCard({
      busy: false,
      note: made.length > 0 ? `أُضيفت ${toArabicDigits(made.length)} بطاقة نظامية مقترحة — راجعها${paid}` : `المواد المقترحة على اللوحة من قبل${paid}`,
    });
  };

  // «ترتيب»: the cards glide to the seeded layout on the screen, then the
  // board records ONE moveNodes (one undo step puts them all back).
  const arrangeRaf = useRef<number | null>(null);
  const [arranging, setArranging] = useState(false);
  useEffect(() => () => {
    if (arrangeRaf.current !== null) cancelAnimationFrame(arrangeRaf.current);
  }, []);
  const arrange = () => {
    if (arranging || doc.nodes.length < 2) return;
    const to = arrangeTargets(doc);
    const from: Record<string, Point> = Object.fromEntries(doc.nodes.map((n) => [n.id, n.pos]));
    const frames = arrangeFrames(from, to);
    let i = 0;
    setArranging(true);
    const step = () => {
      const f = frames[i];
      i += 1;
      setFlowNodes((ns) =>
        ns.map((n) => (n.type === "card" && f[n.id] ? { ...n, position: f[n.id] } : n.type === "frame" ? { ...n, hidden: true } : n)),
      );
      if (i < frames.length) {
        arrangeRaf.current = requestAnimationFrame(step);
        return;
      }
      arrangeRaf.current = null;
      setArranging(false);
      dispatch({ type: "moveNodes", positions: to });
    };
    arrangeRaf.current = requestAnimationFrame(step);
  };

  const [legendOpen, setLegendOpen] = useState(false);

  const run = (a: CaseMapAction) => {
    dispatch(a);
    setMenu(null);
  };

  // ── render ──────────────────────────────────────────────────────────────
  const menuCard = menu?.kind === "card" ? doc.nodes.find((n) => n.id === menu.id) : undefined;
  const menuEdge = menu?.kind === "edge" ? doc.edges.find((e) => e.id === menu.id) : undefined;
  const menuGroup = menu?.kind === "group" ? doc.groups.find((g) => g.id === menu.id) : undefined;
  const cardTargets = (id: string) => (selectedCardIds.includes(id) && selectedCardIds.length > 1 ? selectedCardIds : [id]);

  return (
    <div className="relative flex h-full w-full flex-col" dir="rtl">
      {loadState === "readError" ? (
        <div role="alert" className={`flex h-full items-center justify-center p-6 ${isDark ? "bg-zinc-950/40" : "bg-white"}`}>
          <div className="max-w-sm space-y-2 text-center">
            <Warning size={26} weight="duotone" className="mx-auto text-amber-500" />
            <p className={`text-[13px] font-bold ${isDark ? "text-zinc-200" : "text-zinc-700"}`}>تعذّرت قراءة خريطة القضية المحفوظة</p>
            <p className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
              لم يُحذف منها شيء. الحفظ التلقائي متوقّف حتى تُقرأ، كي لا تُكتب لوحة فارغة فوق المحفوظة.
            </p>
            <button
              type="button"
              onClick={persist.retryLoad}
              className="inline-flex items-center gap-1.5 rounded-xl bg-royal px-3 py-1.5 text-[12px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal focus-visible:ring-offset-2"
            >
              <ArrowClockwise size={13} /> إعادة المحاولة
            </button>
          </div>
        </div>
      ) : loadState === "loading" ? (
        <div role="status" className="flex h-full items-center justify-center p-6">
          <p className={`flex items-center gap-2 text-[13px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>
            <CircleNotch size={16} className="animate-spin" /> جارٍ تحميل خريطة القضية المحفوظة...
          </p>
        </div>
      ) : (
        <>
          <CaseMapToolbarPortal inlineClassName={`flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2 ${isDark ? "border-white/[0.06]" : "border-zinc-200"}`}>
            <StrategicMapToolbar
              isDark={isDark}
              canUndo={canUndoMap(state)}
              canRedo={canRedoMap(state)}
              onUndo={() => dispatch({ type: "undo" })}
              onRedo={() => dispatch({ type: "redo" })}
              onAddCard={addCardInView}
              onImport={canImport ? () => setImportOpen(true) : undefined}
              onSuggest={canSuggest ? () => void suggestLawCards() : undefined}
              aiBusy={aiCard.busy}
              aiNote={aiCard.note}
              aiTopup={aiCard.topup === true}
              selectedCount={selectedCardIds.length}
              onArrange={arrange}
              canArrange={!arranging && doc.nodes.length >= 2}
              onZoomIn={zoomIn}
              onZoomOut={zoomOut}
              onFit={fit}
              onZoomReset={zoomReset}
              legendOpen={legendOpen}
              onToggleLegend={() => setLegendOpen((v) => !v)}
            />
            <SaveChip
              isDark={isDark}
              saveState={saveState}
              saveMessage={saveMessage}
              onLoadSaved={() => void persist.loadSavedCopy()}
              onKeepMine={() => void persist.keepMine()}
            />
            {offeredDraft && (
              <div role="status" className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] font-bold ${isDark ? "bg-amber-500/10 text-amber-400" : "bg-amber-50 text-amber-700"}`}>
                تعديلات من زيارة سابقة لم تُحفظ
                <button type="button" onClick={persist.restoreDraft} className="underline">استعدها</button>
                <button type="button" onClick={persist.dismissDraft} className="underline">تجاهلها</button>
              </div>
            )}
          </CaseMapToolbarPortal>

          <div ref={flowArea} className="relative min-h-0 flex-1">
          <div dir="ltr" className="h-full w-full outline-none">
            <CaseMapFocusContext.Provider value={focus}>
            <CaseMapCardContext.Provider value={cardActions}>
              <CaseMapFrameContext.Provider value={frameActions}>
                <ReactFlow<FlowNode, CaseMapFlowEdge>
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onConnect={onConnect}
                  onConnectStart={() => setConnecting(true)}
                  onConnectEnd={() => setConnecting(false)}
                  onNodeMouseEnter={(_e, node) => setHoveredId(node.type === "card" ? node.id : null)}
                  onNodeMouseLeave={() => setHoveredId(null)}
                  onNodeDragStart={onNodeDragStart}
                  onNodeDrag={onNodeDrag}
                  onNodeDragStop={onNodeDragStop}
                  onNodeContextMenu={(e, node) => {
                    e.preventDefault();
                    if (node.type === "card") setMenu({ kind: "card", id: node.id, at: { x: e.clientX, y: e.clientY } });
                  }}
                  onEdgeClick={(e, edge) => setMenu({ kind: "edge", id: edge.id, at: { x: e.clientX, y: e.clientY } })}
                  onEdgeContextMenu={(e, edge) => {
                    e.preventDefault();
                    setMenu({ kind: "edge", id: edge.id, at: { x: e.clientX, y: e.clientY } });
                  }}
                  onPaneContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ kind: "pane", at: { x: e.clientX, y: e.clientY }, flow: rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }) });
                  }}
                  onPaneClick={() => setMenu(null)}
                  onMoveEnd={onMoveEnd}
                  onInit={(inst) => {
                    flowReady.current = true;
                    if (fitOnOpen.current) {
                      fitOnOpen.current = false;
                      // queued by xyflow until the cards are measured
                      void inst.fitView(OPEN_FIT);
                    }
                  }}
                  connectionMode={ConnectionMode.Loose}
                  snapToGrid
                  snapGrid={[8, 8]}
                  deleteKeyCode={null}
                  disableKeyboardA11y
                  zoomOnDoubleClick={false}
                  preventScrolling={false}
                  defaultViewport={hasSavedView ? { x: view.pan.x, y: view.pan.y, zoom: view.scale } : undefined}
                  minZoom={0.15}
                  maxZoom={2.5}
                  colorMode={isDark ? "dark" : "light"}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background variant={BackgroundVariant.Dots} gap={24} size={1} color={isDark ? "#3f3f46" : "#cbd5e1"} />
                </ReactFlow>
              </CaseMapFrameContext.Provider>
            </CaseMapCardContext.Provider>
            </CaseMapFocusContext.Provider>
          </div>

          {doc.nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
              <div className="max-w-sm text-center">
                <Crosshair size={44} className={`mx-auto mb-3 ${isDark ? "text-zinc-700" : "text-zinc-300"}`} />
                <p className={`text-[14px] font-bold ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>لوحة فارغة</p>
                <p className={`mt-1.5 text-[12px] leading-relaxed ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
                  اضغط بالزر الأيمن على المساحة لإضافة بطاقة. المنصة لا تضيف أي بطاقات من عندها.
                </p>
              </div>
            </div>
          )}
          {legendOpen && <StrategicMapLegend isDark={isDark} selectedCount={selectedCardIds.length} />}
          {canImport && importOpen && (
            <CaseImportDrawer
              caseId={caseId}
              isDark={isDark}
              nodes={doc.nodes}
              onImport={importCandidates}
              onClose={() => setImportOpen(false)}
            />
          )}
          </div>
        </>
      )}

      {menu?.kind === "pane" && (
        <PaneMenu
          at={menu.at}
          isDark={isDark}
          onClose={closeMenu}
          onAdd={(kind) => {
            addCardAt(kind, menu.flow);
            setMenu(null);
          }}
        />
      )}
      {menuCard && menu?.kind === "card" && (
        <CardMenu
          at={menu.at}
          isDark={isDark}
          node={menuCard}
          colorKey={colorKeyOf(menuCard.customColor)}
          selectedCount={cardTargets(menuCard.id).length}
          onClose={closeMenu}
          onColor={(key) => run({ type: "updateNode", id: menuCard.id, patch: { customColor: customColorFor(key) } })}
          onToggleUrgent={() => run({ type: "updateNode", id: menuCard.id, patch: { urgent: !menuCard.urgent } })}
          onNotes={() => {
            setNotesOpenId(menuCard.id);
            setMenu(null);
          }}
          onGroup={() => {
            group(cardTargets(menuCard.id));
            setMenu(null);
          }}
          onDelete={() => run({ type: "deleteNodes", ids: cardTargets(menuCard.id) })}
        />
      )}
      {menuEdge && menu?.kind === "edge" && (
        <EdgeMenu
          at={menu.at}
          isDark={isDark}
          edge={menuEdge}
          onClose={closeMenu}
          onType={(t) => dispatch({ type: "updateEdge", id: menuEdge.id, patch: { type: t } satisfies Partial<GraphEdge> })}
          onLabel={(label) => dispatch({ type: "updateEdge", id: menuEdge.id, patch: { label } })}
          onDelete={() => run({ type: "deleteEdges", ids: [menuEdge.id] })}
        />
      )}
      {menuGroup && menu?.kind === "group" && (
        <GroupMenu
          at={menu.at}
          isDark={isDark}
          group={menuGroup}
          onClose={closeMenu}
          onToggleLock={() => run({ type: "toggleGroupLock", groupId: menuGroup.id })}
          onUngroup={() => run({ type: "ungroup", groupId: menuGroup.id })}
        />
      )}
    </div>
  );
}

/** The save state, in the old view's words (CaseGraphView.tsx top bar). */
function SaveChip({
  isDark,
  saveState,
  saveMessage,
  onLoadSaved,
  onKeepMine,
}: {
  isDark: boolean;
  saveState: string;
  saveMessage: string | null;
  onLoadSaved: () => void;
  onKeepMine: () => void;
}) {
  const base = "flex items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] font-bold";
  const quiet = isDark ? "bg-white/[0.06] text-zinc-400" : "bg-zinc-100 text-zinc-500";
  const warn = isDark ? "bg-amber-500/10 text-amber-400" : "bg-amber-50 text-amber-700";
  const bad = isDark ? "bg-red-500/10 text-red-400" : "bg-red-50 text-red-700";
  if (saveState === "saving") {
    return (
      <div className={`${base} ${quiet}`}>
        <CircleNotch size={12} className="animate-spin" /> جارٍ الحفظ...
      </div>
    );
  }
  if (saveState === "pending") {
    return (
      <div className={`${base} ${quiet}`}>
        <span className="h-2 w-2 rounded-full bg-zinc-400" /> تعديلات لم تُحفظ بعد
      </div>
    );
  }
  if (saveState === "retrying") {
    return (
      <div className={`${base} ${warn}`} title={`${saveMessage ? `${saveMessage} — ` : ""}تعديلاتك محفوظة في هذا المتصفح حتى ينجح الحفظ، ونعيد المحاولة تلقائياً.`}>
        <Warning size={12} weight="fill" /> تعذّر الحفظ — نعيد المحاولة
      </div>
    );
  }
  if (saveState === "conflict") {
    return (
      <div
        role="alert"
        className={`${base} flex-wrap ${bad}`}
        title="تغيّرت اللوحة المحفوظة بعد أن فتحتها (من زميل أو من نافذة أخرى). لم نحفظ فوقها؛ تعديلاتك باقية هنا وفي هذا المتصفح."
      >
        <Warning size={12} weight="fill" /> تغيّرت النسخة المحفوظة — لم نحفظ فوقها
        <button type="button" onClick={onLoadSaved} className="underline">حمّل النسخة المحفوظة</button>
        <button type="button" onClick={onKeepMine} className="underline">احتفظ بنسختي</button>
      </div>
    );
  }
  if (saveState === "error") {
    return (
      <div role="alert" className={`${base} ${bad}`} title={`${saveMessage ? `${saveMessage} — ` : ""}الحفظ متوقّف؛ تعديلاتك باقية في هذا المتصفح.`}>
        <Warning size={12} weight="fill" /> تعذّر الحفظ
      </div>
    );
  }
  return (
    <div className={`${base} ${isDark ? "bg-emerald-500/10 text-emerald-400" : "bg-emerald-50 text-emerald-700"}`}>
      <CheckCircle size={12} weight="fill" /> محفوظة
    </div>
  );
}

