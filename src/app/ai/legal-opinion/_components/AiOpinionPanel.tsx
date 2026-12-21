"use client";

// ─── AiOpinionPanel ────────────────────────────────────────────────────────────
// L12 (plan §5 wave 5; owner LIVE-F21 / NOTE-22): the automatic path of the
// consultation and the letter. The server checks the input, charges the
// points once and refunds a failure; n8n writes; the page polls (useAiRun).
// The team order stays below it as a separate, optional request — this panel
// never creates an order and never claims a human has seen its result.
// A founder lawyer may spend his one independent output on either tool
// instead of points (P3): the choice lives here, so both pages get it.

import { useState } from "react";
import { motion } from "framer-motion";
import { Sparkle, CheckCircle, Copy, ArrowCounterClockwise, Warning } from "@phosphor-icons/react";
import type { useAiRun } from "@/hooks/useAiRun";
import { asCitations, CitedText, SourceList, stripCitationMarkers } from "@/components/ai/CitedAnswer";
import CitationCheckList from "@/components/ai/CitationCheckList";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { RUN_HELD_MESSAGE_AR } from "@/lib/ai/runPageView";
import AiResultActions from "@/components/AiResultActions";
import AssistIndicatorNote from "@/components/ai/AssistIndicatorNote";
import FounderCreditChoice from "@/components/membership/FounderCreditChoice";
import { founderCreditChoiceKey, FOUNDER_CREDIT_PRICE_TEXT, FOUNDER_CREDIT_USED_TEXT } from "@/lib/membership/founderPlan";
import {
  AI_OPINION_TOOL, aiOpinionErrorText, asConsultAnswer, asLetterDraft, letterDraftBlocks, consultAnswerBlocks, consultAnswerText, type AiOpinionKind,
  consultSectionsWithoutSource,
} from "./aiOpinion";
import ReviewStagesBar, { ApprovePartButton, VerifyStepButton } from "@/components/ai/ReviewStagesBar";
import ResearchResult from "@/components/legal-opinion/ResearchResult";
import { asResearch } from "@/lib/ai/legalResearch";
import StudyResult from "@/components/legal-opinion/StudyResult";
import { asStudy } from "@/lib/ai/legalStudy";
import DueDiligenceResult from "@/components/legal-opinion/DueDiligenceResult";
import { asDueDiligence } from "@/lib/ai/dueDiligence";
import { readinessOf, unverifiedCount, withReadinessBlocks, withReadinessText, type ReviewState } from "@/lib/ai/reviewStages";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";
import AiPointsBar from "@/components/ai/AiPointsBar";
import { aiSkippedNote } from "@/components/ai/aiReadable";
import { AI_TEXT_FILES_ON } from "@/lib/ai/aiTextFilesFlag";
import { DRAFTER_FILES } from "@/lib/ai/tools";

interface Props {
  kind: AiOpinionKind;
  run: ReturnType<typeof useAiRun>;
  input: Record<string, unknown>;
  /** l11 (T8-Q511a): the page's own fields, kept for a top-up round trip (useToolDraft restores them). */
  draftState?: Record<string, unknown>;
  /** OP-3: the attached files the tool reads, and the names of those it cannot. */
  fileIds?: string[];
  skippedFiles?: readonly string[];
  /** OP-4 (BIZ-02): the user's own word that he may use the papers, asked for before any is sent. */
  filesPermission?: { given: boolean; onChange: (given: boolean) => void };
  /** OP-3: from a research to a study of the same subject. */
  onStudy?: () => void;
  /** Why the button cannot run yet (a field missing), or null. */
  blocked: string | null;
  price: number;
  isDark: boolean;
  card: string;
}

/** SIM-3 / OP-5: the steps behind the user once the result shows (owner's preview: المعطيات → الصياغة → المراجعة). */
const OPINION_DONE_STEPS: Record<"consult" | "letter", readonly string[]> = {
  consult: ["المعطيات", "الصياغة"],
  letter: ["بيانات الخطاب", "الصياغة"],
};

const COPY: Record<AiOpinionKind, { title: string; lead: string; button: string; note: string }> = {
  consult: {
    title: "استشارة آلية من مكتبة الأنظمة",
    lead: "يبحث النظام في مكتبة الأنظمة عن النصوص المتصلة بسؤالك، ثم يكتب الذكاء الاصطناعي الاستشارة منها وحدها، مع رابط كل مصدر. إن لم تجب النصوص عن سؤالك أُعيدت نقاطك.",
    button: "اكتب الاستشارة الآن",
    note: "استشارة آلية من نصوص المكتبة وحدها، لم يراجعها محامٍ؛ راجع النص الرسمي لكل مصدر قبل الاعتماد عليه.",
  },
  letter: {
    title: "خطاب يكتبه الذكاء الاصطناعي",
    lead: "يكتب الذكاء الاصطناعي الخطاب كاملاً من بياناتك، وما لم تذكره يتركه فراغاً [....]. كل مادة يستند إليها تتحقق منها المنصة في مكتبة الأنظمة. إن تعذّر الخطاب أُعيدت نقاطك.",
    button: "اكتب الخطاب الآن",
    note: "مسودة آلية من بياناتك، لم يراجعها محامٍ؛ الفراغات [....] بيانات لم تذكرها، وحالة كل مادة من مكتبة نظامي لا من الذكاء الاصطناعي.",
  },
  // OP-2 (owner Q10-RS): its result has its own view (ResearchResult), shared with /ai/runs/[id].
  research: {
    title: "بحث آلي في مكتبة الأنظمة",
    lead: "يبحث النظام في مكتبة نظامي عن النصوص المتصلة بموضوعك، ثم يرتب الذكاء الاصطناعي ما وُجد فيها وحدها: الجواب، وجدول المراجع بحالة كل مرجع، وما لم يُعثر عليه. إن لم تجب النصوص عن موضوعك أُعيدت نقاطك.",
    button: "ابدأ البحث الآن",
    note: "",
  },
  // OP-3 (owner's study prompt): its result is a document of sections (StudyResult), shared with /ai/runs/[id].
  study: {
    title: "دراسة يكتبها الذكاء الاصطناعي",
    lead: "يقرأ الذكاء الاصطناعي ما كتبته ومرفقاتك، ويبحث في مكتبة نظامي، ثم يكتب دراسة كاملة بأقسامها: الخلاصة والوقائع والتكييف والتحليل والسيناريوهات ودفوع الخصم والخطة والتوصية. سنده النظامي من نصوص المكتبة وحدها. إن لم تجب النصوص عن موضوعك أُعيدت نقاطك.",
    button: "اكتب الدراسة الآن",
    note: "",
  },
  // OP-4 (owner's prompt BIZ-02): its result is a gate memo of sections (DueDiligenceResult), shared the same way.
  diligence: {
    title: "مذكرة عناية واجبة يكتبها الذكاء الاصطناعي",
    lead: "يقرأ الذكاء الاصطناعي مستندات الهدف التي أرفقتها، ثم يكتب مذكرة بوابة: مصفوفة الاكتشافات بأثرها على الصفقة ومعالجتها، وما فُحص وما لم يُفحص، والموافقات السعودية. كل اكتشاف يُنسب إلى مستنده، وما لا سند له من مكتبة نظامي يظهر أنه يحتاج تحققاً. لا رأي فيها في السعر ولا في قرار الاستثمار. إن تعذّرت المذكرة أُعيدت نقاطك.",
    button: "اكتب المذكرة الآن",
    note: "",
  },
};

export function AiOpinionPanel({ kind, run, input, draftState, fileIds = [], skippedFiles = [], filesPermission, onStudy, blocked: missing, price, isDark, card }: Props) {
  const [copied, setCopied] = useState(false);
  // Driven by FounderCreditChoice: false whenever it is hidden.
  const [useCredit, setUseCredit] = useState(false);
  const c = COPY[kind];
  const muted = isDark ? "text-zinc-500" : "text-zinc-400";
  const answer = kind === "consult" && run.phase === "done" ? asConsultAnswer(run.output) : null;
  const letter = kind === "letter" && run.phase === "done" ? asLetterDraft(run.output) : null;
  const research = kind === "research" && run.phase === "done" ? asResearch(run.output) : null;
  const study = kind === "study" && run.phase === "done" ? asStudy(run.output) : null;
  const diligence = kind === "diligence" && run.phase === "done" ? asDueDiligence(run.output) : null;
  const asksPermission = filesPermission !== undefined && fileIds.length > 0;
  const blocked = missing ?? (asksPermission && !filesPermission.given ? "أكّد أن لك استعمال المستندات المرفقة قبل إرسالها." : null);
  const cites = asCitations(run.citations);
  const resultText = answer ? stripCitationMarkers(consultAnswerText(answer)) : letter ? `${letter.title}\n\n${letter.body}` : "";
  // OP-5: the user's approvals (each consultation section, or the letter) and the verify step,
  // reset when a new result arrives. His own review in the browser — no server pause.
  const [reviewFor, setReviewFor] = useState<{ output: unknown; approved: ReadonlySet<number>; verified: boolean }>({ output: null, approved: new Set(), verified: false });
  const mine = reviewFor.output === run.output ? reviewFor : { output: run.output, approved: new Set<number>(), verified: false };
  const unsupported = answer ? consultSectionsWithoutSource(answer) : [];
  const partCount = answer ? answer.sections.length : letter ? 1 : 0;
  const review: ReviewState = {
    parts: partCount,
    approved: [...mine.approved].filter((i) => i < partCount).length,
    unverified: answer ? unsupported.length : letter ? unverifiedCount(letter.citation_check) : 0,
    verified: mine.verified,
  };
  const readiness = readinessOf(review);
  const approve = (i: number) => {
    const approved = new Set(mine.approved);
    const taking = !approved.has(i);
    if (taking) approved.add(i);
    else approved.delete(i);
    setReviewFor({ output: run.output, approved, verified: taking ? mine.verified : false });
  };
  const deliverText = withReadinessText(resultText, readiness);
  const charged = run.creditUsed
    ? ` · ${FOUNDER_CREDIT_USED_TEXT}`
    : run.chargedPoints > 0 ? ` · خُصمت ${run.chargedPoints.toLocaleString("ar-SA")} نقطة` : "";

  function copy() {
    navigator.clipboard.writeText(deliverText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`${card} p-5 space-y-4`}>
      {/* OWN18-04 (owner v10, 19 Dec 2026): quota, points and this run's cost at the head of the automatic path; read again when the run starts or ends. */}
      <AiPointsBar tool={AI_OPINION_TOOL[kind]} paidByCredit={useCredit} recheck={run.phase} />
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#C8A762]/10 flex items-center justify-center flex-shrink-0">
          <Sparkle size={17} weight="fill" className="text-[#C8A762]" />
        </div>
        <div className="min-w-0">
          <h2 className={`text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{c.title}</h2>
          <p className={`text-[12px] leading-relaxed mt-0.5 ${muted}`}>{useCredit ? c.lead.replace("أُعيدت نقاطك", "أُعيد رصيد باقة المؤسس") : c.lead}</p>
        </div>
      </div>

      {!answer && !letter && !research && !study && !diligence && (
        <div className="space-y-2">
          {(kind === "consult" || kind === "letter") && <FounderCreditChoice key={founderCreditChoiceKey(run.phase, run.creditUsed, run.runId)} kind="independent_output" value={useCredit} onChange={setUseCredit} isDark={isDark} disabled={run.busy} />}
          {asksPermission && (
            <label className={`flex items-start gap-2 rounded-xl border p-3 text-[12px] leading-relaxed ${isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-700"}`}>
              <input type="checkbox" checked={filesPermission.given} disabled={run.busy} onChange={(e) => filesPermission.onChange(e.target.checked)} className="mt-1 accent-[#0B3D2E]" />
              <span>أؤكد أن لي استعمال هذه المستندات، وأن اتفاقية السرية إن وُجدت تسمح بقراءتها لدى مزوّد ذكاء اصطناعي خارج المملكة.</span>
            </label>
          )}
          <button
            type="button"
            onClick={() => void run.start(AI_OPINION_TOOL[kind], input, { ...(fileIds.length ? { fileIds } : {}), ...(useCredit ? { useCredit: true } : {}) }, draftState)}
            disabled={!!blocked || run.busy}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0B3D2E] to-[#1a6b50] py-3 text-[13px] font-bold text-white disabled:opacity-40 shadow-lg"
          >
            <Sparkle size={14} weight="fill" />
            {run.busy ? "جارٍ التوليد..." : useCredit ? `${c.button} (${FOUNDER_CREDIT_PRICE_TEXT})` : `${c.button} — ${price.toLocaleString("ar-SA")} نقطة`}
          </button>
          {!useCredit && <p className="text-[11px]"><ToolPointsAvailable tool={AI_OPINION_TOOL[kind]} price={price} recheck={run.phase} /></p>}
          {!run.busy && blocked && <p className="text-[11px] text-amber-500">{blocked}</p>}
          {kind === "diligence" && fileIds.length === 0 && <p className="text-[11px] text-amber-500">لم ترفق مستنداً تقرؤه الأداة: ستكون المذكرة قائمة بما يُطلب من الهدف وبالموافقات المحتملة، بلا اكتشاف مؤكد.</p>}
          {fileIds.length > 0 && <p className={`text-[11px] ${muted}`}>يقرأ {fileIds.length.toLocaleString("ar-SA")} من مرفقاتك (حتى {DRAFTER_FILES.max.toLocaleString("ar-SA")} ملفات و{DRAFTER_FILES.maxPages.toLocaleString("ar-SA")} صفحة).</p>}
          <p className={`text-[11px] leading-relaxed ${muted}`}>تُرسل نسخة مما كتبته{fileIds.length > 0 ? " ومن المرفقات" : ""} إلى مزوّد ذكاء اصطناعي خارج المملكة لمعالجتها؛ لا تُدخل بيانات شخصية لا تلزم.</p>
          {skippedFiles.length > 0 && <p className="text-[11px] text-amber-500">{AI_TEXT_FILES_ON ? aiSkippedNote(skippedFiles) : `الأداة تقرأ PDF والصور فقط. لن تُرسل: ${skippedFiles.join("، ")}`}</p>}
          <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr(AI_OPINION_TOOL[kind])} />
          {run.phase === "review" && (
            <p role="status" className="text-[12px] text-amber-500">{RUN_HELD_MESSAGE_AR}</p>
          )}
          {run.phase === "error" && (
            <p role="alert" className="flex items-start gap-1.5 text-[12px] leading-relaxed text-red-500">
              <Warning size={13} className="mt-0.5 flex-shrink-0" />{aiOpinionErrorText(run.code, run.error, kind)}
            </p>
          )}
          {run.phase === "done" && (
            <p role="alert" className="text-[12px] text-red-500">{aiOpinionErrorText(null, "تعذّر عرض النتيجة", kind)}</p>
          )}
        </div>
      )}

      {research && (
        <ResearchResult key={run.runId} research={research} cites={cites} chargedPoints={run.chargedPoints} runId={run.runId}
          onRestart={run.reset} restartLabel={`بحث جديد (${price.toLocaleString("ar-SA")} نقطة)`} onStudy={onStudy} isDark={isDark} />
      )}

      {study && (
        <StudyResult key={run.runId} study={study} checks={run.output?.citation_check} cites={cites} chargedPoints={run.chargedPoints} runId={run.runId}
          onRestart={run.reset} restartLabel={`دراسة جديدة (${price.toLocaleString("ar-SA")} نقطة)`} isDark={isDark} />
      )}

      {diligence && (
        <DueDiligenceResult key={run.runId} memo={diligence} checks={run.output?.citation_check} cites={cites} chargedPoints={run.chargedPoints} runId={run.runId}
          onRestart={run.reset} restartLabel={`مذكرة جديدة (${price.toLocaleString("ar-SA")} نقطة)`} isDark={isDark} />
      )}

      {(answer || letter) && <ReviewStagesBar done={OPINION_DONE_STEPS[answer ? "consult" : "letter"]} state={review} isDark={isDark} />}

      {answer && (
        <div className="space-y-4">
          <CitedText text={answer.summary} cites={cites} isDark={isDark}
            className={`text-[14px] font-semibold leading-loose ${isDark ? "text-zinc-100" : "text-zinc-900"}`} />
          {answer.sections.map((s, i) => (
            <div key={i}>
              <h3 className={`mb-1 text-[13px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>{s.heading}</h3>
              <CitedText text={s.body} cites={cites} isDark={isDark}
                className={`text-[13px] leading-loose ${isDark ? "text-zinc-300" : "text-zinc-700"}`} />
              {unsupported.includes(i) && (
                <p className={`mt-1 text-[11px] font-bold ${isDark ? "text-amber-300" : "text-amber-700"}`}>غير متحقق منه — لا سند مقروء في المكتبة لهذه الفقرة.</p>
              )}
              <div className="mt-2 flex justify-end">
                <ApprovePartButton approved={mine.approved.has(i)} onToggle={() => approve(i)} isDark={isDark} />
              </div>
            </div>
          ))}
          <div>
            <h3 className={`mb-2 text-[12px] font-bold ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>المصادر</h3>
            <SourceList cites={cites} isDark={isDark} />
          </div>
          {/* Owner ١٢٤a: the fixed line on the five analysis tools. */}
          <AssistIndicatorNote isDark={isDark} />
        </div>
      )}

      {letter && (
        <div className="space-y-4">
          <div className={`rounded-xl p-5 text-[13px] leading-[2.1] whitespace-pre-wrap ${isDark ? "bg-zinc-800/50 text-zinc-200" : "bg-zinc-50 text-zinc-800"}`} dir="rtl">
            <p className="font-bold text-[14px] mb-2">{letter.title}</p>
            {letter.body}
          </div>
          <CitationCheckList
            items={letter.citation_check}
            isDark={isDark}
            title="المواد التي يستند إليها الخطاب وحالتها في مكتبة الأنظمة"
            empty="لا يستند الخطاب إلى مواد نظامية مرقّمة."
          />
          <div className="flex justify-end">
            <ApprovePartButton approved={mine.approved.has(0)} onToggle={() => approve(0)} isDark={isDark} />
          </div>
        </div>
      )}

      {(answer || letter) && (
        <VerifyStepButton state={review} onVerify={() => setReviewFor({ output: run.output, approved: mine.approved, verified: true })} isDark={isDark} />
      )}

      {(answer || letter) && (
        <div className="space-y-3">
          <p className={`text-[11px] leading-relaxed ${muted}`}>{c.note}{charged}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={copy}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] border ${isDark ? "border-white/[0.07] bg-zinc-800 text-zinc-400" : "border-zinc-200 bg-zinc-50 text-zinc-500"}`}>
              {copied ? <CheckCircle size={11} className="text-emerald-500" /> : <Copy size={11} />}{copied ? "تم" : "نسخ"}
            </button>
            <button type="button" onClick={run.reset}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] border ${isDark ? "border-white/[0.07] bg-zinc-800 text-zinc-400" : "border-zinc-200 bg-zinc-50 text-zinc-500"}`}>
              <ArrowCounterClockwise size={11} />توليد جديد ({price.toLocaleString("ar-SA")} نقطة)
            </button>
          </div>
          {/* l28 Track L: the letterhead is folded into the result bar (toggle, ON by default). */}
          <AiResultActions
            text={deliverText}
            filename={kind === "consult" ? "legal-consultation" : "legal-letter"}
            showCollector
            collectorSource="legal-opinion"
            showHumanReview={false}
            className="justify-start"
            letterhead={{
              title: letter ? letter.title : "استشارة قانونية",
              blocks: withReadinessBlocks(answer ? consultAnswerBlocks(answer) : letter ? letterDraftBlocks(letter) : [], readiness),
            }}
          />
        </div>
      )}
    </motion.div>
  );
}

/** The line between the automatic path and the team order: separate, optional, and said so. */
export function TeamOrderDivider({ isDark }: { isDark: boolean }) {
  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center gap-4">
        <div className={`flex-1 h-px ${isDark ? "bg-white/[0.06]" : "bg-slate-200"}`} />
        <p className={`text-[11px] font-bold flex-shrink-0 ${isDark ? "text-zinc-400" : "text-slate-500"}`}>أو: مراجعة فريق نظامي — طلب منفصل اختياري</p>
        <div className={`flex-1 h-px ${isDark ? "bg-white/[0.06]" : "bg-slate-200"}`} />
      </div>
      <p className={`text-[11px] text-center leading-relaxed ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
        لا يلزمك هذا الطلب للحصول على النتيجة الآلية أعلاه، ولا يُرسَل إلى الفريق إلا إذا أرسلته أنت.
      </p>
    </div>
  );
}
