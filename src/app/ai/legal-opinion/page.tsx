"use client";

import { Suspense, useState, useCallback, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Brain, Lightning, ArrowLeft, ArrowRight,
  Sparkle, ArrowSquareOut, Envelope, CaretLeft,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { VoiceInput } from "@/components/ui/VoiceInput";
import Link from "next/link";
import { ContextConsult } from "@/components/legal-opinion/ContextConsult";
import { ContextStudy } from "@/components/legal-opinion/ContextStudy";
import { asOpinionClassification, classificationRows, EMPTY_OPINION_CLASSIFICATION, type OpinionClassificationDraft } from "@/lib/services/opinionClassification";
import { ContextMemo, AUDIENCE_OPTIONS } from "@/components/legal-opinion/ContextMemo";
import type { MemoAudience, LawyerSide } from "@/components/legal-opinion/ContextMemo";
import { ContextResearch, RESEARCH_DIRECTION_OPTIONS, RESEARCH_TYPE_OPTIONS } from "@/components/legal-opinion/ContextResearch";
import type { ResearchDirection, ResearchType } from "@/components/legal-opinion/ContextResearch";
import { COMPARE_NOT_RUN_AR, LEGAL_RESEARCH_PRICE, legalResearchInput, researchRunInput } from "@/lib/ai/legalResearch";
import { LEGAL_STUDY_PRICE, legalStudyInput, studyRunInput } from "@/lib/ai/legalStudy";
import { ddRunInput, DUE_DILIGENCE_PRICE, dueDiligenceInput } from "@/lib/ai/dueDiligence";
import { asDealFacts, DD_SCOPE_ITEMS, dealForOrder, dealMissing, dealRows, EMPTY_DEAL, type DealFacts } from "@/lib/services/dueDiligenceDeal";
import { splitAiReadable } from "@/components/ai/aiReadable";
import { AI_TEXT_FILES_ON } from "@/lib/ai/aiTextFilesFlag";
import { ContextDueDiligence, ENTITY_TYPES, DD_GOALS } from "@/components/legal-opinion/ContextDueDiligence";
import type { EntityType, DdGoal, DdSide } from "@/components/legal-opinion/ContextDueDiligence";
import { ContextCrossExam } from "@/components/legal-opinion/ContextCrossExam";
import { SubmitStep, type RecapRow } from "./_components/SubmitStep";
import { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { createServiceOrder } from "@/lib/services/serviceOrders";
import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { validateLegalOpinionIntake } from "@/lib/services/orderIntake.legalOpinion";

// Internal
import type { OutputType, SearchDepth, StepKey } from "./_types";
import { OUTPUT_TYPES, AGENTS_QUICK, AGENTS_DEEP, AGENTS_COMPREHENSIVE } from "./_constants";
import { StepProgress, ProcessingView } from "./_components/SharedViews";
import { LetterWorkflow } from "./_components/LetterWorkflow";
import { SettingsStep } from "./_components/SettingsStep";
import { useAiRun } from "@/hooks/useAiRun";
import { LEGAL_CONSULT_PRICE, LEGAL_OPINION_QUESTION_MAX, LEGAL_OPINION_QUESTION_MIN } from "@/lib/ai/tools";
import { AiOpinionPanel, TeamOrderDivider } from "./_components/AiOpinionPanel";
import { useToolDraft } from "@/hooks/useToolDraft";
import { draftText } from "@/lib/payments/topUpDraft";
import AiPointsBar from "@/components/ai/AiPointsBar";
import HowToUseGuide from "@/components/ai/HowToUseGuide";
import { consultRunInput } from "./_components/aiOpinion";
import { ReservedLock, useConsultantReserved } from "@/components/ai/ConsultantReservedGate";
import { useToolUsable } from "@/hooks/useToolUsable";
import ShortMessagePanel from "./_components/ShortMessagePanel";
import {
  LETTERS_PATH, LETTERS_SECTION_TITLE_AR, LETTER_STYLES, lettersViewFor, lettersViewHref, shortDraftApplies,
  type LetterStyleId, type LettersView,
} from "./_letters";
import { useSessionState } from "@/hooks/useSessionState";
import { serviceRequestLimitNotice } from "@/lib/services/serviceRequestRateLimit";

/** l28 item B: the short message (communicate) among «الخطابات والمراسلات». */
const SHORT_STYLE = LETTER_STYLES.find((s) => s.id === "short")!;

/** P2-3 (batch l12): the opinion keeps its type, step and typed fields for this tab (toolStepState.ts). */
const OPINION_STEP_TOOL = "legal-opinion-consult";
const OPINION_TYPE_KEYS: readonly (OutputType | "")[] = ["", ...OUTPUT_TYPES.map((t) => t.id)];
// "processing" / "result" are never restored: nothing on them is live.
const OPINION_STEP_KEYS: readonly StepKey[] = ["type", "context", "settings", "submit"];

// ─── UI id → stored metadata.intake.outputType map (Task C4, notes §3) ─────────
// The wizard's own identifiers are hyphenated; the persisted intake contract
// (Task B2's validator) uses the plan's underscore set. Decided once here —
// do not re-litigate elsewhere.
const OUTPUT_TYPE_TO_STORED: Record<OutputType, string> = {
  consult: "consult",
  study: "study",
  "legal-memo": "memo",
  research: "research",
  "due-diligence": "due_diligence",
  "cross-exam": "cross_exam",
  letter: "letter",
};

/** The paths the AI can write, as the page's opening line names them. */
const AUTOMATIC_PATHS: readonly (readonly [OutputType, string])[] = [["consult", "الاستشارة"], ["letter", "الخطاب"], ["research", "البحث القانوني"], ["study", "الدراسة القانونية"], ["due-diligence", "مذكرة العناية الواجبة"]];

// ─── Label lookups for the submit-step recap and order title ──────────────────
// Small, local, and duplicative of lists already defined (LEGAL_AREAS_27
// lives independently inside both ContextConsult.tsx and ContextStudy.tsx —
// this follows that same existing pattern rather than introducing a new
// cross-file dependency for a handful of display strings).
const LEGAL_AREA_LABELS: Record<string, string> = {
  commercial: "تجاري", labor: "عمالي", civil: "مدني", admin: "إداري",
  family: "أحوال شخصية", real_estate: "عقاري", criminal: "جنائي",
  companies: "شركات", contracts: "عقود", ip: "ملكية فكرية",
  tax: "ضريبي وزكوي", insurance: "تأمين", banking: "بنكي ومالي",
  ma: "اندماج واستحواذ", bankruptcy: "إفلاس وإعادة هيكلة",
  execution: "تنفيذ وإشكالات", arbitration: "تحكيم دولي", maritime: "بحري وجوي",
  competition: "منافسة وحماية مستهلك", capital: "سوق مالية وأوراق مالية",
  gov_contract: "عقود حكومية", environment: "بيئة وموارد طبيعية",
  digital: "جرائم معلوماتية", medical: "طبي وصحي", tourism: "سياحة وضيافة",
  inheritance: "ميراث وتركات", other: "أخرى",
};
const DEPTH_LABELS: Record<SearchDepth, string> = { quick: "سريع", deep: "عميق", comprehensive: "شامل" };
const DETAIL_LABELS: Record<string, string> = { brief: "موجز", detailed: "مفصّل", comprehensive: "شامل" };
const RESEARCH_SOURCE_LABELS: Record<string, string> = {
  nzamy: "قاعدة نظامي", laws: "الأنظمة واللوائح", judgments: "الأحكام القضائية", decrees: "المراسيم الملكية",
};
const RESEARCH_LIMIT_LABELS: Record<string, string> = { "5": "٥", "10": "١٠", unlimited: "غير محدود" };
const MEMO_SIDE_LABELS: Record<LawyerSide, string> = { plaintiff: "مدّعٍ", defendant: "مدّعى عليه", neutral: "حيادي / مستشار" };
const DD_SIDE_LABELS: Record<DdSide, string> = { buyer: "مشترٍ", seller: "بائع", investor: "مستثمر" };

const DEFAULT_DD_SCOPE: Record<string, boolean> = Object.fromEntries(DD_SCOPE_ITEMS.map(i => [i.id, i.default]));

/**
 * Map a thrown submitOrder error to Arabic user-facing copy. The underlying
 * message (which may be English — "Unauthorized", a raw Postgres error,
 * etc.) is logged for developers via console.error but never shown to the
 * user. Mirrors useDraftState.ts's submitErrorMessageAr.
 */
function submitErrorMessageAr(err: unknown): string {
  // q٦٦ (l27): the per-account limit's own polite sentence, as the server wrote it.
  const limited = serviceRequestLimitNotice(err);
  if (limited) return limited;
  const raw = err instanceof Error ? err.message : String(err);
  console.error("[AILegalOpinionPage] submitOrder failed:", raw);
  if (raw === "Unauthorized") {
    return "انتهت جلستك — يرجى تسجيل الدخول مجدداً ثم إعادة المحاولة.";
  }
  return "تعذّر إرسال الطلب — حاول مجدداً";
}

// ─── Page ──────────────────────────────────────────────────────────────────────

/** useSearchParams needs a Suspense boundary for the page to build. */
export default function AILegalOpinionPage() {
  return (
    <Suspense fallback={<p role="status" dir="rtl" className="py-16 text-center text-[12px] text-zinc-500">جارٍ التحميل…</p>}>
      <LegalOpinionRoute />
    </Suspense>
  );
}

/**
 * l28 Track M item B (owner ٩): `?type=letter` opens «الخطابات والمراسلات»
 * (the old /ai/communicate is a 308 here), `&style=` one of its options. The
 * view lives in this state and in the address (kept there so a top-up returns
 * to it); it is decided here, before the opinion's step machine, so a step kept
 * from an earlier visit (useSessionState) never hides what the address asked for.
 *
 * Owner ١٤٦: a consultant whom the server refuses the legal opinion meets the
 * reservation lock — but the short message runs `communicate`, which is not
 * reserved (a consultant who is a firm member runs it), so it is decided first
 * and keeps its own tool-status gate.
 */
function LegalOpinionRoute() {
  const { isDark } = useTheme();
  const params = useSearchParams();
  const router = useRouter();
  const urlView = lettersViewFor(params.get("type"), params.get("style"));
  const [view, setView] = useState<LettersView | null>(urlView);
  const reserved = useConsultantReserved("legal-opinion-consult");
  const openView = useCallback((next: LettersView | null) => {
    setView(next);
    router.replace(next ? lettersViewHref(next) : LETTERS_PATH, { scroll: false });
  }, [router]);
  // l28 fix round 1 (M3): the view follows the address while the page is mounted
  // (a link to another view of this page — the sidebar's «الرأي الفصل», the firm's
  // short-message row — switches the screen), as /ai/contracts re-applies
  // ?mode=review. The first render read it already; in-page switches write the
  // address (openView), so this only moves the screen when something else did.
  const appliedUrlView = useRef<LettersView | null | undefined>(undefined);
  useEffect(() => {
    const before = appliedUrlView.current;
    appliedUrlView.current = urlView;
    if (before === undefined || before === urlView) return;
    setView(urlView);
  }, [urlView]);
  // l11 (T8-Q511a): back from a top-up with a short message → its panel
  // (ShortMessagePanel puts the typed text back itself). l28 fix round 1 (M2):
  // only when the address names no view or the short message itself, and through
  // openView, so the address says short too.
  useToolDraft("communicate", () => {
    if (shortDraftApplies(params.get("type"), params.get("style"))) openView("short");
  });

  if (reserved === null) {
    return <p role="status" dir="rtl" className={`py-16 text-center text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>جارٍ التحقق…</p>;
  }
  if (view === "short") {
    return (
      <LettersFrame isDark={isDark} title={SHORT_STYLE.label} onBack={() => openView(reserved ? null : "menu")}>
        <ShortMessagePanel isDark={isDark} />
      </LettersFrame>
    );
  }
  if (reserved) return <ReservedOpinion isDark={isDark} onShort={() => openView("short")} />;
  return <LegalOpinionWorkspace view={view} openView={openView} />;
}

/** The reservation lock, and under it the short message when tool-status lets this account run it. */
function ReservedOpinion({ isDark, onShort }: { isDark: boolean; onShort: () => void }) {
  const shortUsable = useToolUsable("communicate");
  return (
    <>
      <ReservedLock />
      {shortUsable === true && (
        <div className="max-w-2xl mx-auto px-4 pb-16 -mt-6" dir="rtl">
          <button type="button" onClick={onShort}
            className={`w-full rounded-2xl border p-4 text-start transition-colors ${isDark ? "border-white/[0.08] bg-zinc-900 hover:border-[#C8A762]/40" : "border-slate-200 bg-white hover:border-[#0B3D2E]/30"}`}>
            <span className={`flex items-center gap-2 text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-800"}`}>
              <Envelope size={16} className="text-[#C8A762]" /> {SHORT_STYLE.label}
            </span>
            <span className={`mt-1 block text-[11px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{SHORT_STYLE.desc}</span>
          </button>
        </div>
      )}
    </>
  );
}

/** A letters view's frame: «الرأي الفصل · الخطابات والمراسلات», its title and the way back. */
function LettersFrame({ isDark, title, onBack, children }: { isDark: boolean; title: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div className={`p-5 md:p-7 max-w-5xl mx-auto space-y-5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`} dir="rtl">
      <div>
        <nav aria-label="مسار الصفحة" className={`flex items-center gap-1 text-[11px] mb-2 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
          <button type="button" onClick={onBack} className="hover:underline">الرأي الفصل</button>
          <CaretLeft size={10} />
          <span>{LETTERS_SECTION_TITLE_AR}</span>
        </nav>
        <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{title}</h1>
      </div>
      {children}
    </div>
  );
}

/**
 * «الخطابات والمراسلات»: the owner's three letter styles (the library-grounded
 * letter wizard) and the short message (communicate). On the type step under
 * the quick question, and on its own for a bare ?type=letter.
 */
function LettersSection({ isDark, onPick }: { isDark: boolean; onPick: (id: LetterStyleId) => void }) {
  return (
    <section aria-labelledby="letters-title" className="mb-6">
      <div className="flex items-center gap-2 mb-3">
        <Envelope size={16} weight="duotone" className="text-[#C8A762]" />
        <h2 id="letters-title" className={`text-[13px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-800"}`}>{LETTERS_SECTION_TITLE_AR}</h2>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {LETTER_STYLES.map((s) => (
          <button key={s.id} type="button" onClick={() => onPick(s.id)}
            className={`rounded-2xl border p-4 text-start transition-colors ${isDark ? "border-white/[0.06] bg-zinc-900 hover:border-[#C8A762]/40" : "border-slate-200 bg-white hover:border-[#0B3D2E]/30 shadow-sm"}`}>
            <span className={`block text-[13px] font-bold mb-1 ${isDark ? "text-white" : "text-zinc-900"}`}>{s.label}</span>
            <span className={`block text-[11px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{s.desc}</span>
            <span className={`mt-2 block text-[10px] font-bold ${s.tool === "communicate" ? (isDark ? "text-zinc-400" : "text-slate-500") : "text-[#C8A762]"}`}>
              {s.tool === "communicate" ? "رسالة موجزة فورية" : "توليد آلي فوري مستند إلى المكتبة · مراجعة الفريق اختيارية"}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function LegalOpinionWorkspace({ view, openView }: { view: LettersView | null; openView: (next: LettersView | null) => void }) {
  const { isDark } = useTheme();

  // State
  const [selectedType, setSelectedType] = useSessionState<OutputType | "">(OPINION_STEP_TOOL, "selectedType", "", { allowed: OPINION_TYPE_KEYS });
  const [currentStep, setCurrentStep] = useSessionState<StepKey>(OPINION_STEP_TOOL, "currentStep", "type", { allowed: OPINION_STEP_KEYS });
  const [topicArea, setTopicArea] = useSessionState(OPINION_STEP_TOOL, "topicArea", "");
  const [description, setDescription] = useSessionState(OPINION_STEP_TOOL, "description", "");
  const [question, setQuestion] = useSessionState(OPINION_STEP_TOOL, "question", "");
  const [searchDepth, setSearchDepth] = useSessionState<SearchDepth>(OPINION_STEP_TOOL, "searchDepth", "deep");
  // Settings state — Study
  // OP-1 (owner 20 Dec 2026): the classification card (type × stage × position) replaces the goal and the stage.
  const [studyClass, setStudyClass] = useSessionState<OpinionClassificationDraft>(OPINION_STEP_TOOL, "studyClass", EMPTY_OPINION_CLASSIFICATION);
  // Settings state — Memo
  const [memoStructure, setMemoStructure] = useSessionState(OPINION_STEP_TOOL, "memoStructure", { facts: true, legal: true, recommendation: true, attachments: false });
  const [memoDetailLevel, setMemoDetailLevel] = useSessionState<"brief" | "detailed" | "comprehensive">(OPINION_STEP_TOOL, "memoDetailLevel", "detailed");
  // Context state — Memo (Task C4: previously local useState inside
  // ContextMemo with no Props for either — both died the moment the user
  // chose them. Lifted here like every other shared field.)
  const [memoAudience, setMemoAudience] = useSessionState<MemoAudience>(OPINION_STEP_TOOL, "memoAudience", "judge");
  const [memoSide, setMemoSide] = useSessionState<LawyerSide>(OPINION_STEP_TOOL, "memoSide", "plaintiff");
  // Settings state — Research
  const [researchSources, setResearchSources] = useSessionState(OPINION_STEP_TOOL, "researchSources", { nzamy: true, laws: true, judgments: false, decrees: false });
  const [researchLimit, setResearchLimit] = useSessionState<"5" | "10" | "unlimited">(OPINION_STEP_TOOL, "researchLimit", "10");
  // Context state — Research (Task C4: previously local useState inside
  // ContextResearch, Props had none of them — all four died local.
  // kwInput stays local inside ContextResearch — transient input buffer,
  // not a value the order needs.)
  const [researchType, setResearchType] = useSessionState<ResearchType>(OPINION_STEP_TOOL, "researchType", "topic");
  const [compareWith, setCompareWith] = useSessionState(OPINION_STEP_TOOL, "compareWith", "النظام الإماراتي");
  const [keywords, setKeywords] = useSessionState<string[]>(OPINION_STEP_TOOL, "keywords", []);
  const [researchDirection, setResearchDirection] = useSessionState<ResearchDirection>(OPINION_STEP_TOOL, "researchDirection", "general");
  const [researchPosition, setResearchPosition] = useSessionState(OPINION_STEP_TOOL, "researchPosition", "");
  // Context state — Due Diligence (Task C4: previously local useState
  // inside ContextDueDiligence; Props exposed only description — every
  // other field died local, "files" worst of all since it captured
  // filenames only and discarded the File itself.)
  const [ddEntityType, setDdEntityType] = useSessionState<EntityType>(OPINION_STEP_TOOL, "ddEntityType", "company");
  const [ddEntityName, setDdEntityName] = useSessionState(OPINION_STEP_TOOL, "ddEntityName", "");
  const [ddExtraField, setDdExtraField] = useSessionState(OPINION_STEP_TOOL, "ddExtraField", "");
  const [ddGoal, setDdGoal] = useSessionState<DdGoal>(OPINION_STEP_TOOL, "ddGoal", "acquisition");
  const [ddSide, setDdSide] = useSessionState<DdSide>(OPINION_STEP_TOOL, "ddSide", "buyer");
  const [ddScope, setDdScope] = useSessionState<Record<string, boolean>>(OPINION_STEP_TOOL, "ddScope", DEFAULT_DD_SCOPE);
  // OP-4 (owner's prompt BIZ-02): the deal card; and his word that he may use the papers, given for the files as they are.
  const [ddDeal, setDdDeal] = useSessionState<DealFacts>(OPINION_STEP_TOOL, "ddDeal", EMPTY_DEAL);
  const [ddPermittedFiles, setDdPermittedFiles] = useState("");
  // Context state — Cross-Exam (Task C4: witnessRole/destroyGoal already
  // reached page.tsx baked into `description` as free text via
  // confirmReady(); crossExamReady additionally gates the shared "next"
  // button so a client can't skip cross-exam's own dynamic Q&A phases —
  // see ContextCrossExam's onReadyInfo prop).
  const [crossExamReady, setCrossExamReady] = useSessionState(OPINION_STEP_TOOL, "crossExamReady", false);
  const [crossExamWitnessRole, setCrossExamWitnessRole] = useSessionState(OPINION_STEP_TOOL, "crossExamWitnessRole", "");
  const [crossExamDestroyGoal, setCrossExamDestroyGoal] = useSessionState(OPINION_STEP_TOOL, "crossExamDestroyGoal", "");

  // Real file uploads (Task C4) — one shared instance across every
  // non-letter sub-flow, mirroring src/app/ai/wargaming/page.tsx. Only one
  // sub-flow is ever active at a time (selectedType is single-select), and
  // switching sub-flows clears whatever was attached — see clearFlowState().
  const {
    attachments, uploading, attachError, attachFiles, removeAttachment, clearAttachError,
  } = useOrderAttachments();

  // Mirrors ServiceRequestWizard.tsx's dismissBlocked (Task B1, item 13): an
  // attachment only lands in `attachments` after uploadAndRecord's await
  // resolves (useOrderAttachments.ts), so jumping away from the context step
  // mid-upload — via the progress bar's onStepClick, back to "type", then a
  // different service card — runs clearFlowState() and drops the file that
  // was still in flight. Blocks that escape route the same way canProceed()
  // below blocks "التالي".
  const dismissBlocked = uploading;

  // Submit-step state
  const [submitting, setSubmitting] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);

  // L12 (owner LIVE-F21 / NOTE-22): the consultation's automatic path. Kept at
  // page level so a paid result survives a step back and forth; a new type or
  // a new quick question clears it.
  const consultRun = useAiRun();
  // OP-1: the consultation and the letter are «staff» on prod (21 Dec 2026) — the automatic box,
  // its price and the words that promise it show only where the account may run them.
  const consultUsable = useToolUsable("legal-opinion-consult");
  const letterUsable = useToolUsable("legal-opinion-letter");
  // OP-2 (owner Q10-RS): the research's automatic path, as the consultation's.
  const researchRun = useAiRun();
  const researchUsable = useToolUsable("legal-research");
  // OP-3 (owner's study prompt): the study's automatic path; it reads the attached files too.
  const studyRun = useAiRun();
  const studyUsable = useToolUsable("legal-study");
  // OP-4: the due diligence's automatic path, the same way.
  const ddRun = useAiRun();
  const ddUsable = useToolUsable("due-diligence");
  // l11 (T8-Q511a): back from a top-up — the consultation's question on its
  // submit step; or the letter wizard (LetterWorkflow restores its own fields)
  useToolDraft("legal-opinion-consult", (d) => {
    const q = draftText(d, "description");
    if (!q) return;
    setSelectedType("consult");
    const area = draftText(d, "topicArea");
    if (area) setTopicArea(area);
    setDescription((cur) => cur || q);
    setCurrentStep("submit");
  });
  useToolDraft("legal-opinion-letter", (d) => {
    if (!draftText(d, "letterType")) return;
    setSelectedType("letter");
    setCurrentStep("context");
  });
  useToolDraft("legal-research", (d) => {
    const topic = draftText(d, "description");
    if (!topic) return;
    setSelectedType("research");
    setDescription((cur) => cur || topic);
    const type = RESEARCH_TYPE_OPTIONS.find((o) => o.id === draftText(d, "researchType"));
    if (type) setResearchType(type.id);
    if (draftText(d, "researchDirection") === "directed") setResearchDirection("directed");
    const position = draftText(d, "researchPosition");
    if (position) setResearchPosition((cur) => cur || position);
    setCurrentStep("submit");
  });
  useToolDraft("legal-study", (d) => {
    const subject = draftText(d, "description");
    if (!subject) return;
    setSelectedType("study");
    setDescription((cur) => cur || subject);
    const area = draftText(d, "topicArea");
    if (area) setTopicArea(area);
    const cls = asOpinionClassification({ caseType: draftText(d, "caseType"), stage: draftText(d, "stage"), position: draftText(d, "position") });
    // Incomplete, the card is where he goes on from.
    if (cls) setStudyClass({ caseType: cls.caseType, stage: cls.stage, position: cls.position });
    setCurrentStep(cls ? "submit" : "context");
  });
  useToolDraft("due-diligence", (d) => {
    const about = draftText(d, "description");
    if (!about) return;
    setSelectedType("due-diligence");
    setDescription((cur) => cur || about);
    const kept = Object.fromEntries(Object.keys(EMPTY_DEAL).map((k) => [k, draftText(d, k) ?? ""]));
    const deal = asDealFacts(kept);
    if (deal) setDdDeal(deal);
    const name = draftText(d, "entityName");
    if (name) setDdEntityName((cur) => cur || name);
    const entity = ENTITY_TYPES.find((e) => e.id === draftText(d, "entityType"));
    if (entity) setDdEntityType(entity.id);
    const goal = DD_GOALS.find((g) => g.id === draftText(d, "goal"));
    if (goal) setDdGoal(goal.id);
    const side = draftText(d, "side");
    if (side === "buyer" || side === "seller" || side === "investor") setDdSide(side);
    const areas = draftText(d, "scope")?.split(",");
    if (areas) setDdScope(Object.fromEntries(DD_SCOPE_ITEMS.map((i) => [i.id, areas.includes(i.id)])));
    setCurrentStep(deal && dealMissing(deal).length === 0 ? "submit" : "context");
  });
  const studyInput = studyRunInput({ classification: studyClass, areaLabel: LEGAL_AREA_LABELS[topicArea], description });
  const studyCheck = legalStudyInput(studyInput);
  const { ids: aiFileIds, skipped: aiSkipped } = splitAiReadable(attachments, AI_TEXT_FILES_ON);
  const ddInput = ddRunInput({
    deal: ddDeal, entityType: ENTITY_TYPES.find((e) => e.id === ddEntityType)?.label, entityName: ddEntityName,
    // The number belongs to a company or a deed: one typed before the kind changed is not sent.
    entityNumber: ENTITY_TYPES.find((e) => e.id === ddEntityType)?.extraField ? ddExtraField : "",
    goal: DD_GOALS.find((g) => g.id === ddGoal)?.label, side: DD_SIDE_LABELS[ddSide], scope: ddScope, description, unreadFiles: aiSkipped,
  });
  const ddCheck = dueDiligenceInput(ddInput);
  const researchInput = researchRunInput({
    researchType, description, keywords, sources: researchSources, limit: researchLimit, direction: researchDirection, position: researchPosition,
  });
  const researchCheck = legalResearchInput(researchInput);
  /** The paths this account gets from the AI at once; every other card is the team's order. */
  const writesItself = (id: OutputType) =>
    (id === "consult" && consultUsable === true) || (id === "letter" && letterUsable === true) || (id === "research" && researchUsable === true) || (id === "study" && studyUsable === true)
    || (id === "due-diligence" && ddUsable === true);
  /** The automatic search takes this request: the account may run it, and it is not a comparison. */
  const researchAutomatic = researchUsable === true && researchType !== "compare";
  const consultText = description.trim();
  const consultBlocked =
    consultText.length < LEGAL_OPINION_QUESTION_MIN ? `اكتب سؤالك ووقائعه في ${LEGAL_OPINION_QUESTION_MIN.toLocaleString("ar-SA")} حرفاً على الأقل.`
    : consultText.length > LEGAL_OPINION_QUESTION_MAX ? `السؤال أطول من ${LEGAL_OPINION_QUESTION_MAX.toLocaleString("ar-SA")} حرف — اختصره.`
    : null;

  const opConfig = OUTPUT_TYPES.find(o => o.id === selectedType);
  // For letter type, show dedicated letter UI
  const isLetterMode = selectedType === "letter" && currentStep !== "type";

  const steps = opConfig?.steps ?? ["type", "context", "processing", "result"];
  const ci = steps.indexOf(currentStep);

  const agents =
    opConfig?.depth === "quick" ? AGENTS_QUICK :
    opConfig?.depth === "comprehensive" ? AGENTS_COMPREHENSIVE :
    AGENTS_DEEP;

  const card = isDark
    ? "bg-zinc-900 border border-white/[0.06] rounded-2xl"
    : "bg-white border border-slate-200/70 rounded-2xl shadow-sm";

  // ─── Type-specific validators ────────────────────────────────────────────────
  // Tightened (Task C4, notes: "the wizard's own gates are looser than the
  // validator... close the gap"). validateLegalOpinionIntake requires
  // description >= 20 chars for every non-letter outputType; these used to
  // gate at > 10 (or, for due-diligence, not at all), which let a client
  // click through every step and only discover the real minimum at submit.
  function canProceed() {
    // Task B1, item 13: an in-flight upload has not yet reached `attachments`
    // (useOrderAttachments.ts resolves it only after the upload settles), so
    // letting "التالي" advance mid-upload silently ships an order missing the
    // file. Mirrors ServiceRequestWizard.tsx's canProceed().
    if (uploading) return false;
    if (currentStep === "type") return !!selectedType;
    if (currentStep === "context") {
      if (selectedType === "consult") return description.trim().length >= 20;
      if (selectedType === "study") return description.trim().length >= 20 && asOpinionClassification(studyClass) !== null;
      if (selectedType === "legal-memo") return description.trim().length >= 20;
      if (selectedType === "research") return description.trim().length >= 20 && (researchDirection === "general" || researchPosition.trim() !== "");
      if (selectedType === "due-diligence") return description.trim().length >= 20;
      // Already stricter than the validator (>50 vs >=20) — left as-is, per
      // the controller notes. crossExamReady additionally guards against
      // skipping ContextCrossExam's own witness-role/destroy-goal/dynamic-Q&A
      // phases: without it, pasting >50 chars of testimony and clicking this
      // shared "next" button (visible throughout every internal phase) would
      // let a client reach submit before confirmReady() ever composed the
      // structured block the brief calls "the best-wired" part of this task.
      if (selectedType === "cross-exam") return crossExamReady && description.trim().length > 50;
      return true;
    }
    return true;
  }

  const next = useCallback(() => {
    if (ci >= steps.length - 1) return;
    setCurrentStep(steps[ci + 1]);
  }, [ci, steps]);

  const prev = () => {
    if (ci <= 0) return;
    setCurrentStep(steps[ci - 1]);
  };

  // Resets every field specific to the currently-selected sub-flow —
  // description/topicArea/question/settings/attachments — used both by the
  // full-page reset() and by the type-picker (Task C4): without the latter,
  // a client who fills in e.g. study's attachments and fields, then goes
  // back and picks consult instead, would have all of that ride along
  // invisibly into an order that never asked for it.
  function clearFlowState() {
    setDescription("");
    setTopicArea("");
    setQuestion("");
    setStudyClass(EMPTY_OPINION_CLASSIFICATION);
    setMemoStructure({ facts: true, legal: true, recommendation: true, attachments: false });
    setMemoDetailLevel("detailed");
    setMemoAudience("judge");
    setMemoSide("plaintiff");
    setResearchSources({ nzamy: true, laws: true, judgments: false, decrees: false });
    setResearchLimit("10");
    setResearchType("topic");
    setCompareWith("النظام الإماراتي");
    setKeywords([]);
    setResearchDirection("general");
    setResearchPosition("");
    setDdEntityType("company");
    setDdEntityName("");
    setDdExtraField("");
    setDdGoal("acquisition");
    setDdSide("buyer");
    setDdScope(DEFAULT_DD_SCOPE);
    setDdDeal(EMPTY_DEAL);
    setDdPermittedFiles("");
    setCrossExamReady(false);
    setCrossExamWitnessRole("");
    setCrossExamDestroyGoal("");
    setSubmitErrors([]);
    clearAttachError();
    attachments.forEach(a => removeAttachment(a.documentId));
    consultRun.reset();
    researchRun.reset();
    studyRun.reset();
    ddRun.reset();
  }

  const reset = () => {
    setSelectedType("");
    setCurrentStep("type");
    clearFlowState();
  };

  // ─── Order title / recap / intake (Task C4) ────────────────────────────────
  // The admin queue's list row renders only the order's title, requester and
  // date — metadata.intake.outputType is visible only after opening
  // "التفاصيل" — so the title itself must name the sub-flow, not just the
  // service.
  function buildOrderTitle(): string {
    const opTitle = opConfig?.title ?? "الرأي الفصل";
    let subject = "";
    if (selectedType === "consult") subject = LEGAL_AREA_LABELS[topicArea] ?? "";
    else if (selectedType === "study") subject = LEGAL_AREA_LABELS[topicArea] || opConfig?.title || "";
    else if (selectedType === "legal-memo") subject = AUDIENCE_OPTIONS.find(a => a.id === memoAudience)?.label ?? "";
    else if (selectedType === "research") subject = RESEARCH_TYPE_OPTIONS.find(r => r.id === researchType)?.label ?? "";
    else if (selectedType === "due-diligence") subject = ddEntityName || ENTITY_TYPES.find(e => e.id === ddEntityType)?.label || "";
    else if (selectedType === "cross-exam") subject = crossExamWitnessRole || "";
    return subject ? `${opTitle} — ${subject}` : opTitle;
  }

  function buildSettings(): Record<string, unknown> | undefined {
    if (selectedType === "study") {
      return { searchDepth, classification: asOpinionClassification(studyClass) };
    }
    if (selectedType === "legal-memo") {
      return { searchDepth, memoStructure, memoDetailLevel, audience: memoAudience, side: memoSide };
    }
    if (selectedType === "research") {
      // searchDepth deliberately omitted — SettingsStep's depth card only
      // renders for study/legal-memo, so a research client never sees or
      // chooses it; shipping the untouched default would misrepresent it
      // as a real choice.
      return {
        researchType,
        ...(researchType === "compare" ? { compareWith } : {}),
        researchDirection,
        ...(researchDirection === "directed" ? { researchPosition: researchPosition.trim() } : {}),
        keywords, researchSources, researchLimit,
      };
    }
    if (selectedType === "due-diligence") {
      // searchDepth omitted for the same reason — due-diligence never had a
      // settings step at all.
      return {
        entityType: ddEntityType, entityName: ddEntityName, extraField: ddExtraField,
        goal: ddGoal, side: ddSide, scope: ddScope,
        ...(dealForOrder(ddDeal) ? { deal: dealForOrder(ddDeal) } : {}),
      };
    }
    if (selectedType === "cross-exam" && (crossExamWitnessRole || crossExamDestroyGoal)) {
      // Genuinely selected by the user in ContextCrossExam — already baked
      // into `description` as free text; also surfaced here structurally so
      // an admin doesn't have to parse them back out of the composed block.
      return { witnessRole: crossExamWitnessRole, destroyGoal: crossExamDestroyGoal };
    }
    return undefined;
  }

  function buildIntake(): Record<string, unknown> {
    const settings = buildSettings();
    return {
      schemaVersion: 1,
      service: "legal_opinion",
      outputType: OUTPUT_TYPE_TO_STORED[selectedType as OutputType],
      ...(topicArea ? { topicArea } : {}),
      description,
      ...(selectedType === "legal-memo" && question.trim() ? { question: question.trim() } : {}),
      ...(settings ? { settings } : {}),
      attachments,
    };
  }

  function buildRecapRows(): RecapRow[] {
    if (selectedType === "consult") {
      return [{ label: "المجال القانوني", value: LEGAL_AREA_LABELS[topicArea] ?? "غير محدد" }];
    }
    if (selectedType === "study") {
      const cls = asOpinionClassification(studyClass);
      return [
        ...(cls ? classificationRows(cls) : []),
        { label: "المجال القانوني", value: LEGAL_AREA_LABELS[topicArea] ?? "غير محدد" },
        { label: "عمق البحث", value: DEPTH_LABELS[searchDepth] },
      ];
    }
    if (selectedType === "legal-memo") {
      return [
        { label: "موجَّه إلى", value: AUDIENCE_OPTIONS.find(a => a.id === memoAudience)?.label ?? "" },
        { label: "موقف المحامي", value: MEMO_SIDE_LABELS[memoSide] },
        { label: "عمق البحث", value: DEPTH_LABELS[searchDepth] },
        { label: "درجة التفصيل", value: DETAIL_LABELS[memoDetailLevel] },
        ...(question.trim() ? [{ label: "سؤال محدد", value: question.trim() }] : []),
      ];
    }
    if (selectedType === "research") {
      const sourceLabels = Object.entries(researchSources).filter(([, v]) => v).map(([k]) => RESEARCH_SOURCE_LABELS[k]).join("، ");
      return [
        { label: "نوع البحث", value: RESEARCH_TYPE_OPTIONS.find(r => r.id === researchType)?.label ?? "" },
        ...(researchType === "compare" ? [{ label: "مقارنة مع", value: compareWith }] : []),
        { label: "اتجاه البحث", value: RESEARCH_DIRECTION_OPTIONS.find((o) => o.id === researchDirection)?.label ?? "" },
        ...(researchDirection === "directed" ? [{ label: "الموقف", value: researchPosition.trim() }] : []),
        ...(keywords.length ? [{ label: "كلمات مفتاحية", value: keywords.join("، ") }] : []),
        { label: "مصادر البحث", value: sourceLabels || "—" },
        { label: "حد النتائج", value: RESEARCH_LIMIT_LABELS[researchLimit] },
      ];
    }
    if (selectedType === "due-diligence") {
      const scopeLabels = DD_SCOPE_ITEMS.filter(i => ddScope[i.id]).map(i => i.label).join("، ");
      const entity = ENTITY_TYPES.find(e => e.id === ddEntityType);
      return [
        { label: "نوع الكيان", value: entity?.label ?? "" },
        ...(ddEntityName ? [{ label: "اسم الكيان", value: ddEntityName }] : []),
        ...(ddExtraField ? [{ label: entity?.extraField ?? "معلومة إضافية", value: ddExtraField }] : []),
        { label: "هدف الفحص", value: DD_GOALS.find(g => g.id === ddGoal)?.label ?? "" },
        { label: "جانبك", value: DD_SIDE_LABELS[ddSide] },
        ...dealRows(ddDeal),
        { label: "محاور الفحص", value: scopeLabels || "—" },
      ];
    }
    if (selectedType === "cross-exam") {
      return [
        { label: "صفة الشاهد", value: crossExamWitnessRole || "—" },
        { label: "هدف الاستجواب", value: crossExamDestroyGoal || "—" },
      ];
    }
    return [];
  }

  // Model: useDraftState.submitOrder() / wargaming page.tsx's submitOrder() —
  // build intake → validateLegalOpinionIntake → Arabic errors on failure →
  // read profiles(display_name, phone, email) → createServiceOrder → redirect.
  // That profile read is load-bearing: the n8n WhatsApp notification
  // addresses requester.phone.
  async function submitOrder() {
    // Completes the same guard as canProceed()/dismissBlocked above (Task B1,
    // item 13) at the one remaining entry point: SubmitStep does not receive
    // `uploading` today, so its own button has no visual disabled state to
    // match ServiceRequestWizard.tsx's `disabled={submitting || uploading}` —
    // this stops the order from being created out from under an attachment
    // still in flight regardless of how submitOrder() gets called.
    if (uploading) return;
    setSubmitErrors([]);
    const intake = buildIntake();
    const check = validateLegalOpinionIntake(intake);
    if (!check.ok) { setSubmitErrors(check.errors); return; }

    setSubmitting(true);
    try {
      const supabase = createBrowserClient();
      const { data: { user } } = await supabase.auth.getUser();
      const { data: profile } = user
        ? await supabase.from("profiles").select("display_name, phone, email").eq("id", user.id).single()
        : { data: null };

      const order = await createServiceOrder({
        service: "legal_opinion",
        title: buildOrderTitle(),
        description: description.slice(0, 200),
        intake: check.value as unknown as Record<string, unknown>,
        attachments,
        requester: {
          name: profile?.display_name ?? undefined,
          phone: profile?.phone ?? undefined,
          email: profile?.email ?? undefined,
        },
      });
      window.location.href = `/ai/orders/${order.id}`;
    } catch (err) {
      setSubmitErrors([submitErrorMessageAr(err)]);
    } finally {
      setSubmitting(false);
    }
  }

  /** The guide's example: into the question box on the first step, the facts after it; never sent. */
  function fillOpinion(text: string) {
    if (currentStep === "type") { setQuestion(text); return; }
    setDescription(text);
    if (currentStep === "submit" && !consultRun.busy && !researchRun.busy && !studyRun.busy && !ddRun.busy) setCurrentStep("context");
  }

  // l28 item B (owner ٩): a letters view the address asked for — the four
  // options on their own («menu»), or one letter style's wizard on its type.
  // (The short message is drawn by LegalOpinionRoute, outside the reservation.)
  if (view && view !== "short") {
    const style = LETTER_STYLES.find((s) => s.id === view);
    const leave = () => { setSelectedType(""); setCurrentStep("type"); openView(null); };
    return (
      <LettersFrame isDark={isDark} title={style ? style.label : LETTERS_SECTION_TITLE_AR} onBack={leave}>
        {style ? (
          <LetterWorkflow key={style.id} isDark={isDark} card={card} initialType={style.letterType ?? undefined} onBack={leave} />
        ) : (
          <LettersSection isDark={isDark} onPick={(id) => openView(id)} />
        )}
      </LettersFrame>
    );
  }

  return (
    <div className={`p-5 md:p-7 max-w-4xl mx-auto space-y-5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`} dir="rtl">

      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <div className="w-9 h-9 rounded-xl bg-[#C8A762]/10 flex items-center justify-center">
            <Brain size={18} weight="duotone" className="text-[#C8A762]" />
          </div>
          <div>
            <h1 className={`text-lg font-bold leading-none ${isDark ? "text-white" : "text-zinc-900"}`}>
              الرأي الفصل
            </h1>
            <p className={`text-[10px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>Al-Ra&apos;y Al-Fasl · رأي · بحث · دراسة · عناية واجبة</p>
          </div>
        </div>
        {/* "MULTI-AGENT" / "٥ نماذج AI" badges and the "متعدد المصادر
            ومتعدد الوكلاء" (multi-source, multi-agent) phrase removed
            (Task C4 fix pass) — they asserted an automated multi-agent
            pipeline that never ran. L12: the consultation and the letter
            now have a real automatic path; the other five types are still
            the team's order, and the line below says which is which. */}
        <p className={`text-[12px] mt-1 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
          استشارات · دراسات · مذكرات رأي · بحث قانوني متخصص · عناية واجبة
        </p>
        <p className={`text-[11px] mt-1 leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
          {writesItself("research") || writesItself("study") || writesItself("due-diligence")
            ? `يكتب الذكاء الاصطناعي فوراً: ${AUTOMATIC_PATHS.filter(([id]) => writesItself(id)).map(([, name]) => name).join("، ")}. ومراجعة الفريق لها طلب منفصل اختياري، وبقية المسارات طلبات يعدّها فريق نظامي.`
            : consultUsable === false && letterUsable === false
              ? "كل المسارات هنا طلبات يعدّها فريق نظامي؛ الاستشارة والخطاب الآليان غير متاحين لحسابك بعد."
              : "الاستشارة والخطاب يكتبهما الذكاء الاصطناعي فوراً، ومراجعة الفريق لهما طلب منفصل اختياري. بقية المسارات طلبات يعدّها فريق نظامي."}
        </p>
      </div>

      {!isLetterMode && (
        <HowToUseGuide guide="legal-opinion" value={currentStep === "type" ? question : description} onFill={fillOpinion} />
      )}

      {/* OWN18-04: the points bar from the first screen. The AI step has its own with the exact cost
          (a founder credit may pay), so has the letter; a path the team writes has no price in points. */}
      {!isLetterMode && selectedType === "research" && researchAutomatic ? (
        currentStep !== "submit" && <AiPointsBar tool="legal-research" showCost="later" recheck={researchRun.phase} />
      ) : !isLetterMode && selectedType === "study" && studyUsable === true ? (
        currentStep !== "submit" && <AiPointsBar tool="legal-study" showCost="later" recheck={studyRun.phase} />
      ) : !isLetterMode && selectedType === "due-diligence" && ddUsable === true ? (
        currentStep !== "submit" && <AiPointsBar tool="due-diligence" showCost="later" recheck={ddRun.phase} />
      ) : !isLetterMode && consultUsable === true && !(currentStep === "submit" && selectedType === "consult") && (
        <AiPointsBar
          tool="legal-opinion-consult"
          showCost={selectedType === "" || selectedType === "consult" ? "later" : false}
          recheck={consultRun.phase}
        />
      )}

      {/* Progress */}
      {currentStep !== "type" && !isLetterMode && (
        <div className={`${card} p-4`}>
          <StepProgress steps={steps} currentStep={currentStep} isDark={isDark} onStepClick={dismissBlocked ? undefined : setCurrentStep} />
        </div>
      )}

      {/* ── LETTER MODE ── */}
      {isLetterMode && (
        <LetterWorkflow
          isDark={isDark}
          card={card}
          onBack={() => { setSelectedType(""); setCurrentStep("type"); }}
        />
      )}

      {/* ── STEP: TYPE ── */}
      <AnimatePresence mode="wait">
        {currentStep === "type" && (
          <motion.div key="step-type" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>

            {/* Quick Chat Input */}
            <div className={`mb-6 p-4 rounded-2xl border flex flex-col gap-3 transition-colors ${
              isDark ? "border-white/[0.08] bg-zinc-900/50 focus-within:border-[#C8A762]/50 focus-within:bg-zinc-900"
                     : "border-slate-200 bg-white shadow-sm focus-within:border-[#C8A762]/50"
            }`}>
              <div className="flex items-center gap-2">
                <Lightning size={16} weight="fill" className="text-[#C8A762]" />
                <span className={`text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>استشارة سريعة المباشرة</span>
              </div>
              <textarea
                value={question}
                onChange={e => setQuestion(e.target.value)}
                placeholder="اسأل المستشار القانوني باختصار هنا..."
                className={`w-full bg-transparent resize-none outline-none text-[13px] h-12 py-1 ${
                  isDark ? "text-white placeholder:text-zinc-600" : "text-slate-800 placeholder:text-slate-400"
                }`}
              />
              <div className="flex justify-between items-center">
                <p className={`text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                  {question.length} حرف {question.length > 0 && question.length < 20 && "— أضف مزيداً من التفاصيل (٢٠ حرفاً على الأقل)"}
                </p>
                <div className="flex items-center gap-2">
                  <VoiceInput onTranscript={(t) => setQuestion(prev => prev ? prev + " " + t : t)} className="h-8" />
                  <button
                    disabled={question.trim().length < 20}
                    onClick={() => {
                      // Task C4: no longer hardcodes topicArea="أخرى" — the
                      // client never picked a topic here, so the order must
                      // not silently claim they did. Lands directly on the
                      // real submit step (the fake processing/result theatre
                      // is gone); the ≥20-char gate above replaces the old
                      // inline 2200ms fake-processing timer.
                      //
                      // setTopicArea("") is required, not redundant: the
                      // type-picker's own reset (clearFlowState()) only runs
                      // when selectedType actually changes. If the client
                      // had already picked "consult" via the type picker,
                      // tapped a topic-area pill, backed out to the type
                      // step without submitting, and then sent a question
                      // through this box instead, selectedType would still
                      // read "consult" — leaving that abandoned pill's value
                      // in topicArea for buildIntake() to ship as if the
                      // client had chosen it here (review finding, C4 fix).
                      setSelectedType("consult");
                      setTopicArea("");
                      setDescription(question);
                      setCurrentStep("submit");
                      // L12: the box leads to the automatic consultation; a
                      // result for an earlier question must not sit under this one.
                      consultRun.reset();
                    }}
                    className={`px-4 py-2 rounded-xl text-[11px] font-bold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328] disabled:opacity-50 transition-colors flex items-center gap-2`}>
                    متابعة
                    <ArrowSquareOut size={12} weight="bold" />
                  </button>
                </div>
              </div>
            </div>

            {/* l28 item B (owner ٩): «الخطابات والمراسلات» replaces the letter
                card below (OUTPUT_TYPES keeps «letter»: a kept step, a draft
                and the stored outputType still use it). */}
            <LettersSection isDark={isDark} onPick={(id) => openView(id)} />

            <div className="flex items-center gap-4 mb-4">
              <div className={`flex-1 h-px ${isDark ? "bg-white/[0.06]" : "bg-slate-200"}`} />
              <p className={`text-[10px] font-black uppercase tracking-wider flex-shrink-0 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                أو اختر مساراً متخصصاً
              </p>
              <div className={`flex-1 h-px ${isDark ? "bg-white/[0.06]" : "bg-slate-200"}`} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {OUTPUT_TYPES.filter((ot) => ot.id !== "letter").map((ot, i) => {
                const isSelected = selectedType === ot.id;
                return (
                  <motion.button key={ot.id} whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      // Task C4: switching sub-flows clears every field
                      // specific to the previous one (and any attachments)
                      // so nothing collected under the old type rides along
                      // invisibly into an order for the new one.
                      if (selectedType !== ot.id) clearFlowState();
                      setSelectedType(ot.id);
                    }}
                    initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
                    className={`rounded-2xl border p-4 text-start transition-all ${
                      isSelected
                        ? isDark ? `${ot.border} ${ot.bg}` : `${ot.border} ${ot.bg}`
                        : isDark ? "border-white/[0.06] bg-zinc-900 hover:border-white/[0.12]"
                                 : "border-slate-200 bg-white hover:border-slate-300 shadow-sm"
                    }`}>
                    <div className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl ${ot.bg}`}>
                      <ot.icon size={20} weight="duotone" className={ot.color} />
                    </div>
                    <h3 className={`font-bold text-[13px] mb-0.5 ${isDark ? "text-white" : "text-zinc-900"}`}>{ot.title}</h3>
                    <p className={`text-[11px] leading-relaxed mb-2 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>{ot.desc}</p>
                    <div className="flex items-center justify-between">
                      <span className={`text-[9px] rounded-full px-2 py-0.5 ${isDark ? "bg-zinc-800 text-zinc-500" : "bg-slate-100 text-slate-400"}`}>{ot.audience}</span>
                    </div>
                    {/* L12: which path each card is, in plain words. */}
                    <p className={`mt-2 text-[10px] font-bold ${
                      writesItself(ot.id) ? "text-[#C8A762]" : isDark ? "text-zinc-500" : "text-slate-500"
                    }`}>
                      {writesItself(ot.id) ? "توليد آلي فوري · مراجعة الفريق اختيارية" : "طلب يعدّه فريق نظامي"}
                    </p>
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        )}

        {/* ── STEP: CONTEXT (type-specific) ── */}
        {currentStep === "context" && (
          <motion.div key="step-context" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-4">
            <AnimatePresence mode="wait">
              {selectedType === "consult" && (
                <ContextConsult
                  key="ctx-consult"
                  topicArea={topicArea} setTopicArea={setTopicArea}
                  description={description} setDescription={setDescription}
                  isDark={isDark} card={card}
                />
              )}
              {selectedType === "study" && (
                <ContextStudy
                  key="ctx-study"
                  topicArea={topicArea} setTopicArea={setTopicArea}
                  description={description} setDescription={setDescription}
                  classification={studyClass} setClassification={setStudyClass}
                  automatic={studyUsable === true} isDark={isDark} card={card}
                  attachments={attachments} uploading={uploading} attachError={attachError}
                  attachFiles={attachFiles} removeAttachment={removeAttachment}
                />
              )}
              {selectedType === "legal-memo" && (
                <ContextMemo
                  key="ctx-memo"
                  topicArea={topicArea} setTopicArea={setTopicArea}
                  description={description} setDescription={setDescription}
                  question={question} setQuestion={setQuestion}
                  audience={memoAudience} setAudience={setMemoAudience}
                  side={memoSide} setSide={setMemoSide}
                  isDark={isDark} card={card}
                />
              )}
              {selectedType === "research" && (
                <ContextResearch
                  key="ctx-research"
                  description={description} setDescription={setDescription}
                  researchType={researchType} setResearchType={setResearchType}
                  compareWith={compareWith} setCompareWith={setCompareWith}
                  keywords={keywords} setKeywords={setKeywords}
                  direction={researchDirection} setDirection={setResearchDirection}
                  position={researchPosition} setPosition={setResearchPosition}
                  isDark={isDark} card={card}
                />
              )}
              {selectedType === "due-diligence" && (
                <ContextDueDiligence
                  key="ctx-dd"
                  description={description} setDescription={setDescription}
                  entityType={ddEntityType} setEntityType={setDdEntityType}
                  entityName={ddEntityName} setEntityName={setDdEntityName}
                  extraFieldVal={ddExtraField} setExtraFieldVal={setDdExtraField}
                  goal={ddGoal} setGoal={setDdGoal}
                  side={ddSide} setSide={setDdSide}
                  scope={ddScope} setScope={setDdScope}
                  deal={ddDeal} setDeal={setDdDeal} automatic={ddUsable === true}
                  isDark={isDark} card={card}
                  attachments={attachments} uploading={uploading} attachError={attachError}
                  attachFiles={attachFiles} removeAttachment={removeAttachment}
                />
              )}
              {selectedType === "cross-exam" && (
                <ContextCrossExam
                  key="ctx-cross-exam"
                  description={description} setDescription={setDescription}
                  isDark={isDark} card={card}
                  attachments={attachments} uploading={uploading} attachError={attachError}
                  attachFiles={attachFiles} removeAttachment={removeAttachment}
                  onReadyInfo={({ witnessRole, destroyGoal }) => {
                    setCrossExamReady(true);
                    setCrossExamWitnessRole(witnessRole);
                    setCrossExamDestroyGoal(destroyGoal);
                  }}
                />
              )}
            </AnimatePresence>
          </motion.div>
        )}

        {/* ── STEP: SETTINGS (type-specific) ── */}
        {currentStep === "settings" && (
          <motion.div key="step-settings" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
            <SettingsStep
              isDark={isDark} card={card}
              selectedType={selectedType}
              agents={agents}
              searchDepth={searchDepth} setSearchDepth={setSearchDepth}
              memoStructure={memoStructure} setMemoStructure={setMemoStructure}
              memoDetailLevel={memoDetailLevel} setMemoDetailLevel={setMemoDetailLevel}
              researchSources={researchSources} setResearchSources={setResearchSources}
              researchLimit={researchLimit} setResearchLimit={setResearchLimit}
              researchAutomatic={researchAutomatic}
              studyAutomatic={studyUsable === true}
            />
          </motion.div>
        )}

        {/* ── STEP: PROCESSING ── */}
        {/* HIDDEN, not deleted (Task C4) — "processing" no longer appears in
            any OUTPUT_TYPES[].steps array, so no live code path ever sets
            currentStep to it any more. Kept for when real AI processing
            lands. */}
        {currentStep === "processing" && (
          <motion.div key="step-processing" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
            <div className={`${card} p-5`}>
              <ProcessingView agents={agents} isDark={isDark} />
            </div>
          </motion.div>
        )}

        {/* ── STEP: RESULT ── unmounted (P0-4, batch l12): ResultView,
            CrossExamResultView and StudyDocumentEditor printed MOCK_RESULT and
            fixed question lists, and no path ever set currentStep to "result".
            The files stay on disk (owner decision ٤: no deletion of source
            before its own decision); nothing imports them, so they leave the
            bundle. The live consultation result is AiOpinionPanel below. */}

        {/* ── STEP: SUBMIT ── */}
        {/* The real replacement for processing/result — the request becomes
            an order a human admin fulfils by hand (Task C4). Every row in
            SubmitStep's recap is a read-only view of a value already
            collected earlier and included verbatim in buildIntake() above —
            not a control whose value fails to reach the order. */}
        {currentStep === "submit" && (
          <motion.div key="step-submit" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-4">
            {/* L12: the consultation's automatic path first; the team order
                below it is separate and optional (owner NOTE-22). */}
            {selectedType === "consult" && consultUsable === false && (
              <p role="note" className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                الاستشارة الآلية غير متاحة لحسابك بعد — يمكنك طلبها من فريق نظامي أدناه.
              </p>
            )}
            {selectedType === "consult" && consultUsable === true && (
              <>
                <AiOpinionPanel
                  kind="consult"
                  run={consultRun}
                  input={consultRunInput(LEGAL_AREA_LABELS[topicArea], description)}
                  draftState={{ topicArea, description }}
                  blocked={consultBlocked}
                  price={LEGAL_CONSULT_PRICE}
                  isDark={isDark} card={card}
                />
                <TeamOrderDivider isDark={isDark} />
              </>
            )}
            {/* OP-2: the same for the research; a comparison is the team's alone, and the page says why. */}
            {selectedType === "research" && researchUsable === true && researchType === "compare" && (
              <p role="note" className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{COMPARE_NOT_RUN_AR}</p>
            )}
            {selectedType === "research" && researchAutomatic && (
              <>
                <AiOpinionPanel
                  kind="research"
                  run={researchRun}
                  input={researchInput}
                  draftState={{ description, researchType, researchDirection, researchPosition }}
                  blocked={researchCheck.ok ? null : researchCheck.error}
                  price={LEGAL_RESEARCH_PRICE}
                  onStudy={studyUsable === true ? () => { setSelectedType("study"); setCurrentStep("context"); } : undefined}
                  isDark={isDark} card={card}
                />
                <TeamOrderDivider isDark={isDark} />
              </>
            )}
            {/* OP-3: the same for the study, with the classification and the attached files. */}
            {selectedType === "study" && studyUsable === true && (
              <>
                <AiOpinionPanel
                  kind="study"
                  run={studyRun}
                  input={studyInput}
                  draftState={{ description, topicArea, ...studyClass }}
                  fileIds={aiFileIds}
                  skippedFiles={aiSkipped}
                  blocked={studyCheck.ok ? null : studyCheck.error}
                  price={LEGAL_STUDY_PRICE}
                  isDark={isDark} card={card}
                />
                <TeamOrderDivider isDark={isDark} />
              </>
            )}
            {/* OP-4: the same for the due diligence; no paper is sent before the user says he may use them. */}
            {selectedType === "due-diligence" && ddUsable === true && (
              <>
                <AiOpinionPanel
                  kind="diligence"
                  run={ddRun}
                  input={ddInput}
                  draftState={{
                    description, entityName: ddEntityName, entityType: ddEntityType, goal: ddGoal, side: ddSide,
                    scope: DD_SCOPE_ITEMS.filter((i) => ddScope[i.id]).map((i) => i.id).join(","), ...ddDeal,
                  }}
                  fileIds={aiFileIds}
                  skippedFiles={aiSkipped}
                  filesPermission={{ given: ddPermittedFiles === aiFileIds.join(), onChange: (given) => setDdPermittedFiles(given ? aiFileIds.join() : "") }}
                  blocked={ddCheck.ok ? null : ddCheck.error}
                  price={DUE_DILIGENCE_PRICE}
                  isDark={isDark} card={card}
                />
                <TeamOrderDivider isDark={isDark} />
              </>
            )}
            <SubmitStep
              isDark={isDark} card={card}
              heading={selectedType === "consult" ? (consultUsable === true ? "طلب الاستشارة من فريق نظامي (اختياري)" : "طلب الاستشارة من فريق نظامي") : selectedType === "research" && researchAutomatic ? "طلب البحث من فريق نظامي (اختياري)" : selectedType === "study" && studyUsable === true ? "طلب الدراسة من فريق نظامي (اختياري)" : selectedType === "due-diligence" && ddUsable === true ? "طلب تقرير العناية الواجبة من فريق نظامي (اختياري)" : undefined}
              title={opConfig?.title ?? "الطلب"}
              recapRows={buildRecapRows()}
              description={description}
              descriptionLabel={selectedType === "cross-exam" ? "نص الاستجواب المُركّب" : "الوصف"}
              attachments={attachments}
              submitting={submitting}
              submitErrors={submitErrors}
              onBack={() => {
                setSubmitErrors([]);
                const backTo = steps[steps.indexOf("submit") - 1];
                setCurrentStep(backTo ?? "context");
              }}
              onSubmit={submitOrder}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Navigation — hidden in letter mode (letter has its own nav) and on
          the submit step (SubmitStep has its own back/submit buttons) */}
      {currentStep !== "processing" && currentStep !== "result" && currentStep !== "submit" && !isLetterMode && (
        <div className="space-y-2 pt-1">
          {/* Same wording and same trigger as ServiceRequestWizard.tsx's
              upload-in-progress notice (Task B1, item 13). */}
          {uploading && (
            <p className={`text-[11px] font-bold ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
              انتظر انتهاء رفع الملفات قبل المتابعة حتى لا يُرسَل الطلب ناقص المرفقات.
            </p>
          )}
          <div className="flex items-center justify-between">
            <button onClick={prev} disabled={ci === 0 || dismissBlocked}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-[12px] font-semibold border transition-colors disabled:opacity-30 ${isDark ? "border-white/[0.07] bg-zinc-800 text-zinc-300" : "border-slate-200 bg-white text-slate-600"}`}>
              <ArrowRight size={13} /> السابق
            </button>
          {ci < steps.length - 1 && (
            <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.97 }}
              onClick={next} disabled={!canProceed()}
              className="flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-6 py-2.5 text-[12px] font-bold text-white disabled:opacity-40">
              {steps[ci + 1] === "submit" ? (
                <><Sparkle size={13} weight="fill" />{selectedType === "consult" ? "التالي: الاستشارة الآلية أو طلب الفريق" : selectedType === "research" && researchAutomatic ? "التالي: البحث الآلي أو طلب الفريق" : selectedType === "study" && studyUsable === true ? "التالي: الدراسة الآلية أو طلب الفريق" : selectedType === "due-diligence" && ddUsable === true ? "التالي: المذكرة الآلية أو طلب الفريق" : "مراجعة الطلب وإرساله"}</>
              ) : (
                <>التالي <ArrowLeft size={13} /></>
              )}
            </motion.button>
          )}
          </div>
        </div>
      )}
    </div>
  );
}
