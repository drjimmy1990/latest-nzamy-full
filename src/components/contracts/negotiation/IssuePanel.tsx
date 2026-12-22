"use client";

import { Fragment } from "react";
import { PencilSimple, Trash } from "@phosphor-icons/react";
import { asCitations } from "@/components/ai/CitedAnswer";
import { Basis } from "@/components/ai/memoReview/MemoNote";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { BARRED_AR, LIMIT_NAMES, NO_BASIS_AR, type answerFor } from "@/components/contracts/negotiation/negotiationView";
import { LIMIT_AR, STATUS_AR, type Issue, type IssueStatus, type RoundIssue } from "@/lib/contracts/negotiation";

/** What in a wording is nobody's word but the model's. */
export function Doubts({ of, isDark }: { of: Pick<RoundIssue, "figures" | "doubtful">; isDark: boolean }) {
  const ui = stagedUi(isDark);
  return (
    <>
      {of.figures.length > 0 && <p className={ui.warn}>رقم لم يرد في بياناتك: {of.figures.join("، ")}. حدّده مع موكّلك قبل أن تعرضه.</p>}
      {!!of.doubtful?.length && <p className={ui.warn}>مادة لم ترد في النصوص التي بُحث فيها: {of.doubtful.join("، ")}. تحقق منها قبل أن تستند إليها.</p>}
    </>
  );
}

/** One issue: where it stands, the four limits the round drew for it, and what the other side may say. */
export function IssuePanel({ issue, answer, locked, onStatus, onEdit, onConcede, onDrop, isDark }: {
  issue: Issue;
  answer: ReturnType<typeof answerFor>;
  /** Something is being written, or a round is starting. */
  locked: boolean;
  onStatus: (status: IssueStatus) => void;
  onEdit: () => void;
  onConcede: () => void;
  onDrop: () => void;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  const line = isDark ? "border-white/[0.06]" : "border-zinc-200";
  const th = `border-b px-3 py-2 text-right text-[12px] font-bold ${line} ${isDark ? "text-zinc-400" : "text-zinc-600"}`;
  const td = `border-b px-3 py-2 align-top text-[13px] leading-relaxed whitespace-pre-line ${line} ${isDark ? "text-zinc-300" : "text-zinc-800"}`;
  const facts: Array<[string, string]> = [["النص الحالي", issue.text], ["موقفنا", issue.ours], ["موقفهم الآن", issue.theirs], ["ما اتُّفق عليه", issue.status === "agreed" ? issue.agreed_text : ""]];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className={`min-w-0 flex-1 ${ui.title}`}>{issue.title}</h2>
        <button type="button" className={`${ui.button} print:hidden`} disabled={locked} onClick={onEdit}><PencilSimple size={13} aria-hidden="true" /> عدّل</button>
        <button type="button" className={`${ui.button} print:hidden`} disabled={locked} onClick={onDrop}><Trash size={13} aria-hidden="true" /> احذف</button>
      </div>
      {issue.barred && <p className={ui.warn}>{BARRED_AR}</p>}
      {facts.map(([label, value]) => value && (
        <div key={label}>
          <p className={ui.label}>{label}</p>
          <p dir="auto" className={ui.quote}>{value}</p>
        </div>
      ))}
      <fieldset className="print:hidden" disabled={locked}>
        <legend className={ui.label}>الحالة</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(STATUS_AR) as IssueStatus[]).map((s) => (
            <button key={s} type="button" aria-pressed={issue.status === s} className={`${ui.choice(issue.status === s)} disabled:opacity-50`} onClick={() => (s === "agreed" || issue.status !== s) && onStatus(s)}>{STATUS_AR[s]}</button>
          ))}
          {!issue.barred && <button type="button" className={ui.button} onClick={onConcede}>سجّل تنازلًا</button>}
        </div>
      </fieldset>

      {!answer && <p className={ui.muted}>{issue.status === "open" ? "لم تُجهّز حدود هذه المسألة بعد: تظهر هنا بعد الجولة القادمة." : "لا تُجهّز حدود لمسألة متفق عليها أو معلّقة."}</p>}
      {answer && (
        <>
          <div>
            <h3 className={ui.heading}>مصفوفة الحدود الرباعية — الجولة {answer.round.toLocaleString("ar-SA")}</h3>
            {answer.theirs !== issue.theirs && <p className={ui.warn}>غيّرت موقفهم بعد هذه الجولة: هذه الحدود على موقفهم السابق.</p>}
            {answer.issue.moved && <p className={ui.body}><span className="font-bold">ما تغيّر في موقفهم: </span>{answer.issue.moved}</p>}
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[34rem] border-collapse">
                <thead><tr>{["الموقف", "الصياغة", "الأثر"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr></thead>
                <tbody>
                  {LIMIT_NAMES.map((name) => {
                    const limit = answer.issue.limits[name];
                    return (
                      <tr key={name}>
                        <th scope="row" className={`${td} w-24 text-right font-bold`}>{LIMIT_AR[name]}</th>
                        {limit ? <><td dir="auto" className={td}>{limit.wording}</td><td dir="auto" className={`${td} w-48`}>{limit.effect}</td></> : <td colSpan={2} className={td}>لا موقف مقبول دون المستهدف: {BARRED_AR}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <Doubts of={answer.issue} isDark={isDark} />
          <Basis note={answer.issue} cites={asCitations(answer.citations)} none={NO_BASIS_AR} isDark={isDark} />
          {answer.issue.objections.length > 0 && (
            <div>
              <h3 className={ui.heading}>الاعتراض المتوقع والرد</h3>
              <dl className="mt-2 space-y-2">
                {answer.issue.objections.map((o, n) => (
                  <Fragment key={n}>
                    <dt className={`${ui.body} font-bold`}>«{o.says}»</dt>
                    <dd className={ui.quote}>{o.answer}</dd>
                  </Fragment>
                ))}
              </dl>
            </div>
          )}
        </>
      )}
    </div>
  );
}
