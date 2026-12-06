"use client";

/**
 * ThinkingSpace — «مساحة التفكير الحر» (ENH-15, owner q٦٢): the lawyer's own
 * free board beside the office map (`?view=space` on /dashboard/<lawyer|firm>/graph).
 *
 * What a person can do on his own space: add a free card (title, text, one of
 * the seven case-map colours), put one of his cases on it («+ قضية»: the card
 * shows the case's title and opens its map on a double-click), drag cards,
 * connect two cards with a line (drag from a dot on a card's edge to another
 * card), select a card or a line and delete it. Everything is saved to his
 * own row (public.thinking_spaces via /api/v1/lawyer/thinking-space); a case
 * card stores the case id only.
 *
 * A firm account may share the space with its office: the members read it
 * only, and the server cuts out every case card a member cannot open and
 * whatever is linked to it. Spaces colleagues shared are listed above the
 * board («مساحات مشتركة معي») and open read-only in the board's place.
 *
 * SAVE RULES (as the case board, CaseFreeBoard): nothing is saved until the
 * saved space was read; a failed read shows a retry and no board (an empty
 * space must never be saved over a real one). A newer save from another
 * window stops the autosave and asks which copy to keep. Leaving the view
 * sends what is still unsaved.
 *
 * Canvas rules learnt on the case map (ENH-15 CP1): the view is fitted once
 * when the board opens, never again by itself, and a plain mouse wheel
 * scrolls the page (Ctrl + wheel or a pinch zooms).
 */

import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  ConnectionMode,
  Handle,
  Position,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowClockwise,
  ArrowRight,
  Briefcase,
  CircleNotch,
  Lightbulb,
  MagnifyingGlass,
  Plus,
  TrashSimple,
  Users,
  Warning,
  X,
} from "@phosphor-icons/react";
import { CASE_MAP_COLORS, type CaseMapColorKey } from "@/lib/services/caseMapColors";
import { newFreeBoardId } from "@/lib/services/caseFreeBoard";
import { THINKING_SPACE_LIMITS, type SpaceCard, type SpaceLink, type ThinkingSpacePayload } from "@/lib/services/thinkingSpace";
import { GraphAutosave, canonicalJson, type AutosaveStatus } from "@/lib/services/caseGraphAutosave";
import { getOfficeGraph } from "@/lib/services/officeGraphService";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { caseMapHref } from "./officeView";
import { NEW_CARD_SIZE, placeNewCard } from "./thinkingSpacePlacement";
import {
  SpaceReadError,
  getOwnSpace,
  getSharedSpace,
  listSharedSpaces,
  saveOwnSpace,
  setSpaceShared,
  type OwnSpaceRead,
  type SharedSpace,
  type SharedSpaceEntry,
} from "./thinkingSpaceClient";

type NoteData = { title: string; text: string; color: CaseMapColorKey };
type CaseData = { caseId: string };
type NoteNode = Node<NoteData, "note">;
type CaseCardNode = Node<CaseData, "case">;
type SpaceNode = NoteNode | CaseCardNode;

interface SpaceCtx {
  isDark: boolean;
  /** a colleague's shared space: nothing can be typed, moved or linked */
  readOnly: boolean;
  focusId: string | null;
  /** case id → title, for the cases this viewer can open */
  titles: Record<string, string>;
  /** card ids of the owner's case cards whose case he can no longer open */
  unavailable: ReadonlySet<string>;
  update(id: string, patch: Partial<NoteData>): void;
  remove(id: string): void;
}
const SpaceContext = createContext<SpaceCtx | null>(null);

const NEW_NOTE_COLOR: CaseMapColorKey = "gold";
const CASE_ACCENT = "#1e3a8a";
const OPEN_FIT = { padding: 0.2, maxZoom: 1 };
const NO_IDS: ReadonlySet<string> = new Set();
const L = THINKING_SPACE_LIMITS;

const hexOf = (k: CaseMapColorKey) => CASE_MAP_COLORS.find((c) => c.key === k)?.hex ?? "#C8A762";
const cardShell = (isDark: boolean) => `rounded-2xl border ${isDark ? "border-white/[0.06] bg-zinc-900" : "border-slate-200 bg-white"}`;

/** A card's face: a tint of its colour over an opaque base, a thick top edge in the colour. */
function cardStyle(hex: string, isDark: boolean, selected: boolean): React.CSSProperties {
  const tint = `${hex}${isDark ? "26" : "1a"}`;
  const side = selected ? hex : isDark ? "rgba(255,255,255,0.10)" : "rgba(15,23,42,0.12)";
  return {
    background: `linear-gradient(${tint}, ${tint}), ${isDark ? "#18181b" : "#ffffff"}`,
    borderStyle: "solid",
    borderWidth: "4px 1px 1px 1px",
    borderTopColor: hex,
    borderRightColor: side,
    borderBottomColor: side,
    borderLeftColor: side,
    outline: selected ? `2px solid ${hex}` : "none",
    outlineOffset: 1,
  };
}

const HANDLE_STYLE: React.CSSProperties = { width: 10, height: 10, borderRadius: 999, border: "2px solid #fff" };
const HIDDEN_HANDLE: React.CSSProperties = { opacity: 0, pointerEvents: "none", width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0 };
const SIDES = [
  ["t", Position.Top],
  ["r", Position.Right],
  ["b", Position.Bottom],
  ["l", Position.Left],
] as const;

/** The four dots a line leaves from. Read-only: kept (a line needs them) but unseen and inert. */
function SideHandles({ color, isDark, live }: { color: string; isDark: boolean; live: boolean }) {
  return (
    <>
      {SIDES.map(([id, position]) => (
        <Handle
          key={id}
          id={id}
          type="source"
          position={position}
          isConnectable={live}
          style={live ? { ...HANDLE_STYLE, background: color, borderColor: isDark ? "#18181b" : "#fff" } : HIDDEN_HANDLE}
          title={live ? "اسحب من هنا إلى بطاقة أخرى لربطهما بخط" : undefined}
        />
      ))}
    </>
  );
}

/** Which side of each card a line leaves from / arrives at: the facing sides. */
function facingHandles(a: { x: number; y: number }, b: { x: number; y: number }): { source: string; target: string } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? { source: "r", target: "l" } : { source: "l", target: "r" };
  return dy > 0 ? { source: "b", target: "t" } : { source: "t", target: "b" };
}

// ── cards ──────────────────────────────────────────────────────────────────

const NoteCardView = memo(function NoteCardView({ id, data, selected }: NodeProps<NoteNode>) {
  const ctx = useContext(SpaceContext);
  const titleRef = useRef<HTMLInputElement>(null);
  const focusId = ctx?.focusId;
  useEffect(() => {
    if (focusId === id) titleRef.current?.focus();
  }, [focusId, id]);
  if (!ctx) return null;
  const { isDark } = ctx;
  const hex = hexOf(data.color);
  return (
    <div dir="rtl" className={`w-[230px] rounded-xl shadow-sm transition-shadow ${selected ? "shadow-lg" : ""}`} style={cardStyle(hex, isDark, !!selected)}>
      <SideHandles color={hex} isDark={isDark} live />
      <div className="p-2.5 space-y-1.5">
        <input
          ref={titleRef}
          dir="auto"
          value={data.title}
          maxLength={L.title}
          onChange={(e) => ctx.update(id, { title: e.target.value })}
          placeholder="عنوان البطاقة"
          aria-label="عنوان البطاقة"
          className={`nodrag w-full bg-transparent text-[13px] font-bold outline-none placeholder:font-normal ${isDark ? "text-zinc-100 placeholder:text-zinc-500" : "text-slate-800 placeholder:text-slate-400"}`}
        />
        <textarea
          dir="auto"
          value={data.text}
          maxLength={L.text}
          onChange={(e) => ctx.update(id, { text: e.target.value })}
          placeholder="اكتب هنا…"
          aria-label="نص البطاقة"
          rows={3}
          className={`nodrag nowheel w-full resize-none bg-transparent text-[12px] leading-relaxed outline-none ${isDark ? "text-zinc-300 placeholder:text-zinc-500" : "text-slate-600 placeholder:text-slate-400"}`}
        />
        {selected && (
          <div className="nodrag flex items-center justify-between gap-2 pt-1.5 border-t" style={{ borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)" }}>
            <div className="flex items-center gap-1" role="radiogroup" aria-label="لون البطاقة">
              {CASE_MAP_COLORS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={data.color === c.key}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => ctx.update(id, { color: c.key })}
                  className="w-4 h-4 rounded-full"
                  style={{
                    background: c.hex,
                    boxShadow: data.color === c.key ? `0 0 0 2px ${isDark ? "#18181b" : "#fff"}, 0 0 0 4px ${c.hex}` : "none",
                  }}
                />
              ))}
            </div>
            <RemoveButton isDark={isDark} label="حذف البطاقة" onClick={() => ctx.remove(id)} />
          </div>
        )}
      </div>
    </div>
  );
});

/** A free card in a colleague's space: plain text, nothing to type into. */
const NoteReadView = memo(function NoteReadView({ data }: NodeProps<NoteNode>) {
  const ctx = useContext(SpaceContext);
  if (!ctx) return null;
  const { isDark } = ctx;
  const hex = hexOf(data.color);
  return (
    <div dir="rtl" className="w-[230px] rounded-xl shadow-sm" style={cardStyle(hex, isDark, false)}>
      <SideHandles color={hex} isDark={isDark} live={false} />
      <div className="p-2.5 space-y-1">
        <p dir="auto" className={`text-[13px] font-bold break-words ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{data.title || "بلا عنوان"}</p>
        {data.text && (
          <p dir="auto" className={`text-[12px] leading-relaxed whitespace-pre-wrap break-words ${isDark ? "text-zinc-300" : "text-slate-600"}`}>{data.text}</p>
        )}
      </div>
    </div>
  );
});

const CaseCardView = memo(function CaseCardView({ id, data, selected }: NodeProps<CaseCardNode>) {
  const ctx = useContext(SpaceContext);
  if (!ctx) return null;
  const { isDark, readOnly } = ctx;
  const gone = ctx.unavailable.has(id) || !(data.caseId in ctx.titles);
  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  return (
    <div
      dir="rtl"
      className={`w-[230px] rounded-xl shadow-sm ${selected ? "shadow-lg" : ""}`}
      style={cardStyle(gone ? "#64748b" : CASE_ACCENT, isDark, !!selected)}
      title={gone ? undefined : "انقر مرتين لفتح خريطة القضية"}
    >
      <SideHandles color={gone ? "#64748b" : CASE_ACCENT} isDark={isDark} live={!readOnly} />
      <div className="p-2.5">
        <div className={`flex items-center gap-1 text-[11px] font-semibold ${muted}`}>
          <Briefcase size={12} weight="duotone" aria-hidden="true" /> قضية
        </div>
        {gone ? (
          <p className={`mt-1 flex items-center gap-1 text-[13px] font-bold ${isDark ? "text-amber-300" : "text-amber-700"}`}>
            <Warning size={13} aria-hidden="true" /> القضية لم تعد متاحة
          </p>
        ) : (
          <>
            <p dir="auto" className={`mt-1 text-[13px] font-bold break-words ${isDark ? "text-zinc-100" : "text-slate-800"}`}>
              {ctx.titles[data.caseId] || "قضية بلا عنوان"}
            </p>
            <p className={`mt-0.5 text-[11px] ${muted}`}>انقر مرتين لفتح خريطتها</p>
          </>
        )}
        {selected && !readOnly && (
          <div className="nodrag mt-1.5 flex justify-end pt-1.5 border-t" style={{ borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)" }}>
            <RemoveButton isDark={isDark} label="حذف البطاقة" onClick={() => ctx.remove(id)} />
          </div>
        )}
      </div>
    </div>
  );
});

function RemoveButton({ isDark, label, onClick }: { isDark: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`p-1 rounded-lg ${isDark ? "text-zinc-400 hover:text-rose-400 hover:bg-white/[0.06]" : "text-slate-500 hover:text-rose-600 hover:bg-slate-100"}`}
      aria-label={label}
      title={label}
    >
      <TrashSimple size={14} />
    </button>
  );
}

const ownNodeTypes = { note: NoteCardView, case: CaseCardView };
const readNodeTypes = { note: NoteReadView, case: CaseCardView };

// ── the space ↔ the canvas ─────────────────────────────────────────────────

function toNodes(p: ThinkingSpacePayload): SpaceNode[] {
  return p.cards.map((c): SpaceNode => (c.kind === "case"
    ? { id: c.id, type: "case", position: { x: c.x, y: c.y }, data: { caseId: c.case_id } }
    : { id: c.id, type: "note", position: { x: c.x, y: c.y }, data: { title: c.title, text: c.text, color: c.color } }));
}

/** What is saved. The owner's case cards whose case he can no longer open stay (he deletes them himself). */
function toPayload(nodes: SpaceNode[], links: SpaceLink[]): ThinkingSpacePayload {
  const ids = new Set(nodes.map((n) => n.id));
  return {
    cards: nodes.map((n): SpaceCard => {
      const x = Math.round(n.position.x);
      const y = Math.round(n.position.y);
      if (n.type === "case") return { id: n.id, kind: "case", case_id: (n.data as CaseData).caseId, x, y };
      const d = n.data as NoteData;
      return { id: n.id, title: d.title, text: d.text, color: d.color, x, y };
    }),
    links: links.filter((l) => ids.has(l.from) && ids.has(l.to) && l.from !== l.to),
  };
}

function toEdges(links: SpaceLink[], nodes: SpaceNode[], selectedLink: string | null, isDark: boolean): Edge[] {
  const pos = new Map(nodes.map((n) => [n.id, n.position]));
  return links
    .filter((l) => pos.has(l.from) && pos.has(l.to))
    .map((l) => {
      const h = facingHandles(pos.get(l.from)!, pos.get(l.to)!);
      const sel = selectedLink === l.id;
      return {
        id: l.id,
        source: l.from,
        target: l.to,
        sourceHandle: h.source,
        targetHandle: h.target,
        selected: sel,
        style: { stroke: sel ? "#C8A762" : isDark ? "#71717a" : "#94a3b8", strokeWidth: sel ? 3 : 2 },
      };
    });
}

const STATUS_TEXT: Partial<Record<AutosaveStatus, string>> = {
  pending: "تعديلات لم تُحفظ بعد…",
  saving: "جارٍ الحفظ…",
  saved: "حُفظت المساحة",
  retrying: "تعذّر الحفظ — نعيد المحاولة تلقائيًا",
};

// ── the page part ──────────────────────────────────────────────────────────

export default function ThinkingSpace({ base, isDark }: { base: "lawyer" | "firm"; isDark: boolean }) {
  const [viewing, setViewing] = useState<SharedSpaceEntry | null>(null);
  const [shared, setShared] = useState<SharedSpaceEntry[]>([]);
  const [listFailed, setListFailed] = useState(false);
  const [listTry, setListTry] = useState(0);

  useEffect(() => {
    let alive = true;
    listSharedSpaces()
      .then((list) => { if (alive) { setShared(list); setListFailed(false); } })
      .catch(() => { if (alive) setListFailed(true); });
    return () => { alive = false; };
  }, [listTry]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  return (
    <div className="space-y-3">
      {!viewing && (shared.length > 0 || listFailed) && (
        <div className={`${cardShell(isDark)} px-3 py-2 flex flex-wrap items-center gap-2`}>
          <span className={`inline-flex items-center gap-1 text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
            <Users size={14} weight="duotone" className="text-[#C8A762]" aria-hidden="true" /> مساحات مشتركة معي
          </span>
          {shared.map((e) => (
            <button
              key={e.ownerId}
              type="button"
              onClick={() => setViewing(e)}
              className={`rounded-lg px-2.5 py-1 text-[12px] font-semibold border ${isDark ? "border-white/10 text-zinc-200 hover:bg-white/[0.06]" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
            >
              مساحة {e.ownerName}
            </button>
          ))}
          {listFailed && (
            <span className={`text-[11px] ${muted}`}>
              تعذّرت قراءة المساحات المشتركة معك.{" "}
              <button type="button" onClick={() => { setListFailed(false); setListTry((n) => n + 1); }} className="underline font-bold">
                إعادة المحاولة
              </button>
            </span>
          )}
        </div>
      )}
      {viewing ? (
        <ReactFlowProvider key={viewing.ownerId}>
          <SharedSpaceView ownerId={viewing.ownerId} ownerName={viewing.ownerName} base={base} isDark={isDark} onBack={() => setViewing(null)} />
        </ReactFlowProvider>
      ) : (
        <ReactFlowProvider>
          <OwnSpaceBoard base={base} isDark={isDark} />
        </ReactFlowProvider>
      )}
    </div>
  );
}

// ── his own space ──────────────────────────────────────────────────────────

function OwnSpaceBoard({ base, isDark }: { base: "lawyer" | "firm"; isDark: boolean }) {
  const rf = useReactFlow<SpaceNode>();
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [readError, setReadError] = useState("");
  const [readTry, setReadTry] = useState(0);
  const [nodes, setNodes] = useState<SpaceNode[]>([]);
  const [links, setLinks] = useState<SpaceLink[]>([]);
  const [selectedLink, setSelectedLink] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [unavailable, setUnavailable] = useState<ReadonlySet<string>>(NO_IDS);
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [statusMsg, setStatusMsg] = useState("");
  const [canShare, setCanShare] = useState(false);
  const [sharedNow, setSharedNow] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareErr, setShareErr] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const autosave = useRef<GraphAutosave<ThinkingSpacePayload> | null>(null);
  /** the space as last loaded or handed to the autosave — a change is anything else */
  const lastCanon = useRef<string>("");
  /** fit the view once, when the board opens with cards on it */
  const fitOnInit = useRef(false);

  const applyRead = useCallback((read: OwnSpaceRead) => {
    const space = read.space ?? { cards: [], links: [], caseTitles: {}, unavailableCaseCardIds: [], sharedWithFirm: false };
    const ns = toNodes(space);
    setNodes(ns);
    setLinks(space.links);
    setSelectedLink(null);
    setTitles(space.caseTitles);
    setUnavailable(new Set(space.unavailableCaseCardIds));
    setSharedNow(space.sharedWithFirm);
    setCanShare(read.canShare);
    lastCanon.current = canonicalJson(toPayload(ns, space.links));
  }, []);

  // ── the read (again on «إعادة المحاولة») ────────────────────────────────
  useEffect(() => {
    let alive = true;
    getOwnSpace()
      .then((read) => {
        if (!alive) return;
        applyRead(read);
        fitOnInit.current = (read.space?.cards.length ?? 0) > 0;
        setPhase("ready");
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setReadError(err instanceof SpaceReadError && (err.status === 401 || err.status === 403)
          ? "لا تملك الوصول إلى مساحة التفكير الحر."
          : "تعذّرت قراءة مساحتك المحفوظة. لن يُحفظ شيء حتى تُقرأ.");
        setPhase("error");
      });
    return () => { alive = false; };
  }, [readTry, applyRead]);

  // ── the autosave: created only once the read succeeded ──────────────────
  useEffect(() => {
    if (phase !== "ready") return;
    const ctl = new GraphAutosave<ThinkingSpacePayload>({
      send: (payload) => saveOwnSpace(payload),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (h) => window.clearTimeout(h as number),
      onStatus: (s, m) => { setStatus(s); setStatusMsg(m ?? ""); },
    });
    autosave.current = ctl;
    const onHide = () => { if (document.visibilityState === "hidden") void ctl.send(); };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      autosave.current = null;
      void ctl.dispose();
    };
  }, [phase]);

  // ── every real change goes to the autosave (not while a card is moving) ──
  useEffect(() => {
    if (phase !== "ready" || !autosave.current) return;
    if (nodes.some((n) => n.dragging)) return;
    const payload = toPayload(nodes, links);
    const canon = canonicalJson(payload);
    if (canon === lastCanon.current) return;
    lastCanon.current = canon;
    autosave.current.change(payload);
  }, [nodes, links, phase]);

  const onNodesChange = useCallback((changes: NodeChange<SpaceNode>[]) => {
    setNodes((ns) => applyNodeChanges(changes, ns));
    const removed = changes.filter((c) => c.type === "remove").map((c) => c.id);
    if (removed.length) setLinks((ls) => ls.filter((l) => !removed.includes(l.from) && !removed.includes(l.to)));
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    for (const c of changes) {
      if (c.type === "select") setSelectedLink((cur) => (c.selected ? c.id : cur === c.id ? null : cur));
      if (c.type === "remove") {
        setLinks((ls) => ls.filter((l) => l.id !== c.id));
        setSelectedLink((cur) => (cur === c.id ? null : cur));
      }
    }
  }, []);

  const onConnect = useCallback((c: Connection) => {
    const { source, target } = c;
    if (!source || !target || source === target) return;
    setLinks((ls) => {
      if (ls.length >= L.links) return ls;
      if (ls.some((l) => (l.from === source && l.to === target) || (l.from === target && l.to === source))) return ls;
      return [...ls, { id: newFreeBoardId("l"), from: source, to: target }];
    });
  }, []);

  /**
   * A new card goes to the middle of what is on screen, or — when a card sits
   * there — to the nearest free spot around it (l27, owner 6 Dec: a note then
   * a case no longer land on top of each other). The cards are read as drawn,
   * with their measured size (thinkingSpacePlacement.ts).
   */
  const placeNew = useCallback(() => {
    const rect = wrapRef.current?.getBoundingClientRect();
    const centre = rect
      ? rf.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
      : { x: 0, y: 0 };
    const boxes = rf.getNodes().map((n) => ({
      x: n.position.x,
      y: n.position.y,
      width: n.measured?.width ?? n.width ?? NEW_CARD_SIZE.width,
      height: n.measured?.height ?? n.height ?? NEW_CARD_SIZE.height,
    }));
    return placeNewCard(centre, boxes);
  }, [rf]);

  const addNode = useCallback((node: SpaceNode) => {
    setNodes((ns) => (ns.length >= L.cards
      ? ns
      : [...ns.map((n) => (n.selected ? { ...n, selected: false } : n)), { ...node, selected: true }]));
  }, []);

  const addNote = useCallback(() => {
    if (nodes.length >= L.cards) return;
    const id = newFreeBoardId("c");
    addNode({ id, type: "note", position: placeNew(), data: { title: "", text: "", color: NEW_NOTE_COLOR } });
    setFocusId(id);
  }, [nodes.length, addNode, placeNew]);

  const addCase = useCallback((caseId: string, title: string) => {
    setPickerOpen(false);
    if (nodes.length >= L.cards) return;
    setTitles((t) => ({ ...t, [caseId]: title }));
    addNode({ id: newFreeBoardId("c"), type: "case", position: placeNew(), data: { caseId } });
  }, [nodes.length, addNode, placeNew]);

  const onBoard = useMemo(
    () => new Set(nodes.flatMap((n) => (n.type === "case" ? [(n.data as CaseData).caseId] : []))),
    [nodes],
  );

  const ctx = useMemo<SpaceCtx>(() => ({
    isDark,
    readOnly: false,
    focusId,
    titles,
    unavailable,
    update: (id, patch) => setNodes((ns) => ns.map((n) => (n.id === id && n.type === "note" ? { ...n, data: { ...(n.data as NoteData), ...patch } } : n))),
    remove: (id) => {
      setNodes((ns) => ns.filter((n) => n.id !== id));
      setLinks((ls) => ls.filter((l) => l.from !== id && l.to !== id));
    },
  }), [isDark, focusId, titles, unavailable]);

  const edges = useMemo(() => toEdges(links, nodes, selectedLink, isDark), [links, nodes, selectedLink, isDark]);

  const openCase = useCallback((_e: React.MouseEvent, node: SpaceNode) => {
    if (node.type !== "case") return;
    const caseId = (node.data as CaseData).caseId;
    if (unavailable.has(node.id) || !(caseId in titles)) return;
    const href = caseMapHref(base, { kind: "case", id: caseId });
    if (href) router.push(href);
  }, [base, router, titles, unavailable]);

  const keepMine = useCallback(async () => {
    try {
      const read = await getOwnSpace(); // the saved version becomes this page's base…
      setTitles((t) => ({ ...t, ...(read.space?.caseTitles ?? {}) }));
      setUnavailable((u) => new Set([...u, ...(read.space?.unavailableCaseCardIds ?? [])]));
      setSharedNow(read.space?.sharedWithFirm ?? false);
      setCanShare(read.canShare);
      autosave.current?.resume(); // …and this space is saved over it
    } catch {
      setStatusMsg("تعذّرت قراءة المساحة المحفوظة — حاول مرة أخرى.");
    }
  }, []);

  const takeSaved = useCallback(async () => {
    try {
      const read = await getOwnSpace();
      autosave.current?.discard();
      applyRead(read);
    } catch {
      setStatusMsg("تعذّرت قراءة المساحة المحفوظة — حاول مرة أخرى.");
    }
  }, [applyRead]);

  const toggleShare = useCallback(async () => {
    setShareBusy(true);
    setShareErr("");
    try {
      setSharedNow(await setSpaceShared(!sharedNow));
    } catch (err) {
      setShareErr(err instanceof Error && err.message ? err.message : "تعذّر تغيير المشاركة.");
    } finally {
      setShareBusy(false);
    }
  }, [sharedNow]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const line = isDark ? "border-white/[0.06]" : "border-slate-100";

  if (phase === "loading") {
    return (
      <div className={`${cardShell(isDark)} h-[640px] flex items-center justify-center gap-2 text-sm ${muted}`}>
        <CircleNotch size={16} className="animate-spin" /> جارٍ تحميل مساحتك…
      </div>
    );
  }
  if (phase === "error") {
    return (
      <div className={`${cardShell(isDark)} h-[640px] flex flex-col items-center justify-center gap-3 p-6 text-center`}>
        <Warning size={28} className="text-amber-500" />
        <p className={`text-sm ${isDark ? "text-zinc-300" : "text-slate-600"}`}>{readError}</p>
        <button
          type="button"
          onClick={() => { setPhase("loading"); setReadTry((n) => n + 1); }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-bold bg-royal text-white"
        >
          <ArrowClockwise size={13} /> إعادة المحاولة
        </button>
      </div>
    );
  }

  const full = nodes.length >= L.cards;
  const fullTitle = `المساحة تتسع لـ ${toArabicDigits(L.cards)} بطاقة على الأكثر`;
  const tool = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-bold border disabled:opacity-50 ${isDark ? "border-white/10 text-zinc-200 hover:bg-white/[0.06]" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`;
  return (
    <div className={`${cardShell(isDark)} h-[640px] flex flex-col overflow-hidden`}>
      <div className={`relative px-3 py-2 border-b flex flex-wrap items-center gap-2 ${line}`}>
        <button
          type="button"
          onClick={addNote}
          disabled={full}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-bold bg-royal text-white disabled:opacity-50"
          title={full ? fullTitle : "إضافة بطاقة حرة"}
        >
          <Plus size={13} weight="bold" /> بطاقة
        </button>
        <button
          type="button"
          onClick={() => setPickerOpen((o) => !o)}
          disabled={full}
          aria-expanded={pickerOpen}
          className={tool}
          title={full ? fullTitle : "وضع إحدى قضاياك على المساحة"}
        >
          <Plus size={13} weight="bold" /> قضية
        </button>
        {selectedLink && (
          <button type="button" onClick={() => { setLinks((ls) => ls.filter((l) => l.id !== selectedLink)); setSelectedLink(null); }} className={tool}>
            <TrashSimple size={13} /> حذف الخط
          </button>
        )}
        <span className={`text-[11px] ${muted}`}>
          {toArabicDigits(nodes.length)} بطاقة · {toArabicDigits(links.length)} خط
        </span>
        <span className={`mr-auto text-[11px] ${status === "retrying" ? "text-amber-500" : muted}`} aria-live="polite">
          {STATUS_TEXT[status] ?? ""}
        </span>
        {pickerOpen && <CasePicker isDark={isDark} onBoard={onBoard} onPick={addCase} onClose={() => setPickerOpen(false)} />}
      </div>

      {canShare && (
        <div className={`px-3 py-2 border-b flex items-start gap-3 ${line}`}>
          <button
            type="button"
            role="switch"
            aria-checked={sharedNow}
            aria-label="مشاركة مع أعضاء المكتب"
            disabled={shareBusy}
            onClick={() => void toggleShare()}
            className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-60 ${sharedNow ? "justify-end bg-royal" : isDark ? "justify-start bg-zinc-700" : "justify-start bg-slate-300"}`}
          >
            {/* the knob is white in both themes (a switch's thumb, not a surface) */}
            <span className="h-4 w-4 rounded-full shadow" style={{ background: "#ffffff" }} />
          </button>
          <div className="min-w-0">
            <p className={`text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>مشاركة مع أعضاء المكتب</p>
            <p className={`text-[11px] leading-relaxed ${muted}`}>
              يرى أعضاء المكتب المساحة للاطلاع فقط، ولا تظهر لأي منهم بطاقة قضية لا يملك الوصول إليها ولا ما يتصل بها.
            </p>
            {shareErr && <p className="text-[11px] text-rose-500" role="alert">{shareErr}</p>}
          </div>
        </div>
      )}

      {status === "conflict" && (
        <div className={`px-3 py-2 text-[12px] flex flex-wrap items-center gap-2 ${isDark ? "bg-amber-500/10 text-amber-300" : "bg-amber-50 text-amber-800"}`} role="alert">
          <Warning size={14} />
          <span>تغيّرت مساحتك المحفوظة من نافذة أخرى. توقّف الحفظ حتى تختار:</span>
          <button type="button" onClick={() => void takeSaved()} className="underline font-bold">اعرض المحفوظة</button>
          <button type="button" onClick={() => void keepMine()} className="underline font-bold">احفظ نسختي فوقها</button>
          {statusMsg && <span className="opacity-80">{statusMsg}</span>}
        </div>
      )}
      {status === "error" && (
        <div className={`px-3 py-2 text-[12px] flex flex-wrap items-center gap-2 ${isDark ? "bg-rose-500/10 text-rose-300" : "bg-rose-50 text-rose-700"}`} role="alert">
          <Warning size={14} />
          <span>لم تُحفظ آخر التعديلات{statusMsg ? `: ${statusMsg}` : "."}</span>
          <button type="button" onClick={() => autosave.current?.resume()} className="underline font-bold">أعد المحاولة</button>
        </div>
      )}

      <div ref={wrapRef} dir="ltr" className="relative flex-1 min-h-0">
        <SpaceContext.Provider value={ctx}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={ownNodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeDoubleClick={openCase}
            onPaneClick={() => { setSelectedLink(null); setPickerOpen(false); }}
            onInit={(inst) => {
              if (fitOnInit.current) {
                fitOnInit.current = false;
                void inst.fitView(OPEN_FIT);
              }
            }}
            connectionMode={ConnectionMode.Loose}
            deleteKeyCode={["Delete", "Backspace"]}
            multiSelectionKeyCode={null}
            selectionKeyCode={null}
            zoomOnDoubleClick={false}
            preventScrolling={false}
            minZoom={0.2}
            maxZoom={2}
            colorMode={isDark ? "dark" : "light"}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color={isDark ? "#3f3f46" : "#cbd5e1"} />
            <Controls position="top-left" showInteractive={false} />
          </ReactFlow>
        </SpaceContext.Provider>

        {nodes.length === 0 && (
          <div dir="rtl" className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
            <div className={`max-w-sm text-center rounded-2xl border p-5 pointer-events-auto ${isDark ? "bg-zinc-900/90 border-white/[0.08]" : "bg-white/95 border-slate-200"}`}>
              <Lightbulb size={26} weight="duotone" className="mx-auto text-royal" />
              <p className={`mt-2 text-sm font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>مساحتك فارغة</p>
              <p className={`mt-1 text-[12px] leading-relaxed ${muted}`}>
                أضف بطاقات واكتب فيها ما تشاء، أو ضع عليها قضاياك، ثم اربط بين بطاقتين بسحب خط من النقطة على حافة إحداهما إلى الأخرى. تُحفظ المساحة تلقائيًا، ولا يراها غيرك{canShare ? " إلا إذا شاركتها مع مكتبك" : ""}.
              </p>
              <button
                type="button"
                onClick={addNote}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-bold bg-royal text-white"
              >
                <Plus size={13} weight="bold" /> أضف أول بطاقة
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── «+ قضية»: his cases, from the office map's own read ─────────────────────

type PickerState =
  | { phase: "loading" }
  | { phase: "error" }
  | { phase: "ready"; cases: { id: string; title: string }[]; cut: boolean };

function CasePicker({
  isDark,
  onBoard,
  onPick,
  onClose,
}: {
  isDark: boolean;
  onBoard: ReadonlySet<string>;
  onPick: (caseId: string, title: string) => void;
  onClose: () => void;
}) {
  const [state, setState] = useState<PickerState>({ phase: "loading" });
  const [tryN, setTryN] = useState(0);
  const [q, setQ] = useState("");

  useEffect(() => {
    let alive = true;
    getOfficeGraph()
      .then((read) => {
        if (!alive) return;
        const cases = read.graph.nodes.flatMap((n) => {
          // the case's own id (service_requests), never the map's node id
          const id = n.kind === "case" ? n.refId ?? n.link?.id : undefined;
          return id ? [{ id, title: n.label }] : [];
        });
        setState({ phase: "ready", cases, cut: read.truncated.cases });
      })
      .catch(() => { if (alive) setState({ phase: "error" }); });
    return () => { alive = false; };
  }, [tryN]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const needle = q.trim();
  const shown = state.phase === "ready" ? state.cases.filter((c) => !needle || c.title.includes(needle)) : [];
  return (
    <div
      dir="rtl"
      role="dialog"
      aria-label="اختيار قضية"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      className={`absolute top-full right-3 z-20 mt-1 w-80 rounded-xl border shadow-xl ${isDark ? "bg-zinc-900 border-white/10" : "bg-white border-slate-200"}`}
    >
      <div className={`flex items-center gap-2 px-3 py-2 border-b ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
        <MagnifyingGlass size={14} className={muted} aria-hidden="true" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ابحث في قضاياك"
          aria-label="ابحث في قضاياك"
          className={`min-w-0 flex-1 bg-transparent text-[12px] outline-none ${isDark ? "text-zinc-100 placeholder:text-zinc-500" : "text-slate-800 placeholder:text-slate-400"}`}
        />
        <button type="button" onClick={onClose} aria-label="إغلاق" className={`p-0.5 rounded ${muted}`}>
          <X size={13} />
        </button>
      </div>
      <div className="max-h-72 overflow-y-auto p-1">
        {state.phase === "loading" && (
          <p className={`flex items-center gap-2 px-2 py-3 text-[12px] ${muted}`}>
            <CircleNotch size={13} className="animate-spin" /> جارٍ تحميل قضاياك…
          </p>
        )}
        {state.phase === "error" && (
          <p className={`px-2 py-3 text-[12px] ${muted}`}>
            تعذّرت قراءة قائمة قضاياك.{" "}
            <button type="button" onClick={() => { setState({ phase: "loading" }); setTryN((n) => n + 1); }} className="underline font-bold">
              إعادة المحاولة
            </button>
          </p>
        )}
        {state.phase === "ready" && state.cases.length === 0 && (
          <p className={`px-2 py-3 text-[12px] ${muted}`}>لا توجد قضايا في حسابك بعد.</p>
        )}
        {state.phase === "ready" && state.cases.length > 0 && shown.length === 0 && (
          <p className={`px-2 py-3 text-[12px] ${muted}`}>لا توجد قضية بهذا الاسم.</p>
        )}
        {shown.map((c) => {
          const there = onBoard.has(c.id);
          return (
            <button
              key={c.id}
              type="button"
              disabled={there}
              onClick={() => onPick(c.id, c.title)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-right text-[12px] disabled:opacity-50 ${isDark ? "text-zinc-200 hover:bg-white/[0.06]" : "text-slate-700 hover:bg-slate-50"}`}
            >
              <Briefcase size={13} weight="duotone" className="shrink-0 text-royal" aria-hidden="true" />
              <span dir="auto" className="min-w-0 flex-1 truncate">{c.title}</span>
              {there && <span className={`shrink-0 text-[10px] ${muted}`}>على المساحة</span>}
            </button>
          );
        })}
        {state.phase === "ready" && state.cut && (
          <p className={`px-2 pt-2 pb-1 text-[11px] ${muted}`}>تظهر هنا أحدث قضاياك فقط، كما في خريطة المكتب.</p>
        )}
      </div>
    </div>
  );
}

// ── a colleague's shared space: read only ──────────────────────────────────

function SharedSpaceView({
  ownerId,
  ownerName,
  base,
  isDark,
  onBack,
}: {
  ownerId: string;
  ownerName: string;
  base: "lawyer" | "firm";
  isDark: boolean;
  onBack: () => void;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [readError, setReadError] = useState("");
  const [readTry, setReadTry] = useState(0);
  const [space, setSpace] = useState<SharedSpace | null>(null);

  useEffect(() => {
    let alive = true;
    getSharedSpace(ownerId)
      .then((s) => {
        if (!alive) return;
        setSpace(s);
        setPhase("ready");
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setReadError(err instanceof SpaceReadError && err.status === 404
          ? "لم تعد هذه المساحة مشتركة معك."
          : "تعذّرت قراءة المساحة.");
        setPhase("error");
      });
    return () => { alive = false; };
  }, [ownerId, readTry]);

  const nodes = useMemo(() => (space ? toNodes(space) : []), [space]);
  const edges = useMemo(() => (space ? toEdges(space.links, nodes, null, isDark) : []), [space, nodes, isDark]);
  const ctx = useMemo<SpaceCtx>(() => ({
    isDark,
    readOnly: true,
    focusId: null,
    titles: space?.caseTitles ?? {},
    unavailable: NO_IDS,
    update: () => undefined,
    remove: () => undefined,
  }), [isDark, space]);

  const openCase = useCallback((_e: React.MouseEvent, node: SpaceNode) => {
    if (node.type !== "case" || !space) return;
    const caseId = (node.data as CaseData).caseId;
    if (!(caseId in space.caseTitles)) return;
    const href = caseMapHref(base, { kind: "case", id: caseId });
    if (href) router.push(href);
  }, [base, router, space]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const name = space?.ownerName ?? ownerName;
  return (
    <div className={`${cardShell(isDark)} h-[640px] flex flex-col overflow-hidden`}>
      <div className={`px-3 py-2 border-b flex flex-wrap items-center gap-2 ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
        <span className={`inline-flex items-center gap-1 text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>
          <Users size={14} weight="duotone" className="text-[#C8A762]" aria-hidden="true" />
          مساحة {name} — للاطلاع فقط
        </span>
        <button
          type="button"
          onClick={onBack}
          className={`mr-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-bold border ${isDark ? "border-white/10 text-zinc-200 hover:bg-white/[0.06]" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
        >
          <ArrowRight size={13} /> العودة إلى مساحتي
        </button>
      </div>

      {phase === "loading" && (
        <div className={`flex-1 flex items-center justify-center gap-2 text-sm ${muted}`}>
          <CircleNotch size={16} className="animate-spin" /> جارٍ تحميل المساحة…
        </div>
      )}
      {phase === "error" && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <Warning size={28} className="text-amber-500" />
          <p className={`text-sm ${isDark ? "text-zinc-300" : "text-slate-600"}`}>{readError}</p>
          <button
            type="button"
            onClick={() => { setPhase("loading"); setReadTry((n) => n + 1); }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-bold bg-royal text-white"
          >
            <ArrowClockwise size={13} /> إعادة المحاولة
          </button>
        </div>
      )}
      {phase === "ready" && (
        <div dir="ltr" className="relative flex-1 min-h-0">
          <SpaceContext.Provider value={ctx}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={readNodeTypes}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              connectionMode={ConnectionMode.Loose}
              onNodeDoubleClick={openCase}
              onInit={(inst) => { if (nodes.length > 0) void inst.fitView(OPEN_FIT); }}
              zoomOnDoubleClick={false}
              preventScrolling={false}
              minZoom={0.2}
              maxZoom={2}
              colorMode={isDark ? "dark" : "light"}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1} color={isDark ? "#3f3f46" : "#cbd5e1"} />
              <Controls position="top-left" showInteractive={false} />
            </ReactFlow>
          </SpaceContext.Provider>
          {nodes.length === 0 && (
            <div dir="rtl" className={`absolute inset-0 flex items-center justify-center p-6 text-sm pointer-events-none ${muted}`}>
              لا توجد بطاقات في هذه المساحة.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
