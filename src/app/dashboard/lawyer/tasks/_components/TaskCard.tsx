"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle, Clock, Circle, Archive,
  CaretRight, Scales,
  PencilSimple, Plus, X, Note, User, Warning,
} from "@phosphor-icons/react";

import Link from "next/link";
import ModalShell from "@/components/ui/ModalShell";
import { DISCARD_DRAFT_PROMPT_AR } from "@/components/ui/modalDismissPolicy";
import { PRIORITY_CONFIG, CATEGORY_CONFIG } from "../_data";
import type { Task, TaskStatus } from "../_types";
import { TASK_ASSIGNEE_LABEL_AR, assigneeLabelAr, assigneeOptionLabelAr } from "@/lib/services/item59Labels";
import type { TaskAssigneeOption } from "@/lib/services/lawyerTasksService";
import { TASK_ASSIGNEE_FIELDS_AR } from "@/app/api/v1/lawyer/tasks/_editRights";
import { taskEditorMode, taskEditPatch } from "./taskEditMode";

/**
 * A v4 uuid for a new checklist step. `task_steps.id` is a uuid column, so the
 * old `ns-<time>-<rand>` fallback (for browsers without crypto.randomUUID —
 * plain-http origins) made the whole checklist save fail with a 500.
 */
function newStepId(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c && "randomUUID" in c && typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ─── TaskCard ──────────────────────────────────────────────────────────────────

export function TaskCard({
  task, isDark, onToggle, onArchive, onStatusChange,
  draggable, onDragStart, onDragEnd,
  onSubtaskToggle, onEditSave, assigneeOptions,
  timeTracking, onTrackTime, viewerId, caseClosed,
}: {
  /** R4-6: the task's case is closed — it sits in the archive view, marked. */
  caseClosed?: boolean;
  task: Task; isDark: boolean;
  /** The signed-in user (R1-1): a task someone else owns opens the steps-only editor. */
  viewerId?: string | null;
  onToggle: (id: string) => void;
  onArchive: (id: string) => void;
  onStatusChange: (id: string, s: TaskStatus) => void;
  draggable?: boolean;
  onDragStart?: (id: string) => void;
  onDragEnd?: () => void;
  onSubtaskToggle?: (taskId: string, subtaskId: string) => void;
  /** Resolves true once the server accepted the edit — the editor closes only then (CODE-F12). */
  onEditSave?: (taskId: string, patch: Partial<Task>) => Promise<boolean>;
  /** «المحامي المُكلَّف» options, read once by the page. null/undefined hides the picker. */
  assigneeOptions?: TaskAssigneeOption[] | null;
  /** CODE-F07: this task's state in the page's ONE focus timer — null when another task (or none) holds it. */
  timeTracking?: { running: boolean } | null;
  /** CODE-F07: start (or pause/resume) the focus timer on this task. */
  onTrackTime?: (task: Task) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // ── Edit form ────────────────────────────────────────────────────────────────
  const [editTitle, setEditTitle]       = useState(task.title);
  const [editNotes, setEditNotes]       = useState((task as any).notes ?? "");
  const [editPriority, setEditPriority] = useState(task.priority);
  const [editSubtasks, setEditSubtasks] = useState(task.subtasks ? [...task.subtasks] : []);
  const [newSubInput, setNewSubInput]   = useState("");
  const [editAssignee, setEditAssignee] = useState(task.assigneeUserId ?? "");
  // R1-1: the colleague a task was assigned to changes its steps only — the
  // route refuses the rest from him, so the editor neither shows nor sends it.
  const editMode = taskEditorMode(task, viewerId);
  const stepsOnly = editMode === "steps";

  // The picker's options: the server's list, plus the task's current assignee
  // when they are no longer on it (e.g. left the firm), so the select shows
  // the true state. Shown whenever the list was read — a solo lawyer gets «—»
  // and themself — or there is an assignee to clear; hidden when it was not.
  const currentAssignee = task.assigneeUserId ?? "";
  const pickerOptions: TaskAssigneeOption[] = assigneeOptions
    ? [
        ...assigneeOptions,
        ...(currentAssignee && !assigneeOptions.some(o => o.userId === currentAssignee)
          ? [{ userId: currentAssignee, name: task.assigneeName ?? null, isSelf: false }]
          : []),
      ]
    : [];
  const showAssigneePicker = !!assigneeOptions && (assigneeOptions.length >= 1 || !!currentAssignee);

  const openEdit = () => {
    setEditTitle(task.title);
    setEditNotes((task as any).notes ?? "");
    setEditPriority(task.priority);
    setEditSubtasks(task.subtasks ? [...task.subtasks] : []);
    setNewSubInput("");
    setEditAssignee(task.assigneeUserId ?? "");
    setSaveError(null);
    setEditOpen(true);
  };

  const addSubtask = () => {
    const t = newSubInput.trim();
    if (!t) return;
    // A random id, not Date.now(): two steps added in the same millisecond would
    // share an id, and both the toggle handler and the server match by id — so a
    // collision would tick two steps at once (and the API now rejects duplicates).
    setEditSubtasks(prev => [...prev, { id: newStepId(), title: t, done: false }]);
    setNewSubInput("");
  };

  const removeSubtask    = (id: string) => setEditSubtasks(prev => prev.filter(s => s.id !== id));
  const toggleEditSub    = (id: string) => setEditSubtasks(prev => prev.map(s => s.id === id ? { ...s, done: !s.done } : s));

  // The draft differs from the task as it stands — the dismiss rule asks
  // before throwing it away.
  const editDirty = editOpen && (
    editTitle !== task.title
    || editNotes !== ((task as any).notes ?? "")
    || editPriority !== task.priority
    || editAssignee !== currentAssignee
    || newSubInput.trim() !== ""
    || JSON.stringify(editSubtasks) !== JSON.stringify(task.subtasks ?? [])
  );

  const closeEdit = () => {
    if (saving) return;
    if (editDirty && !window.confirm(DISCARD_DRAFT_PROMPT_AR)) return;
    setEditOpen(false);
  };

  // CODE-F12: the editor used to close before the save answered, so a refused
  // save left the lawyer with a closed form, the text gone, and only a banner
  // at the top of the page. Now it waits: on success it closes; on failure it
  // stays open with every typed field intact and says why.
  const saveEdit = async () => {
    if (saving || !onEditSave) return;
    if (!editTitle.trim()) { setSaveError("عنوان المهمة مطلوب."); return; }
    // The assignee is sent only when it changed, with the name the card will
    // show until the next refetch.
    const assigneeChanged = showAssigneePicker && editAssignee !== currentAssignee;
    const picked = pickerOptions.find(o => o.userId === editAssignee);
    setSaving(true);
    setSaveError(null);
    const ok = await onEditSave(task.id, taskEditPatch(editMode, {
      title: editTitle,
      priority: editPriority,
      subtasks: editSubtasks,
      ...(editNotes !== undefined ? { notes: editNotes } : {}),
      ...(assigneeChanged
        ? { assignee: { assigneeUserId: editAssignee || null, assigneeName: picked?.name ?? undefined } }
        : {}),
    }));
    setSaving(false);
    if (ok) setEditOpen(false);
    else setSaveError("تعذّر حفظ التعديلات — لم يتغيّر شيء على الخادم. ما كتبته باقٍ هنا؛ أعد المحاولة.");
  };

  const tracked = !!timeTracking;
  const trackTitle = !tracked
    ? "تتبع الوقت — ابدأ مؤقت التركيز لهذه المهمة"
    : timeTracking.running ? "مؤقت التركيز يعمل على هذه المهمة — إيقاف مؤقت" : "مؤقت التركيز متوقف مؤقتاً — استئناف";

  const priority = PRIORITY_CONFIG[task.priority];
  const category = CATEGORY_CONFIG[task.category];
  const CatIcon  = category.icon;
  const isDone   = task.status === "done";

  return (
    <>
      {/* Native HTML5 drag lives on this plain wrapper, not on the motion.div
          (T28-15). framer-motion treats onDragStart/onDragEnd as ITS OWN
          gesture props (motion's validMotionProps) and never forwards them
          to the DOM, so on the motion.div the handler never ran and dragId
          stayed null in every browser. Firefox additionally refuses to start
          a drag unless dataTransfer carries data. */}
      <div
        draggable={draggable}
        onDragStart={draggable ? (e) => {
          e.dataTransfer.setData("text/plain", task.id);
          e.dataTransfer.effectAllowed = "move";
          onDragStart?.(task.id);
        } : undefined}
        onDragEnd={draggable ? onDragEnd : undefined}
      >
      <motion.div
        layout
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, height: 0, marginBottom: 0 }}
        className={`group rounded-2xl border px-4 py-3.5 transition-all hover:shadow-md ${isDone ? "opacity-55" : ""}
          ${isDark
            ? "bg-zinc-900/70 border-white/[0.06] hover:border-white/10"
            : "bg-white border-slate-100 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)] hover:border-royal/20"
          } ${task.priority === "urgent" || task.priority === "high" ? priority.bg : ""}`}
      >
        {/* Main row */}
        <div className="flex items-center gap-3"
          onClick={() => task.subtasks?.length && setExpanded(v => !v)}
          style={{ cursor: task.subtasks?.length ? "pointer" : "default" }}>

          {/* Checkbox */}
          <button onClick={e => { e.stopPropagation(); onToggle(task.id); }}
            className={`flex-shrink-0 w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${isDone
              ? "bg-emerald-500 border-emerald-500"
              : task.status === "in_progress"
                ? "border-amber-400"
                : isDark ? "border-zinc-600 hover:border-royal" : "border-slate-300 hover:border-royal"
            }`}>
            {isDone && <CheckCircle size={12} weight="fill" className="text-white" />}
            {task.status === "in_progress" && <Circle size={8} weight="fill" className="text-amber-400" />}
          </button>

          {/* Category icon */}
          <span className={`flex-shrink-0 ${category.color} opacity-70`}>
            <CatIcon size={14} weight="duotone" />
          </span>

          {/* Title + meta */}
          <div className="flex-1 min-w-0">
            <p className={`text-[14px] font-semibold leading-snug line-clamp-2 ${isDone ? "line-through opacity-60" : ""} ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              {task.title}
            </p>
            {task.caseRef && task.caseId && (
              <Link href={`/dashboard/lawyer/cases/${task.caseId}`} onClick={e => e.stopPropagation()}
                className={`text-[11px] flex items-center gap-1 mt-0.5 transition-colors hover:underline ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-royal"}`}>
                <Scales size={10} /> {task.caseRef}
              </Link>
            )}
            {caseClosed && task.status !== "archived" && (
              <p className={`mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${isDark ? "bg-amber-500/10 text-amber-300" : "bg-amber-50 text-amber-700"}`}>
                القضية مغلقة — أنجز المهمة أو أرشفها
              </p>
            )}
            {task.caseRef && !task.caseId && (
              <p className={`text-[11px] flex items-center gap-1 mt-0.5 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                <Scales size={10} /> {task.caseRef}
              </p>
            )}
            {(task as any).notes && (
              <p className={`text-[11px] mt-0.5 line-clamp-1 flex items-center gap-1 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                <Note size={10} /> {(task as any).notes}
              </p>
            )}
            {/* «المحامي المُكلَّف» (owner item 59): tasks.assignee_user_id,
                resolved to a name by GET /api/v1/lawyer/tasks. «—» when the
                task has no assignee. */}
            <p className={`text-[11px] mt-0.5 flex items-center gap-1 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
              <User size={10} /> {TASK_ASSIGNEE_LABEL_AR}: {assigneeLabelAr(task.assigneeName)}
            </p>
          </div>

          {/* Priority dot — dimmed once the task is done, same rule as the
              title text beside it, so a finished row does not keep flagging
              an urgency that no longer applies. */}
          <span className={`flex-shrink-0 w-2 h-2 rounded-full ${priority.dot} ${isDone ? "opacity-40 animate-none" : ""}`} title={priority.label} />

          {/* Due */}
          {task.due && (
            <span className={`flex-shrink-0 text-[10px] flex items-center gap-1 ${task.due.includes("اليوم") ? "text-red-500 font-bold" : isDark ? "text-zinc-600" : "text-slate-400"}`}>
              <Clock size={10} /> {task.due}
            </span>
          )}

          {/* Expand toggle */}
          {!!task.subtasks?.length && (
            <button onClick={e => { e.stopPropagation(); setExpanded(!expanded); }}
              className={`flex-shrink-0 p-1 rounded-lg transition-colors ${isDark ? "text-zinc-600 hover:text-zinc-400" : "text-slate-300 hover:text-slate-500"}`}>
              <motion.span animate={{ rotate: expanded ? 90 : 0 }} transition={{ duration: 0.2 }}>
                <CaretRight size={12} />
              </motion.span>
            </button>
          )}

          {/* Actions — always on below md (touch has no hover), hover/focus-revealed at md+ */}
          <div className="flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
            <button onClick={e => { e.stopPropagation(); openEdit(); }}
              className={`p-1.5 rounded-lg transition-all ${isDark ? "hover:bg-white/[0.06] text-zinc-500 hover:text-[#C8A762]" : "hover:bg-slate-100 text-slate-300 hover:text-royal"}`}
              title="تحرير">
              <PencilSimple size={12} />
            </button>
            {/* CODE-F07: «تتبع الوقت» used to flip a local `tracking` flag —
                a pulsing red icon with no clock behind it and nothing
                recorded. It now drives the page's one focus timer, bound to
                this task's id: the period it runs is saved to the work log
                against this task. Hidden where the page offers no timer. */}
            {onTrackTime && task.status !== "archived" && (
              <button onClick={e => { e.stopPropagation(); onTrackTime(task); }}
                className={`p-1.5 rounded-lg transition-all border ${
                  tracked && timeTracking.running ? "border-red-500 bg-red-500/10 text-red-500 animate-pulse"
                  : tracked ? "border-amber-400 bg-amber-400/10 text-amber-500"
                  : isDark ? "border-transparent text-zinc-600 hover:border-white/[0.05] hover:bg-white/[0.05]" : "border-transparent text-slate-300 hover:border-slate-200 hover:bg-slate-50"}`}
                title={trackTitle} aria-label={trackTitle} aria-pressed={tracked && timeTracking.running}>
                <Clock size={12} weight={tracked ? "fill" : "regular"} />
              </button>
            )}
            {/* CODE-F12: one honest action. The trash icon next to this one
                sent the same «archived» status and dropped the row from the
                screen, so a "deleted" task came back in the archive. There is
                no delete endpoint for tasks; «أرشفة» is what happens, and
                «الأرشيف» in the filters shows and restores them. */}
            {task.status !== "archived" && (
              <button onClick={e => { e.stopPropagation(); onArchive(task.id); }}
                className={`p-1.5 rounded-lg transition-colors ${isDark ? "hover:bg-white/[0.06] text-zinc-600 hover:text-zinc-300" : "hover:bg-slate-100 text-slate-300 hover:text-slate-500"}`}
                title="أرشفة — تُنقل إلى «الأرشيف» ويمكن استعادتها" aria-label="أرشفة">
                <Archive size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Subtasks — the first two are always visible so a touch user (no
            hover, and the row-tap now competes with the action bar) is not
            one tap away from a count with nothing under it. Anything past
            the second only shows once «عرض الكل» is used to ask for it. */}
        {!!task.subtasks?.length && (
          <div className="mt-2 pt-2 border-t border-dashed">
            <p className={`text-[10px] font-bold uppercase tracking-wider mb-1.5 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
              خطوات العمل ({task.subtasks.filter(s => s.done).length}/{task.subtasks.length})
            </p>
            <div className={`h-1 rounded-full mb-2 overflow-hidden ${isDark ? "bg-zinc-800" : "bg-slate-100"}`}>
              <motion.div className="h-full bg-royal rounded-full"
                animate={{ width: `${(task.subtasks.filter(s => s.done).length / task.subtasks.length) * 100}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
              />
            </div>
            <div className="space-y-1.5">
              {(expanded ? task.subtasks : task.subtasks.slice(0, 2)).map(sub => (
                <button key={sub.id}
                  onClick={e => { e.stopPropagation(); onSubtaskToggle?.(task.id, sub.id); }}
                  className={`w-full flex items-center gap-2 text-[12px] rounded-lg px-1.5 py-1 transition-all group/sub ${
                    onSubtaskToggle ? (isDark ? "hover:bg-white/[0.04] cursor-pointer" : "hover:bg-slate-50 cursor-pointer") : "cursor-default"
                  } ${isDark ? "text-zinc-400" : "text-slate-600"}`}>
                  <div className={`w-3.5 h-3.5 rounded flex items-center justify-center flex-shrink-0 transition-all ${
                    sub.done
                      ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]"
                      : isDark ? "border border-zinc-600 group-hover/sub:border-emerald-500/50" : "border border-slate-300 group-hover/sub:border-emerald-400/60"
                  }`}>
                    {sub.done && <CheckCircle size={9} weight="fill" className="text-white" />}
                  </div>
                  <span className={`text-start leading-tight ${sub.done ? "line-through opacity-50" : ""}`}>{sub.title}</span>
                </button>
              ))}
            </div>
            {task.subtasks.length > 2 && (
              <button onClick={e => { e.stopPropagation(); setExpanded(v => !v); }}
                className={`mt-1.5 text-[10px] font-bold ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-slate-600"}`}>
                {expanded ? "إخفاء" : `عرض الكل (${task.subtasks.length})`}
              </button>
            )}
          </div>
        )}
      </motion.div>
      </div>

      {/* ── Edit Modal ── the shared ModalShell: × / backdrop / Escape are
          blocked while the save is in flight and ask before discarding a
          changed draft (CODE-F12). z-[300] keeps it above the board. */}
      <AnimatePresence>
        {editOpen && (
          <ModalShell title={stepsOnly ? "خطوات المهمة" : "تحرير المهمة"} onClose={() => setEditOpen(false)} isDark={isDark}
            busy={saving} dirty={editDirty} maxWidthClass="max-w-lg" zIndexClass="z-[300]">
              <div className="space-y-5">

                {/* R1-1: assigned to him — the title read-only, the owner's fields left out. */}
                {stepsOnly && (
                  <div>
                    <p className={`text-[14px] font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{task.title}</p>
                    <p role="note" className={`mt-1 text-[12px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>{TASK_ASSIGNEE_FIELDS_AR}</p>
                  </div>
                )}

                {!stepsOnly && (<>
                {/* Title */}
                <div>
                  <label className={`block text-[11px] font-bold uppercase tracking-wider mb-2 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>عنوان المهمة</label>
                  <input value={editTitle} onChange={e => setEditTitle(e.target.value)}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-[14px] font-medium outline-none transition-colors ${isDark ? "border-white/[0.08] bg-zinc-800 text-zinc-100 focus:border-royal/40" : "border-slate-200 bg-slate-50 text-slate-800 focus:border-royal/40"}`}
                    placeholder="اكتب عنوان المهمة..." />
                </div>

                {/* Notes */}
                <div>
                  <label className={`block text-[11px] font-bold uppercase tracking-wider mb-2 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>ملاحظات / وصف</label>
                  <textarea value={editNotes} onChange={e => setEditNotes(e.target.value)} rows={3}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-[13px] outline-none resize-none transition-colors ${isDark ? "border-white/[0.08] bg-zinc-800 text-zinc-300 focus:border-royal/40 placeholder:text-zinc-600" : "border-slate-200 bg-slate-50 text-slate-700 focus:border-royal/40 placeholder:text-slate-400"}`}
                    placeholder="أضف وصفاً أو ملاحظة للمهمة..." />
                </div>

                {/* «المحامي المُكلَّف» (owner item 59) */}
                {showAssigneePicker && (
                  <div>
                    <label className={`block text-[11px] font-bold uppercase tracking-wider mb-2 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>{TASK_ASSIGNEE_LABEL_AR}</label>
                    <select value={editAssignee} onChange={e => setEditAssignee(e.target.value)}
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-[13px] outline-none transition-colors ${isDark ? "border-white/[0.08] bg-zinc-800 text-zinc-200 focus:border-royal/40" : "border-slate-200 bg-slate-50 text-slate-700 focus:border-royal/40"}`}>
                      <option value="">—</option>
                      {pickerOptions.map(o => <option key={o.userId} value={o.userId}>{assigneeOptionLabelAr(o)}</option>)}
                    </select>
                  </div>
                )}

                {/* Priority */}
                <div>
                  <label className={`block text-[11px] font-bold uppercase tracking-wider mb-2 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>الأولوية</label>
                  <div className="flex gap-2">
                    {(["urgent", "high", "normal", "low"] as const).map(p => {
                      const cfg = PRIORITY_CONFIG[p];
                      return (
                        <button key={p} onClick={() => setEditPriority(p)}
                          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl border text-[11px] font-bold transition-all ${
                            editPriority === p
                              ? `${cfg.color} border-current bg-current/10`
                              : isDark ? "border-white/[0.06] text-zinc-600 hover:text-zinc-400" : "border-slate-200 text-slate-400 hover:border-slate-300"
                          }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                          {cfg.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                </>)}

                {/* Subtasks */}
                <div>
                  <label className={`block text-[11px] font-bold uppercase tracking-wider mb-2 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
                    خطوات العمل ({editSubtasks.filter(s => s.done).length}/{editSubtasks.length})
                  </label>

                  {editSubtasks.length > 0 && (
                    <div className={`h-1 rounded-full mb-3 overflow-hidden ${isDark ? "bg-zinc-800" : "bg-slate-100"}`}>
                      <motion.div className="h-full bg-royal rounded-full"
                        animate={{ width: `${editSubtasks.length > 0 ? (editSubtasks.filter(s => s.done).length / editSubtasks.length) * 100 : 0}%` }}
                        transition={{ type: "spring", stiffness: 120, damping: 20 }}
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {editSubtasks.map(sub => (
                      <div key={sub.id} className={`flex items-center gap-2.5 py-1.5 px-2 rounded-xl group/sub ${isDark ? "bg-white/[0.03] hover:bg-white/[0.05]" : "bg-slate-50 hover:bg-slate-100"}`}>
                        <button onClick={() => toggleEditSub(sub.id)}
                          className={`w-4 h-4 rounded flex-shrink-0 flex items-center justify-center transition-all ${sub.done ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]" : isDark ? "border border-zinc-600 hover:border-emerald-500/50" : "border border-slate-300 hover:border-emerald-400"}`}>
                          {sub.done && <CheckCircle size={9} weight="fill" className="text-white" />}
                        </button>
                        <span className={`flex-1 text-[12px] ${sub.done ? "line-through opacity-50" : ""} ${isDark ? "text-zinc-300" : "text-slate-700"}`}>
                          {sub.title}
                        </span>
                        <button onClick={() => removeSubtask(sub.id)}
                          className={`opacity-0 group-hover/sub:opacity-100 transition-opacity w-5 h-5 flex items-center justify-center rounded-lg ${isDark ? "hover:bg-red-500/10 text-zinc-600 hover:text-red-400" : "hover:bg-red-50 text-slate-300 hover:text-red-400"}`}>
                          <X size={10} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Add subtask */}
                  <div className={`flex items-center gap-2 mt-2 rounded-xl border px-3 py-2 ${isDark ? "border-white/[0.06] bg-zinc-800/60" : "border-slate-200 bg-slate-50"}`}>
                    <Plus size={12} className={isDark ? "text-zinc-600" : "text-slate-400"} />
                    <input value={newSubInput} onChange={e => setNewSubInput(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && addSubtask()}
                      placeholder="أضف خطوة جديدة... (Enter للإضافة)"
                      className={`flex-1 text-[12px] bg-transparent outline-none ${isDark ? "text-zinc-300 placeholder:text-zinc-700" : "text-slate-700 placeholder:text-slate-400"}`} />
                    <button onClick={addSubtask}
                      className={`text-[10px] font-bold px-2 py-1 rounded-lg transition-colors ${newSubInput.trim() ? "bg-royal text-white" : isDark ? "text-zinc-700 cursor-default" : "text-slate-300 cursor-default"}`}>
                      إضافة
                    </button>
                  </div>
                </div>

              </div>

              {saveError && (
                <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2.5 text-[12px] font-semibold text-red-500">
                  <Warning size={14} weight="fill" className="mt-0.5 flex-shrink-0" />
                  <span>{saveError}</span>
                </p>
              )}

              {/* Footer */}
              <div className={`mt-5 pt-4 border-t flex gap-3 ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
                <button onClick={() => { void saveEdit(); }} disabled={saving}
                  className="flex-1 py-2.5 rounded-xl text-[13px] font-bold bg-gradient-to-r from-[#0B3D2E] to-[#1a6b50] text-[#C8A762] hover:shadow-lg transition-all disabled:opacity-60">
                  {saving ? "جارٍ الحفظ…" : "حفظ التعديلات"}
                </button>
                <button onClick={closeEdit} disabled={saving}
                  className={`px-5 py-2.5 rounded-xl text-[13px] font-medium border transition-colors disabled:opacity-60 ${isDark ? "border-white/[0.06] text-zinc-400 hover:bg-white/[0.05]" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}>
                  إلغاء
                </button>
              </div>
          </ModalShell>
        )}
      </AnimatePresence>
    </>
  );
}
// ─── TaskGamification — DELETED, and the data module went with it ───────────
//
// Wave 1 removed this panel's MOUNT from ../page.tsx but left the component
// behind, exported and complete. That is not "removed": every number in it was
// still written, still rendered correctly, and one `import` away from being
// live again. The owner's screenshots 03 and 06 are what it looked like on a
// real lawyer's board:
//
//   «أنت في أعلى ٤٤% ضمن محامو المملكة»   a national percentile, on a platform
//                                          whose whole lawyer directory is empty
//   «محامو الرياض» / «محامو المملكة»       benchmark bars against invented
//                                          averages (5.1س / 4.8س), with الرياض
//                                          hardcoded whoever the lawyer was
//   «75 %» + «متقدم»                       a productivity dial with no hours
//                                          source anywhere in the product
//   «المهام المنجزة 3»                     printed above this page's own real
//                                          count, contradicting it on screen
//
// The percentile was `((hours - 4.8) / 4.8) * 45 + 55` — arithmetic on a made-up
// constant, presented to a professional as where he stands among his peers.
//
// Deleted, not zero-filled: a rendered «أنت في أعلى ٠%» would be the same claim
// with a worse number. `getBenchmarks` and `getBenchmarkSummary` are gone from
// ../../_data/performance.ts for the same reason — a dead function that
// fabricates national statistics is a loaded gun, not documentation.
//
// The Pomodoro timer on ../page.tsx is untouched; it counts real sessions and
// no longer feeds anything that compares the lawyer to strangers.
