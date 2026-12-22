"use client";

import { useState } from "react";
import { ArrowCounterClockwise, CheckCircle, Copy, Warning } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import CitationCheckList from "@/components/ai/CitationCheckList";
import { useUser } from "@/hooks/useUser";
import { ContractStageBar } from "@/components/contracts/ContractStageBar";
import { clauseAnchor, ContractReviewVerdict, LevelWord, levelTone, MandatoryWord } from "@/components/contracts/ContractReviewVerdict";
import { reviewEdits } from "@/components/contracts/negotiation/negotiationView";
import SendToNegotiation, { type ReviewParties } from "@/components/contracts/negotiation/SendToNegotiation";
import { REVIEW_LEVEL_AR, REVIEW_LEVELS } from "@/lib/contracts/reviewLevels";
import { canDecide, hasLevels, levelOf, mandatoryResult, NO_VERDICT_AR, type ClauseDecision, type Decisions } from "@/lib/contracts/reviewVerdict";
import {
  basisLine,
  clauseTitle,
  contractReviewText,
  REVIEW_CATEGORY_AR,
  REVIEW_FALLBACK_AR,
  REVIEW_RISK_AR,
  REVIEW_STANCE_AR,
  REVIEW_STANCES_TITLE_AR,
  reviewLevelMatrix,
  reviewRiskMatrix,
  SKIPPED_CLAUSES_AR,
  standingDecisions,
  UNMENTIONED_CLAUSES_AR,
  type ContractReview,
  type ContractReviewClause,
  type MissingDecisions,
  type ReviewRisk,
  type ReviewStance,
} from "@/components/contracts/contractReviewRun";

/**
 * The AI contract review's report: the risk as words and counts of clauses, never
 * a figure about the outcome (owner ١٩٣), each clause with its two suggested edits
 * and the user's own, the missing clauses, and the library's verdict on each article.
 * l28 item D (owner ٩): beside «تعديل تفاوضي», the clause's negotiation stances
 * (حازم / متوازن / مرن) and its fallback — only for a clause that has them.
 * C1 (owner Q9, his preview contracts.html): a review with levels opens with the
 * computed card (ContractReviewVerdict); each edit is approved or its clause set
 * aside, and the card, the score and the copied report follow. The decisions stay
 * on this page: they are not saved with the run.
 * C2: after an approved map, the five steps on top, «السند» on each remark, and the
 * clauses the user left out or the report says nothing about.
 */

const RISKS: readonly ReviewRisk[] = ["high", "medium", "low"];

function riskTone(risk: ReviewRisk, isDark: boolean): string {
  if (risk === "high") return isDark ? "border-red-500/30 bg-red-500/10 text-red-400" : "border-red-200 bg-red-50 text-red-700";
  if (risk === "medium") return isDark ? "border-amber-500/30 bg-amber-500/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700";
  return isDark ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : "border-emerald-200 bg-emerald-50 text-emerald-700";
}

function RiskWord({ risk, isDark }: { risk: ReviewRisk; isDark: boolean }) {
  return <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${riskTone(risk, isDark)}`}>{REVIEW_RISK_AR[risk]}</span>;
}

function CopyButton({ text, isDark }: { text: string; isDark: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button type="button" onClick={() => void copy()} className={`flex items-center gap-1 text-[11px] font-semibold ${isDark ? "text-zinc-400 hover:text-zinc-200" : "text-zinc-500 hover:text-zinc-800"}`}>
      {copied ? <CheckCircle size={13} weight="fill" className="text-emerald-500" /> : <Copy size={13} />}
      {copied ? "نُسخ" : "نسخ"}
    </button>
  );
}

const STANCE_ORDER: readonly ReviewStance[] = ["firm", "balanced", "flexible"];

/** l28 D: the stances and the fallback of one clause; nothing when the reply had none. */
function NegotiationStances({ clause, isDark }: { clause: ContractReviewClause; isDark: boolean }) {
  if (!clause.stances && !clause.fallback) return null;
  const label = `text-[11px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const text = `text-[12px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  return (
    <div className={`rounded-xl border p-3 space-y-2 ${isDark ? "border-[#C8A762]/20 bg-[#C8A762]/[0.04]" : "border-amber-200 bg-amber-50/60"}`}>
      <p className={label}>{REVIEW_STANCES_TITLE_AR}</p>
      {clause.stances && (
        <dl className="grid gap-2 md:grid-cols-3">
          {STANCE_ORDER.map((stance) => clause.stances?.[stance] ? (
            <div key={stance}>
              <dt className={label}>{REVIEW_STANCE_AR[stance]}</dt>
              <dd dir="auto" className={text}>{clause.stances[stance]}</dd>
            </div>
          ) : null)}
        </dl>
      )}
      {clause.fallback && (
        <p dir="auto" className={text}>
          <span className="font-bold">{REVIEW_FALLBACK_AR}: </span>
          {clause.fallback}
        </p>
      )}
    </div>
  );
}

/** Approve or set aside; pressed again, the decision is withdrawn. */
function DecideButton({ label, on, onToggle, isDark, disabled = false }: { label: string; on: boolean; onToggle: () => void; isDark: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1 text-[11px] font-bold print:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] disabled:opacity-40 ${
        on
          ? isDark ? "border-emerald-500/30 text-emerald-300" : "border-emerald-600/30 text-emerald-700"
          : isDark ? "border-[#C8A762]/40 text-[#C8A762] hover:bg-[#C8A762]/10" : "border-[#0B3D2E]/30 text-[#0B3D2E] hover:bg-[#0B3D2E]/5"
      }`}
    >
      {on ? <><CheckCircle size={12} weight="fill" aria-hidden="true" />تم — اضغط للتراجع</> : label}
    </button>
  );
}

function SuggestedEdit({ title, text, isDark, decide }: { title: string; text: string; isDark: boolean; decide?: { on: boolean; onToggle: () => void } }) {
  return (
    <div className={`rounded-xl border p-3 ${decide?.on ? "border-emerald-500/50" : isDark ? "border-white/[0.07]" : "border-zinc-200"} ${isDark ? "bg-white/[0.02]" : "bg-zinc-50"}`}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <p className={`text-[11px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{title}</p>
        <div className="flex items-center gap-2">
          <CopyButton text={text} isDark={isDark} />
          {decide && <DecideButton label="اعتمد هذا التعديل" on={decide.on} onToggle={decide.onToggle} isDark={isDark} />}
        </div>
      </div>
      <p dir="auto" className={`whitespace-pre-wrap text-[12px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{text}</p>
    </div>
  );
}

export function ContractReviewReport({ review, isDark, chargedPoints, onRestart, runId = null, parties }: {
  review: ContractReview;
  isDark: boolean;
  chargedPoints: number;
  onRestart: () => void;
  /** The stored run, on /ai/runs/<id>: «حفظ في القضية» links it. */
  runId?: string | null;
  parties?: ReviewParties;
}) {
  const user = useUser();
  const [manual, setManual] = useState<Record<number, string>>({});
  const [chosen, setChosen] = useState<Decisions>({});
  const [gaps, setGaps] = useState<MissingDecisions>({});
  const levels = hasLevels(review.clauses);
  const decisions = standingDecisions(review, chosen, manual);
  const decide = (n: number, d: ClauseDecision) => setChosen((now) => ({ ...now, [n]: decisions[n] === d ? undefined : d }));
  const settle = (n: number, d: "approved" | "ignored") => setGaps((now) => ({ ...now, [n]: now[n] === d ? undefined : d }));
  const card = isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const heading = `text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`;
  const body = `text-[12.5px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const columns = levels
    ? REVIEW_LEVELS.map((l) => ({ key: l, label: REVIEW_LEVEL_AR[l], tone: levelTone(l, isDark) }))
    : RISKS.map((r) => ({ key: r, label: REVIEW_RISK_AR[r], tone: riskTone(r, isDark) }));
  const matrix: Array<{ category: ContractReviewClause["category"]; counts: Partial<Record<string, number>> }> = levels
    ? reviewLevelMatrix(review)
    : reviewRiskMatrix(review).map(({ category, ...counts }) => ({ category, counts }));
  // C1: what needs nothing is one short list; the rest are cards. Each keeps its number in the report.
  const numbered = review.clauses.map((clause, n) => ({ clause, n }));
  const cards = levels ? numbered.filter(({ clause }) => canDecide(clause)) : numbered;
  const settled = levels ? numbered.filter(({ clause }) => !canDecide(clause)) : [];

  const coverage = ([[SKIPPED_CLAUSES_AR, review.skipped], [UNMENTIONED_CLAUSES_AR, review.unmentioned]] as const).filter(([, list]) => list && list.length > 0);

  return (
    <div className="space-y-4">
      {review.staged && <ContractStageBar at={4} isDark={isDark} />}
      <div className={`${card} p-5 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className={`text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>تقرير مراجعة العقد</h2>
            {!levels && <RiskWord risk={review.overall_risk} isDark={isDark} />}
          </div>
          <button type="button" onClick={onRestart} className={`flex items-center gap-1.5 text-[11px] underline ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-400 hover:text-zinc-600"}`}>
            <ArrowCounterClockwise size={12} /> راجع عقداً آخر
          </button>
        </div>
        <p dir="auto" className={`whitespace-pre-wrap ${body}`}>{review.summary}</p>
        {user.userType === "admin" && user.staffRole === "super_admin" && (
          <p className={`text-[11.5px] leading-relaxed ${muted}`}>
            للمدير العام فقط: تعليمات هذه المراجعة من صياغة فريق المنصة، إلى أن تصل نصوص المالك المعتمدة لمحترف العقود.
          </p>
        )}
      </div>

      {levels ? (
        <ContractReviewVerdict review={review} decisions={decisions} isDark={isDark} />
      ) : (
        <p className={`${card} p-4 text-[12px] leading-relaxed ${muted}`}>{NO_VERDICT_AR}</p>
      )}

      <div className={`${card} p-5`}>
        <h3 className={`mb-3 ${heading}`}>مصفوفة المخاطر — عدد البنود في كل مجال</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[320px] text-[12px]">
            <thead>
              <tr className={muted}>
                <th className="py-1.5 text-start font-semibold">المجال</th>
                {columns.map((c) => <th key={c.key} className="py-1.5 text-center font-semibold">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {matrix.map((row) => (
                <tr key={row.category} className={isDark ? "border-t border-white/[0.06]" : "border-t border-zinc-100"}>
                  <td className={`py-2 ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{REVIEW_CATEGORY_AR[row.category]}</td>
                  {columns.map((c) => (
                    <td key={c.key} className="py-2 text-center">
                      {row.counts[c.key]
                        ? <span className={`inline-block min-w-7 rounded-lg border px-2 py-0.5 font-bold ${c.tone}`}>{row.counts[c.key]?.toLocaleString("ar-SA")}</span>
                        : <span className={muted}>—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3">
        {cards.map(({ clause, n }) => (
          <section key={n} id={clauseAnchor(n)} className={`${card} scroll-mt-24 p-5 space-y-3 ${decisions[n] === "ignored" ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={heading}>{clauseTitle(clause, n)}</h3>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[11px] ${muted}`}>{REVIEW_CATEGORY_AR[clause.category]}</span>
                {clause.mandatory && <MandatoryWord result={mandatoryResult(clause, review.citation_check).result} isDark={isDark} />}
                {levels ? <LevelWord level={levelOf(clause)} isDark={isDark} /> : <RiskWord risk={clause.risk} isDark={isDark} />}
              </div>
            </div>
            {clause.quote && (
              <blockquote dir="auto" className={`border-s-2 ps-3 text-[12px] leading-relaxed ${isDark ? "border-[#C8A762]/40 text-zinc-400" : "border-[#0B3D2E]/30 text-zinc-500"}`}>
                {clause.quote}
              </blockquote>
            )}
            {clause.quote_in_text === false && (
              <p className={`text-[11.5px] leading-relaxed ${isDark ? "text-amber-400" : "text-amber-700"}`}>لم نجد هذا الاقتباس بحروفه في النص الملصق. طابقه على العقد قبل الاعتماد عليه.</p>
            )}
            <p dir="auto" className={body}>{clause.issue}</p>
            {basisLine(review, clause) && (
              <p dir="auto" className={`text-[11.5px] leading-relaxed ${muted}`}>
                <span className="font-bold">السند: </span>
                {basisLine(review, clause)}
              </p>
            )}
            {clause.mandatory && (clause.mandatory.basis || clause.mandatory.note) && (
              <p dir="auto" className={body}>
                <span className="font-bold">القاعدة الآمرة: </span>
                {[clause.mandatory.basis, clause.mandatory.note].filter(Boolean).join(" — ")}
              </p>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {clause.defensive_edit && <SuggestedEdit title="تعديل دفاعي" text={clause.defensive_edit} isDark={isDark} decide={{ on: decisions[n] === "defensive", onToggle: () => decide(n, "defensive") }} />}
              {clause.negotiating_edit && <SuggestedEdit title="تعديل تفاوضي" text={clause.negotiating_edit} isDark={isDark} decide={{ on: decisions[n] === "negotiating", onToggle: () => decide(n, "negotiating") }} />}
            </div>
            <NegotiationStances clause={clause} isDark={isDark} />
            <div>
              <label htmlFor={`contract-review-manual-${n}`} className={`mb-1.5 block text-[11px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>تعديلي اليدوي</label>
              <textarea
                id={`contract-review-manual-${n}`}
                value={manual[n] ?? ""}
                onChange={(e) => setManual((m) => ({ ...m, [n]: e.target.value }))}
                rows={2}
                dir="auto"
                placeholder="اكتب صياغتك لهذا البند — تحل محل الاقتراحين في النص المنسوخ"
                className={`w-full resize-y rounded-xl border px-3 py-2 text-[12px] outline-none ${isDark ? "border-white/[0.07] bg-zinc-950 text-zinc-200 placeholder:text-zinc-500" : "border-zinc-200 bg-white text-zinc-800 placeholder:text-zinc-400"}`}
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <DecideButton label="اعتمد صياغتي" on={decisions[n] === "manual"} onToggle={() => decide(n, "manual")} isDark={isDark} disabled={!manual[n]?.trim()} />
                <DecideButton label="تجاهل هذا البند" on={decisions[n] === "ignored"} onToggle={() => decide(n, "ignored")} isDark={isDark} />
              </div>
            </div>
          </section>
        ))}
      </div>

      {settled.length > 0 && (
        <div className={`${card} p-5 space-y-2`}>
          <h3 className={heading}>بنود محايدة أو لصالح من تمثّله</h3>
          <p className={`text-[11.5px] ${muted}`}>أهمها لا كلها، ولا تحتاج تعديلاً.</p>
          <ul className="space-y-2">
            {settled.map(({ clause, n }) => (
              <li key={n} id={clauseAnchor(n)} className={`flex flex-wrap items-baseline gap-2 ${body}`}>
                <LevelWord level={levelOf(clause)} isDark={isDark} />
                <span className="font-semibold">{clauseTitle(clause, n)}</span>
                <span dir="auto">{clause.issue}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {coverage.length > 0 && (
        <div className={`${card} p-5 space-y-3`}>
          <h3 className={heading}>ما لم يدخل في التقرير</h3>
          {coverage.map(([title, list]) => (
            <div key={title}>
              <p className={`mb-1 text-[11.5px] font-bold ${muted}`}>{title}</p>
              <p dir="auto" className={body}>{list?.join("، ")}</p>
            </div>
          ))}
        </div>
      )}

      {review.missing.length > 0 && (
        <div className={`${card} p-5 space-y-2`}>
          <h3 className={heading}>بنود ناقصة يحتاجها الطرف الذي تمثّله</h3>
          <ul className="space-y-3">
            {review.missing.map((m, n) => (
              <li key={n} className={`${body} ${gaps[n] === "ignored" ? "opacity-60" : ""}`}>
                <span className="font-semibold">{m.title}</span>
                {m.why ? <> — {m.why}</> : null}
                {m.basis && <p dir="auto" className={`text-[11.5px] ${muted}`}>السند: {m.basis}</p>}
                {m.wording && (
                  <div className="mt-2">
                    <SuggestedEdit title="صياغة مقترحة" text={m.wording} isDark={isDark} decide={{ on: gaps[n] === "approved", onToggle: () => settle(n, "approved") }} />
                  </div>
                )}
                {levels && (
                  <div className="mt-2">
                    <DecideButton label="تجاهل هذا النقص" on={gaps[n] === "ignored"} onToggle={() => settle(n, "ignored")} isDark={isDark} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <CitationCheckList
          items={review.citation_check}
          isDark={isDark}
          title="المواد المذكورة وحالتها في مكتبة الأنظمة"
          empty="لم تُذكر مواد نظامية مرقّمة."
        />
        <p className={`mt-2 text-[11px] leading-relaxed ${muted}`}>
          {review.clauses.some((c) => c.quote_in_text !== undefined)
            ? "الاقتباسات ومواضع البنود من قراءة الذكاء الاصطناعي لعقدك. طوبقت الاقتباسات آلياً مع النص الملصق، ويظهر تنبيه على ما لم يوجد بحروفه، أما مواضع البنود فراجعها على العقد."
            : "الاقتباسات ومواضع البنود من قراءة الذكاء الاصطناعي لعقدك، ولم تُطابَق آلياً مع النص، فراجعها عليه."}{" "} حالة كل مادة من مكتبة نظامي لا من الذكاء الاصطناعي.
          {chargedPoints > 0 && <> · خُصمت {chargedPoints.toLocaleString("ar-SA")} نقطة</>}
        </p>
      </div>

      <div className={`flex gap-3 rounded-2xl border p-4 ${isDark ? "border-amber-500/20 bg-amber-500/5" : "border-amber-200 bg-amber-50"}`}>
        <Warning size={16} weight="duotone" className="mt-0.5 shrink-0 text-amber-500" />
        <p className={`text-[12px] leading-relaxed ${isDark ? "text-amber-500/80" : "text-amber-800/80"}`}>
          مراجعة آلية للمساعدة، وليست رأياً قانونياً. راجع التعديلات قبل استخدامها، ويُستحسن عرضها على محامٍ مرخّص.
        </p>
      </div>

      <SendToNegotiation review={review} edits={reviewEdits(review, decisions, manual)} parties={parties} isDark={isDark} />

      <AiResultActions
        text={contractReviewText(review, manual, decisions, gaps)}
        runId={runId}
        filename="nzamy-contract-review"
        collectorSource="other"
        className="justify-start"
        letterhead={{ title: "تقرير مراجعة العقد" }}
      />
    </div>
  );
}
