"use client";

/**
 * CaseMapMenus — ENH-15: the strategic map's four small menus, each opened at
 * the pointer and closed by a click anywhere else or Escape (the canvas):
 *  - PaneMenu   right-click on the empty board: add one of the eight kinds there;
 *  - CardMenu   right-click or «⋯» on a card: seven colours + «افتراضي»,
 *               «أولوية قصوى», «ملاحظات», grouping when several are selected, «حذف»;
 *  - EdgeMenu   click on an arrow: its three styles, its label, «حذف»;
 *  - GroupMenu  click on a group's header: lock / unlock, «فك المجموعة».
 * Every choice is one reducer action, made by the canvas.
 */
import { useState, type ReactNode } from "react";
import { Lightning, Lock, LockOpen, NotePencil, SelectionAll, TrashSimple, X } from "@phosphor-icons/react";
import { TYPE_CONFIG, type EdgeType, type GraphEdge, type GraphNode, type NodeGroup, type NodeType } from "@/app/dashboard/business/kanban/_graph-model";
import { EDGE_LABEL_LIST_ID, EDGE_LABEL_PRESETS } from "@/app/dashboard/business/kanban/_graph-focus";
import { CASE_MAP_COLORS, EDGE_TYPE_LABELS, type CaseMapColorKey } from "./caseMapModel";

type At = { x: number; y: number };

function MenuShell({ at, isDark, width, onClose, label, children }: { at: At; isDark: boolean; width: number; onClose: () => void; label: string; children: ReactNode }) {
  const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const left = Math.max(8, Math.min(at.x, vw - width - 8));
  const top = Math.max(8, Math.min(at.y, vh - 360));
  return (
    <>
      <div
        className="fixed inset-0 z-[300]"
        onPointerDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        dir="rtl"
        role="menu"
        aria-label={label}
        style={{ position: "fixed", left, top, width }}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
        className={`z-[301] rounded-xl border p-1 shadow-2xl ${isDark ? "border-zinc-700 bg-zinc-800" : "border-zinc-200 bg-white"}`}
      >
        {children}
      </div>
    </>
  );
}

function Heading({ isDark, children }: { isDark: boolean; children: ReactNode }) {
  return <p className={`px-3 py-1.5 text-[10px] font-bold ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>{children}</p>;
}

function Item({ isDark, danger, onClick, children }: { isDark: boolean; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold transition-colors ${
        danger ? "text-red-500 hover:bg-red-500/10" : isDark ? "text-zinc-200 hover:bg-zinc-700" : "text-zinc-700 hover:bg-zinc-100"
      }`}
    >
      {children}
    </button>
  );
}

const Divider = ({ isDark }: { isDark: boolean }) => <div className={`my-1 border-t ${isDark ? "border-zinc-700" : "border-zinc-100"}`} />;

export const CARD_KINDS = Object.keys(TYPE_CONFIG) as NodeType[];

export function PaneMenu({ at, isDark, onAdd, onClose }: { at: At; isDark: boolean; onAdd: (kind: NodeType) => void; onClose: () => void }) {
  return (
    <MenuShell at={at} isDark={isDark} width={224} onClose={onClose} label="إضافة بطاقة">
      <Heading isDark={isDark}>إضافة بطاقة هنا</Heading>
      {CARD_KINDS.map((kind) => {
        const c = TYPE_CONFIG[kind];
        const Icon = c.icon;
        return (
          <Item key={kind} isDark={isDark} onClick={() => onAdd(kind)}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-lg border ${c.bg}`}>
              <Icon size={12} weight="duotone" className={c.text} />
            </span>
            {c.label}
          </Item>
        );
      })}
    </MenuShell>
  );
}

export function CardMenu({
  at,
  isDark,
  node,
  colorKey,
  selectedCount,
  onColor,
  onToggleUrgent,
  onNotes,
  onGroup,
  onDelete,
  onClose,
}: {
  at: At;
  isDark: boolean;
  node: GraphNode;
  colorKey: CaseMapColorKey | null;
  selectedCount: number;
  onColor: (key: CaseMapColorKey | null) => void;
  onToggleUrgent: () => void;
  onNotes: () => void;
  onGroup: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const ring = (on: boolean) => (on ? `0 0 0 2px ${isDark ? "#27272a" : "#fff"}, 0 0 0 4px #C8A762` : "none");
  return (
    <MenuShell at={at} isDark={isDark} width={232} onClose={onClose} label="خيارات البطاقة">
      <Heading isDark={isDark}>لون البطاقة</Heading>
      <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2" role="radiogroup" aria-label="لون البطاقة">
        <button
          type="button"
          role="radio"
          aria-checked={colorKey === null}
          onClick={() => onColor(null)}
          title="افتراضي"
          className={`flex h-6 items-center rounded-full border px-2 text-[10px] font-semibold ${isDark ? "border-zinc-600 text-zinc-300" : "border-zinc-300 text-zinc-600"}`}
          style={{ boxShadow: ring(colorKey === null) }}
        >
          افتراضي
        </button>
        {CASE_MAP_COLORS.map((c) => (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={colorKey === c.key}
            aria-label={c.label}
            title={c.label}
            onClick={() => onColor(c.key)}
            className="h-6 w-6 rounded-full transition-transform hover:scale-110"
            style={{ background: c.hex, boxShadow: ring(colorKey === c.key) }}
          />
        ))}
      </div>
      <Divider isDark={isDark} />
      <Item isDark={isDark} onClick={onToggleUrgent}>
        <Lightning size={13} className={isDark ? "text-red-400" : "text-red-600"} />
        {node.urgent ? "إلغاء «أولوية قصوى»" : "أولوية قصوى (توهّج)"}
      </Item>
      <Item isDark={isDark} onClick={onNotes}>
        <NotePencil size={13} className={isDark ? "text-[#fde047]" : "text-[#ca8a04]"} />
        ملاحظات
      </Item>
      {selectedCount >= 2 && (
        <Item isDark={isDark} onClick={onGroup}>
          <SelectionAll size={13} />
          تجميع البطاقات المحددة (Ctrl+G)
        </Item>
      )}
      <Divider isDark={isDark} />
      <Item isDark={isDark} danger onClick={onDelete}>
        <TrashSimple size={13} />
        {selectedCount >= 2 ? "حذف البطاقات المحددة" : "حذف البطاقة"}
      </Item>
    </MenuShell>
  );
}

const EDGE_TYPES: EdgeType[] = ["support", "conflict", "neutral"];

export function EdgeMenu({
  at,
  isDark,
  edge,
  onType,
  onLabel,
  onDelete,
  onClose,
}: {
  at: At;
  isDark: boolean;
  edge: GraphEdge;
  onType: (t: EdgeType) => void;
  onLabel: (label: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(edge.label);
  const save = () => {
    if (label.trim() !== edge.label) onLabel(label.trim());
  };
  return (
    <MenuShell
      at={at}
      isDark={isDark}
      width={240}
      onClose={() => {
        save();
        onClose();
      }}
      label="خيارات السهم"
    >
      <Heading isDark={isDark}>نوع العلاقة</Heading>
      <div className="flex flex-wrap gap-1.5 px-3 pb-2">
        {EDGE_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onType(t)}
            aria-pressed={edge.type === t}
            className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
              edge.type === t
                ? "border-[#C8A762]/40 bg-[#C8A762]/10 text-[#C8A762]"
                : isDark
                  ? "border-zinc-700 text-zinc-400"
                  : "border-zinc-200 text-zinc-500"
            }`}
          >
            {EDGE_TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      <Heading isDark={isDark}>نص على السهم</Heading>
      <div className="px-3 pb-2">
        <input
          dir="auto"
          value={label}
          maxLength={120}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
              onClose();
            }
          }}
          placeholder="مثال: يستند إلى، يؤيد، يناقض..."
          aria-label="نص على السهم"
          list={EDGE_LABEL_LIST_ID}
          className={`w-full rounded-lg border px-2 py-1 text-[11px] outline-none ${isDark ? "border-zinc-700 bg-zinc-900 text-zinc-200" : "border-zinc-200 bg-zinc-50 text-zinc-700"}`}
        />
        {/* Owner row 54 (file 11), kept from the old canvas: ready names, any other text still typed. */}
        <datalist id={EDGE_LABEL_LIST_ID}>
          {EDGE_LABEL_PRESETS.map((name) => <option key={name} value={name} />)}
        </datalist>
      </div>
      <Divider isDark={isDark} />
      <Item isDark={isDark} danger onClick={onDelete}>
        <TrashSimple size={13} />
        حذف السهم
      </Item>
    </MenuShell>
  );
}

export function GroupMenu({
  at,
  isDark,
  group,
  onToggleLock,
  onUngroup,
  onClose,
}: {
  at: At;
  isDark: boolean;
  group: NodeGroup;
  onToggleLock: () => void;
  onUngroup: () => void;
  onClose: () => void;
}) {
  return (
    <MenuShell at={at} isDark={isDark} width={224} onClose={onClose} label="خيارات المجموعة">
      <Heading isDark={isDark}>{group.label || "مجموعة"}</Heading>
      <Item isDark={isDark} onClick={onToggleLock}>
        {group.locked ? <LockOpen size={13} /> : <Lock size={13} />}
        {group.locked ? "فك القفل (تتحرك البطاقات منفردة)" : "قفل (تتحرك البطاقات معاً)"}
      </Item>
      <Divider isDark={isDark} />
      <Item isDark={isDark} danger onClick={onUngroup}>
        <X size={13} />
        فك المجموعة
      </Item>
    </MenuShell>
  );
}
