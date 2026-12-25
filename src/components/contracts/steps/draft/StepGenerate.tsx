"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Info, UsersThree } from "@phosphor-icons/react";
import { AiThinkingStage, type AiStageRun } from "@/components/ai/AiThinkingStage";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { RUN_HELD_MESSAGE_AR } from "@/lib/ai/runPageView";
import { StepSubmit, type StepSubmitRow } from "@/components/contracts/steps/StepSubmit";
import { ContractDealStages } from "@/components/contracts/ContractDealStages";
import { ContractDraftView } from "@/components/contracts/ContractDraftView";
import { ContractStageBar } from "@/components/contracts/ContractStageBar";
import { asContractsProDraft, type ContractsProDraft } from "@/components/contracts/contractsProRun";
import type { AiRunPhase, useAiRun } from "@/hooks/useAiRun";
import { RUN_STILL_RUNNING_CODE } from "@/lib/ai/aiRunClient";
import { DEAL_SIDES, DEAL_STAGE_COPY, type Deal, type DealSide } from "@/lib/contracts/dealStaging";
import FounderCreditChoice from "@/components/membership/FounderCreditChoice";
import { founderCreditChoiceKey, FOUNDER_CREDIT_PRICE_TEXT } from "@/lib/membership/founderPlan";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";

/**
 * L13 محترف العقود — the draft path's last step (LIVE-F03 / NOTE-22-C04).
 * The contract is written automatically: the outline, then each clause, then
 * every cited article checked in the library. Asking نظامي's team to draft or
 * review it by hand is a separate, optional order below it, never a step on
 * the way to the contract.
 * C3 (owner 20 Dec 2026): the button starts «فهمي للصفقة»; the contract is written
 * after the user has read it, answered and confirmed (ContractDealStages).
 */

interface Props {
  isDark: boolean;
  rows: StepSubmitRow[];
  price: number;
  phase: AiRunPhase;
  error: string | null;
  /** The run's live progress, for the waiting stage. */
  run: AiStageRun;
  chargedPoints: number;
  /** The run was paid with the founder's independent output (P3). */
  creditUsed: boolean;
  /** «استخدم رصيد باقة المؤسس» — the page sends it as useCredit. */
  useCredit: boolean;
  onUseCreditChange: (v: boolean) => void;
  /** C3: whom the user drafts for, by the name each party has in the wizard. */
  side: DealSide | null;
  onSide: (side: DealSide) => void;
  partyNames: { first: string; second: string };
  /** C3: the first run's understanding, its conversation, and the run that writes the contract. */
  deal: Deal | null;
  conversationId: string | null;
  draftRun: ReturnType<typeof useAiRun>;
  /** A whole contract from the first run: only a workflow from before the stages answers so. */
  draft: ContractsProDraft | null;
  /** «راجع مخاطر هذا العقد»: the review opens with the contract's text; no run starts. */
  onReview: (draft: ContractsProDraft | null) => void;
  onGenerate: () => void;
  onRestart: () => void;
  /** The separate human order (createServiceOrder), unchanged from before. */
  humanSubmitting: boolean;
  humanErrors: string[];
  onHumanOrder: () => void;
}

export function StepGenerate({
  isDark, rows, price, phase, error, run, chargedPoints, creditUsed, useCredit, onUseCreditChange,
  side, onSide, partyNames, deal, conversationId, draftRun, draft, onReview, onGenerate, onRestart, humanSubmitting, humanErrors, onHumanOrder,
}: Props) {
  const [humanOpen, setHumanOpen] = useState(false);
  const [sideMissing, setSideMissing] = useState(false);
  const card = isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const busy = phase === "starting" || phase === "running";
  const points = price.toLocaleString("ar-SA");
  // The page stopped watching a run that may still be going: starting again would be a second charge.
  const stillRunning = phase === "error" && run.code === RUN_STILL_RUNNING_CODE;
  // A run that ended with nothing this screen can show was still paid for: no second charge from here.
  const settled = phase === "review" || phase === "done" || stillRunning;
  const sideName: Record<DealSide, string> = {
    first: ["الطرف الأول", partyNames.first].filter(Boolean).join(": "),
    second: ["الطرف الثاني", partyNames.second].filter(Boolean).join(": "),
    both: "أصوغ للطرفين معاً",
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {draft ? (
        <ContractDraftView draft={draft} chargedPoints={chargedPoints} creditUsed={creditUsed} runId={run.runId} onRestart={onRestart} onReview={() => onReview(draft)} isDark={isDark} />
      ) : deal && conversationId ? (
        <ContractDealStages
          deal={deal}
          conversationId={conversationId}
          run={draftRun}
          chargedPoints={chargedPoints}
          creditUsed={creditUsed}
          onRestart={onRestart}
          onReview={() => onReview(asContractsProDraft(draftRun.output))}
          isDark={isDark}
        />
      ) : (
        <>
          <ContractStageBar of="draft" at={0} isDark={isDark} />
          <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("contracts-pro")} />
          {phase === "review" && (
            <p role="status" className={`rounded-2xl border px-4 py-3 text-[13px] ${isDark ? "border-amber-900/40 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
              {RUN_HELD_MESSAGE_AR}
            </p>
          )}
          {(phase === "done" || stillRunning) && (
            <p role="alert" className={`rounded-2xl border px-4 py-3 text-[13px] leading-relaxed ${isDark ? "border-amber-900/40 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
              {stillRunning ? error : "اكتمل الطلب لكن تعذّر عرضه هنا — تواصل مع الدعم."}
            </p>
          )}
          {settled ? (
            <button type="button" onClick={onRestart} className={`text-[12px] font-semibold underline ${muted}`}>اكتب عقداً آخر</button>
          ) : (
            <>
              <fieldset disabled={busy} className={`${card} p-5`}>
                <legend className="sr-only">من تمثّل في هذا العقد؟</legend>
                <h2 aria-hidden="true" className={`text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>من تمثّل في هذا العقد؟</h2>
                <p className={`mb-2 text-[11.5px] leading-relaxed ${muted}`}>تُقدَّر المخاطر ويُصاغ سقف المسؤولية لمصلحته.</p>
                <div className="grid gap-2 md:grid-cols-3">
                  {DEAL_SIDES.map((id) => (
                    <label key={id} className={`relative cursor-pointer rounded-xl border px-3 py-2 text-[12.5px] font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#C8A762] ${side === id
                      ? isDark ? "border-[#C8A762]/60 bg-[#C8A762]/10 text-zinc-100" : "border-[#0B3D2E]/50 bg-[#0B3D2E]/5 text-zinc-900"
                      : isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-700"}`}>
                      <input type="radio" name="contract-side" value={id} checked={side === id} onChange={() => { setSideMissing(false); onSide(id); }} className="absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0" />
                      <span dir="auto">{sideName[id]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <FounderCreditChoice key={founderCreditChoiceKey(phase, creditUsed, null)} kind="independent_output" value={useCredit} onChange={onUseCreditChange} isDark={isDark} disabled={busy} />
              <StepSubmit
                isDark={isDark}
                heading="إنشاء العقد آلياً"
                description={`يبدأ الذكاء الاصطناعي بفهم الصفقة: يعرض عليك دورك والمخاطر، ويسألك ستة أسئلة على الأكثر، ولا يكتب العقد إلا بعد تأكيدك. ${useCredit
                  ? `التكلفة ${FOUNDER_CREDIT_PRICE_TEXT} عند البدء وتشمل كتابة العقد، ويُعاد الرصيد إن تعذّر فهم الصفقة.`
                  : `التكلفة ${points} نقطة تُخصم مرة واحدة عند البدء وتشمل كتابة العقد، وتُعاد إن تعذّر فهم الصفقة.`} وإن تعذّرت كتابة العقد بعد تأكيدك فإعادتها بلا تكلفة إضافية.`}
                rows={rows}
                consentText="أقر بأن البيانات المدخلة صحيحة، وأن الناتج مسودة آلية أراجعها قبل استخدامها."
                submitLabel={useCredit ? `ابدأ بفهم الصفقة (${FOUNDER_CREDIT_PRICE_TEXT})` : `ابدأ بفهم الصفقة — ${points} نقطة`}
                submittingLabel="جارٍ فهم الصفقة..."
                submitting={busy}
                submitErrors={sideMissing ? [DEAL_STAGE_COPY.side] : phase === "error" && error ? [error] : []}
                onSubmit={() => (side ? onGenerate() : setSideMissing(true))}
              />
              {!useCredit && <p className="text-[11px]"><ToolPointsAvailable tool="contracts-pro" price={price} recheck={phase} /></p>}
              <p className={`flex items-start gap-1.5 text-[11px] leading-relaxed ${muted}`}>
                <Info size={13} className="shrink-0 mt-0.5" />
                يقرأ ما يجده في مكتبة نظامي عن عقدك قبل الكتابة، ثم تتحقق المنصة من كل مادة نظامية استند إليها.
              </p>
            </>
          )}
        </>
      )}

      {/* The separate, optional human order — never needed for the contract above. */}
      <div className={`${card} p-4`}>
        <button type="button" onClick={() => setHumanOpen((v) => !v)} aria-expanded={humanOpen}
          className="w-full flex items-center justify-between gap-3 text-right">
          <span className="flex items-center gap-2">
            <UsersThree size={16} weight="duotone" className="text-[#C8A762] shrink-0" />
            <span>
              <span className={`block text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-800"}`}>طلب منفصل واختياري: صياغة أو مراجعة بشرية من فريق نظامي</span>
              <span className={`block text-[11px] ${muted}`}>لا يلزم لإنشاء العقد آلياً. يُرسل بياناتك نفسها لفريق نظامي، ويُتابَع في «طلباتي».</span>
            </span>
          </span>
          <span className={`text-[11px] underline shrink-0 ${muted}`}>{humanOpen ? "إخفاء" : "عرض"}</span>
        </button>
        {humanOpen && (
          <div className="mt-4">
            <StepSubmit
              isDark={isDark}
              heading="إرسال طلب لفريق نظامي"
              description="يصوغ فريق نظامي العقد أو يراجع مسودتك، وسيصلك إشعار عند جهوزيته."
              rows={[]}
              consentText="أقر بأن البيانات المدخلة صحيحة، وأوافق على إرسالها لفريق نظامي."
              submitLabel="إرسال الطلب للفريق"
              submitting={humanSubmitting}
              submitErrors={humanErrors}
              onSubmit={onHumanOrder}
            />
          </div>
        )}
      </div>
    </motion.div>
  );
}
