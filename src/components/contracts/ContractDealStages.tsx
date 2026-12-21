"use client";

import { useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { ContractDraftView } from "@/components/contracts/ContractDraftView";
import { ContractStageBar } from "@/components/contracts/ContractStageBar";
import { asContractsProDraft } from "@/components/contracts/contractsProRun";
import type { useAiRun } from "@/hooks/useAiRun";
import { RUN_STILL_RUNNING_CODE } from "@/lib/ai/aiRunClient";
import { freeStageFailure } from "@/lib/ai/runErrors";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { RUN_HELD_MESSAGE_AR } from "@/lib/ai/runPageView";
import {
  answerText,
  DEAL_NOTE_MAX,
  dealQuestionsFor,
  STATED,
  type Deal,
  type DealLeverage,
  type DealPoint,
  type DealQuestion,
  type DealQuestionId,
  type DealSide,
} from "@/lib/contracts/dealStaging";

/**
 * C3 (owner 20 Dec 2026, contracts.html «مهندس العقود»): the contract after its first run.
 * The user reads «فهمي للصفقة», answers what he had not already said, and confirms. Only
 * then does the second run write the contract: free, and from the first run as the server
 * stored it (dealStaging.ts), so this screen works the same in the wizard and on
 * /ai/runs/<id>, days later.
 */

const LEVERAGE_AR: Readonly<Record<DealLeverage, string>> = { weak: "ضعيفة", balanced: "متوازنة", strong: "قوية", unknown: "لا تكفي بياناتك لتقديرها" };
const SIDE_AR: Readonly<Record<DealSide, string>> = { first: "الطرف الأول", second: "الطرف الثاني", both: "الطرفين معاً" };
type Step = "deal" | "questions" | "confirm";
type Answers = Partial<Record<DealQuestionId, string[]>>;

/** The next answer to one question: «لا شيء محدد» and «كما ذكرت» each stand alone. */
function picked(q: DealQuestion, now: readonly string[], id: string): string[] {
  if (!q.multi || id === STATED || id === "none") return now.includes(id) && q.multi ? [] : [id];
  return now.includes(id) ? now.filter((a) => a !== id) : [...now.filter((a) => a !== STATED && a !== "none"), id];
}

export function ContractDealStages({ deal, conversationId, run, chargedPoints, creditUsed, onRestart, onReview, isDark }: {
  deal: Deal;
  conversationId: string;
  /** The second run's own client, kept by the page: leaving the step does not lose it. */
  run: ReturnType<typeof useAiRun>;
  /** What the first run took: the price of the whole contract. */
  chargedPoints: number;
  creditUsed: boolean;
  onRestart: () => void;
  onReview?: () => void;
  isDark: boolean;
}) {
  const questions = dealQuestionsFor(deal.side);
  const [step, setStep] = useState<Step>("deal");
  const [answers, setAnswers] = useState<Answers>(() => Object.fromEntries(deal.known.map((k) => [k.id, [STATED]])));
  const [quiet, setQuiet] = useState<ReadonlySet<number>>(() => new Set(deal.quiet.keys()));
  const [note, setNote] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const go = (next: Step) => {
    setStep(next);
    top.current?.scrollIntoView({ block: "start" });
  };

  const card = isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const heading = `text-[14px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`;
  const body = `text-[12.5px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const muted = `text-[11.5px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`;
  const primary = "inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B3D2E] to-[#1a6b50] px-5 py-2.5 text-[12.5px] font-bold text-white disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]";
  const secondary = `inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[12px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-600"}`;
  const choice = (on: boolean) =>
    `cursor-pointer rounded-xl border px-3 py-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#C8A762] ${on
      ? isDark ? "border-[#C8A762]/60 bg-[#C8A762]/10 text-zinc-100" : "border-[#0B3D2E]/50 bg-[#0B3D2E]/5 text-zinc-900"
      : isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-700"}`;

  const draft = run.phase === "done" ? asContractsProDraft(run.output) : null;
  if (draft) return <ContractDraftView draft={draft} chargedPoints={chargedPoints} creditUsed={creditUsed} runId={run.runId} onRestart={onRestart} onReview={onReview} isDark={isDark} />;

  const message = (role: "status" | "alert", children: ReactNode) => (
    <p role={role} className={`rounded-2xl border px-4 py-3 text-[13px] leading-relaxed ${isDark ? "border-amber-900/40 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-800"}`}>{children}</p>
  );
  // The page stopped watching a run that may still be going: its own page, not a second start.
  const stillRunning = run.phase === "error" && run.code === RUN_STILL_RUNNING_CODE;
  if (run.busy || stillRunning) {
    return (
      <div className="space-y-4">
        <ContractStageBar of="draft" at={3} isDark={isDark} />
        {stillRunning && run.error && message("alert", run.error)}
        <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("contracts-pro")} />
      </div>
    );
  }
  if (run.phase === "review") return message("status", RUN_HELD_MESSAGE_AR);
  if (run.phase === "done") return message("alert", "اكتملت الصياغة لكن تعذّر عرض العقد هنا — تواصل مع الدعم.");

  const waiting = questions.filter((q) => !answers[q.id]?.length);
  const start = () => void run.start("contracts-pro", { stage: "draft", answers, quiet: [...quiet], note: note.trim() || null }, { conversationId, expectedPrice: 0 });
  const point = (p: DealPoint) => <><span className="font-semibold">{p.title}</span>{p.why && <> — {p.why}</>}</>;
  const keptQuiet = deal.quiet.filter((_, n) => quiet.has(n));

  return (
    <div ref={top} className="scroll-mt-24 space-y-4">
      <ContractStageBar of="draft" at={step === "deal" ? 0 : step === "questions" ? 1 : 2} isDark={isDark} />

      {step === "deal" && (
        <>
          <div className={`${card} space-y-4 p-5`}>
            <div>
              <h2 className={heading}>فهمي للصفقة</h2>
              <p className={muted}>من قراءة الذكاء الاصطناعي لبياناتك. إن أخطأ في شيء فصحّحه في ملاحظتك قبل التأكيد، أو عدّل بياناتك وابدأ من جديد.</p>
            </div>
            <dl className={`space-y-2 ${body}`}>
              {[["نوع العقد", deal.kind], ["تمثّل", SIDE_AR[deal.side]], ["الدور", deal.role], ["القيمة والمدة", deal.value_term],
                ["القوة التفاوضية (تقدير)", [LEVERAGE_AR[deal.leverage.level], deal.leverage.why].filter(Boolean).join(" — ")]].map(([label, value]) => (
                <div key={label}>
                  <dt className="inline font-bold">{label}: </dt>
                  <dd dir="auto" className="inline">{value}</dd>
                </div>
              ))}
            </dl>
            <div>
              <h3 className={`mb-1.5 ${heading}`}>أهم المخاطر</h3>
              <ul className={`list-disc space-y-1 ps-5 ${body}`}>{deal.risks.map((r, n) => <li key={n} dir="auto">{point(r)}</li>)}</ul>
            </div>
          </div>
          {deal.quiet.length > 0 && (
            <fieldset className={`${card} p-5`}>
              <legend className="sr-only">بنود حماية هادئة مقترحة</legend>
              <h3 className={heading}>بنود حماية هادئة مقترحة</h3>
              <p className={`mb-2 ${muted}`}>لم تطلبها، وتُكتب في العقد إن أبقيت علامتها.</p>
              {deal.quiet.map((q, n) => (
                <label key={n} className={`flex cursor-pointer items-start gap-2 py-1 ${body}`}>
                  <input type="checkbox" checked={quiet.has(n)} className="mt-1 accent-[#0B3D2E]" onChange={() => setQuiet((now) => {
                    const next = new Set(now);
                    if (!next.delete(n)) next.add(n);
                    return next;
                  })} />
                  <span dir="auto">{point(q)}</span>
                </label>
              ))}
            </fieldset>
          )}
          <button type="button" className={primary} onClick={() => go("questions")}>أسئلة قبل الصياغة <ArrowLeft size={13} aria-hidden="true" /></button>
        </>
      )}

      {step === "questions" && (
        <>
          <div className={`${card} space-y-5 p-5`}>
            <div>
              <h2 className={heading}>الأسئلة الحرجة</h2>
              <p className={muted}>ما ذكرته من قبل تجد إجابته محددة بكلامك، ولك تغييرها.</p>
            </div>
            {questions.map((q) => {
              const known = deal.known.find((k) => k.id === q.id);
              const now = answers[q.id] ?? [];
              const options = [...(known ? [{ id: STATED, label: `كما ذكرت: «${known.quote}»`, hint: undefined }] : []), ...q.options];
              return (
                <fieldset key={q.id}>
                  <legend className={`mb-2 text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>
                    {q.label}{q.multi && <span className={`font-normal ${muted}`}> (يمكنك اختيار أكثر من واحد)</span>}
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {options.map((o) => (
                      <label key={o.id} className={`${choice(now.includes(o.id))} ${o.hint ? "w-full md:w-auto md:flex-1" : ""}`}>
                        <input
                          type={q.multi ? "checkbox" : "radio"}
                          name={`deal-${q.id}`}
                          checked={now.includes(o.id)}
                          onChange={() => setAnswers((a) => ({ ...a, [q.id]: picked(q, a[q.id] ?? [], o.id) }))}
                          className="sr-only"
                        />
                        <span className="block text-[12.5px] font-semibold">{o.label}</span>
                        {o.hint && <span className={`block ${muted}`}>{o.hint}</span>}
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={primary} disabled={waiting.length > 0} onClick={() => go("confirm")}>تابع إلى التأكيد <ArrowLeft size={13} aria-hidden="true" /></button>
            <button type="button" className={secondary} onClick={() => go("deal")}><ArrowRight size={13} aria-hidden="true" /> عد إلى فهم الصفقة</button>
            {waiting.length > 0 && <p role="status" className={muted}>بقي: {waiting.map((q) => q.label).join("، ")}</p>}
          </div>
        </>
      )}

      {step === "confirm" && (
        <>
          <div className={`${card} space-y-3 p-5`}>
            <h2 className={heading}>أكّد قبل الصياغة</h2>
            <dl className={`space-y-1.5 ${body}`}>
              {questions.map((q) => (
                <div key={q.id}>
                  <dt className="inline font-bold">{q.label}: </dt>
                  <dd dir="auto" className="inline">{answerText(q, answers[q.id] ?? [], deal.known)}</dd>
                </div>
              ))}
              <div>
                <dt className="inline font-bold">بنود الحماية الهادئة: </dt>
                <dd dir="auto" className="inline">{keptQuiet.length > 0 ? keptQuiet.map((p) => p.title).join("، ") : "لا شيء"}</dd>
              </div>
            </dl>
          </div>
          <div className={`${card} p-5`}>
            <label htmlFor="contract-deal-note" className={`mb-1.5 block ${heading}`}>ملاحظتك قبل الصياغة (اختياري)</label>
            <textarea
              id="contract-deal-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={DEAL_NOTE_MAX}
              rows={3}
              dir="auto"
              placeholder="مثل: المدة سنة لا ستة أشهر، أو لا تذكر اسم المشروع في العقد"
              className={`w-full resize-y rounded-xl border px-3 py-2 text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-white/[0.07] bg-zinc-950 text-zinc-200 placeholder:text-zinc-500" : "border-zinc-200 bg-white text-zinc-800 placeholder:text-zinc-400"}`}
            />
          </div>
          {run.phase === "error" && run.error && message("alert", <>{freeStageFailure(run.error)}{run.code !== "turn_refused" && <span className="block">أعد المحاولة من الزر أدناه بلا نقاط إضافية.</span>}</>)}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={primary} onClick={start}>أكّد وانطلق للصياغة — بلا نقاط إضافية <ArrowLeft size={13} aria-hidden="true" /></button>
            <button type="button" className={secondary} onClick={() => go("questions")}><ArrowRight size={13} aria-hidden="true" /> عد إلى الأسئلة</button>
          </div>
        </>
      )}

      <p className={muted}>
        هذه المرحلة محفوظة في سجلك، ويمكنك إكمال الصياغة منه لاحقاً بلا نقاط إضافية.{" "}
        <button type="button" onClick={onRestart} className="underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]">عدّل البيانات وابدأ عقداً جديداً</button>
      </p>
    </div>
  );
}
