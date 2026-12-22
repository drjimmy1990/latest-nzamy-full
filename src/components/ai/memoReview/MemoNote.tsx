"use client";

import Link from "next/link";
import { ArrowCounterClockwise, Check, X } from "@phosphor-icons/react";
import type { Citation } from "@/components/ai/CitedAnswer";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { SEVERITY_AR, type NoteState } from "@/components/ai/memoReview/memoReviewState";
import { basisOf } from "@/components/ai/memoReview/memoReviewView";
import type { MemoFinding } from "@/lib/ai/memoReview";

/** One note beside its paragraph: what is wrong, what that stands on, and the wording that would replace it. */

export function Basis({ note, cites, none, isDark }: { note: Pick<MemoFinding, "basis">; cites: readonly Citation[]; /** What is said when nothing in the library bears it out. */ none?: string; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const { sources, says } = basisOf(note, cites, none);
  return (
    <div>
      {sources.length > 0 && (
        <p className={ui.muted}>
          السند: {sources.map((c, n) => <span key={c.sid}>{n > 0 && "، "}<Link href={c.url} target="_blank" className="font-bold underline-offset-4 hover:underline">{c.title}</Link></span>)}
        </p>
      )}
      {says && <p className={sources.length ? ui.muted : ui.warn}>{says}</p>}
    </div>
  );
}

export function Change({ before, after, isDark }: { before?: string; after: string; isDark: boolean }) {
  const box = "rounded-lg px-2 py-1 text-[13px] leading-relaxed whitespace-pre-line";
  return (
    <div className="space-y-1">
      {before && <p className={`${box} ${isDark ? "bg-red-500/10 text-red-200" : "bg-red-50 text-red-900"}`}><span className="sr-only">النص الحالي: </span><del className="decoration-1">{before}</del></p>}
      <p className={`${box} ${isDark ? "bg-emerald-500/10 text-emerald-200" : "bg-emerald-50 text-emerald-900"}`}><span className="sr-only">النص المقترح: </span>{after}</p>
    </div>
  );
}

export function MemoNote({ id, note, state, blocked, cites, onApply, onIgnore, onRecall, isDark }: {
  id: string;
  note: MemoFinding;
  state: NoteState;
  /** Why it cannot be applied. */
  blocked: string | null;
  cites: readonly Citation[];
  onApply: () => void;
  onIgnore: () => void;
  onRecall: () => void;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  if (state !== "open") {
    return (
      <div id={id} tabIndex={-1} className={`flex flex-wrap items-center gap-2 ${ui.inner} ${ui.muted}`}>
        <span className={ui.chip(state === "applied" ? "ok" : "grey")}>{state === "applied" ? "طُبّقت" : "تُجوهلت"}</span>
        <span className="min-w-0 flex-1">{note.title}</span>
        {state === "ignored" && <button type="button" className={ui.button} onClick={onRecall}><ArrowCounterClockwise size={13} aria-hidden="true" /> أعدها</button>}
      </div>
    );
  }
  return (
    <div id={id} tabIndex={-1} className={`space-y-2 ${ui.inner} focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={ui.chip(note.severity === "low" ? "grey" : "warn")}>{SEVERITY_AR[note.severity]}</span>
        <h3 className={ui.heading}>{note.title}</h3>
      </div>
      {note.why && <p className={ui.body}>{note.why}</p>}
      <Basis note={note} cites={cites} isDark={isDark} />
      {!!note.doubtful?.length && <p className={ui.warn}>تذكر هذه الملاحظة ما لم يرد في مذكرتك ولا في النصوص التي بُحث فيها: {note.doubtful.join("، ")}. تحقق منه قبل الأخذ به.</p>}
      {note.text && (
        <div className="space-y-1">
          <p className={ui.label}>{note.action === "insert" ? "فقرة مقترحة تُضاف بعد هذه الفقرة" : "الصياغة المقترحة"}</p>
          <Change before={note.action === "replace" ? note.quote : undefined} after={note.text} isDark={isDark} />
        </div>
      )}
      {blocked && <p className={ui.muted}>{blocked}</p>}
      <div className="flex flex-wrap gap-2 print:hidden">
        {!blocked && <button type="button" className={ui.button} onClick={onApply}><Check size={13} aria-hidden="true" /> طبّق التعديل</button>}
        <button type="button" className={ui.button} onClick={onIgnore}><X size={13} aria-hidden="true" /> تجاهل</button>
      </div>
    </div>
  );
}
