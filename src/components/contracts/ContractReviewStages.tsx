"use client";

import { useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react";
import CitationCheckList from "@/components/ai/CitationCheckList";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { ContractReviewReport } from "@/components/contracts/ContractReviewReport";
import { MandatoryWord } from "@/components/contracts/ContractReviewVerdict";
import { ContractStageBar } from "@/components/contracts/ContractStageBar";
import { asContractReview, REVIEW_CATEGORY_AR, REVIEW_MODE_AR, type ContractMap } from "@/components/contracts/contractReviewRun";
import type { ReviewParties } from "@/components/contracts/negotiation/SendToNegotiation";
import type { useAiRun } from "@/hooks/useAiRun";
import { RUN_STILL_RUNNING_CODE } from "@/lib/ai/aiRunClient";
import { freeStageFailure } from "@/lib/ai/runErrors";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { RUN_HELD_MESSAGE_AR } from "@/lib/ai/runPageView";
import { mapClauseName, REVIEW_NOTE_MAX, startingSkip } from "@/lib/contracts/reviewStaging";
import { MANDATORY_AR, mandatoryResult } from "@/lib/contracts/reviewVerdict";

/**
 * C2 (owner 20 Dec 2026, contracts.html): the review after its first run. The user reads
 * the map of the contract and the articles that govern it, takes out the clauses he does
 * not want, reads the mandatory-rule check, and approves. Only then does the second run
 * start: free, and read by the server from the stored first run (reviewStaging.ts), so
 * this screen works the same in the wizard and on /ai/runs/<id>, days later.
 */
export function ContractReviewStages({ map, conversationId, run, chargedPoints, onRestart, parties, isDark }: {
  map: ContractMap;
  conversationId: string;
  /** The second run's own client, kept by the page: leaving the step does not lose it. */
  run: ReturnType<typeof useAiRun>;
  /** What the first run took: the price of the whole review. */
  chargedPoints: number;
  onRestart: () => void;
  parties?: ReviewParties;
  isDark: boolean;
}) {
  const [step, setStep] = useState<"map" | "rules">("map");
  const [skip, setSkip] = useState<ReadonlySet<number>>(() => new Set(startingSkip(map.clauses, map.mode, map.focus)));
  const [note, setNote] = useState("");
  const top = useRef<HTMLDivElement>(null);
  // The button is under a long list: the next step is read from its top.
  const go = (next: "map" | "rules") => {
    setStep(next);
    top.current?.scrollIntoView({ block: "start" });
  };

  const card = isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const heading = `text-[14px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`;
  const body = `text-[12.5px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const muted = `text-[11.5px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`;
  const line = isDark ? "border-white/[0.06]" : "border-zinc-100";
  const primary = "inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B3D2E] to-[#1a6b50] px-5 py-2.5 text-[12.5px] font-bold text-white disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]";
  const secondary = `inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[12px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-600"}`;

  const report = run.phase === "done" ? asContractReview(run.output) : null;
  if (report) return <ContractReviewReport review={report} isDark={isDark} chargedPoints={chargedPoints} runId={run.runId} onRestart={onRestart} parties={parties} />;

  const message = (role: "status" | "alert", children: ReactNode) => (
    <p role={role} className={`rounded-2xl border px-4 py-3 text-[13px] leading-relaxed ${isDark ? "border-amber-900/40 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-800"}`}>{children}</p>
  );
  // The page stopped watching a run that may still be going: its own page, not a second start.
  const stillRunning = run.phase === "error" && run.code === RUN_STILL_RUNNING_CODE;
  if (run.busy || stillRunning) {
    return (
      <div className="space-y-4">
        <ContractStageBar at={3} isDark={isDark} />
        {stillRunning && run.error && message("alert", run.error)}
        <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("contract-review")} />
      </div>
    );
  }
  if (run.phase === "review") return message("status", RUN_HELD_MESSAGE_AR);
  if (run.phase === "done") return message("alert", "اكتملت المراجعة لكن تعذّر عرض التقرير هنا — تواصل مع الدعم.");

  const kept = map.clauses.flatMap((c, n) => (skip.has(n) ? [] : [{ c, n }]));
  const toggle = (n: number) => setSkip((now) => {
    const next = new Set(now);
    if (!next.delete(n)) next.add(n);
    return next;
  });
  const start = () => void run.start("contract-review", { stage: "clauses", skip: [...skip], note: note.trim() || null }, { conversationId, expectedPrice: 0 });
  const number = (n: number) => n.toLocaleString("ar-SA");

  return (
    <div ref={top} className="scroll-mt-24 space-y-4">
      <ContractStageBar at={step === "map" ? 1 : 2} isDark={isDark} />

      {step === "map" ? (
        <>
          <div className={`${card} space-y-2 p-5`}>
            <h2 className={heading}>خريطة المراجع — تُقرأ قبل الحكم على البنود</h2>
            <p className={body}>
              {map.contractType && <><span className="font-bold">نوع العقد:</span> {map.contractType} · </>}
              <span className="font-bold">نمط المراجعة:</span> {REVIEW_MODE_AR[map.mode]}
              {map.focus.length > 0 && <> ({map.focus.map((f) => REVIEW_CATEGORY_AR[f]).join("، ")})</>}
            </p>
            <p dir="auto" className={`whitespace-pre-wrap ${body}`}>{map.summary}</p>
          </div>

          <CitationCheckList
            items={map.citation_check}
            isDark={isDark}
            title="المواد التي يذكرها العقد أو تنطبق عليه، وحالتها في مكتبة نظامي"
            empty="لم تُربط بهذا العقد مادة مرقّمة من المكتبة. هذا لا يعني أن لا مادة تحكمه."
          />

          <fieldset className={`${card} p-5`}>
            <legend className="sr-only">بنود العقد التي ستراجع</legend>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className={heading}>بنود العقد</h3>
              <p role="status" className={muted}>ستراجع {number(kept.length)} من {number(map.clauses.length)}</p>
            </div>
            <p className={`mb-3 ${muted}`}>أزل العلامة عن بند لا تريد مراجعته. البند الذي عليه علامة قاعدة آمرة يبقى في المراجعة. طابق القائمة مع عقدك، فهي من قراءة الذكاء الاصطناعي.</p>
            <ul>
              {map.clauses.map((c, n) => (
                <li key={n} className={`border-t py-2 ${line}`}>
                  <label className={`flex flex-wrap items-center gap-2 ${c.mandatory ? "" : "cursor-pointer"} ${body}`}>
                    <input type="checkbox" checked={!skip.has(n)} disabled={!!c.mandatory} onChange={() => toggle(n)} className="accent-[#0B3D2E]" />
                    <span dir="auto" className="font-semibold">{mapClauseName(c)}</span>
                    <span className={muted}>{REVIEW_CATEGORY_AR[c.category]}</span>
                    {c.mandatory && <MandatoryWord result={mandatoryResult({ risk: "low", mandatory: c.mandatory }, map.citation_check).result} isDark={isDark} />}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={primary} disabled={kept.length === 0} onClick={() => go("rules")}>
              اعتمد الخريطة وتابع إلى القواعد الآمرة <ArrowLeft size={13} aria-hidden="true" />
            </button>
            {kept.length === 0 && <p role="alert" className="text-[12px] text-amber-500">أبقِ بنداً واحداً على الأقل.</p>}
          </div>
        </>
      ) : (
        <>
          <div className={`${card} p-5`}>
            <h2 className={`mb-1 ${heading}`}>فحص القواعد الآمرة</h2>
            <p className={`mb-3 ${muted}`}>
              لا يُكتب «{MANDATORY_AR.breach}» إلا إذا أكدت مكتبة نظامي المادة المذكورة، ويدخل البند عندها في «يجب تعديله». و«{MANDATORY_AR.clear}» لا تعني خلو البند من المخالفة.
            </p>
              <table className="w-full text-[12px]">
                <thead>
                  <tr className={muted}>
                    {["البند", "النتيجة"].map((h) => <th key={h} scope="col" className="py-1.5 text-start font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {[...kept].sort((a, b) => Number(!!b.c.mandatory) - Number(!!a.c.mandatory)).map(({ c, n }) => (
                    <tr key={n} className={`border-t ${line}`}>
                      <td dir="auto" className={`py-2 pe-3 align-top ${body}`}>
                        <span className="font-semibold">{mapClauseName(c)}</span>
                        {(c.mandatory?.basis || c.mandatory?.note) && <span className="block">{[c.mandatory.basis, c.mandatory.note].filter(Boolean).join(" — ")}</span>}
                      </td>
                      <td className="py-2 align-top"><MandatoryWord result={mandatoryResult({ risk: "low", mandatory: c.mandatory }, map.citation_check).result} isDark={isDark} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
          </div>

          <div className={`${card} p-5`}>
            <label htmlFor="contract-map-note" className={`mb-1.5 block ${heading}`}>ملاحظتك قبل مراجعة البنود (اختياري)</label>
            <textarea
              id="contract-map-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={REVIEW_NOTE_MAX}
              rows={3}
              dir="auto"
              placeholder="مثل: ركّز على سقف المسؤولية، أو بند الإشعارات سبق الاتفاق عليه"
              className={`w-full resize-y rounded-xl border px-3 py-2 text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-white/[0.07] bg-zinc-950 text-zinc-200 placeholder:text-zinc-500" : "border-zinc-200 bg-white text-zinc-800 placeholder:text-zinc-400"}`}
            />
          </div>

          {run.phase === "error" && run.error && message("alert", <>{freeStageFailure(run.error)}{run.code !== "turn_refused" && <span className="block">أعد المحاولة من الزر أدناه بلا نقاط إضافية.</span>}</>)}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={primary} onClick={start}>اعتمد وتابع إلى البنود — بلا نقاط إضافية <ArrowLeft size={13} aria-hidden="true" /></button>
            <button type="button" className={secondary} onClick={() => go("map")}><ArrowRight size={13} aria-hidden="true" /> عد إلى الخريطة</button>
          </div>
        </>
      )}
      <p className={muted}>
        هذه المرحلة محفوظة في سجلك، ويمكنك إكمال المراجعة منه لاحقاً بلا نقاط إضافية.{" "}
        <button type="button" onClick={onRestart} className="underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]">راجع عقداً آخر</button>
      </p>
    </div>
  );
}
