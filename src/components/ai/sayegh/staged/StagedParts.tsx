"use client";

import { useId, useState, type ReactNode } from "react";
import { ArrowClockwise, ArrowLeft, CheckCircle, Plus, Trash } from "@phosphor-icons/react";
import { STAGED_COPY } from "@/lib/ai/sayeghStaged";
import { STAGED_SCREENS, type OwnText, type ScreenId } from "@/components/ai/sayegh/staged/stagedView";

/** The shared pieces of «الصائغ المرحلي»'s screens. */

export function stagedUi(isDark: boolean) {
  const ring = "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]";
  const shape = `inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-bold disabled:opacity-50 ${ring}`;
  return {
    card: isDark ? "rounded-2xl border border-white/[0.06] bg-zinc-900 p-5" : "rounded-2xl border border-zinc-200/70 bg-white p-5 shadow-sm",
    inner: isDark ? "rounded-xl border border-white/[0.06] bg-zinc-950/60 p-3" : "rounded-xl border border-zinc-200 bg-zinc-50/60 p-3",
    title: `text-[15px] font-black ${isDark ? "text-white" : "text-[#0B3D2E]"}`,
    heading: `text-[13px] font-black ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`,
    body: `text-[13px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-800"}`,
    muted: `text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`,
    warn: `text-[12px] font-bold leading-relaxed ${isDark ? "text-amber-300" : "text-amber-800"}`,
    error: `text-[13px] leading-relaxed ${isDark ? "text-red-400" : "text-red-600"}`,
    label: `mb-1 block text-[12px] font-bold ${isDark ? "text-zinc-400" : "text-zinc-600"}`,
    field: `w-full rounded-xl border px-3 py-2 text-[13px] leading-relaxed disabled:opacity-60 ${ring} ${isDark ? "border-white/10 bg-zinc-950 text-zinc-200 placeholder:text-zinc-600" : "border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400"}`,
    button: `${shape} ${isDark ? "bg-white/[0.06] text-zinc-300" : "bg-zinc-100 text-zinc-800"}`,
    primary: `inline-flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-[13px] font-bold text-[#C8A762] disabled:opacity-40 ${ring}`,
    choice: (on: boolean) => `relative cursor-pointer rounded-xl border px-3 py-2 text-[12.5px] font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#C8A762] ${
      on ? isDark ? "border-[#C8A762]/60 bg-[#C8A762]/10 text-zinc-100" : "border-[#0B3D2E]/50 bg-[#0B3D2E]/5 text-zinc-900"
        : isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-700"}`,
    /** The radio of a `choice`: unseen, and as large as it, so a press on the choice and one on the radio are the same. */
    radio: "absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0",
    chip: (tone: "ok" | "warn" | "grey") => `inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
      tone === "ok" ? isDark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700"
        : tone === "warn" ? isDark ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-800"
          : isDark ? "bg-white/[0.06] text-zinc-400" : "bg-zinc-100 text-zinc-500"}`,
    quote: `border-r-2 pr-3 text-[13px] leading-relaxed whitespace-pre-line ${isDark ? "border-[#C8A762]/40 text-zinc-300" : "border-[#0B3D2E]/30 text-zinc-800"}`,
  };
}
export type StagedUi = ReturnType<typeof stagedUi>;

export function StagedStepper({ at, open, onOpen, disabled, isDark }: { at: ScreenId; open: ReadonlySet<ScreenId>; onOpen: (id: ScreenId) => void; disabled: boolean; isDark: boolean }) {
  const now = STAGED_SCREENS.findIndex((s) => s.id === at);
  return (
    <nav aria-label="مراحل الصياغة" className={`rounded-2xl border p-3 print:hidden ${isDark ? "border-white/[0.06] bg-zinc-900" : "border-zinc-200/70 bg-white"}`}>
      <ol className="flex flex-wrap items-center gap-1">
        {STAGED_SCREENS.map((s, n) => (
          <li key={s.id}>
            <button
              type="button"
              disabled={disabled || !open.has(s.id)}
              aria-current={n === now ? "step" : undefined}
              onClick={() => onOpen(s.id)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${
                n === now ? isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"
                  : open.has(s.id) ? isDark ? "text-emerald-300 hover:bg-white/[0.05]" : "text-emerald-700 hover:bg-zinc-100"
                    : isDark ? "text-zinc-500" : "text-zinc-400"}`}
            >
              {n !== now && open.has(s.id) && n < now && <CheckCircle size={12} weight="fill" aria-hidden="true" />}
              {(n + 1).toLocaleString("ar-SA")}
              {/* On a phone only the open screen's name shows; the others are their numbers. */}
              <span className={n === now ? "" : "sr-only sm:not-sr-only"}>{s.label}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** What is the lawyer's to read and never part of the memo (owner: calm green, and the separator). */
export function InternalReport({ title, note = "تقرير داخلي للمحامي — ليس جزءًا من المذكرة", children, isDark }: { title?: string; note?: string; children: ReactNode; isDark: boolean }) {
  return (
    <section aria-label={title ?? "تقرير داخلي للمحامي"} className={`space-y-3 rounded-2xl border p-5 ${isDark ? "border-emerald-500/20 bg-emerald-950/30" : "border-emerald-200 bg-emerald-50/70"}`}>
      <p className={`border-b border-dashed pb-2 text-[11px] font-bold ${isDark ? "border-emerald-500/30 text-emerald-300" : "border-emerald-300 text-emerald-800"}`}>
        {note}
      </p>
      {title && <h2 className={stagedUi(isDark).title}>{title}</h2>}
      {children}
    </section>
  );
}

const FEEDBACK_MAX = 1500;

/** The end of a stage: «اعتمد وتابع», and «أعد هذه المرحلة بتعقيبي». */
export function StageActions({ approve, blockedBy, rewrites = false, left, redo, label = "اعتمد وتابع", isDark }: {
  approve: () => void;
  /** Why the screen cannot be approved yet. */
  blockedBy?: string | null;
  /** The next stage was already written, from other decisions than these. */
  rewrites?: boolean;
  /** How many times the next stage may still be written; undefined when approving writes nothing. */
  left?: number;
  redo?: { left: number; run: (feedback: string) => void };
  label?: string;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const spent = left !== undefined && left <= 0;
  const why = blockedBy ?? (spent ? "أُعيدت المرحلة التالية ثلاث مرات، فلا تُكتب من جديد — أبقِ قرارك السابق أو عدّل مرحلة أسبق" : null);
  return (
    <div className={`${ui.card} space-y-3 print:hidden`}>
      {rewrites && !why && <p role="status" className={ui.warn}>غيّرت ما اعتمدته من قبل: ستُكتب المراحل التالية من جديد، بلا نقاط إضافية.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={ui.primary} disabled={!!why} onClick={approve}>{label} <ArrowLeft size={14} aria-hidden="true" /></button>
        {redo && (
          <button type="button" className={ui.button} aria-expanded={open} aria-controls={id} disabled={redo.left <= 0} onClick={() => setOpen((o) => !o)}>
            <ArrowClockwise size={14} aria-hidden="true" /> أعد هذه المرحلة بتعقيبي
          </button>
        )}
      </div>
      {why && <p role="status" className={ui.warn}>{why}</p>}
      {redo && redo.left <= 0 && <p className={ui.muted}>{STAGED_COPY.repeats}</p>}
      {redo && redo.left > 0 && open && (
        <div id={id} className="space-y-2">
          <label htmlFor={`${id}-text`} className={ui.label}>تعقيبك: ما الذي تريد تغييره في هذه المرحلة؟</label>
          <textarea id={`${id}-text`} rows={3} dir="auto" maxLength={FEEDBACK_MAX} value={feedback} onChange={(e) => setFeedback(e.target.value)} className={`${ui.field} resize-y`} />
          <p className={ui.muted}>تُكتب المرحلة من جديد بلا نقاط إضافية، ثم تعتمد ما بعدها مرة أخرى. بقي لها {redo.left.toLocaleString("ar-SA")}.</p>
          <button type="button" className={ui.button} disabled={!feedback.trim()} onClick={() => redo.run(feedback.trim())}>أعد المرحلة</button>
        </div>
      )}
    </div>
  );
}

const OWN_MAX = 5;
/** Texts the lawyer adds himself: a title and the words. */
export function OwnTexts({ list, onChange, isDark }: { list: readonly OwnText[]; onChange: (list: OwnText[]) => void; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const id = useId();
  const put = (n: number, part: Partial<OwnText>) => onChange(list.map((t, i) => (i === n ? { ...t, ...part } : t)));
  return (
    <div className="space-y-2">
      {list.map((t, n) => (
        <div key={n} className={`${ui.inner} space-y-2`}>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor={`${id}-title-${n}`} className={ui.label}>عنوان النص</label>
              <input id={`${id}-title-${n}`} dir="auto" maxLength={200} value={t.title} onChange={(e) => put(n, { title: e.target.value })} placeholder="مثل: تعميم الوزارة رقم…" className={ui.field} />
            </div>
            <button type="button" className={ui.button} aria-label={`احذف النص ${(n + 1).toLocaleString("ar-SA")}`} onClick={() => onChange(list.filter((_, i) => i !== n))}><Trash size={14} aria-hidden="true" /></button>
          </div>
          <label htmlFor={`${id}-text-${n}`} className={ui.label}>النص كما ورد في مصدره</label>
          <textarea id={`${id}-text-${n}`} dir="auto" rows={4} maxLength={4000} value={t.text} onChange={(e) => put(n, { text: e.target.value })} className={`${ui.field} resize-y`} />
        </div>
      ))}
      {list.length < OWN_MAX && (
        <button type="button" className={ui.button} onClick={() => onChange([...list, { title: "", text: "" }])}><Plus size={14} aria-hidden="true" /> أضف نصاً من عندك</button>
      )}
    </div>
  );
}

export function Field({ label, value, onChange, max, rows, page, isDark }: { label: string; value: string; onChange: (v: string) => void; max: number; rows?: number; page?: unknown; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const id = useId();
  const shared = { id, dir: "auto" as const, maxLength: max, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <div>
      <label htmlFor={id} className={ui.label}>
        {label}
        {typeof page === "number" && <span className="font-normal"> — ورد في الصفحة {page.toLocaleString("ar-SA")}</span>}
      </label>
      {rows ? <textarea {...shared} rows={rows} className={`${ui.field} resize-y`} /> : <input {...shared} className={ui.field} />}
    </div>
  );
}
