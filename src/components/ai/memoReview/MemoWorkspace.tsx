"use client";

import { useId, useState, type ReactNode } from "react";
import { ArrowCounterClockwise, ArrowLeft, Check, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import CitationCheckList, { asCitationVerdicts } from "@/components/ai/CitationCheckList";
import { asCitations } from "@/components/ai/CitedAnswer";
import { InternalReport, stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { Basis, Change, MemoNote } from "@/components/ai/memoReview/MemoNote";
import {
  cannotApply, countsOf, lineName, logOf, memoTextOf, notesReport, openSuggestion, replay, urgentNote, type Decision, type MemoLine,
} from "@/components/ai/memoReview/memoReviewState";
import { basisText, editInput, memoBlocks, segmentsOf, unfinishedIn } from "@/components/ai/memoReview/memoReviewView";
import { EDIT_LIMITS, EDIT_WAYS, type EditWay, type MemoFinding } from "@/lib/ai/memoReview";
import type { MemoReviewView } from "@/lib/ai/memoReviewRead";

/** The reviewed memo on one screen: each paragraph with its notes, what he asks of it, and what he did. */

/** What is written on one paragraph: by hand, or by the tool at his request. */
function ParagraphTools({ line, left, busy, onAsk, onDecide, onClose, isDark }: {
  line: MemoLine;
  left: number;
  busy: boolean;
  onAsk: (ask: { way?: EditWay; request?: string }) => void;
  onDecide: (d: Decision) => void;
  onClose: () => void;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  const id = useId();
  const [request, setRequest] = useState("");
  const [hand, setHand] = useState<{ kind: "write" | "add"; text: string } | null>(null);
  const long = line.text.length > EDIT_LIMITS.paragraph;
  const save = () => {
    if (!hand) return;
    onDecide(hand.kind === "add" ? { do: "add", after: line.id, text: hand.text } : { do: "write", id: line.id, text: hand.text, by: "hand" });
    onClose();
  };
  return (
    <div className={`space-y-3 ${ui.inner} print:hidden`}>
      {hand ? (
        <>
          <label htmlFor={`${id}-hand`} className={ui.label}>{hand.kind === "add" ? "نص الفقرة الجديدة" : "نص الفقرة"}</label>
          <textarea id={`${id}-hand`} autoFocus dir="auto" rows={6} value={hand.text} onChange={(e) => setHand({ ...hand, text: e.target.value })} className={`${ui.field} resize-y`} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ui.button} disabled={!hand.text.trim() || hand.text.trim() === line.text} onClick={save}><Check size={13} aria-hidden="true" /> احفظ</button>
            <button type="button" className={ui.button} onClick={() => setHand(null)}>إلغاء</button>
          </div>
        </>
      ) : (
        <>
          {line.text && !long && left > 0 && (
            <div className="space-y-2">
              <p className={ui.label}>اطلب إعادة كتابتها — بقي لهذه المراجعة {left.toLocaleString("ar-SA")}</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(EDIT_WAYS) as EditWay[]).map((way) => (
                  <button key={way} type="button" className={ui.button} disabled={busy} onClick={() => onAsk({ way, request })}>{EDIT_WAYS[way]}</button>
                ))}
              </div>
              <label htmlFor={`${id}-request`} className={ui.label}>أو اكتب ما تريده</label>
              <textarea id={`${id}-request`} dir="auto" rows={2} maxLength={EDIT_LIMITS.request} value={request} onChange={(e) => setRequest(e.target.value)} placeholder="مثال: اذكر مدة الخدمة وتاريخ الإنهاء" className={`${ui.field} resize-y`} />
              <button type="button" className={ui.button} disabled={busy || !request.trim()} onClick={() => onAsk({ request })}>أعد كتابتها <ArrowLeft size={13} aria-hidden="true" /></button>
            </div>
          )}
          {line.text && long && <p className={ui.muted}>هذه الفقرة أطول من أن تُعاد كتابتها دفعة واحدة — اقسمها أو عدّلها بنفسك.</p>}
          {left <= 0 && <p className={ui.muted}>استعملت طلبات إعادة الكتابة كلها في هذه المراجعة — عدّل الفقرة بنفسك.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ui.button} onClick={() => setHand({ kind: "write", text: line.text })}><PencilSimple size={13} aria-hidden="true" /> عدّلها بنفسي</button>
            <button type="button" className={ui.button} onClick={() => setHand({ kind: "add", text: "" })}><Plus size={13} aria-hidden="true" /> أضف فقرة بعدها</button>
            {line.text && <button type="button" className={ui.button} onClick={() => { onDecide({ do: "write", id: line.id, text: "", by: "hand" }); onClose(); }}><Trash size={13} aria-hidden="true" /> احذفها</button>}
          </div>
        </>
      )}
    </div>
  );
}

export function MemoWorkspace({ memo, review, decisions, onDecisions, busy, onAsk, news, isDark }: {
  memo: MemoReviewView;
  review: NonNullable<MemoReviewView["review"]>;
  decisions: readonly Decision[];
  onDecisions: (list: Decision[]) => void;
  /** A paragraph is being rewritten. */
  busy: boolean;
  onAsk: (input: Record<string, unknown>) => void;
  /** What became of the rewriting he asked for, shown on its paragraph. */
  news: ReactNode;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  /** The paragraph he is working on, and the last one he had rewritten. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const notes = review.output.findings as MemoFinding[];
  const cites = asCitations(review.citations);
  const state = replay(review.paragraphs, notes, decisions);
  const decide = (d: Decision) => onDecisions([...decisions, d]);
  const counts = countsOf(state, notes);
  const urgent = urgentNote(state, notes);
  const log = logOf(notes, decisions);
  const edit = memo.edit;
  const offered = openSuggestion(state, decisions, edit, asked);
  const answered = !edit || decisions.some((d) => (d.do === "write" || d.do === "refuse") && d.run === edit.runId);
  const doubtful = (review.output.doubtful ?? []) as string[];
  const checks = asCitationVerdicts(review.output.citation_check);
  const text = memoTextOf(state);
  const blocks = memoBlocks(state.lines);
  const unfinished = unfinishedIn(text);

  const noteOf = (n: number) => (
    <MemoNote
      key={n} id={`memo-note-${n}`} note={notes[n]} state={state.notes[n]} blocked={cannotApply(state, notes, n)} cites={cites} isDark={isDark}
      onApply={() => decide({ do: "apply", note: n })} onIgnore={() => decide({ do: "ignore", note: n })} onRecall={() => decide({ do: "recall", note: n })}
    />
  );
  const show = (n: number) => {
    const card = document.getElementById(`memo-note-${n}`);
    card?.scrollIntoView({ block: "center" });
    card?.focus({ preventScroll: true });
  };
  const ask = (id: string, how: { way?: EditWay; request?: string }) => {
    setAsked(id);
    onAsk(editInput(state.lines, id, how));
  };
  const suggestion = edit && !answered && (
    <div className={`space-y-2 ${ui.inner}`}>
      <p className={ui.heading}>{edit.text ? "الصياغة التي طلبتها" : "لم تُكتب الصياغة التي طلبتها"}</p>
      {!offered && edit.text && <p className={ui.warn}>تغيّر نص فقرتها بعد إرسالها، فلا تحل محلها — انقل منها ما تحتاجه.</p>}
      {edit.text && <Change before={edit.paragraph} after={edit.text} isDark={isDark} />}
      {edit.note && <p className={ui.muted}>{edit.note}</p>}
      {edit.citations.length > 0 && <Basis note={{ basis: asCitations(edit.citations).map((c) => c.sid) }} cites={asCitations(edit.citations)} isDark={isDark} />}
      <div className="flex flex-wrap gap-2">
        {offered && edit.text && <button type="button" className={ui.button} onClick={() => { decide({ do: "write", id: offered.id, text: edit.text, by: "model", run: edit.runId }); setChosen(null); }}><Check size={13} aria-hidden="true" /> اعتمدها</button>}
        <button type="button" className={ui.button} onClick={() => decide({ do: "refuse", run: edit.runId })}><X size={13} aria-hidden="true" /> {edit.text ? "ارفضها" : "حسناً"}</button>
      </div>
    </div>
  );
  const general = notes.flatMap((f, n) => (f.paragraph === null ? [n] : []));

  return (
    <div className="space-y-4">
      <section className={`${ui.card} space-y-3`} aria-labelledby="memo-review-summary">
        <h2 id="memo-review-summary" className={ui.title}>خلاصة المراجعة</h2>
        <p className={ui.body}>{String(review.output.summary)}</p>
        {doubtful.length > 0 && <p className={ui.warn}>تذكر الخلاصة ما لم يرد في مذكرتك ولا في النصوص التي بُحث فيها: {doubtful.join("، ")}. تحقق منه قبل الأخذ به.</p>}
        <div className="flex flex-wrap gap-2" role="status">
          <span className={ui.chip("grey")}>مفتوحة: {counts.open.toLocaleString("ar-SA")}</span>
          <span className={ui.chip(counts.serious ? "warn" : "grey")}>خطيرة: {counts.serious.toLocaleString("ar-SA")}</span>
          <span className={ui.chip(counts.unverified ? "warn" : "grey")}>بلا سند: {counts.unverified.toLocaleString("ar-SA")}</span>
          <span className={ui.chip("ok")}>طُبّقت: {counts.applied.toLocaleString("ar-SA")}</span>
        </div>
        {urgent === null && <p className={ui.muted}>{notes.length ? "انتهيت من الملاحظات كلها." : "لم تجد المراجعة ثغرة في المذكرة."}</p>}
      </section>

      {general.length > 0 && (
        <section className={`${ui.card} space-y-2`} aria-labelledby="memo-review-general">
          <h2 id="memo-review-general" className={ui.title}>ملاحظات على المذكرة كلها</h2>
          {general.map(noteOf)}
        </section>
      )}

      {!state.lines.some((l) => l.id === asked) && news}
      {!offered && suggestion && <section className={ui.card} aria-label="صياغة لفقرة تغيّرت">{suggestion}</section>}

      <section className={`${ui.card} space-y-4`} aria-labelledby="memo-review-memo">
        <h2 id="memo-review-memo" className={ui.title}>المذكرة</h2>
        {state.lines.map((l) => {
          const mine = notes.flatMap((f, n) => (f.paragraph !== null && String(f.paragraph) === l.id ? [n] : []));
          const quotes = mine.filter((n) => state.notes[n] === "open").map((n) => notes[n].quote);
          const open = chosen === l.id;
          return (
            <article key={l.id} aria-label={lineName(l.id)} className="space-y-2">
              <div className={`flex items-start gap-2 rounded-xl p-2 ${open ? isDark ? "bg-white/[0.05]" : "bg-[#0B3D2E]/5" : ""}`}>
                <p dir="auto" className={`min-w-0 flex-1 cursor-pointer whitespace-pre-line ${ui.body}`} onClick={() => { if (!window.getSelection()?.toString()) setChosen(open ? null : l.id); }}>
                  {l.text ? segmentsOf(l.text, quotes).map((s, n) => (s.mark ? <mark key={n} className={isDark ? "bg-amber-500/25 text-amber-100" : "bg-amber-100 text-amber-950"}>{s.text}</mark> : s.text))
                    : <span className={ui.muted}>حُذفت هذه الفقرة من المذكرة.</span>}
                </p>
                <button type="button" aria-expanded={open} aria-label={`عدّل ${lineName(l.id)}`} className={`${ui.button} shrink-0 print:hidden`} onClick={() => setChosen(open ? null : l.id)}><PencilSimple size={13} aria-hidden="true" /></button>
              </div>
              {offered?.id === l.id && suggestion}
              {asked === l.id && news}
              {open && <ParagraphTools line={l} left={memo.editsLeft} busy={busy} onAsk={(how) => ask(l.id, how)} onDecide={decide} onClose={() => setChosen(null)} isDark={isDark} />}
              {mine.map(noteOf)}
            </article>
          );
        })}
      </section>

      {/* Stays in sight while he works down the memo. */}
      <div role="group" aria-label="أدوات المراجعة" className={`sticky bottom-3 z-10 flex items-center gap-2 rounded-2xl border p-2 shadow-lg print:hidden ${isDark ? "border-white/10 bg-zinc-900" : "border-zinc-200 bg-white"}`}>
        <button type="button" className={`${ui.button} shrink-0`} disabled={decisions.length === 0} onClick={() => onDecisions(decisions.slice(0, -1))}><ArrowCounterClockwise size={13} aria-hidden="true" /> تراجع</button>
        {urgent !== null && <button type="button" className={`${ui.button} min-w-0`} onClick={() => show(urgent)}><span className="truncate">الأهم الآن: {notes[urgent].title}</span> <ArrowLeft size={13} className="shrink-0" aria-hidden="true" /></button>}
      </div>

      <section className={`${ui.card} space-y-3 print:hidden`} aria-labelledby="memo-review-export">
        <h2 id="memo-review-export" className={ui.title}>المذكرة بعد التعديل</h2>
        <p className={ui.muted}>نص المذكرة وحده كما هو الآن، بلا ملاحظات المراجعة.{counts.serious > 0 ? " وبقيت فيها ملاحظة خطيرة لم تُعالج." : ""}</p>
        {unfinished > 0 && <p className={ui.warn}>في المذكرة {unfinished === 1 ? "موضع" : `${unfinished.toLocaleString("ar-SA")} مواضع`} بين قوسين لم يُكمل: أكمله قبل أن تقدّمها.</p>}
        <AiResultActions text={text} filename="nzamy-memo" title="" runId={review.runId} collectorSource="other" letterhead={{ title: blocks[0]?.kind === "title" ? blocks[0].text : "مذكرة", blocks }} />
      </section>

      {log.length > 0 && (
        <section className={`${ui.card} space-y-2 print:hidden`} aria-labelledby="memo-review-log">
          <h2 id="memo-review-log" className={ui.title}>ما فعلته والنسخ السابقة</h2>
          <ol className={`space-y-1 ${ui.body}`}>
            <li className="flex flex-wrap items-center gap-2"><span className="flex-1">المذكرة كما كانت قبل المراجعة</span><button type="button" className={ui.button} onClick={() => decide({ do: "restore", to: 0 })}>عد إليها</button></li>
            {log.map((l, n) => (
              <li key={n} className="flex flex-wrap items-center gap-2">
                <span className="flex-1">{(n + 1).toLocaleString("ar-SA")}. {l.label}</span>
                {l.changes && n < log.length - 1 && <button type="button" aria-label={`عد إلى المذكرة بعد الخطوة ${(n + 1).toLocaleString("ar-SA")}`} className={ui.button} onClick={() => decide({ do: "restore", to: n + 1 })}>عد إلى ما بعدها</button>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <CitationCheckList items={checks} isDark={isDark} title="مواد المذكرة كما رُوجعت، وحالتها في مكتبة الأنظمة" empty="لم تُذكر في المذكرة مادة نظامية برقمها." />
      {review.output.citation_limit_reached === true && <p className={ui.muted}>في المذكرة مواد أكثر مما يُتحقق منه في المرة الواحدة — تحقق من بقيتها بنفسك.</p>}

      {notes.length > 0 && (
        <InternalReport title="تقرير الملاحظات" isDark={isDark}>
          <p className={ui.muted}>الملاحظات وما فعلته في كل منها، لملفك أنت لا للمحكمة.</p>
          <AiResultActions text={notesReport(String(review.output.summary), notes, state, (f) => basisText(f, cites))} filename="nzamy-memo-review" title="" showCollector={false} showSaveToCase={false} />
        </InternalReport>
      )}
    </div>
  );
}
