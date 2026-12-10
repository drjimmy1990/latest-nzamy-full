"use client";

/**
 * CaseKanbanBoard — the case list's Kanban, shared by the lawyer list
 * (/dashboard/lawyer/cases) and the firm list (/dashboard/firm/cases).
 *
 * Extracted in batch l26 from the lawyer page's `KanbanView`, markup and
 * columns unchanged. What a page decides stays with the page:
 *   canDrag     which cards may be dragged. Dragging happens only in the
 *               «حالة القضية» grouping AND when canDrag says yes — the lawyer
 *               list allows every card; the firm list only the cases assigned
 *               to the viewer (canMoveCaseOnBoard), the moves the server
 *               already accepts.
 *   onMove      a card dropped on a status column: the page writes it
 *               (CASE_STATUS_MOVES), reverts and says so on a refusal.
 *   deadlineOf  the per-case «مهلة» summary (public.deadlines); without it the
 *               cards show no deadline line rather than an invented one.
 *   teamMembers the «عضو الفريق» columns, in the order of the whole list.
 */

import { useRef, useState } from "react";
import Link from "next/link";
import { Clock } from "@phosphor-icons/react";
import TestAccountBadge from "@/components/ui/TestAccountBadge";
import { DEGREE_LABELS, STATUS_CONFIG } from "@/constants/lawyerCasesData";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { relativeDayAr } from "@/lib/riyadhDay";
import { isDeadlineSoon, type CaseDeadlineSummary } from "@/app/dashboard/lawyer/cases/_caseListRules";
import type { Case, KanbanGroupBy } from "@/app/dashboard/lawyer/cases/_types";

export interface CaseKanbanBoardProps {
  cases: Case[];
  groupBy: KanbanGroupBy;
  onGroupByChange: (groupBy: KanbanGroupBy) => void;
  canDrag: (c: Case) => boolean;
  onMove: (caseId: string, col: string) => void;
  deadlineOf?: (caseId: string) => CaseDeadlineSummary;
  /** Riyadh's day ("" until known) — «مهلة قريبة» is never claimed without it. */
  today?: string;
  teamMembers: string[];
  /** The case page under this list, e.g. "/dashboard/lawyer/cases". */
  hrefBase: string;
  isDark: boolean;
}

type Col = { key: string; label: string; color: string; bg: string; cases: Case[] };

const GROUPS: { k: KanbanGroupBy; l: string }[] = [
  { k: "status", l: "حالة القضية" },
  { k: "degree", l: "درجة التقاضي" },
  { k: "priority", l: "الأولوية" },
  { k: "team", l: "عضو الفريق" },
];

function columnsOf(cases: Case[], groupBy: KanbanGroupBy, teamMembers: string[]): Col[] {
  if (groupBy === "status") {
    // «معلقة» is absent: no backend status reads back as "suspended", so the
    // column could only ever be empty and a drop into it bounced back to «نشطة».
    return [
      { key: "active",  label: "نشطة",   color: "text-emerald-500", bg: "bg-emerald-500/10", cases: cases.filter((c) => c.status === "active") },
      { key: "pending", label: "انتظار", color: "text-amber-500",   bg: "bg-amber-500/10",   cases: cases.filter((c) => c.status === "pending") },
      { key: "closed",  label: "مغلقة",  color: "text-slate-400",   bg: "bg-slate-100 dark:bg-white/[0.03]", cases: cases.filter((c) => c.status === "closed") },
    ];
  }
  if (groupBy === "degree") {
    return [
      { key: "primary",  label: "ابتدائي",        color: "text-blue-500",   bg: "bg-blue-500/10",   cases: cases.filter((c) => c.degree === "primary") },
      { key: "labor",    label: "عمالية",         color: "text-teal-500",   bg: "bg-teal-500/10",   cases: cases.filter((c) => c.degree === "labor") },
      { key: "criminal", label: "جزائية",         color: "text-red-600",    bg: "bg-red-600/10",    cases: cases.filter((c) => c.degree === "criminal") },
      { key: "admin",    label: "ديوان المظالم",   color: "text-purple-500", bg: "bg-purple-500/10", cases: cases.filter((c) => c.degree === "admin") },
      { key: "appeal",   label: "استئناف",        color: "text-orange-500", bg: "bg-orange-500/10", cases: cases.filter((c) => c.degree === "appeal") },
      { key: "supreme",  label: "المحكمة العليا",  color: "text-rose-500",   bg: "bg-rose-500/10",   cases: cases.filter((c) => c.degree === "supreme") },
    ];
  }
  if (groupBy === "priority") {
    return [
      { key: "critical", label: "حرج",   color: "text-red-500",    bg: "bg-red-500/10",    cases: cases.filter((c) => c.priority === "critical") },
      { key: "high",     label: "عالٍ",  color: "text-orange-500", bg: "bg-orange-500/10", cases: cases.filter((c) => c.priority === "high") },
      { key: "normal",   label: "عادي",  color: "text-blue-500",   bg: "bg-blue-500/10",   cases: cases.filter((c) => c.priority === "normal") },
      { key: "low",      label: "منخفض", color: "text-slate-400",  bg: "bg-slate-100 dark:bg-white/[0.03]", cases: cases.filter((c) => c.priority === "low") },
    ];
  }
  const cols: Col[] = teamMembers.map((m) => ({
    key: m, label: m, color: "text-indigo-500", bg: "bg-indigo-500/10",
    cases: cases.filter((c) => c.team.includes(m)),
  }));
  cols.push({ key: "unassigned", label: "غير مُسند", color: "text-slate-400", bg: "bg-slate-100 dark:bg-white/[0.03]", cases: cases.filter((c) => c.team.length === 0) });
  return cols;
}

export default function CaseKanbanBoard({
  cases, groupBy, onGroupByChange, canDrag, onMove, deadlineOf, today = "", teamMembers, hrefBase, isDark,
}: CaseKanbanBoardProps) {
  // The card being dragged, and the column under it.
  const dragId = useRef<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const statusMode = groupBy === "status"; // drag only in status mode
  const cols = columnsOf(cases, groupBy, teamMembers);

  const drop = (colKey: string) => {
    if (!dragId.current) return;
    const caseId = dragId.current;
    dragId.current = null;
    setDragOverCol(null);
    onMove(caseId, colKey);
  };

  return (
    <div className="space-y-3">
      {/* Group selector */}
      <div className={`flex gap-1.5 flex-wrap p-1 rounded-2xl w-fit ${isDark ? "bg-zinc-800/60" : "bg-slate-100"}`}>
        {/* «عضو الفريق» only when the list knows a team member (A-05). */}
        {GROUPS.filter((g) => g.k !== "team" || teamMembers.length > 0).map((g) => (
          <button key={g.k} onClick={() => onGroupByChange(g.k)}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all ${
              groupBy === g.k ? isDark ? "bg-zinc-700 text-white" : "bg-white text-[#0B3D2E] shadow-sm" : isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-slate-600"
            }`}>{g.l}</button>
        ))}
      </div>

      {/* Kanban columns */}
      <div className="flex gap-4 overflow-x-auto pb-4" style={{ minHeight: 440 }}>
        {cols.filter((col) => col.cases.length > 0 || statusMode).map((col) => {
          const isOver = statusMode && dragOverCol === col.key;
          return (
            <div key={col.key}
              className={`flex-shrink-0 rounded-3xl transition-all ${isDark ? "bg-zinc-800/40" : "bg-slate-50/80"} ${isOver ? isDark ? "ring-2 ring-royal/40" : "ring-2 ring-royal/30 bg-royal/[0.02]" : ""}`}
              style={{ minWidth: 260, width: 260 }}
              onDragOver={(e) => { e.preventDefault(); if (statusMode) setDragOverCol(col.key); }}
              onDrop={() => { if (statusMode) drop(col.key); }}
            >
              <div className={`flex items-center gap-2 px-4 py-3.5 border-b ${isDark ? "border-white/[0.06]" : "border-slate-200/80"} border-dashed`}>
                <span className={`text-[11px] font-black uppercase tracking-wider flex-1 ${col.color}`}>{col.label}</span>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-white/[0.06] text-zinc-500" : "bg-white text-slate-500 shadow-sm"}`}>{toArabicDigits(col.cases.length)}</span>
              </div>
              <div className="p-3 space-y-2.5 min-h-[160px]">
                {col.cases.map((c) => {
                  const draggable = statusMode && canDrag(c);
                  const dl = deadlineOf ? deadlineOf(c.id) : null;
                  const soon = dl ? isDeadlineSoon(dl, today) : false;
                  return (
                    <div key={c.id}
                      draggable={draggable}
                      onDragStart={() => { if (draggable) dragId.current = c.id; }}
                      className={`relative rounded-2xl border p-3.5 ${draggable ? "cursor-grab active:cursor-grabbing" : ""} hover:shadow-md transition-all hover:scale-[1.01] ${isDark ? "bg-zinc-900 border-white/[0.07] hover:border-white/[0.12]" : "bg-white border-slate-100 shadow-sm"}`}
                    >
                      {soon && <span className="text-[9px] font-black text-red-500 block mb-1.5 flex items-center gap-1">⏰ مهلة قريبة</span>}
                      <p className={`text-[13px] font-bold leading-snug mb-1 ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{c.title}</p>
                      {c.isTest && <TestAccountBadge className="mb-1" />}
                      <p className={`text-[11px] mb-2 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{c.client}</p>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${STATUS_CONFIG[c.status].bg} ${STATUS_CONFIG[c.status].color}`}>{STATUS_CONFIG[c.status].label}</span>
                        {groupBy !== "degree" && <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${isDark ? "bg-white/[0.05] text-zinc-500" : "bg-slate-100 text-slate-400"}`}>{DEGREE_LABELS[c.degree] ?? c.degree}</span>}
                        {dl?.state === "open" && (
                          <span className={`text-[10px] flex items-center gap-0.5 ${soon ? "text-red-500" : isDark ? "text-zinc-600" : "text-slate-400"}`}>
                            <Clock size={9} />{`مهلة: ${today ? relativeDayAr(today, dl.nearestDue, toArabicDigits) : dl.nearestDue}`}
                          </span>
                        )}
                      </div>
                      {c.team.length > 0 && (
                        <div className="flex gap-1 mt-2">{c.team.map((m) => (
                          <span key={m} className={`text-[9px] px-1.5 py-0.5 rounded-full font-semibold ${isDark ? "bg-white/[0.06] text-zinc-400" : "bg-slate-100 text-slate-500"}`}>{m}</span>
                        ))}</div>
                      )}
                      {/* A card the viewer may not move (firm board) cannot start a
                          native drag through its link either, so no column ever
                          offers «أسقط هنا» for it. Never set on the lawyer board:
                          there every card in status mode is draggable. */}
                      <Link href={`${hrefBase}/${c.id}`} className="absolute inset-0 rounded-2xl"
                        draggable={statusMode && !draggable ? false : undefined}
                        onClick={(e) => { if (dragId.current) e.preventDefault(); }} />
                    </div>
                  );
                })}
                {col.cases.length === 0 && (
                  <div className={`flex flex-col items-center justify-center py-10 rounded-2xl border-2 border-dashed transition-all ${isOver ? isDark ? "border-royal/40" : "border-royal/30" : isDark ? "border-white/[0.06]" : "border-slate-200"}`}>
                    <p className={`text-[11px] ${isDark ? "text-zinc-700" : "text-slate-400"}`}>{isOver ? "أسقط هنا" : "لا توجد قضايا"}</p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
