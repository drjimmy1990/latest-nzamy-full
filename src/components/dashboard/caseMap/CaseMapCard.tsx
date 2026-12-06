"use client";

/**
 * CaseMapCard — ENH-15: one card of the strategic case map, drawn by
 * @xyflow/react. The card holds its GraphNode untouched (data.node); every
 * edit goes back to the board as ONE reducer action:
 *  - text fields (title, description, notes, link) are edited locally and
 *    committed on blur / Enter, or after a short pause while typing — so a
 *    sentence is one undo step, not one per key;
 *  - a checklist tick, a colour or «أولوية قصوى» is a step of its own.
 * The «⋯» button and a right-click open the card menu (CaseMapMenus).
 */
import { createContext, memo, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import { DotsThree, FileArrowDown, Lightning, NotePencil } from "@phosphor-icons/react";
import { TYPE_CONFIG, type GraphNode } from "@/app/dashboard/business/kanban/_graph-model";
import { CardMarkdownView, ChecklistCardBody, LinkCardBody } from "@/app/dashboard/business/kanban/CaseGraphCardExtras";
import { CARD_MIN_H, colorHex, resizePatch, type CaseMapCardNode } from "./caseMapModel";
import { CaseMapFocusContext, FADED_OPACITY } from "./CaseMapEdge";

export interface CaseMapCardActions {
  isDark: boolean;
  update(id: string, patch: Partial<GraphNode>): void;
  /** A finished resize: the card's new box, ONE undo step (the old canvas's resize). */
  resize(id: string, box: { pos: GraphNode["pos"]; w: number; h: number }): void;
  openMenu(id: string, at: { x: number; y: number }): void;
  notesOpenId: string | null;
  setNotesOpenId(id: string | null): void;
}

export const CaseMapCardContext = createContext<CaseMapCardActions | null>(null);

const COMMIT_AFTER_MS = 600;

/**
 * A text field edited locally: shows the saved value until editing starts,
 * then the draft; commits after a pause and on end().
 */
function useCommittedText(value: string, commit: (v: string) => void) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  }, [commit]);

  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (pending.current !== null) {
      const v = pending.current;
      pending.current = null;
      commitRef.current(v);
    }
  }, []);
  // Leaving the board mid-sentence still keeps the sentence.
  useEffect(() => flush, [flush]);

  return {
    value: editing ? draft : value,
    editing,
    begin: () => {
      if (editing) return;
      setDraft(value);
      setEditing(true);
    },
    change: (v: string) => {
      setEditing(true);
      setDraft(v);
      pending.current = v;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, COMMIT_AFTER_MS);
    },
    end: () => {
      flush();
      setEditing(false);
    },
  };
}

const SIDES = [
  ["t", Position.Top],
  ["r", Position.Right],
  ["b", Position.Bottom],
  ["l", Position.Left],
] as const;

const CaseMapCard = memo(function CaseMapCard({ id, data, selected }: NodeProps<CaseMapCardNode>) {
  const a = useContext(CaseMapCardContext);
  const { node, colorKey } = data;
  const update = a?.update;
  const patchIfChanged = useCallback(
    (key: "title" | "desc" | "notes" | "url", v: string) => {
      if ((node[key] ?? "") !== v) update?.(id, { [key]: v });
    },
    [id, node, update],
  );
  const title = useCommittedText(node.title, (v) => patchIfChanged("title", v));
  const desc = useCommittedText(node.desc, (v) => patchIfChanged("desc", v));
  const notes = useCommittedText(node.notes ?? "", (v) => patchIfChanged("notes", v));
  const url = useCommittedText(node.url ?? "", (v) => patchIfChanged("url", v));
  const focus = useContext(CaseMapFocusContext);
  if (!a) return null;
  const faded = !!focus && !focus.near.has(id);

  const { isDark } = a;
  const cfg = TYPE_CONFIG[node.type] ?? TYPE_CONFIG.custom;
  const Icon = cfg.icon;
  const accent = colorHex(colorKey);
  const showNotes = !!node.notes || notes.editing || a.notesOpenId === id;
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";

  return (
    <div
      dir="rtl"
      className={`rounded-2xl border shadow-sm transition-[box-shadow,opacity] ${node.urgent ? "nz-urgent-glow" : ""} ${
        isDark ? "bg-zinc-900" : "bg-white"
      } ${selected ? "shadow-xl ring-2 ring-[#C8A762]/80" : ""}`}
      style={{
        // the flow node carries the width (toFlowNodes), so a resize shows live
        width: "100%",
        height: "100%",
        minHeight: node.h ?? CARD_MIN_H,
        opacity: faded ? FADED_OPACITY : 1,
        borderColor: accent ? `${accent}99` : isDark ? "rgba(255,255,255,0.08)" : "#e4e4e7",
        borderTop: accent ? `4px solid ${accent}` : undefined,
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        a.openMenu(id, { x: e.clientX, y: e.clientY });
      }}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={180}
        minHeight={90}
        color="#C8A762"
        onResizeEnd={(_e, p) => a.resize(id, resizePatch(p))}
      />
      {SIDES.map(([side, pos]) => (
        <Handle
          key={side}
          id={side}
          type="source"
          position={pos}
          title="اسحب من هنا إلى بطاقة أخرى لربطهما بسهم"
          style={{ width: 10, height: 10, borderRadius: 999, border: `2px solid ${isDark ? "#18181b" : "#fff"}`, background: accent ?? "#C8A762" }}
        />
      ))}

      <div className="flex items-start gap-2 px-3 pt-2.5">
        <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${cfg.bg}`} title={cfg.label}>
          <Icon size={14} weight="duotone" className={cfg.text} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            <span className={`text-[9px] font-bold ${muted}`}>{cfg.label}</span>
            {/* «أولوية قصوى» is TEXT as well as the glow: the glow is motion,
                switched off under prefers-reduced-motion. */}
            {node.urgent && (
              <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 text-[8px] font-bold ${isDark ? "bg-red-500/15 text-red-400" : "bg-red-50 text-red-700"}`}>
                <Lightning size={8} weight="fill" /> أولوية قصوى
              </span>
            )}
          </div>
          {node.meta && <span className="block truncate text-[8px] font-bold text-[#C8A762]">{node.meta}</span>}
          {title.editing ? (
            <input
              autoFocus
              dir="auto"
              value={title.value}
              onChange={(e) => title.change(e.target.value)}
              onBlur={title.end}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  title.end();
                }
              }}
              placeholder="عنوان..."
              aria-label="عنوان البطاقة"
              className={`nodrag w-full border-b border-[#C8A762]/60 bg-transparent text-[12px] font-bold outline-none ${isDark ? "text-zinc-100" : "text-zinc-800"}`}
            />
          ) : (
            <p
              dir="auto"
              onDoubleClick={(e) => {
                e.stopPropagation();
                title.begin();
              }}
              title="انقر مرتين لتعديل العنوان"
              className={`cursor-text truncate text-[12px] font-bold ${node.title ? (isDark ? "text-zinc-100" : "text-zinc-800") : muted}`}
            >
              {node.title || "بلا عنوان"}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            a.openMenu(id, { x: e.clientX, y: e.clientY });
          }}
          className={`nodrag shrink-0 rounded-md p-0.5 ${isDark ? "text-zinc-400 hover:bg-white/10" : "text-zinc-500 hover:bg-zinc-100"}`}
          title="خيارات البطاقة"
          aria-label="خيارات البطاقة"
        >
          <DotsThree size={16} weight="bold" />
        </button>
      </div>

      {node.ref && (
        <p className={`mx-3 mt-1 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ${isDark ? "bg-sky-500/10 text-sky-300" : "bg-sky-50 text-sky-800"}`}>
          <FileArrowDown size={10} className="shrink-0" />
          <span className="truncate">من ملف القضية: {node.ref.label}</span>
        </p>
      )}

      {node.type === "link" && (
        <div className="nodrag mt-1" onBlur={url.end}>
          <LinkCardBody node={{ ...node, url: url.value }} isDark={isDark} onUrlChange={url.change} />
        </div>
      )}
      {node.type === "checklist" && (
        <div className="nodrag nowheel mt-1">
          <ChecklistCardBody node={node} isDark={isDark} onChange={(list) => a.update(id, { checklist: list })} />
        </div>
      )}

      <div className="px-3 pb-2.5 pt-1.5">
        {desc.editing ? (
          <textarea
            autoFocus
            dir="auto"
            value={desc.value}
            onChange={(e) => desc.change(e.target.value)}
            onBlur={desc.end}
            placeholder="اكتب التفاصيل..."
            aria-label="تفاصيل البطاقة"
            rows={3}
            className={`nodrag nowheel w-full resize-none bg-transparent text-[10px] leading-relaxed outline-none ${isDark ? "text-zinc-300" : "text-zinc-600"}`}
          />
        ) : node.desc ? (
          <CardMarkdownView
            text={node.desc}
            onEdit={desc.begin}
            className={`nodrag w-full text-[10px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-600"}`}
          />
        ) : (
          <button type="button" onClick={desc.begin} className={`nodrag w-full text-start text-[10px] ${muted}`}>
            اكتب التفاصيل...
          </button>
        )}

        {showNotes && (
          <div
            className={`nodrag mt-1.5 flex items-start gap-1.5 rounded-md border p-1.5 ${isDark ? "border-[#5c4d23] bg-[#3f3822]" : "border-[#fde047] bg-[#fef9c3]"}`}
          >
            <NotePencil size={13} weight="duotone" className={`mt-px shrink-0 ${isDark ? "text-[#fde047]" : "text-[#ca8a04]"}`} />
            <textarea
              autoFocus={a.notesOpenId === id && !node.notes}
              dir="auto"
              value={notes.value}
              onFocus={notes.begin}
              onChange={(e) => notes.change(e.target.value)}
              onBlur={() => {
                notes.end();
                if (a.notesOpenId === id) a.setNotesOpenId(null);
              }}
              placeholder="ملاحظات..."
              aria-label="ملاحظات البطاقة"
              rows={2}
              className={`nowheel flex-1 resize-none bg-transparent text-[10px] font-medium leading-relaxed outline-none ${isDark ? "text-[#fde047] placeholder-[#fde047]/50" : "text-[#854d0e] placeholder-[#a16207]/50"}`}
            />
          </div>
        )}
      </div>
    </div>
  );
});

export default CaseMapCard;
