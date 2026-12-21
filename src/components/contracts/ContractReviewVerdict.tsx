"use client";

import { WarningOctagon } from "@phosphor-icons/react";
import { changeLine, clauseTitle, type ContractReview } from "@/components/contracts/contractReviewRun";
import { REVIEW_LEVEL_AR, type ReviewLevel } from "@/lib/contracts/reviewLevels";
import {
  changeLists,
  levelOf,
  MANDATORY_AR,
  mandatoryResult,
  recommendation,
  RECOMMENDATION_AR,
  riskScore,
  SCORE_LEGEND_AR,
  VERDICT_NOTE_AR,
  worstOpenClause,
  type Decisions,
  type MandatoryResult,
  type Recommendation,
} from "@/lib/contracts/reviewVerdict";

/**
 * C1 (owner Q9 and his preview contracts.html): the top of a contract review with
 * levels — the card, the score, «أخطر بند الآن», the two lists of changes and the
 * table of mandatory rules. All computed by the app (reviewVerdict.ts) and
 * recomputed as the user approves an edit or sets a clause aside.
 */

export function levelTone(level: ReviewLevel, isDark: boolean): string {
  if (level === "critical") return "border-red-600 bg-red-600 text-white";
  if (level === "high") return isDark ? "border-red-500/30 bg-red-500/10 text-red-400" : "border-red-200 bg-red-50 text-red-700";
  if (level === "medium") return isDark ? "border-amber-500/30 bg-amber-500/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700";
  if (level === "favourable") return isDark ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-emerald-200 bg-emerald-50 text-emerald-700";
  return isDark ? "border-white/10 bg-white/[0.04] text-zinc-300" : "border-zinc-200 bg-zinc-50 text-zinc-600";
}

export function LevelWord({ level, isDark }: { level: ReviewLevel; isDark: boolean }) {
  return <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${levelTone(level, isDark)}`}>{REVIEW_LEVEL_AR[level]}</span>;
}

const MANDATORY_LEVEL: Readonly<Record<MandatoryResult, ReviewLevel>> = { breach: "critical", check: "medium", clear: "favourable" };

export function MandatoryWord({ result, isDark }: { result: MandatoryResult; isDark: boolean }) {
  return <span className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${levelTone(MANDATORY_LEVEL[result], isDark)}`}>{MANDATORY_AR[result]}</span>;
}

function cardTone(r: Recommendation, isDark: boolean): string {
  if (r === "dont_sign") return isDark ? "border-red-500/40 bg-red-500/10 text-red-300" : "border-red-300 bg-red-50 text-red-800";
  if (r === "conditional") return isDark ? "border-amber-500/40 bg-amber-500/10 text-amber-300" : "border-amber-300 bg-amber-50 text-amber-800";
  return isDark ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-emerald-300 bg-emerald-50 text-emerald-800";
}

export const clauseAnchor = (n: number) => `contract-review-clause-${n}`;
const goTo = (n: number) => document.getElementById(clauseAnchor(n))?.scrollIntoView({ behavior: "smooth", block: "start" });

export function ContractReviewVerdict({ review, decisions, isDark }: { review: ContractReview; decisions: Decisions; isDark: boolean }) {
  const card = isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const heading = `text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`;
  const body = `text-[12.5px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const link = `text-start underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${body}`;

  const verdict = recommendation(review.clauses, review.citation_check, decisions);
  const lists = changeLists(review.clauses, review.citation_check);
  const worst = worstOpenClause(review.clauses, review.citation_check, decisions);
  const flagged = review.clauses.flatMap((c, n) => (c.mandatory ? [{ c, n, ...mandatoryResult(c, review.citation_check) }] : []));

  return (
    <>
      <div role="status" className={`rounded-2xl border p-5 ${cardTone(verdict, isDark)}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[20px] font-black">{RECOMMENDATION_AR[verdict]}</p>
          <p className="text-[13px] font-bold">درجة المخاطر: {riskScore(review.clauses, decisions).toLocaleString("ar-SA")}</p>
        </div>
        <p className="mt-2 text-[11.5px] leading-relaxed">{VERDICT_NOTE_AR}</p>
        <p className="mt-1 text-[11.5px] leading-relaxed">{SCORE_LEGEND_AR}</p>
      </div>

      <div className={`${card} flex flex-wrap items-center gap-2 p-4`}>
        <WarningOctagon size={16} weight="duotone" className={worst === null ? "text-emerald-500" : "text-red-500"} aria-hidden="true" />
        {worst === null ? (
          <p className={body}>لا بنود حرجة ولا مخالفة لقاعدة آمرة مفتوحة الآن.</p>
        ) : (
          <button type="button" onClick={() => goTo(worst)} className={link}>
            <span className="font-bold">أخطر بند الآن: </span>
            {clauseTitle(review.clauses[worst], worst)} — {REVIEW_LEVEL_AR[levelOf(review.clauses[worst])]}
          </button>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {([["يجب تعديله", lists.must, "لا بند حرج ولا مخالف لقاعدة آمرة."], ["يُنصح بتعديله", lists.should, "لا بنود مرتفعة أو متوسطة."]] as const).map(([title, items, empty]) => (
          <div key={title} className={`${card} p-5`}>
            <h3 className={`mb-2 ${heading}`}>{title}</h3>
            {items.length === 0 ? <p className={`text-[12px] ${muted}`}>{empty}</p> : (
              <ul className="space-y-1.5">
                {items.map((n) => (
                  <li key={n}>
                    <button type="button" onClick={() => goTo(n)} className={`${link} ${decisions[n] ? "opacity-60" : ""}`}>{changeLine(review, n, decisions)}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>

      <div className={`${card} p-5`}>
        <h3 className={`mb-1 ${heading}`}>القواعد الآمرة</h3>
        <p className={`mb-3 text-[11.5px] leading-relaxed ${muted}`}>
          لا يُكتب «مخالف» إلا إذا أكدت مكتبة نظامي المادة المذكورة، ويدخل البند عندها في «يجب تعديله». وما لم تتأكد مادته يظهر «يحتاج تحقق».
        </p>
        {flagged.length === 0 ? <p className={body}>لم تُشر المراجعة إلى تعارض ظاهر مع قاعدة آمرة. هذا لا يعني خلو العقد منه.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-[12px]">
              <thead>
                <tr className={muted}>
                  {["البند", "الحالة", "السند والسبب"].map((h) => <th key={h} scope="col" className="py-1.5 text-start font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {flagged.map(({ c, n, result }) => (
                  <tr key={n} className={isDark ? "border-t border-white/[0.06]" : "border-t border-zinc-100"}>
                    <td className="py-2 pe-3 align-top"><button type="button" onClick={() => goTo(n)} className={link}>{clauseTitle(c, n)}</button></td>
                    <td className="py-2 pe-3 align-top"><MandatoryWord result={result} isDark={isDark} /></td>
                    <td dir="auto" className={`py-2 align-top ${body}`}>{[c.mandatory?.basis, c.mandatory?.note].filter(Boolean).join(" — ") || "لم يُذكر سند."}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {flagged.length < review.clauses.length && <p className={`mt-2 text-[11.5px] ${muted}`}>بقية البنود المذكورة: {MANDATORY_AR.clear}.</p>}
          </div>
        )}
      </div>
    </>
  );
}
