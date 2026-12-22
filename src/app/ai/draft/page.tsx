"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { Check, ArrowRight, ArrowLeft } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useDraftState } from "@/hooks/useDraftState";
import { CLIENT_VISIBLE_STEPS, caseStepLabel } from "@/components/draft/draftConstants";
import { DraftPreStep } from "@/components/draft/DraftPreStep";
import { StepIdentify }  from "@/components/draft/steps/StepIdentify";
import { StepCase }      from "@/components/draft/steps/StepCase";
import { StepSubmit }    from "@/components/draft/steps/StepSubmit";
import { StepAiDraft }   from "@/components/draft/steps/StepAiDraft";
import { useUser } from "@/hooks/useUser";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { useToolDraft } from "@/hooks/useToolDraft";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useSessionState } from "@/hooks/useSessionState";
import SayeghV2Studio from "@/components/ai/sayegh/SayeghV2Studio";
import { draftPartyNames } from "@/lib/services/orderIntake";
import { sayeghV2StudioShown } from "@/components/ai/sayegh/sayeghV2View";
import { STAGED_PAGE } from "@/lib/ai/sayeghStaged";
import { draftChoice, draftText } from "@/lib/payments/topUpDraft";
import { draftKindFromMemo } from "@/lib/ai/draftKinds";
import { AI_TOOLS } from "@/lib/ai/tools";
import { toolRoleRefusal } from "@/lib/ai/aiToolsConfig";
import { libraryToolRefusal } from "@/lib/ai/libraryToolRefusal";
import LibraryToolRefusalNote from "@/components/ai/LibraryToolRefusalNote";
import { CONSULTANT_BLOCKED_MESSAGE } from "@/lib/auth/practiceKind";
import AiPointsBar from "@/components/ai/AiPointsBar";
import HowToUseGuide from "@/components/ai/HowToUseGuide";
import { canSeeLawyerTools } from "@/lib/ai/lawyerOnlyTools";
import BriefReviewTab from "./_BriefReviewTab";
import AILoading from "../loading";
import { LicenceRequiredNotice, OfficePlanAiNotice, useToolLicenceGate } from "@/components/ai/LicenceRequiredNotice";
import { drafterLicenceTool } from "./_licence";
import { DRAFT_TABS, DRAFT_TAB_LABELS_AR, draftTabFor, draftTabHref, type DraftTab } from "./_tab";
import { splitAiReadable } from "@/components/ai/aiReadable";
import { AI_TEXT_FILES_ON } from "@/lib/ai/aiTextFilesFlag";
import { TranscriptHandoffNotice } from "@/components/draft/TranscriptHandoffNotice";
import {
  TRANSCRIPT_FROM_PARAM, consumeTranscriptHandoff, discardTranscriptHandoff, sessionStorageOrNull,
} from "@/lib/ai/transcriptHandoff";
import { najizDraftSeed } from "@/lib/murshid/najizDraftLink";
import {
  LIBRARY_FROM_PARAM, consumeLibraryHandoff, discardLibraryHandoff, notesWithLibraryText,
} from "@/lib/ai/libraryDrafterHandoff";
import {
  FREE_MEMO_AUTO_AR, FREE_MEMO_AUTO_PATH_BUILT, FREE_MEMO_BANNER_AR, FREE_MEMO_ENDPOINT, FREE_MEMO_HREF, FREE_MEMO_EXPIRED_AR, FREE_MEMO_KIND_AR,
  FREE_MEMO_METHOD_AR, FREE_MEMO_NONE_AR, FREE_MEMO_SUBMIT_AR, FREE_MEMO_TITLE_AR, FREE_MEMO_USE_PARAM,
  FREE_MEMO_USED_AR, isFreeMemoKind, parseFreeMemoView, type FreeMemoView,
} from "@/lib/membership/freeMemo";

/** The specialist modes the team writes (no pleading kind, draftKindFromMemo): nothing in points to show. */
const TEAM_ORDER_MODES: readonly string[] = ["arbitration", "notary", "report", "minutes"];

// Labels shown as badge in wizard header when ?mode= param is present
// Profile review E-03: the specialist modes are orders the Nezamy team drafts,
// so the header names the document, not a drafter; «مذكرة رد» is the type.
const MODE_BADGE_LABELS: Record<string, string> = {
  arbitration: "صياغة حكم تحكيم",
  notary:      "صياغة عقد توثيق",
  report:      "صياغة تقرير",
  minutes:     "صياغة محضر",
  reply:       "مذكرة رد",
};

/**
 * l28 Track M item F (owner ٩): «الصائغ القانوني» has two tabs (./_tab.ts) —
 * «صياغة مذكرة جديدة» (the drafter below, as it was) and «مراجعة وفحص ثغرات
 * مذكرة PDF» (./_BriefReviewTab.tsx, the old /ai/brief-check, which answers 308
 * to ?tab=review). The address carries the tab, so a reload and a top-up round
 * trip (TopUpModalHost keeps the query) come back to it. The drafter stays
 * mounted under the review tab (a wizard or a run in progress is not lost); the
 * review tab is mounted from its first showing on, then only hidden.
 *
 * The page stays open to every account (a client gets the drafter's team
 * order). The review tab is the lawyer's and the firm's, never a consultant's
 * (Art. 18): its tab button and the pre-step card are drawn for them only, and
 * the tab gates itself when its address is opened directly.
 */
export default function AIDraftPage() {
  const { isDark } = useTheme();
  const searchParams = useSearchParams();
  const router = useRouter();
  const user = useUser();
  const { simulatesConsultant } = useAdminToolsView();
  const tab = draftTabFor(searchParams.get("tab"));
  // Whom /ai/brief-check served (owner ٤١٧ / ٤٤٣ and Art. 18), the admin's consultant preview included.
  const reviewOffered = !user.loading && canSeeLawyerTools(user.userType) && user.practiceKind !== "consultant" && !simulatesConsultant;
  const [reviewMounted, setReviewMounted] = useState(tab === "review");
  // Derived from the address during render (React's "state from the previous render"), never undone.
  if (tab === "review" && !reviewMounted) setReviewMounted(true);
  // An address that names the review tab keeps the tab bar, so whoever lands there can go back to drafting.
  const tabsShown = reviewOffered || tab === "review";

  function selectTab(next: DraftTab) {
    if (next === tab) return;
    router.replace(draftTabHref(next, searchParams.toString()), { scroll: false });
  }

  return (
    <>
      {tabsShown && (
        <div className="max-w-5xl mx-auto px-5 md:px-7 pt-5 md:pt-7" dir="rtl">
          <div role="tablist" aria-label="الصائغ القانوني" className={`grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 rounded-2xl border text-[13px] font-bold ${isDark ? "border-white/[0.08] bg-zinc-900" : "border-zinc-200 bg-zinc-50"}`}>
            {DRAFT_TABS.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                id={`draft-tab-${t}`}
                aria-controls={`draft-panel-${t}`}
                aria-selected={tab === t}
                onClick={() => selectTab(t)}
                className={`rounded-xl px-4 py-2.5 transition-colors ${tab === t
                  ? isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-white text-[#0B3D2E] shadow-sm"
                  : isDark ? "text-zinc-400 hover:text-zinc-200" : "text-zinc-500 hover:text-zinc-700"}`}
              >
                {DRAFT_TAB_LABELS_AR[t]}
              </button>
            ))}
          </div>
        </div>
      )}
      <div
        role={tabsShown ? "tabpanel" : undefined}
        id="draft-panel-draft"
        aria-labelledby={tabsShown ? "draft-tab-draft" : undefined}
        className={tab === "draft" ? undefined : "hidden"}
      >
        <DrafterLicenceGate>
          <AIDrafter onOpenReview={reviewOffered ? () => selectTab("review") : undefined} />
        </DrafterLicenceGate>
      </div>
      {reviewMounted && (
        <div role="tabpanel" id="draft-panel-review" aria-labelledby="draft-tab-review" className={tab === "review" ? undefined : "hidden"}>
          <BriefReviewTab />
        </div>
      )}
    </>
  );
}

/**
 * Owner package v3, §8 row 5: a lawyer or a firm whose licence is not verified
 * reads «وثّق رخصتك» when the drafter tab opens — the notice /ai/contracts and
 * /ai/legal-opinion show — not after the wizard's three steps. Every other
 * account, the team-order modes and the review tab are untouched (./_licence.ts).
 */
function DrafterLicenceGate({ children }: { children: ReactNode }) {
  const user = useUser();
  const searchParams = useSearchParams();
  const licence = useToolLicenceGate(drafterLicenceTool(searchParams.get("mode")), user.userType, !user.loading && user.isLoggedIn);
  // Wait for the account first, as the review tab's gate does: drawing the drafter and then swapping
  // it out once a lawyer's licence check starts would mount it twice and flash the wizard.
  if (user.loading) return <AILoading />;
  if (licence.state === "required") return <LicenceRequiredNotice verifyHref={licence.verifyHref} userType={user.userType} />;
  if (licence.state === "office_plan") return <OfficePlanAiNotice linkHref={licence.linkHref} />;
  if (licence.state === "unknown") return <AILoading />;
  return <>{children}</>;
}

/** «صياغة مذكرة جديدة»: the drafter as it was before l28 (the pre-step, the wizard, the integrated studio). */
function AIDrafter({ onOpenReview }: { onOpenReview?: () => void }) {
  const { isDark } = useTheme();
  const searchParams = useSearchParams();
  const modeParam = searchParams.get("mode") ?? "";

  // ?from=najiz&court=…&class=…&type=… («ابدأ صياغة هذه الدعوى» on a «دليل
  // ناجز» card, owner package 13 Nov N06-6..10): read at render and used as
  // the form's initial values — the najiz path in «ملاحظات ومرئيات», «تحرير
  // دعوى», and the branch where the court names one. Never the sub-type or
  // the client's role. It opens the wizard; nothing is submitted.
  const najizSeed = useMemo(() => najizDraftSeed((k) => searchParams.get(k)), [searchParams]);
  const s = useDraftState(modeParam, najizSeed);
  const user = useUser();

  // l21 (owner v4.5 file 03 §2): ?use=free-memo — the LAWYER30 free memo.
  // The wizard is the same; while the lawyer holds an unused credit (and the
  // switch sayegh_v2_enabled is off) the last step sends the work to the team
  // at no points instead of the AI path or a paid order. Any other state
  // (none, used, expired, requested) says so and the page works as usual.
  const freeMemoParam = searchParams.get("use") === FREE_MEMO_USE_PARAM;
  const [freeMemo, setFreeMemo] = useState<FreeMemoView | null>(null);
  const [freeMemoAuto, setFreeMemoAuto] = useState(false);
  // A sign-in redirect keeps only the path (proxy.ts ?from=), so a lawyer who
  // came from the offer or the WhatsApp link without a session lands here
  // without ?use=free-memo: his state is read too and a link brings him back.
  const isLawyer = user.userType === "lawyer";
  // l21 fixer (M3): without the automatic path in this code the free memo is
  // ALWAYS the team's request — the AI path (which charges points) never
  // replaces it, whatever the switch says.
  const freeMemoActive = freeMemoParam && freeMemo?.state === "available"
    && (!FREE_MEMO_AUTO_PATH_BUILT || (freeMemo.mode === "manual" && !freeMemoAuto));

  // L14 (owner LIVE-F02, NOTE-22): a pleading is written by the AI by
  // default; the team's review is a separate, optional order. The specialist
  // modes (arbitration, notary, report, minutes) have no kind and stay a team
  // order, as does any account the tool is not open to. Owner ٤١٧ (8 Nov): the
  // tool's roles (tools.ts) are lawyer and firm, so every other account gets the
  // team order; the role rule is the run path's own (toolRoleRefusal), the
  // consultant lock is the line below.
  const kind = draftKindFromMemo(s.memoType, s.memoSubType);
  const drafterRole = toolRoleRefusal(AI_TOOLS["legal-drafter"], { userType: user.userType ?? "", practiceKind: null }) === null;
  const aiOpen = kind !== null && drafterRole;
  // Art. 18: a legal consultant does not plead — neither by the AI nor by
  // the team (the service-requests POST refuses it too). l26 (م/١٨): the
  // admin's consultant preview meets the same block (UI only); `kind` is
  // non-null for the pleadings only, so the specialist modes stay open.
  const { simulatesConsultant, showAll: adminShowAll } = useAdminToolsView();
  const consultantBlocked = kind !== null && (user.practiceKind === "consultant" || simulatesConsultant);
  const files = useMemo(() => splitAiReadable(s.uploadedAttachments, AI_TEXT_FILES_ON), [s.uploadedAttachments]);
  // l26 (owner, 4 Dec 2026): the integrated drafter from this screen, the super_admin
  // first, before lawyers get it. No flag: tool-status (the run path's own super_admin
  // rule) decides; sayegh_v2_enabled stays the lawyers' switch.
  const v2Usable = useToolUsable("sayegh-v2");
  const v2Shown = sayeghV2StudioShown({ usable: v2Usable, userType: user.userType, staffRole: user.staffRole, adminShowAll });
  const [aiDraftText, setAiDraftText] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  // The run answered `tool_off` (the tool ships off until an admin turns it
  // on): the team order becomes the path.
  const [aiOff, setAiOff] = useState(false);
  // `library_tier`: the drafter's account type may run it (lawyer, firm), but the
  // library's AI tier refused this one; the team order follows, with a note.
  const [aiOffReason, setAiOffReason] = useState<"tool_off" | "library_tier" | null>(null);
  const markAiOff = useCallback((code: "tool_off" | "library_tier") => { setAiOff(true); setAiOffReason(code); }, []);
  const libraryNote = aiOffReason === "library_tier" ? libraryToolRefusal("library_tier", "الصائغ القانوني", user.userType) : null;
  const aiPath = aiOpen && !aiOff && !consultantBlocked && kind !== null && !freeMemoActive;
  const partyNames = draftPartyNames(s);
  // "pre" = show chooser, "draft" = show the wizard
  // If a mode param is provided skip the chooser and go straight to draft
  // P2-3 (batch l12): kept for this tab, unless the page was opened with its own seed.
  const [preMode, setPreMode] = useSessionState<"pre" | "draft">("legal-drafter", "preMode", modeParam || najizSeed || freeMemoParam ? "draft" : "pre", {
    allowed: ["pre", "draft"],
    enabled: !modeParam && !najizSeed && !freeMemoParam,
  });

  // l11 (T8-Q511a): back from a top-up, the wizard's fields on the AI step
  // (the analysis was refused before it ran; uploaded files are attached again).
  // l26: the same for a run of the integrated drafter (sayegh-v2).
  const restoreWizard = (d: Record<string, unknown>) => {
    const memoType = draftText(d, "memoType");
    if (!memoType) return;
    setPreMode("draft");
    s.setMemoType(memoType);
    s.setMemoSubType(draftText(d, "memoSubType") ?? "");
    const role = draftChoice(d, "clientRole", ["plaintiff", "defendant"] as const);
    if (role) s.setClientRole(role);
    const put = (field: string, set: (v: string) => void) => {
      const v = draftText(d, field);
      if (v) set(v);
    };
    put("legalBranch", s.setLegalBranch);
    put("notesText", s.setNotesText);
    put("caseText", s.setCaseText);
    put("lawyerNotes", s.setLawyerNotes);
    put("plaintiffName", s.setPlaintiffName);
    put("defendantName", s.setDefendantName);
    put("judgmentCourt", s.setJudgmentCourt);
    put("judgmentNumber", s.setJudgmentNumber);
    put("judgmentDate", s.setJudgmentDate);
    put("judgmentText", s.setJudgmentText);
    put("judgmentReasons", s.setJudgmentReasons);
    s.setStep("submit");
  };
  useToolDraft("legal-drafter", restoreWizard);
  useToolDraft("sayegh-v2", restoreWizard);
  // What a run refused for points keeps (useAiRun draftState), read back by restoreWizard.
  const wizardDraft = {
    memoType: s.memoType,
    memoSubType: s.memoSubType,
    clientRole: s.clientRole,
    legalBranch: s.legalBranch,
    notesText: s.notesText,
    caseText: s.caseText,
    lawyerNotes: s.lawyerNotes,
    plaintiffName: s.plaintiffName,
    defendantName: s.defendantName,
    judgmentCourt: s.judgmentCourt,
    judgmentNumber: s.judgmentNumber,
    judgmentDate: s.judgmentDate,
    judgmentText: s.judgmentText,
    judgmentReasons: s.judgmentReasons,
  };

  // ?from=transcript (N1.8): a transcript handed over by SendToDrafterButton.
  // Consumed once in an effect (storage is browser-only; reading it during
  // render would break hydration) and cleared by the read. It only PREFILLS
  // the facts field and opens the wizard — never submits. The wizard still
  // starts at step 1, whose choices the order needs. With nothing to consume
  // (reload, expiry, private mode) the page behaves as usual.
  const fromTranscript = searchParams.get("from") === TRANSCRIPT_FROM_PARAM;
  const [transcriptNotice, setTranscriptNotice] = useState<{ sourceLabel: string; truncated: boolean } | null>(null);
  const { setCaseText } = s;
  useEffect(() => {
    if (!fromTranscript) {
      // Opened some other way (a login redirect keeps only the path): drop
      // any leftover transcript instead of leaving it in the tab.
      discardTranscriptHandoff(sessionStorageOrNull());
      return;
    }
    const handoff = consumeTranscriptHandoff(sessionStorageOrNull());
    // StrictMode runs this twice; the second run finds nothing and must not
    // undo the first, so state is only ever set on a hit.
    if (!handoff) return;
    setCaseText(handoff.text);
    // A one-time read of browser storage after mount — it cannot run during
    // render (no storage on the server), so the state is set here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreMode("draft");
    setTranscriptNotice({ sourceLabel: handoff.sourceLabel, truncated: handoff.truncated });
  }, [fromTranscript, setCaseText]);

  // ?from=library (Q485 / P1-13): a library text handed over by
  // SendToDrafterNotesButton goes to «ملاحظات ومرئيات» (step 1), appended
  // under anything already there. Same one-shot rules as the transcript.
  const fromLibrary = searchParams.get("from") === LIBRARY_FROM_PARAM;
  const [libraryNotice, setLibraryNotice] = useState<{ sourceLabel: string; truncated: boolean } | null>(null);
  const { setNotesText } = s;
  useEffect(() => {
    if (!fromLibrary) {
      discardLibraryHandoff(sessionStorageOrNull());
      return;
    }
    const handoff = consumeLibraryHandoff(sessionStorageOrNull());
    if (!handoff) return;
    setNotesText((prev) => notesWithLibraryText(prev, handoff));
    // A one-time read of browser storage after mount (see the transcript effect).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreMode("draft");
    setLibraryNotice({ sourceLabel: handoff.sourceLabel, truncated: handoff.truncated });
  }, [fromLibrary, setNotesText]);

  // l21: the free memo's state (read for ?use=free-memo, and for any lawyer — see above)
  useEffect(() => {
    if (!freeMemoParam && !isLawyer) return;
    const ctrl = new AbortController();
    fetch(FREE_MEMO_ENDPOINT, { cache: "no-store", signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: unknown) => { if (!ctrl.signal.aborted) setFreeMemo(parseFreeMemoView(json)); })
      .catch(() => { /* no banner: the page works as usual */ });
    return () => ctrl.abort();
  }, [freeMemoParam, isLawyer]);

  const card = isDark
    ? "bg-zinc-900 border border-white/[0.06] rounded-2xl"
    : "bg-white border border-zinc-200/70 rounded-2xl";

  // l21: the free memo waits and the page was opened without ?use=free-memo
  const freeMemoReminder = !freeMemoParam && freeMemo?.state === "available" && (!FREE_MEMO_AUTO_PATH_BUILT || freeMemo.mode === "manual") ? (
    <p role="status" className={`rounded-2xl border px-4 py-3 text-[12px] font-semibold ${isDark ? "border-[#C8A762]/25 bg-[#C8A762]/5 text-zinc-300" : "border-[#C8A762]/40 bg-[#C8A762]/[0.08] text-zinc-700"}`}>
      لديك مذكرة قانونية مجانية واحدة لأي نوع من عرض المكتبة.{" "}
      <a href={FREE_MEMO_HREF} className="underline underline-offset-2">استخدمها الآن</a>
    </p>
  ) : null;

  // OWN18-04 (owner v10, 19 Dec 2026): the points bar from the first screen. The
  // cost depends on the pleading kind and a founder credit, so the AI step's own
  // bar names it; only for an account the drafter may run for, never beside the free memo.
  const drafterHead = drafterRole && !aiOff && !freeMemoActive && user.practiceKind !== "consultant" && !simulatesConsultant;
  const headBar = drafterHead ? <AiPointsBar tool="legal-drafter" showCost="later" /> : null;
  /** The guide's example: into «وقائع القضية» (step 2), never sent. */
  function fillFacts(text: string) {
    s.setCaseText(text);
    setPreMode("draft");
    if (s.step === "submit") s.setStep("case");
  }
  const guide = drafterHead ? <HowToUseGuide guide="drafter" value={s.caseText} onFill={fillFacts} /> : null;

  // ── Pre-step: route chooser ────────────────────────────────────────────────
  if (preMode === "pre") {
    return (
      <div className={`p-5 md:p-7 max-w-5xl mx-auto space-y-5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>
        {freeMemoReminder}
        {v2Shown && !consultantBlocked && (
          <Link href={STAGED_PAGE} className={`block rounded-2xl border p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-[#C8A762]/25 bg-zinc-900 hover:border-[#C8A762]/50" : "border-[#0B3D2E]/15 bg-white hover:border-[#0B3D2E]/40"}`}>
            <span className="block text-[14px] font-bold">الصياغة مرحلة بمرحلة</span>
            <span className={`block text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>تعتمد الوقائع والدفوع والمصادر والمسودة واحدة بعد أخرى، وتعيد أي مرحلة بتعقيبك.</span>
          </Link>
        )}
        <DraftPreStep head={guide && <div className="space-y-3">{guide}{headBar}</div>} onStartDraft={() => setPreMode("draft")} initialMode={modeParam} onOpenReview={onOpenReview} />
      </div>
    );
  }

  // ── Main wizard ────────────────────────────────────────────────────────────
  return (
    <div className={`p-5 md:p-7 max-w-5xl mx-auto space-y-5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`} dir="rtl">

      {/* Header */}
      <div className="flex items-center gap-3">
        <button onClick={() => setPreMode("pre")}
          className={`flex items-center gap-1.5 text-[12px] font-semibold ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-400 hover:text-zinc-600"}`}>
          <ArrowRight size={13} /> تغيير المسار
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>الصائغ القانوني</h1>
            <span className="rounded-full bg-[#C8A762]/15 border border-[#C8A762]/30 px-2.5 py-0.5 text-[10px] font-bold text-[#C8A762]">احترافية</span>
            {/* Mode badge — shown when arriving from a sidebar link with ?mode= */}
            {modeParam && MODE_BADGE_LABELS[modeParam] && (
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                isDark ? "bg-[#C8A762]/10 border-[#C8A762]/25 text-[#C8A762]" : "bg-[#0B3D2E]/8 border-[#0B3D2E]/20 text-[#0B3D2E]"
              }`}>
                {MODE_BADGE_LABELS[modeParam]}
              </span>
            )}
          </div>
          <p className={`text-[13px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>صياغة جديدة — ٣ خطوات</p>
        </div>
      </div>

      {!TEAM_ORDER_MODES.includes(s.memoType) && guide}
      {/* The submit step has its own: the AI step's bar, or a team order with no price in points. */}
      {s.step !== "submit" && !TEAM_ORDER_MODES.includes(s.memoType) && headBar}

      {freeMemoReminder}

      {freeMemoParam && freeMemo && (
        <div role="status" className={`rounded-2xl border px-4 py-3 text-[12px] leading-relaxed ${isDark ? "border-[#C8A762]/25 bg-[#C8A762]/5 text-zinc-300" : "border-[#C8A762]/40 bg-[#C8A762]/[0.08] text-zinc-700"}`}>
          <p className="font-bold">{FREE_MEMO_TITLE_AR}</p>
          <p>
            {freeMemoActive ? FREE_MEMO_BANNER_AR
              : freeMemo.state === "available" && FREE_MEMO_AUTO_PATH_BUILT ? FREE_MEMO_AUTO_AR
              : freeMemo.state === "requested" ? "سبق أن أرسلت طلب مذكرتك المجانية؛ تابعه من صفحة الطلب."
              : freeMemo.state === "used" ? FREE_MEMO_USED_AR
              : freeMemo.state === "expired" ? FREE_MEMO_EXPIRED_AR
              : FREE_MEMO_NONE_AR}
            {freeMemo.requestHref && (
              <> <a href={freeMemo.requestHref} className="font-semibold underline underline-offset-2">عرض الطلب</a></>
            )}
          </p>
        </div>
      )}

      {najizSeed && s.step === "identify" && (
        <p role="status" className={`rounded-xl border px-4 py-3 text-[12px] leading-relaxed ${isDark ? "border-emerald-500/20 bg-emerald-500/5 text-zinc-300" : "border-[#0B3D2E]/15 bg-[#0B3D2E]/5 text-zinc-700"}`}>
          من دليل ناجز: <span className="font-semibold">{najizSeed.path}</span> — أُضيف المسار إلى «ملاحظات ومرئيات»
          {najizSeed.memoType ? " واختير «تحرير دعوى»" : ""}{najizSeed.legalBranch ? ` والفرع «${najizSeed.legalBranch}»` : ""}. راجعها وأكمل الاختيارات.
        </p>
      )}

      {libraryNotice && (
        <div role="status" className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-[12px] leading-relaxed ${isDark ? "border-[#C8A762]/25 bg-[#C8A762]/5 text-zinc-300" : "border-[#0B3D2E]/15 bg-[#0B3D2E]/5 text-zinc-700"}`}>
          <p className="flex-1">
            <span className="font-bold">نص من المكتبة{libraryNotice.sourceLabel ? ` (${libraryNotice.sourceLabel})` : ""}</span> — وُضع في «ملاحظات ومرئيات» في هذه الخطوة؛ راجعه وعدّله. لن يُرسَل شيء قبل أن تضغط الإرسال بنفسك.
            {libraryNotice.truncated && <span className="block font-semibold text-amber-600">النص أطول من الحد المسموح، فنُقل جزؤه الأول فقط.</span>}
          </p>
          <button type="button" onClick={() => setLibraryNotice(null)} aria-label="إخفاء التنبيه" className="text-[11px] font-bold opacity-70 hover:opacity-100">إخفاء</button>
        </div>
      )}

      {transcriptNotice && (
        <TranscriptHandoffNotice
          isDark={isDark}
          sourceLabel={transcriptNotice.sourceLabel}
          truncated={transcriptNotice.truncated}
          onDismiss={() => setTranscriptNotice(null)}
        />
      )}

      {/* Progress stepper */}
      <div className={`${card} p-4 shadow-sm`}>
        <div className="flex items-center gap-1">
          {CLIENT_VISIBLE_STEPS.map((step, i) => {
            const isActive = i === s.currentStepIndex;
            const isDone   = i < s.currentStepIndex;
            return (
              <div key={step.key} className="flex items-center gap-1 flex-1">
                <button
                  onClick={() => { if (isDone) s.setStep(step.key); }}
                  disabled={!isDone}
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold transition-all flex-shrink-0 ${
                    isDone   ? "bg-emerald-500 text-white cursor-pointer hover:scale-105 active:scale-95" :
                    isActive ? "bg-[#0B3D2E] text-white shadow-md" :
                    isDark   ? "bg-zinc-800 text-zinc-500 cursor-default" : "bg-zinc-100 text-zinc-400 cursor-default"
                  }`}>
                  {isDone ? <Check size={12} weight="bold" /> : step.num}
                </button>
                <span className={`text-[10px] hidden lg:block truncate ${
                  isActive ? (isDark ? "text-white font-semibold" : "text-zinc-900 font-semibold") :
                  isDone   ? "text-emerald-500 font-medium" :
                  (isDark  ? "text-zinc-600" : "text-zinc-400")
                }`}>{step.key === "case" ? caseStepLabel(s.memoType) : step.key === "submit" && aiOpen ? "الصياغة" : step.label}</span>
                {i < CLIENT_VISIBLE_STEPS.length - 1 && (
                  <div className={`flex-1 h-px mx-1 ${isDone ? "bg-emerald-500/40" : isDark ? "bg-zinc-800" : "bg-zinc-200"}`} />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Step content */}
      {s.step === "identify"  && <StepIdentify  isDark={isDark} clientRole={s.clientRole} setClientRole={s.setClientRole} memoType={s.memoType} setMemoType={s.setMemoType} memoSubType={s.memoSubType} setMemoSubType={s.setMemoSubType} legalBranch={s.legalBranch} setLegalBranch={s.setLegalBranch} notesText={s.notesText} setNotesText={s.setNotesText} showPreFiling={s.showPreFiling} setShowPreFiling={s.setShowPreFiling} />}
      {s.step === "case"      && <StepCase      isDark={isDark} clientRole={s.clientRole} memoType={s.memoType} legalBranch={s.legalBranch} caseText={s.caseText} setCaseText={s.setCaseText} caseFile={s.caseFile} setCaseFile={s.setCaseFile} supportDocs={s.supportDocs} addDoc={s.addDoc} removeDoc={s.removeDoc} updateDoc={s.updateDoc} lawyerNotes={s.lawyerNotes} setLawyerNotes={s.setLawyerNotes} useFirmMemory={s.useFirmMemory} setUseFirmMemory={s.setUseFirmMemory} bulkUpload={s.bulkUpload} setBulkUpload={s.setBulkUpload} partyOne={s.partyOne} setPartyOne={s.setPartyOne} partyTwo={s.partyTwo} setPartyTwo={s.setPartyTwo} caseFileRef={s.caseFileRef} attachRefs={s.attachRefs} uploading={s.uploading} attachError={s.attachError} attachFile={s.attachFile} attachFiles={s.attachFiles} removeAttachment={s.removeAttachment} plaintiffName={s.plaintiffName} setPlaintiffName={s.setPlaintiffName} defendantName={s.defendantName} setDefendantName={s.setDefendantName} judgmentCourt={s.judgmentCourt} setJudgmentCourt={s.setJudgmentCourt} judgmentNumber={s.judgmentNumber} setJudgmentNumber={s.setJudgmentNumber} judgmentDate={s.judgmentDate} setJudgmentDate={s.setJudgmentDate} judgmentText={s.judgmentText} setJudgmentText={s.setJudgmentText} judgmentReasons={s.judgmentReasons} setJudgmentReasons={s.setJudgmentReasons} />}
      {consultantBlocked && (
        <p role="alert" className={`rounded-xl border px-4 py-3 text-[12px] ${isDark ? "border-amber-900/40 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
          {CONSULTANT_BLOCKED_MESSAGE}
        </p>
      )}
      {/* l26: the integrated drafter (the super_admin alone; lawyers once the
          priced path is built), mounted like the AI path below so going
          back does not drop a run in progress. */}
      {v2Shown && kind && !consultantBlocked && !freeMemoActive && (
        <div className={s.step === "submit" ? "" : "hidden"}>
          <SayeghV2Studio
            key={kind}
            isDark={isDark}
            kind={kind}
            clientRole={s.clientRole}
            facts={s.caseText}
            notes={[s.notesText, s.lawyerNotes].filter(Boolean).join("\n\n")}
            legalBranch={s.legalBranch}
            plaintiffName={partyNames.plaintiffName}
            defendantName={partyNames.defendantName}
            judgment={{ court: s.judgmentCourt, number: s.judgmentNumber, date: s.judgmentDate, text: s.judgmentText, reasons: s.judgmentReasons }}
            fileIds={files.ids}
            draftState={wizardDraft}
            preview={user.userType === "admin"}
          />
        </div>
      )}
      {/* Mounted on every step once the kind is known, so going back does
          not drop a paid analysis or a run in progress; a new kind starts
          a new work (key). */}
      {aiPath && kind && (
        <div className={s.step === "submit" ? "space-y-5" : "hidden"}>
          <StepAiDraft
            key={kind}
            isDark={isDark}
            kind={kind}
            draftState={wizardDraft}
            facts={{
              kind,
              clientRole: s.clientRole,
              legalBranch: s.legalBranch,
              caseText: s.caseText,
              notes: [s.notesText, s.lawyerNotes].filter(Boolean).join("\n\n"),
              ...partyNames,
              judgment: { court: s.judgmentCourt, number: s.judgmentNumber, date: s.judgmentDate, text: s.judgmentText, reasons: s.judgmentReasons },
              readableFiles: files.ids.length,
            }}
            fileIds={files.ids}
            skippedFiles={files.skipped}
            onPleading={setAiDraftText}
            onToolOff={markAiOff}
          />
          {reviewOpen ? (
            <StepSubmit
              isDark={isDark}
              variant="review"
              summary={s.buildSummary()}
              attachments={s.uploadedAttachments}
              notes={s.submitNotes}
              setNotes={s.setSubmitNotes}
              submitting={s.submitting}
              errors={s.submitErrors}
              onSubmit={() => s.submitOrder(aiDraftText)}
            />
          ) : (
            <button type="button" onClick={() => setReviewOpen(true)}
              className={`w-full rounded-2xl border border-dashed px-4 py-3 text-[12px] font-semibold ${isDark ? "border-white/[0.08] text-zinc-400 hover:text-zinc-200" : "border-zinc-300 text-zinc-500 hover:text-zinc-700"}`}>
              طلب مراجعة من فريق نظامي (اختياري) — طلب منفصل عن الصياغة
            </button>
          )}
        </div>
      )}
      {s.step === "submit" && !consultantBlocked && freeMemoActive && (
        <div className={`${card} space-y-3 p-5`}>
          <h2 className={`text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{FREE_MEMO_TITLE_AR}</h2>
          {kind === null || !isFreeMemoKind(kind) ? (
            // l21 fixer: the owner's seven kinds only (a rejoinder is not one)
            <p role="alert" className="text-[12px] font-semibold text-amber-600">{FREE_MEMO_KIND_AR}</p>
          ) : (
            <>
              <ul className={`space-y-1 text-[12px] ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                {s.buildSummary().filter((row) => row.value).map((row) => (
                  <li key={row.label}><span className="font-semibold">{row.label}:</span> {row.value}</li>
                ))}
                <li><span className="font-semibold">المرفقات:</span> {s.uploadedAttachments.length}</li>
              </ul>
              <p className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                {FREE_MEMO_METHOD_AR}. لن تُخصم أي نقاط، ويراجع المحامي المذكرة ويعتمدها قبل تقديمها.
              </p>
              {s.submitErrors.length > 0 && (
                <ul role="alert" className="space-y-1 text-[12px] font-semibold text-red-600">
                  {s.submitErrors.map((e) => <li key={e}>{e}</li>)}
                </ul>
              )}
              <button
                type="button"
                disabled={s.submitting}
                onClick={async () => {
                  const code = await s.submitFreeMemo();
                  if (FREE_MEMO_AUTO_PATH_BUILT && code === "free_memo_auto_mode") setFreeMemoAuto(true);
                }}
                className="w-full rounded-xl bg-[#0B3D2E] px-4 py-3 text-[13px] font-bold text-white disabled:opacity-40"
              >
                {s.submitting ? "جارٍ الإرسال..." : FREE_MEMO_SUBMIT_AR}
              </button>
            </>
          )}
        </div>
      )}
      {s.step === "submit" && !consultantBlocked && !freeMemoActive && !aiPath && libraryNote && (
        <div className="space-y-2">
          <LibraryToolRefusalNote refusal={libraryNote} isDark={isDark} />
          <p className={`text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>يمكنك إرسال الطلب لفريق نظامي ليصوغه لك أدناه.</p>
        </div>
      )}
      {s.step === "submit" && !consultantBlocked && !aiPath && !freeMemoActive && (
        <StepSubmit
          isDark={isDark}
          variant="order"
          summary={s.buildSummary()}
          attachments={s.uploadedAttachments}
          notes={s.submitNotes}
          setNotes={s.setSubmitNotes}
          submitting={s.submitting}
          errors={s.submitErrors}
          onSubmit={() => s.submitOrder()}
        />
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between pt-2">
        <button onClick={s.prevStep} disabled={s.currentStepIndex === 0}
          className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-[12px] font-semibold border transition-colors disabled:opacity-30 ${isDark ? "border-white/[0.07] bg-zinc-800 text-zinc-300" : "border-zinc-200 bg-white text-zinc-600"}`}>
          <ArrowRight size={13} /> السابق
        </button>
        {s.step !== "submit" && (
          <motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
            onClick={s.nextStep} disabled={!s.canProceed() || s.processing || s.uploading || consultantBlocked}
            className="flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-6 py-2.5 text-[12px] font-bold text-white shadow-md disabled:opacity-40">
            {s.processing ? (
              <>
                <motion.div animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                  className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white" />
                جارٍ المعالجة...
              </>
            ) : s.uploading ? (
              <>
                <motion.div animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                  className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white" />
                جارٍ رفع المرفق...
              </>
            ) : (
              <>التالي <ArrowLeft size={13} /></>
            )}
          </motion.button>
        )}
      </div>
    </div>
  );
}
