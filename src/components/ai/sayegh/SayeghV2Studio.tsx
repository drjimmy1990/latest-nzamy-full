"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle, Circle, CircleNotch, MinusCircle, Play } from "@phosphor-icons/react";
import { useAiRun } from "@/hooks/useAiRun";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { DRAFT_FACTS_MIN } from "@/lib/ai/tools";
import { DRAFT_KINDS, type DraftKindId } from "@/lib/ai/draftKinds";
import { sayeghV2StudioBlock, sayeghV2StudioInput, sayeghV2StudioStages, type StudioStageState, type StudioWizard } from "@/components/ai/sayegh/sayeghV2View";

/**
 * SayeghV2Studio — the integrated drafter inside /ai/draft (l26, owner 4 Dec 2026):
 * the super_admin tries it from the normal drafting screen before lawyers get it.
 *
 *   1. the wizard's facts, role, notes and attachments (step 2) are the input; with
 *      files, the attachment digest stage reads them first;
 *   2. the five stages show live from the run's own lines (useAiRun().events), and
 *      AiThinkingStage shows everything else the run reports;
 *   3. once the memo is ready, the run page /ai/runs/<id> opens — the memo, «تعبئة
 *      الفراغات», Word, the Najiz copy and the notes to the lawyer live there
 *      (SayeghV2RunView).
 *
 * Who sees it is the page's call (sayeghV2StudioShown over useToolUsable): the
 * super_admin, and no customer until the priced lawyer path is built — this
 * screen shows no price and sends no expectedPrice. The run
 * path keeps its own rules: the server refuses anyone it does not serve, and a run
 * that cannot reach its workflow fails with the server's own message, uncharged.
 * Customer-facing words only: no internal stage or engine name.
 */

interface Props {
  isDark: boolean;
  kind: DraftKindId;
  clientRole: string;
  facts: string;
  notes: string;
  legalBranch: string;
  plaintiffName: string;
  defendantName: string;
  judgment: StudioWizard["judgment"];
  /** The readable attachments of the wizard (splitAiReadable ids). */
  fileIds: string[];
  /** The wizard's fields, kept if a run is refused for points (useToolDraft "sayegh-v2"). */
  draftState: Record<string, unknown>;
  /** The super_admin's preview: run in his name, no points. */
  preview: boolean;
}

const STATE_AR: Record<StudioStageState, string> = {
  done: "اكتملت",
  skipped: "تُجووزت",
  running: "جارية الآن",
  waiting: "في الانتظار",
};

export default function SayeghV2Studio({ isDark, kind, clientRole, facts, notes, legalBranch, plaintiffName, defendantName, judgment, fileIds, draftState, preview }: Props) {
  const ai = useAiRun();
  const router = useRouter();
  const opened = useRef<string | null>(null);
  const withIntake = fileIds.length > 0;
  const working = ai.phase === "starting" || ai.phase === "running";
  const stages = sayeghV2StudioStages(ai.events, withIntake, working);
  // l27 P0 (owner item ٢): an attached case file stands for the typed facts.
  const block = sayeghV2StudioBlock({ clientRole, facts, files: fileIds.length });
  const factsShort = block === "facts";
  const roleMissing = block === "role";
  const blocked = block !== null;
  const factsFromFiles = withIntake && facts.trim().length < DRAFT_FACTS_MIN;
  // The last stage's «اكتملت» line never arrives (the workflow posts each stage's line with
  // the next stage's start, and the last goes straight to the result): the list shows while
  // the run works, and after a failure to say how far it got; a finished memo opens its page.
  const showStages = working || ai.phase === "error";

  // The memo is ready (or held for review): its page has the blanks, Word and the Najiz copy.
  useEffect(() => {
    if ((ai.phase === "done" || ai.phase === "review") && ai.runId && opened.current !== ai.runId) {
      opened.current = ai.runId;
      router.push(`/ai/runs/${ai.runId}`);
    }
  }, [ai.phase, ai.runId, router]);

  function run() {
    if (blocked || ai.busy) return;
    void ai.start(
      "sayegh-v2",
      sayeghV2StudioInput({ kind, clientRole, facts, notes, files: fileIds.length, legalBranch, plaintiffName, defendantName, judgment }),
      { fileIds },
      draftState,
    );
  }

  const card = isDark ? "border-[#C8A762]/25 bg-zinc-900" : "border-[#0B3D2E]/15 bg-white";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const body = isDark ? "text-zinc-300" : "text-zinc-700";

  return (
    <section className={`space-y-4 rounded-2xl border p-5 shadow-sm ${card}`} dir="rtl" aria-labelledby="studio-title">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="studio-title" className={`text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>
            الصياغة المتكاملة — {DRAFT_KINDS[kind].label}
          </h2>
          {preview && (
            <span className="rounded-full border border-[#C8A762]/30 bg-[#C8A762]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#C8A762]">
              معاينة المشرف
            </span>
          )}
        </div>
        <p className={`text-[12px] leading-6 ${muted}`}>
          تُكتب المذكرة ثم تُستخرج أسانيدها من المكتبة، وتُفحص بعين الخصم، وتُنقَّح، وتُهيَّأ نسختها لناجز — في تشغيل واحد قد يستغرق حتى عشرين دقيقة.
        </p>
        {preview && (
          <p className={`text-[12px] leading-6 ${muted}`}>للمشرف الرئيسي قبل فتحها للمحامين: تُشغَّل باسمك دون خصم نقاط. استعمل وقائع منزوعة الأسماء.</p>
        )}
      </div>

      <p className={`text-[12px] ${body}`}>
        {withIntake
          ? `تُقرأ المرفقات (${fileIds.length.toLocaleString("ar-SA")}) أولاً في مرحلة التهيئة، ثم تبدأ الصياغة.`
          : "لا مرفقات مقروءة: تبدأ الصياغة من الوقائع المكتوبة في الخطوة السابقة."}
      </p>

      {factsShort && (
        <p role="status" className="text-[12px] font-semibold text-amber-600">
          اكتب الوقائع في الخطوة السابقة ({DRAFT_FACTS_MIN.toLocaleString("ar-SA")} حرفاً على الأقل)، أو أرفق ملف القضية لتُستخلص وقائعه منه.
        </p>
      )}
      {factsFromFiles && !roleMissing && (
        <p className={`text-[12px] ${body}`}>لم تُكتب الوقائع: ستُستخلص من المرفقات في مرحلة التهيئة، ويُبحث بها في المكتبة.</p>
      )}
      {roleMissing && (
        <p role="status" className="text-[12px] font-semibold text-amber-600">اختر صفة الموكّل في الخطوة الأولى.</p>
      )}

      <button
        type="button"
        onClick={run}
        disabled={blocked || ai.busy || ai.phase === "done" || ai.phase === "review"}
        className="inline-flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-[13px] font-bold text-[#C8A762] disabled:opacity-40"
      >
        {ai.busy ? <CircleNotch size={15} className="animate-spin" /> : <Play size={15} />}
        {ai.busy ? "جارٍ العمل…" : "ابدأ الصياغة المتكاملة"}
      </button>

      {showStages && (
        <ol className="space-y-1.5" aria-label="مراحل الصياغة">
          {stages.map((s) => (
            <li key={s.stage} className={`flex items-center gap-2 text-[12px] ${s.state === "waiting" ? muted : body}`}>
              {s.state === "done" ? (
                <CheckCircle size={15} weight="fill" className="text-emerald-500" />
              ) : s.state === "skipped" ? (
                <MinusCircle size={15} className="text-amber-500" />
              ) : s.state === "running" ? (
                <CircleNotch size={15} className="animate-spin text-[#C8A762]" />
              ) : (
                <Circle size={15} />
              )}
              <span className="font-semibold">{s.label}</span>
              <span className={muted}>— {STATE_AR[s.state]}</span>
            </li>
          ))}
        </ol>
      )}

      <AiThinkingStage run={ai} isDark={isDark} toolLabel={aiToolLabelAr("sayegh-v2")} />

      {ai.error && (
        <p role="alert" className="text-[12px] font-semibold text-red-600">{ai.error}</p>
      )}
      {(ai.phase === "done" || ai.phase === "review") && ai.runId && (
        <p className={`text-[12px] ${body}`}>
          اكتملت المذكرة — تُفتح صفحتها الآن.{" "}
          <Link href={`/ai/runs/${ai.runId}`} className="font-bold underline underline-offset-2">افتح المذكرة</Link>
        </p>
      )}
    </section>
  );
}
