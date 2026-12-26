"use client";

import AiPointsBar from "@/components/ai/AiPointsBar";
import HowToUseGuide from "@/components/ai/HowToUseGuide";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { Check, ArrowRight, ArrowLeft, PencilSimple, ShieldCheck, FileText, Files, Warning, LockKey, LinkSimple } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";

import { useContractsState } from "@/hooks/useContractsState";
import { useUser } from "@/hooks/useUser";
import { contractsModeFor } from "./_mode";
import { useAiRun } from "@/hooks/useAiRun";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useConsultantReserved } from "@/components/ai/ConsultantReservedGate";
import { CONSULTANT_RESERVED_MESSAGE } from "@/lib/auth/practiceKind";
import { useToolDraft } from "@/hooks/useToolDraft";
import { draftChoice, draftText as draftField, draftTextList, draftTextMap } from "@/lib/payments/topUpDraft";
import { AI_TEXT_FILES_ON } from "@/lib/ai/aiTextFilesFlag";
import { CONTRACTS_PRO_PRICE } from "@/lib/ai/tools";
import { asContractsProDraft, contractsProInput, contractsProText, type ContractsProDraft } from "@/components/contracts/contractsProRun";
import { asContractMap, asContractReview, contractReviewInput, contractReviewSource, reviewScopeInput, type ReviewScope } from "@/components/contracts/contractReviewRun";
import { REVIEW_CATEGORIES } from "@/lib/ai/tools";
import { REVIEW_MODES } from "@/lib/contracts/reviewStaging";
import { DEAL_SIDES, storedDeal, type DealSide } from "@/lib/contracts/dealStaging";
import { CONTRACT_TYPES } from "@/components/contracts/constants";
import type { PartyData } from "@/components/contracts/types";
import { getContract } from "@/lib/services/contractsService";
import { CONTRACT_TYPE_AR, type ContractType } from "@/lib/services/contractVocabulary";

import NegotiationLink from "@/components/contracts/negotiation/NegotiationLink";
import { StepParties } from "@/components/contracts/steps/draft/StepParties";
import { StepDomain } from "@/components/contracts/steps/draft/StepDomain";
import { StepContext } from "@/components/contracts/steps/draft/StepContext";
import { StepClauses } from "@/components/contracts/steps/draft/StepClauses";
import { StepReview } from "@/components/contracts/steps/draft/StepReview";
import { StepGenerate } from "@/components/contracts/steps/draft/StepGenerate";
import type { StepSubmitRow } from "@/components/contracts/steps/StepSubmit";

import { StepRIdentity } from "@/components/contracts/steps/review/StepRIdentity";
import { StepRUpload } from "@/components/contracts/steps/review/StepRUpload";
import { StepRAiReview } from "@/components/contracts/steps/review/StepRAiReview";
// StepRAnalysis / StepRDecisions / StepRReport were simulated theatre with no
// real AI behind them (hardcoded mock clauses, a decision keyed only "c1"
// that nothing downstream read, download buttons with no onClick) — hidden
// per Task C3. The files stay in the tree, unreferenced, not deleted.

// Resolves the party's own display name field, which depends on its `type`
// discriminator (company/individual/government) — used to recap "الطرف
// الأول"/"الطرف الثاني" on the submit step.
function partyLabel(p: PartyData): string {
  if (p.type === "company") return p.companyName;
  if (p.type === "government") return p.entityName;
  return p.fullName;
}

const LANGUAGE_LABEL_AR: Record<string, string> = {
  ar: "عربي فقط",
  en: "إنجليزي فقط",
  ar_en: "عربي / إنجليزي",
};

function AIContractsPageInner() {
  const { isDark } = useTheme();
  const searchParams = useSearchParams();
  const contractParam = searchParams.get("contract");

  // ── item 115: the "افحص العقد بالذكاء الاصطناعي" link from the contract
  // manager (?contract=<id>) — see ContractDetail.tsx (lawyer + firm, same
  // component). getContract() is the LAWYER-side read (/api/v1/lawyer/
  // contracts/[id]): a 401 for a non-lawyer/firm account, or a 404 for a bad
  // id, both fail silently here — the wizard is fully usable without a
  // linked contract, so nothing is shown and nothing blocks the intake.
  const [linkedContract, setLinkedContract] = useState<{ id: string; title: string; contractType: ContractType } | null>(null);
  useEffect(() => {
    if (!contractParam) { setLinkedContract(null); return; }
    let cancelled = false;
    getContract(contractParam)
      .then((c) => { if (!cancelled) setLinkedContract({ id: c.id, title: c.title, contractType: c.contractType }); })
      .catch(() => { /* silent — 401 (non-lawyer) or 404, wizard still works */ });
    return () => { cancelled = true; };
  }, [contractParam]);

  const s = useContractsState(linkedContract ? { id: linkedContract.id, title: linkedContract.title } : null);

  // l28 item D (owner ٩): /ai/contracts?mode=review — the old /ai/contract-negotiator
  // (a 308), the hub's «مراجعة وتفاوض عقد», a run's «back to the tool» — opens the
  // review. The wizard's kept state is put back once the signed-in user is known
  // (useSessionState), so the address is applied on the render after that: a review
  // already under way keeps its step; anything else starts the review's first step.
  // Only `review` is read (./_mode.ts); a later link to it on this page applies too.
  const user = useUser();
  const urlMode = contractsModeFor(searchParams.get("mode"));
  const [keptStateBack, setKeptStateBack] = useState(false);
  useEffect(() => {
    if (!user.loading) setKeptStateBack(true);
  }, [user.loading]);
  const appliedUrlMode = useRef<string | null>(null);
  useEffect(() => {
    if (!keptStateBack) return;
    const before = appliedUrlMode.current;
    appliedUrlMode.current = urlMode;
    if (urlMode !== "review" || before === "review" || s.contractMode === "review") return;
    s.setContractMode("review");
    s.setStep("r_identity");
    // once per address: the wizard's own changes must not re-apply it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keptStateBack, urlMode]);
  const card = isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";

  // L13 (LIVE-F03 / NOTE-22-C04): the draft is written automatically by a
  // background job — the server checks the answers, charges once and n8n
  // writes the outline, then each clause. The team order is a separate,
  // optional button on the same step (StepGenerate), never the way through.
  const run = useAiRun();
  // P3: a founder lawyer may spend his one independent output here instead of
  // points (FounderCreditChoice in StepGenerate drives it; false when hidden).
  const [useCredit, setUseCredit] = useState(false);
  // C3: two runs of one conversation — «فهمي للصفقة», then the contract the user confirmed.
  const draftRun = useAiRun();
  const draftBusy = run.busy || draftRun.busy;
  const [draftSide, setDraftSide] = useState<DealSide | null>(null);
  const deal = run.phase === "done" ? storedDeal(run.output) : null;
  const draft = run.phase === "done" ? asContractsProDraft(run.output) : null;
  function resetDraft() {
    run.reset();
    draftRun.reset();
  }
  // l11 (T8-Q511a): back from a top-up, the whole draft wizard as it was, on
  // its last step (attachments are not kept: they are uploaded again)
  useToolDraft("contracts-pro", (d) => {
    const complexity = draftChoice(d, "complexity", ["simple", "detailed"] as const);
    if (!complexity) return;
    const party = (field: string, fallback: PartyData): PartyData => {
      const m = draftTextMap(d, field);
      const type = draftChoice(m, "type", ["company", "individual", "government"] as const);
      return m ? { ...fallback, ...m, type: type ?? fallback.type } : fallback;
    };
    s.setContractMode("draft");
    s.setContractComplexity(complexity);
    s.setParty1Data((cur) => party("party1", cur));
    s.setParty2Data((cur) => party("party2", cur));
    const type = draftField(d, "contractType");
    if (type) s.setContractType(type);
    const lang = draftChoice(d, "contractLanguage", ["ar", "en", "ar_en", "custom"] as const);
    if (lang) s.setContractLanguage(lang);
    const langName = draftField(d, "customLanguageName");
    if (langName) s.setCustomLanguageName(langName);
    const layout = draftChoice(d, "customLanguageLayout", ["single", "dual"] as const);
    if (layout) s.setCustomLanguageLayout(layout);
    const base = draftChoice(d, "customLanguageBase", ["ar", "en"] as const);
    if (base) s.setCustomLanguageBase(base);
    const desc = draftField(d, "contractDesc");
    if (desc) s.setContractDesc(desc);
    const court = draftField(d, "courtType");
    if (court) s.setCourtType(court);
    const checked = draftTextList(d, "checkedClauses", 200);
    if (checked) s.setClauses((list) => list.map((c) => ({ ...c, checked: checked.includes(String(c.id)) })));
    const edits = draftTextMap(d, "clauseEdits");
    if (edits) {
      const byId: Record<number, string> = {};
      for (const [k, v] of Object.entries(edits)) if (/^\d+$/.test(k)) byId[Number(k)] = v;
      s.setClauseEdits(byId);
    }
    const extra = draftTextList(d, "additionalClauses", 100);
    if (extra) s.setAdditionalClauses(extra);
    const side = draftChoice(d, "draftSide", DEAL_SIDES);
    if (side) setDraftSide(side);
    s.setStep("submit");
  });
  // C2: the review's mode, and the axes of «الفحص البؤري».
  const [reviewScope, setReviewScope] = useState<ReviewScope>({ mode: "full", focus: [] });
  useToolDraft("contract-review", (d) => {
    const focus = draftField(d, "rPartyFocus");
    const fears = draftField(d, "rFears");
    const other = draftField(d, "rOtherParty");
    const type = draftField(d, "contractType");
    const pasted = draftField(d, "rContractText");
    if (!focus && !fears && !other && !pasted) return;
    s.setContractMode("review");
    if (focus) s.setRPartyFocus(focus);
    if (fears) s.setRFears(fears);
    if (other) s.setROtherParty(other);
    if (type) s.setContractType(type);
    if (pasted) s.setRContractText(pasted);
    const mode = draftChoice(d, "reviewMode", REVIEW_MODES);
    const axes = draftTextList(d, "reviewFocus") ?? [];
    if (mode) setReviewScope({ mode, focus: REVIEW_CATEGORIES.filter((c) => axes.includes(c)) });
    s.setStep(pasted ? "submit" : "r_upload");
  });

  function generateContract() {
    if (draftBusy || !s.contractComplexity || !draftSide) return;
    draftRun.reset();
    void run.start("contracts-pro", contractsProInput({
      complexity: s.contractComplexity,
      contractType: s.contractType,
      language: s.contractLanguage,
      customLanguageName: s.customLanguageName,
      customLanguageLayout: s.customLanguageLayout,
      customLanguageBase: s.customLanguageBase,
      party1: s.party1Data,
      party2: s.party2Data,
      contractDesc: s.contractDesc,
      courtType: s.courtType,
      selectedClauses: s.clauses.filter(c => c.checked).map(c => s.clauseEdits[c.id]?.trim() || c.title),
      additionalClauses: s.additionalClauses,
      side: draftSide,
    }), useCredit ? { useCredit: true } : {}, {
      complexity: s.contractComplexity,
      contractType: s.contractType,
      contractLanguage: s.contractLanguage,
      customLanguageName: s.customLanguageName,
      customLanguageLayout: s.customLanguageLayout,
      customLanguageBase: s.customLanguageBase,
      party1: s.party1Data,
      party2: s.party2Data,
      contractDesc: s.contractDesc,
      courtType: s.courtType,
      checkedClauses: s.clauses.filter((c) => c.checked).map((c) => String(c.id)),
      clauseEdits: Object.fromEntries(Object.entries(s.clauseEdits).map(([k, v]) => [String(k), v])),
      additionalClauses: s.additionalClauses,
      draftSide,
    });
  }

  // The AI review (250 points) runs only once tool-status says this caller may
  // (q296): until then the page's copy and the last step stay the team order. The
  // run lives here so that leaving the step cannot lose a charged run from the screen.
  const reviewUsable = useToolUsable("contract-review");
  // Owner ١٤٦: true only for a consultant the server refuses contracts-pro.
  const draftReserved = useConsultantReserved("contracts-pro");
  // C2: two runs of one conversation — the map, then the clauses the user approved.
  const reviewRun = useAiRun();
  const clausesRun = useAiRun();
  const reviewBusy = reviewRun.busy || clausesRun.busy;
  const contractMap = reviewRun.phase === "done" ? asContractMap(reviewRun.output) : null;
  const review = reviewRun.phase === "done" ? asContractReview(reviewRun.output) : null;
  function resetReview() {
    reviewRun.reset();
    clausesRun.reset();
  }
  // «كيف أستخدمها؟»: the review's guide in its mode, and for a consultant the draft is reserved from.
  const reviewGuide = s.contractMode === "review" || draftReserved === true;
  /** The guide's example: into «وصف الفكرة», never sent. */
  function fillIdea(text: string) {
    s.setContractDesc(text);
    if (s.contractMode === "draft" && s.step === "submit" && !draftBusy) s.setStep("context");
  }
  /** The same for the review: into the worries of its first step. */
  function fillFears(text: string) {
    s.setRFears(text);
    if (s.contractMode === "review" && s.step === "submit" && !reviewBusy) s.setStep("r_identity");
  }
  /** C3 (row 25): the finished contract into the review's own fields. It opens the review; it starts no run. */
  function reviewDraft(written: ContractsProDraft | null) {
    if (!written) return;
    resetReview();
    s.attachments.forEach((a) => s.removeAttachment(a.documentId));
    s.setRContractText(contractsProText(written));
    s.setRPartyFocus(draftSide === "first" ? `الطرف الأول: ${partyLabel(s.party1Data)}` : draftSide === "second" ? `الطرف الثاني: ${partyLabel(s.party2Data)}` : "");
    s.setROtherParty("");
    s.setContractMode("review");
    s.setStep("r_identity");
  }
  const reviewSource = contractReviewSource(s.attachments, s.rContractText, AI_TEXT_FILES_ON);
  function runContractReview() {
    if (reviewBusy || reviewSource.kind === "none") return;
    const input = {
      ...contractReviewInput({ rPartyFocus: s.rPartyFocus, rFears: s.rFears, rOtherParty: s.rOtherParty, contractType: s.contractType }),
      ...reviewScopeInput(reviewScope),
    };
    const fileIds = reviewSource.kind === "file" ? reviewSource.fileIds : [];
    void reviewRun.start("contract-review", reviewSource.kind === "paste" ? { ...input, contract_text: reviewSource.text } : input, { fileIds }, {
      rPartyFocus: s.rPartyFocus,
      rFears: s.rFears,
      rOtherParty: s.rOtherParty,
      contractType: s.contractType,
      reviewMode: reviewScope.mode,
      reviewFocus: reviewScope.focus,
      ...(reviewSource.kind === "paste" ? { rContractText: s.rContractText } : {}),
    });
  }

  // Draft-mode submit recap — rows for the "submit" step. Mirrors buildIntake()
  // in useContractsState.ts: STEPS_DRAFT_SIMPLE never visits "domain" or
  // "clauses", so contractType/language/selectedClauses stay legitimately
  // absent there (recon-contracts.md §9) rather than showing a never-seen
  // default.
  const isDetailedDraft = s.contractComplexity === "detailed";
  const submitRows: StepSubmitRow[] = [
    // canProceed() gates step === "parties" on partyIsNamed() for both
    // party1Data and party2Data (Task 12), so the wizard no longer lets a
    // client reach submit with either party form untouched — these two rows
    // can no longer show blank through the ordinary UI flow. The warn flags
    // stay as defensive signals in case that gate is ever bypassed, the same
    // rationale already applied to contractDesc's warn below and to
    // rPartyFocus's warn in reviewSubmitRows.
    { label: "الطرف الأول", value: partyLabel(s.party1Data), warn: !partyLabel(s.party1Data) },
    { label: "الطرف الثاني", value: partyLabel(s.party2Data), warn: !partyLabel(s.party2Data) },
    ...(isDetailedDraft ? [{
      label: "نوع العقد",
      value: CONTRACT_TYPES.find(c => c.id === s.contractType)?.title ?? "",
    }] : []),
    ...(isDetailedDraft ? [{
      label: "لغة العقد",
      value: s.contractLanguage === "custom"
        ? `مخصصة: ${s.customLanguageName || "—"} (${s.customLanguageLayout === "dual" ? "ثنائية متقابلة" : "أحادية"})`
        : LANGUAGE_LABEL_AR[s.contractLanguage] ?? s.contractLanguage,
    }] : []),
    {
      label: "وصف الفكرة",
      value: s.contractDesc.trim().slice(0, 150) + (s.contractDesc.trim().length > 150 ? "…" : ""),
      warn: s.contractDesc.trim().length < 20,
    },
    { label: "الجهة القضائية المختصة", value: s.courtType },
    ...(isDetailedDraft ? [{
      label: "البنود المختارة",
      value: s.clauses.filter(c => c.checked).map(c => s.clauseEdits[c.id]?.trim() || c.title).join(" · "),
    }] : []),
    ...(s.additionalClauses.length > 0 ? [{
      label: "بنود إضافية",
      value: s.additionalClauses.join(" · "),
    }] : []),
  ];

  // Review-mode submit recap — rows for the "submit" step when contractMode
  // === "review". Mirrors buildReviewIntake() in useContractsState.ts:
  // representing (rPartyFocus) is the only field validateContractsIntake
  // (Task B2) requires for review mode, so it's the only row that warns when
  // empty — canProceed() already gates "r_identity" on it, so in practice it
  // should never actually be empty here; the warn stays as a defensive
  // signal in case that gate is ever bypassed. concerns/otherParty/
  // contractType are genuinely optional and are shown only when filled,
  // matching the "بنود إضافية" convention above.
  const reviewContractLabel = CONTRACT_TYPES.find(c => c.id === s.contractType)?.title;
  const reviewSubmitRows: StepSubmitRow[] = [
    {
      label: "الطرف الذي تمثله",
      value: s.rPartyFocus.trim().slice(0, 150) + (s.rPartyFocus.trim().length > 150 ? "…" : ""),
      warn: !s.rPartyFocus.trim(),
    },
    ...(s.rFears.trim() ? [{
      label: "المخاوف / نقاط التركيز",
      value: s.rFears.trim().slice(0, 150) + (s.rFears.trim().length > 150 ? "…" : ""),
    }] : []),
    ...(s.rOtherParty.trim() ? [{ label: "الطرف الآخر", value: s.rOtherParty.trim() }] : []),
    ...(s.rContractText.trim() ? [{
      label: "نص العقد الملصق",
      value: s.rContractText.trim().slice(0, 150) + (s.rContractText.trim().length > 150 ? "…" : ""),
    }] : []),
    ...(reviewContractLabel ? [{ label: "مجال العقد", value: reviewContractLabel }] : []),
  ];

  return (
    <div className={`p-5 md:p-7 max-w-5xl mx-auto space-y-5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`} dir="rtl">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>محترف العقود</h1>
          <span className="rounded-full bg-[#C8A762]/15 border border-[#C8A762]/30 px-2.5 py-0.5 text-[10px] font-bold text-[#C8A762]">احترافية</span>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">جديد</span>
        </div>
        <p className={`text-[13px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
          {s.contractMode === "review"
            ? reviewUsable === false
              ? "ارفع عقدك الحالي — يراجعه فريق نظامي ويرسل لك تقرير المخاطر والملاحظات (المراجعة الآلية بالذكاء الاصطناعي لم تُتح بعد)"
              : reviewUsable
                ? "ارفع عقدك الحالي — يراجعه الذكاء الاصطناعي بنداً بنداً لمصلحة الطرف الذي تمثّله، ويمكنك طلب مراجعة من فريق نظامي طلباً منفصلاً"
                : "ارفع عقدك الحالي لمراجعته"
            : "صف فكرة عقدك وبنوده — يكتبه الذكاء الاصطناعي آلياً بنداً بنداً، وتتحقق المنصة من مواده في المكتبة"}
        </p>
      </div>

      <HowToUseGuide
        guide={reviewGuide ? "contract-review" : "contract-draft"}
        value={reviewGuide ? s.rFears : s.contractDesc}
        onFill={reviewGuide ? fillFears : fillIdea}
        priced={!reviewGuide || reviewUsable === true}
      />

      {/* OWN18-04 (owner v10, 19 Dec 2026): quota, points and this draft's cost, read again when a run starts or ends.
          The review's price is not shown before it is live (q296), nor the draft's to an account it is reserved from: there, the points only. */}
      <AiPointsBar tool="contracts-pro" showCost={s.contractMode !== "review" && draftReserved === false} paidByCredit={useCredit} recheck={`${run.phase}|${draftRun.phase}|${reviewRun.phase}|${clausesRun.phase}`} />

      {/* Linked-contract banner — item 115: opened from an existing contract's
          «افحص العقد بالذكاء الاصطناعي» link. Stays visible across every step
          so the client never loses track of which contract the request will
          be attached to. */}
      {linkedContract && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-[12.5px] ${isDark ? "border-[#C8A762]/25 bg-[#C8A762]/[0.06] text-zinc-200" : "border-[#0B3D2E]/15 bg-[#0B3D2E]/[0.04] text-zinc-700"}`}>
          <LinkSimple size={15} className={isDark ? "text-[#C8A762] shrink-0" : "text-[#0B3D2E] shrink-0"} weight="bold" />
          <span>
            العقد: <span className="font-bold">{linkedContract.title}</span>
            {" — "}
            {CONTRACT_TYPE_AR[linkedContract.contractType]}
            {" — "}سيُربط الطلب بهذا العقد
          </span>
        </motion.div>
      )}

      {/* ── B0: Mode Selector ─────────────────────────────────────────────── */}
      {!s.contractMode && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            {/* Draft Mode — goes to B0.5 */}
            <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
              onClick={() => { if (draftReserved) return; s.setContractMode("draft"); s.setStep("parties"); }}
              disabled={draftReserved === true}
              aria-describedby={draftReserved ? "contracts-draft-reserved" : undefined}
              className={`rounded-2xl border-2 p-6 text-center transition-all disabled:opacity-50 disabled:cursor-not-allowed ${isDark ? "border-[#0B3D2E]/60 bg-[#0B3D2E]/15 hover:border-[#0B3D2E]/80 hover:bg-[#0B3D2E]/25" : "border-[#0B3D2E]/30 bg-[#0B3D2E]/5 hover:border-[#0B3D2E]/50 hover:bg-[#0B3D2E]/10"}`}>
              <div className={`h-14 w-14 mx-auto mb-3 flex items-center justify-center rounded-2xl ${isDark ? "bg-[#0B3D2E]/40" : "bg-[#0B3D2E]/10"}`}>
                <PencilSimple size={26} weight="duotone" className={isDark ? "text-emerald-300" : "text-[#0B3D2E]"} />
              </div>
              <p className={`text-[16px] font-bold mb-1 ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>صياغة عقد</p>
              <p className={`text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>صمّم عقداً جديداً من الصفر</p>
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {["الأطراف والنوع", "وصف الفكرة", "اختيار البنود", "إنشاء آلي"].map(f => (
                  <span key={f} className={`text-[10px] px-2 py-0.5 rounded-full ${isDark ? "bg-white/[0.06] text-zinc-400" : "bg-zinc-100 text-zinc-500"}`}>{f}</span>
                ))}
              </div>
            </motion.button>

            {/* Review Mode */}
            <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
              onClick={() => { s.setContractMode("review"); s.setStep("r_identity"); }}
              className={`rounded-2xl border-2 p-6 text-center transition-all ${isDark ? "border-[#C8A762]/40 bg-[#C8A762]/8 hover:border-[#C8A762]/60 hover:bg-[#C8A762]/15" : "border-[#C8A762]/40 bg-amber-50/60 hover:border-[#C8A762]/70 hover:bg-amber-50"}`}>
              <div className={`h-14 w-14 mx-auto mb-3 flex items-center justify-center rounded-2xl ${isDark ? "bg-[#C8A762]/15" : "bg-amber-50"}`}>
                <ShieldCheck size={26} weight="duotone" className="text-[#C8A762]" />
              </div>
              <p className={`text-[16px] font-bold mb-1 ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>مراجعة عقد</p>
              <p className={`text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                {reviewUsable ? "تحليل عقد موجود وكشف المخاطر — بالذكاء الاصطناعي أو عبر فريق نظامي" : reviewUsable === false ? "تحليل عقد موجود وكشف المخاطر — يتولاه فريق نظامي" : "تحليل عقد موجود وكشف المخاطر"}
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {["بياناتك عن العقد", "رفع ملف العقد", reviewUsable ? "تقرير المخاطر" : "إرسال للفريق"].map(f => (
                  <span key={f} className={`text-[10px] px-2 py-0.5 rounded-full ${isDark ? "bg-white/[0.06] text-zinc-400" : "bg-zinc-100 text-zinc-500"}`}>{f}</span>
                ))}
              </div>
            </motion.button>
          </div>
          <NegotiationLink />
          {/* Owner ١٤٦: contract drafting is reserved; a consultant keeps the review. */}
          {draftReserved && (
            <p id="contracts-draft-reserved" role="note" className={`text-center text-[12px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>
              صياغة العقود: {CONSULTANT_RESERVED_MESSAGE}
            </p>
          )}
          <p className={`text-center text-[11px] flex justify-center items-center gap-1.5 ${isDark ? "text-zinc-600" : "text-zinc-400"}`}><LockKey size={14} weight="bold" /> الاختيار قابل للتغيير في أي وقت من أعلى الصفحة</p>
        </motion.div>
      )}

      {/* ── B0.5: Complexity Selector (Draft only, before step 1) ─────────── */}
      {s.contractMode === "draft" && !s.contractComplexity && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
          <div className={`p-4 rounded-2xl border flex items-start gap-3 ${isDark ? "border-[#C8A762]/20 bg-[#C8A762]/5" : "border-amber-200 bg-amber-50"}`}>
            <span className="text-xl flex-shrink-0 mt-0.5"><PencilSimple size={20} weight="duotone" /></span>
            <div>
              <p className={`text-[13px] font-bold ${isDark ? "text-[#C8A762]" : "text-amber-700"}`}>صياغة عقد جديد — حدد مستوى التفصيل</p>
              <p className={`text-[11px] mt-0.5 ${isDark ? "text-zinc-500" : "text-amber-600"}`}>سيؤثر هذا على عدد الخطوات والبنود المقترحة</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {/* Simple */}
            <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
              onClick={() => { s.setContractComplexity("simple"); s.setStep("parties"); }}
              className={`rounded-2xl border-2 p-6 text-right transition-all ${isDark ? "border-blue-500/30 bg-blue-500/5 hover:border-blue-500/50 hover:bg-blue-500/10" : "border-blue-200 bg-blue-50/50 hover:border-blue-400 hover:bg-blue-50 shadow-sm"}`}>
              <div className={`h-12 w-12 mb-3 flex items-center justify-center rounded-2xl ${isDark ? "bg-blue-500/15" : "bg-blue-50"}`}>
                <FileText size={24} weight="duotone" className="text-blue-500" />
              </div>
              <p className={`text-[16px] font-bold mb-1 flex items-center gap-1.5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`}><FileText size={18} weight="duotone" /> عقد بسيط</p>
              <p className={`text-[12px] mb-3 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>صفحة — صفحتان | خطوات مختصرة</p>
              <div className="flex flex-wrap gap-1">
                {["بيع/شراء", "تعيين موظف", "عمولة", "إيجار بسيط"].map(t => (
                  <span key={t} className={`text-[10px] px-2 py-0.5 rounded-full ${isDark ? "bg-white/[0.06] text-zinc-400" : "bg-white text-slate-500 border border-slate-200"}`}>{t}</span>
                ))}
              </div>
            </motion.button>

            {/* Detailed */}
            <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
              onClick={() => { s.setContractComplexity("detailed"); s.setStep("parties"); }}
              className={`rounded-2xl border-2 p-6 text-right transition-all ${isDark ? "border-[#0B3D2E]/50 bg-[#0B3D2E]/10 hover:border-[#0B3D2E]/80 hover:bg-[#0B3D2E]/20" : "border-[#0B3D2E]/25 bg-white hover:border-[#0B3D2E]/50 hover:bg-[#0B3D2E]/5 shadow-sm"}`}>
              <div className={`h-12 w-12 mb-3 flex items-center justify-center rounded-2xl ${isDark ? "bg-[#0B3D2E]/30" : "bg-[#0B3D2E]/8"}`}>
                <Files size={24} weight="duotone" className={isDark ? "text-emerald-300" : "text-[#0B3D2E]"} />
              </div>
              <p className={`text-[16px] font-bold mb-1 flex items-center gap-1.5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`}><Files size={18} weight="duotone" /> عقد تفصيلي</p>
              <p className={`text-[12px] mb-3 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>5+ صفحات | جميع الخطوات</p>
              <div className="flex flex-wrap gap-1">
                {["شراكات", "تجاري معقد", "اتفاقية مساهمين", "حوكمة"].map(t => (
                  <span key={t} className={`text-[10px] px-2 py-0.5 rounded-full ${isDark ? "bg-white/[0.06] text-zinc-400" : "bg-white text-slate-500 border border-slate-200"}`}>{t}</span>
                ))}
              </div>
            </motion.button>
          </div>

          <button onClick={() => { s.setContractMode(null); s.setContractComplexity(null); }}
            className={`text-[11px] underline transition-colors ${isDark ? "text-zinc-600 hover:text-zinc-400" : "text-zinc-400 hover:text-zinc-600"}`}>
            ← رجوع لاختيار الوضع
          </button>
        </motion.div>
      )}

      {/* ── Steps flow: after mode & complexity are resolved ─────────────── */}
      {s.contractMode && (s.contractComplexity || s.contractMode === "review") && (
        <>
          {/* Progress bar */}
          <div className={`${card} p-4 shadow-sm`}>
            <div className="flex items-center gap-1">
              {s.currentSteps.map((stepInfo, i) => {
                const isActive = i === s.currentStepIndex;
                const isDone   = i < s.currentStepIndex;
                return (
                  <div key={stepInfo.key} className="flex items-center gap-1 flex-1">
                    <button onClick={() => { if (isDone) s.setStep(stepInfo.key); }}
                      disabled={!isDone}
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold transition-all flex-shrink-0 ${isDone ? "bg-emerald-500 text-white cursor-pointer hover:scale-105 active:scale-95" : isActive ? "bg-[#0B3D2E] text-white" : isDark ? "bg-zinc-800 text-zinc-500 cursor-default" : "bg-zinc-100 text-zinc-400 cursor-default"}`}>
                      {isDone ? <Check size={11} weight="bold" /> : stepInfo.num}
                    </button>
                    <span className={`text-[10px] hidden lg:block truncate ${isActive ? (isDark ? "text-white font-semibold" : "text-zinc-900 font-semibold") : isDone ? "text-emerald-500 font-medium" : isDark ? "text-zinc-500" : "text-zinc-400"}`}>{stepInfo.label}</span>
                    {i < s.currentSteps.length - 1 && (
                      <div className={`flex-1 h-px mx-1 ${isDone ? "bg-emerald-500/40" : isDark ? "bg-zinc-800" : "bg-zinc-200"}`} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Complexity badge */}
          {s.contractComplexity && s.contractMode === "draft" && (
            <div className="flex items-center gap-2">
              <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold border ${s.contractComplexity === "simple" ? isDark ? "border-blue-500/30 bg-blue-500/10 text-blue-400" : "border-blue-200 bg-blue-50 text-blue-600" : isDark ? "border-[#0B3D2E]/40 bg-[#0B3D2E]/10 text-emerald-400" : "border-[#0B3D2E]/30 bg-[#0B3D2E]/5 text-[#0B3D2E]"}`}>
                {s.contractComplexity === "simple" ? <span className="flex items-center gap-1"><FileText size={12} weight="duotone" /> عقد بسيط</span> : <span className="flex items-center gap-1"><Files size={12} weight="duotone" /> عقد تفصيلي</span>}
              </span>
              <button onClick={() => { s.setContractComplexity(null); }}
                className={`text-[10px] underline ${isDark ? "text-zinc-600 hover:text-zinc-400" : "text-zinc-400 hover:text-zinc-600"}`}>
                تغيير
              </button>
            </div>
          )}

          {/* DRAFT MODE STEPS */}
          {s.step === "parties"  && <StepParties isDark={isDark} party1Data={s.party1Data} setParty1Data={s.setParty1Data} party2Data={s.party2Data} setParty2Data={s.setParty2Data} />}

          {s.step === "domain" && (
            <>
              <StepDomain
                isDark={isDark}
                contractMode={s.contractMode}
                setContractMode={s.setContractMode}
                contractType={s.contractType}
                setContractType={s.setContractType}
                contractLanguage={s.contractLanguage}
                setContractLanguage={s.setContractLanguage}
                customLanguageName={s.customLanguageName}
                setCustomLanguageName={s.setCustomLanguageName}
                customLanguageLayout={s.customLanguageLayout}
                setCustomLanguageLayout={s.setCustomLanguageLayout}
                customLanguageBase={s.customLanguageBase}
                setCustomLanguageBase={s.setCustomLanguageBase}
              />
              {/* 🚨 Labor 2025 warning banner */}
              <AnimatePresence>
                {s.contractType === "labor" && (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                    className={`flex gap-3 p-4 rounded-2xl border ${isDark ? "border-emerald-700/30 bg-emerald-900/10" : "border-emerald-200 bg-emerald-50"}`}>
                    <Warning size={16} className="text-emerald-500 flex-shrink-0 mt-0.5" weight="fill" />
                    <div>
                      <p className={`text-[12px] font-bold mb-0.5 ${isDark ? "text-emerald-300" : "text-emerald-800"}`}>
                        تنبيه: نظام العمل المحدَّث 2025
                      </p>
                      <p className={`text-[11px] leading-relaxed ${isDark ? "text-emerald-400/70" : "text-emerald-700"}`}>
                        قد يتأثر عقد العمل بتحديثات نظام العمل لعام 2025 — إجازات الأمومة/الأبوة، فترات التجربة، وآليات الإنهاء.
                        اذكر ما يخصك من هذه التفاصيل في وصف الفكرة لتُراعى عند الصياغة.
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              {/* 🆕 Partnership agreement highlight */}
              <AnimatePresence>
                {s.contractType === "shareholders" && (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                    className={`flex gap-3 p-4 rounded-2xl border ${isDark ? "border-amber-600/30 bg-amber-900/10" : "border-amber-200 bg-amber-50"}`}>
                    <Warning size={16} className="text-amber-500 flex-shrink-0 mt-0.5" weight="fill" />
                    <div>
                      <p className={`text-[12px] font-bold mb-0.5 ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                        اتفاقية المساهمين — أكثر ما يُسبب النزاعات
                      </p>
                      <p className={`text-[11px] leading-relaxed ${isDark ? "text-amber-400/70" : "text-amber-700"}`}>
                        غياب اتفاقية الشركاء الواضحة هو سبب 60%+ من نزاعات الحوكمة في الشركات السعودية.
                        اذكر في وصف الفكرة أو البنود الإضافية ما يهمك تغطيته: نسب الملكية · التصويت · التخارج · حل الخلافات · ميثاق السلوك.
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}

          {s.step === "context"  && <StepContext isDark={isDark} contractDesc={s.contractDesc} setContractDesc={s.setContractDesc} courtType={s.courtType} setCourtType={s.setCourtType} />}
          {s.step === "clauses"  && <StepClauses isDark={isDark} clauses={s.clauses} setClauses={s.setClauses} clauseEdits={s.clauseEdits} setClauseEdits={s.setClauseEdits} newClause={s.newClause} setNewClause={s.setNewClause} additionalClauses={s.additionalClauses} setAdditionalClauses={s.setAdditionalClauses} />}
          {s.step === "review"   && <StepReview isDark={isDark} contractType={s.contractType} clauses={s.clauses} additionalClauses={s.additionalClauses} />}
          {s.step === "submit" && s.contractMode === "draft" && (
            <StepGenerate
              isDark={isDark}
              rows={submitRows}
              price={CONTRACTS_PRO_PRICE}
              phase={run.phase}
              error={run.error}
              run={run}
              chargedPoints={run.chargedPoints}
              creditUsed={run.creditUsed}
              useCredit={useCredit}
              onUseCreditChange={setUseCredit}
              side={draftSide}
              onSide={setDraftSide}
              partyNames={{ first: partyLabel(s.party1Data), second: partyLabel(s.party2Data) }}
              deal={deal}
              conversationId={run.conversationId}
              draftRun={draftRun}
              draft={draft}
              onReview={reviewDraft}
              onGenerate={generateContract}
              onRestart={() => { resetDraft(); s.setStep("parties"); }}
              humanSubmitting={s.submitting}
              humanErrors={s.submitErrors}
              onHumanOrder={s.submitOrder}
            />
          )}
          {s.step === "submit" && s.contractMode === "review" && (
            <StepRAiReview
              isDark={isDark}
              usable={reviewUsable}
              rows={reviewSubmitRows}
              attachments={s.attachments}
              source={reviewSource}
              phase={reviewRun.phase}
              error={reviewRun.error}
              run={reviewRun}
              chargedPoints={reviewRun.chargedPoints}
              scope={reviewScope}
              onScope={setReviewScope}
              map={contractMap}
              conversationId={reviewRun.conversationId}
              clausesRun={clausesRun}
              review={review}
              parties={{ party: s.rPartyFocus, other: s.rOtherParty, contract_type: reviewContractLabel ?? "" }}
              onRun={runContractReview}
              onRestart={() => { resetReview(); s.setStep("r_identity"); }}
              humanSubmitting={s.submitting}
              humanErrors={s.submitErrors}
              onHumanOrder={s.submitReviewOrder}
            />
          )}

          {/* REVIEW MODE STEPS */}
          {s.step === "r_identity"  && <StepRIdentity isDark={isDark} rPartyFocus={s.rPartyFocus} setRPartyFocus={s.setRPartyFocus} rFears={s.rFears} setRFears={s.setRFears} rOtherParty={s.rOtherParty} setROtherParty={s.setROtherParty} />}
          {s.step === "r_upload"    && (
            <StepRUpload
              isDark={isDark}
              contractType={s.contractType}
              setContractType={s.setContractType}
              attachments={s.attachments}
              uploading={s.uploading}
              attachError={s.attachError}
              attachFiles={s.attachFiles}
              removeAttachment={s.removeAttachment}
              clearAttachError={s.clearAttachError}
              contractText={s.rContractText}
              setContractText={s.setRContractText}
              textFiles={AI_TEXT_FILES_ON}
            />
          )}

          {/* Navigation */}
          <div className="flex items-center justify-between pt-2">
            <button onClick={s.prevStep} disabled={s.currentStepIndex === 0 || draftBusy || reviewBusy}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-[12px] font-semibold border disabled:opacity-30 ${isDark ? "border-white/[0.07] bg-zinc-800 text-zinc-300" : "border-zinc-200 bg-white text-zinc-600"}`}>
              <ArrowRight size={13} /> السابق
            </button>
            {s.currentStepIndex < s.currentSteps.length - 1 && (
              <motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
                onClick={s.nextStep} disabled={!s.canProceed() || s.processing}
                className="flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-6 py-2.5 text-[12px] font-bold text-white shadow-md disabled:opacity-40">
                {s.processing ? (
                  <><motion.div animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                    className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white" />معالجة...</>
                ) : (
                  <>التالي <ArrowLeft size={13} /></>
                )}
              </motion.button>
            )}
          </div>

          <div className="flex justify-center mt-2">
            <button onClick={() => { resetDraft(); resetReview(); s.setContractMode(null); s.setContractComplexity(null); }} disabled={draftBusy || reviewBusy}
              className={`text-[11px] underline transition-colors disabled:opacity-40 ${isDark ? "text-zinc-600 hover:text-zinc-400" : "text-zinc-400 hover:text-zinc-600"}`}>
              تغيير الوضع ({s.contractMode === "draft" ? "صياغة عقد" : "مراجعة عقد"})
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// useSearchParams() (read inside AIContractsPageInner, for the ?contract=
// link above) requires a Suspense boundary in Next 16 — same pattern
// src/app/ai/analyze/page.tsx already uses for the same hook.
export default function AIContractsPage() {
  return (
    <Suspense>
      <AIContractsPageInner />
    </Suspense>
  );
}
