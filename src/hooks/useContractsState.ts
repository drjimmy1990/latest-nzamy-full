import { useState, useCallback } from "react";
import { STEPS_DRAFT, STEPS_DRAFT_SIMPLE, STEPS_REVIEW, StepKey, PartyData, EMPTY_PARTY } from "@/components/contracts/types";
import { INITIAL_CLAUSES, CONTRACT_TYPES } from "@/components/contracts/constants";
import { validateContractsIntake, partyIsNamed, reviewUploadReady } from "@/lib/services/orderIntake.contracts";
import { representativeIdOk } from "@/lib/services/orderIntake";
import { createServiceOrder } from "@/lib/services/serviceOrders";
import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { createShare } from "@/lib/services/shareService";
import { useSessionState } from "@/hooks/useSessionState";
import { serviceRequestLimitNotice } from "@/lib/services/serviceRequestRateLimit";

/** P2-3 (batch l12): محترف العقود keeps its mode, step and typed fields for this tab (toolStepState.ts). */
const CONTRACTS_STEP_TOOL = "contracts-pro";
const CONTRACT_STEP_KEYS: readonly StepKey[] = Array.from(new Set([...STEPS_DRAFT, ...STEPS_DRAFT_SIMPLE, ...STEPS_REVIEW].map((s) => s.key as StepKey)));

/**
 * Map a thrown submitOrder error to Arabic user-facing copy. Mirrors
 * useDraftState.ts's submitErrorMessageAr — the underlying message (which
 * may be English, e.g. "Unauthorized", or a raw Postgres error) is logged
 * for developers but never shown to the user.
 */
function submitErrorMessageAr(err: unknown): string {
  // q٦٦ (l27): the per-account limit's own polite sentence, as the server wrote it.
  const limited = serviceRequestLimitNotice(err);
  if (limited) return limited;
  const raw = err instanceof Error ? err.message : String(err);
  console.error("[useContractsState] submitOrder failed:", raw);
  if (raw === "Unauthorized") {
    return "انتهت جلستك — يرجى تسجيل الدخول مجدداً ثم إعادة المحاولة.";
  }
  return "تعذّر إرسال الطلب — حاول مجدداً";
}

/**
 * `linkedContract` — set by the page when the wizard was opened from an
 * existing contract's «افحص العقد بالذكاء الاصطناعي» link
 * (?contract=<id>, read + resolved to a title there via getContract()).
 * Threaded straight through to both submit paths below so the fulfilment
 * team's order carries which contract this request is about; the intake
 * validators (orderIntake.contracts.ts) know nothing of these two fields —
 * they are merged into the already-validated intake, never sent through
 * validateContractsIntake, which only ever passes through the fields it
 * knows about.
 */
export function useContractsState(linkedContract?: { id: string; title: string } | null) {
  const [step, setStep] = useSessionState<StepKey>(CONTRACTS_STEP_TOOL, "step", "parties", { allowed: CONTRACT_STEP_KEYS });
  const [processing, setProcessing] = useState(false);
  const [copied, setCopied] = useState(false);

  // B0 — Mode selector
  const [contractMode, setContractMode] = useSessionState<"draft" | "review" | null>(CONTRACTS_STEP_TOOL, "contractMode", null, { allowed: ["draft", "review", null] });

  // B0.5 — Complexity selector (simple = 1-2 pages, detailed = 5+ pages)
  const [contractComplexity, setContractComplexity] = useSessionState<"simple" | "detailed" | null>(CONTRACTS_STEP_TOOL, "contractComplexity", null, { allowed: ["simple", "detailed", null] });

  // Step 1 — Parties
  const [party1Data, setParty1Data] = useSessionState<PartyData>(CONTRACTS_STEP_TOOL, "party1Data", { ...EMPTY_PARTY, type: "company" });
  const [party2Data, setParty2Data] = useSessionState<PartyData>(CONTRACTS_STEP_TOOL, "party2Data", { ...EMPTY_PARTY, type: "individual" });

  // Step 2 — Domain
  const [contractType, setContractType] = useSessionState(CONTRACTS_STEP_TOOL, "contractType", "");
  const [contractLanguage, setContractLanguage] = useSessionState<"ar" | "en" | "ar_en" | "custom">(CONTRACTS_STEP_TOOL, "contractLanguage", "ar");
  const [customLanguageName, setCustomLanguageName] = useSessionState(CONTRACTS_STEP_TOOL, "customLanguageName", "");
  const [customLanguageLayout, setCustomLanguageLayout] = useSessionState<"single" | "dual">(CONTRACTS_STEP_TOOL, "customLanguageLayout", "dual");
  const [customLanguageBase, setCustomLanguageBase] = useSessionState<"ar" | "en">(CONTRACTS_STEP_TOOL, "customLanguageBase", "ar");

  // Step 3 — Context
  const [contractDesc, setContractDesc] = useSessionState(CONTRACTS_STEP_TOOL, "contractDesc", "");
  const [courtType, setCourtType] = useSessionState(CONTRACTS_STEP_TOOL, "courtType", "");

  // Step 4 — Clauses
  const [clauses, setClauses] = useSessionState(CONTRACTS_STEP_TOOL, "clauses", INITIAL_CLAUSES);
  const [clauseEdits, setClauseEdits] = useSessionState<Record<number, string>>(CONTRACTS_STEP_TOOL, "clauseEdits", {});
  const [newClause, setNewClause] = useState("");
  const [additionalClauses, setAdditionalClauses] = useSessionState<string[]>(CONTRACTS_STEP_TOOL, "additionalClauses", []);

  // Step 5 — Best practices
  const [bpSearching, setBpSearching] = useState(false);
  const [bpDone, setBpDone] = useState(false);
  const [appliedBP, setAppliedBP] = useState<Set<string>>(new Set());
  const [skipBP, setSkipBP] = useState(false);
  const [deepSearch, setDeepSearch] = useState(false);

  // I1 — Client sharing states
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [sharePasscode, setSharePasscode] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [shareGenerating, setShareGenerating] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  // Review Mode States
  const [rPartyFocus, setRPartyFocus] = useSessionState(CONTRACTS_STEP_TOOL, "rPartyFocus", "");
  const [rFears, setRFears] = useSessionState(CONTRACTS_STEP_TOOL, "rFears", "");
  const [rOtherParty, setROtherParty] = useSessionState(CONTRACTS_STEP_TOOL, "rOtherParty", "");
  const [rContractText, setRContractText] = useSessionState(CONTRACTS_STEP_TOOL, "rContractText", "");
  const [rClauseDecisions, setRClauseDecisions] = useState<Record<string, "accept" | "edit" | "reject"> | null>(null);

  // Review mode's file upload (Task C3) — real attachment state from
  // useOrderAttachments(), embedded here the same way useDraftState.ts embeds
  // it, so StepRUpload and submitReviewOrder() share one source of truth.
  const {
    attachments, uploading, attachError, attachFile, attachFiles, removeAttachment, clearAttachError,
  } = useOrderAttachments();

  // Drafting Mode States
  const [paraEdits, setParaEdits] = useState<Record<string, string>>({});
  const [generalEdits, setGeneralEdits] = useState("");

  // Submit step — Task C2 (draft) / Task C3 (review). Both modes' "submit"
  // step share this submitting/submitErrors pair; only one mode is ever
  // active at a time, and submitOrder()/submitReviewOrder() each reset
  // setSubmitErrors([]) at the top of their own run.
  const [submitting, setSubmitting] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);

  /**
   * Owner item 174 — this used to mint a `Math.random()` token + 6-digit code
   * straight into React state and persist nothing, so every link it produced
   * 404'd at POST /api/v1/share/[token]/verify (document_shares had no
   * writer). Now it asks the real backend (shareService.createShare) for a
   * share row, which is why it is async and can fail.
   *
   * There is no dedicated "which document" input on this hook's ClientSharePanel
   * (`onGenerate: () => void`, called by src/components/contracts/steps/draft/
   * StepApproval.tsx and .../review/StepRReport.tsx — not this task's files),
   * so this shares the first uploaded review-mode attachment. Draft mode never
   * collects one, so it sets an honest error instead of minting a link to
   * nothing.
   */
  async function generateShareLink() {
    setShareError(null);
    const attachment = attachments[0];
    if (!attachment) {
      setShareError("لا يوجد مستند مرفوع لمشاركته — أرفق ملفاً أولاً.");
      return;
    }
    setShareGenerating(true);
    try {
      const result = await createShare({ attachmentId: attachment.documentId, withPasscode: true });
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      setShareLink(`${origin}${result.url}`);
      setSharePasscode(result.passcode);
    } catch (err) {
      console.error("[useContractsState] generateShareLink failed:", err);
      setShareError(err instanceof Error ? err.message : "تعذّر إنشاء رابط المشاركة");
    } finally {
      setShareGenerating(false);
    }
  }

  async function startBPSearch() {
    setBpSearching(true);
    await new Promise(r => setTimeout(r, 2200));
    setBpSearching(false);
    setBpDone(true);
  }

  const currentSteps =
    contractMode === "review" ? STEPS_REVIEW
    : contractComplexity === "simple" ? STEPS_DRAFT_SIMPLE
    : STEPS_DRAFT;
  const currentStepIndex = currentSteps.findIndex(s => s.key === step);

  function canProceed() {
    if (contractMode === "review") {
      // Matches validateContractsIntake's review-mode requirements exactly
      // (Task B2): representing (rPartyFocus) must be non-empty — no length
      // minimum — and at least one attachment. Both are stopped here, not
      // three steps later at submit, mirroring the contractDesc gate below
      // (Task C2). contractType has no validator requirement for review
      // mode, so it is not gated — replaces the old `!!contractType` check,
      // which tested the wrong field entirely (Task C3).
      if (step === "r_identity") return rPartyFocus.trim().length > 0;
      // `!uploading` closes a race: r_upload no longer triggers the
      // processing-overlay delay (that was fake theatre for the removed
      // r_analysis screen — see nextStep() below), so without this a second
      // file mid-upload could be abandoned by clicking "التالي" the instant
      // the first attachment lands, unmounting StepRUpload and losing that
      // in-flight upload from the payload submitReviewOrder() later reads.
      if (step === "r_upload") return reviewUploadReady(attachments, rContractText, uploading);
      return true;
    }
    // Task 12: matches validateContractsIntake's draft-mode parties gate
    // exactly (partyIsNamed — a non-empty fullName, companyName or
    // entityName, the three shapes PartyData supports) so the client is
    // stopped at the form, not three steps later at submit. Both parties
    // (STEPS_DRAFT and STEPS_DRAFT_SIMPLE both include "parties" — see
    // types.ts) must be named; a stricter wizard than validator would block
    // legitimate company/government orders, a laxer one would reproduce the
    // dead-end this task fixes.
    // A typed representative ID must be one (§3.5-3b) — the same check the
    // intake and the AI run make, so nobody is stopped after the form.
    if (step === "parties") {
      return partyIsNamed(party1Data) && partyIsNamed(party2Data) && representativeIdOk(party1Data) && representativeIdOk(party2Data);
    }
    // contractDesc is the brief the admin drafts from when no document is
    // uploaded (draft mode never collects one) — match
    // validateContractsIntake's MIN_CONTRACT_DESC (20 chars) so the client
    // is stopped here, not three steps later at submit (Task C2).
    if (step === "context") return contractDesc.trim().length >= 20;
    // domain step is optional — always can proceed
    return true;
  }

  // ── Submit (draft mode) — Task C2 ─────────────────────────────────────
  // Carries only what each draft path actually collected: STEPS_DRAFT_SIMPLE
  // skips "domain" and "clauses", so contractType/language/selectedClauses
  // stay legitimately absent on that path rather than shipping stale
  // never-shown defaults (see recon-contracts.md §9).
  function buildIntake(): Record<string, unknown> {
    const isDetailed = contractComplexity === "detailed";
    return {
      schemaVersion: 1,
      service: "contracts",
      mode: "draft",
      ...(contractComplexity ? { complexity: contractComplexity } : {}),
      parties: { one: party1Data, two: party2Data },
      contractDesc,
      ...(courtType ? { courtType } : {}),
      ...(isDetailed && contractType ? { contractType } : {}),
      ...(isDetailed ? { language: contractLanguage } : {}),
      ...(isDetailed && contractLanguage === "custom"
        ? { customLanguageName, customLanguageLayout, customLanguageBase }
        : {}),
      ...(isDetailed
        ? {
            // clauseEdits[c.id] can be "" (user cleared the edit box without
            // cancelling it) — fall back to the original title rather than
            // dropping a still-checked clause from the payload.
            selectedClauses: clauses
              .filter(c => c.checked)
              .map(c => clauseEdits[c.id]?.trim() || c.title),
          }
        : {}),
      additionalClauses,
      attachments: [],
    };
  }

  async function submitOrder(): Promise<void> {
    setSubmitErrors([]);
    const intake = buildIntake();
    const check = validateContractsIntake(intake);
    if (!check.ok) { setSubmitErrors(check.errors); return; }

    setSubmitting(true);
    try {
      const supabase = createBrowserClient();
      const { data: { user } } = await supabase.auth.getUser();
      const { data: profile } = user
        ? await supabase.from("profiles").select("display_name, phone, email").eq("id", user.id).single()
        : { data: null };

      const contractLabel = CONTRACT_TYPES.find(c => c.id === contractType)?.title;
      const intake: Record<string, unknown> = {
        ...(check.value as unknown as Record<string, unknown>),
        ...(linkedContract ? { contractId: linkedContract.id, contractTitle: linkedContract.title } : {}),
      };
      const order = await createServiceOrder({
        service: "contracts",
        title: `محترف العقود — ${contractLabel || "صياغة عقد"}`,
        description: contractDesc.slice(0, 200),
        intake,
        attachments: [],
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

  // ── Submit (review mode) — Task C3 ────────────────────────────────────
  // Mirrors submitOrder() (draft) and useDraftState.ts's submitOrder(). The
  // uploaded contract (attachments) is the deliverable; rPartyFocus/rFears/
  // rOtherParty are the genuine free text StepRIdentity always collected but
  // that, before this task, reached nowhere (recon-contracts.md §3).
  function buildReviewIntake(): Record<string, unknown> {
    return {
      schemaVersion: 1,
      service: "contracts",
      mode: "review",
      ...(contractType ? { contractType } : {}),
      representing: rPartyFocus,
      ...(rFears.trim() ? { concerns: rFears } : {}),
      ...(rOtherParty.trim() ? { otherParty: rOtherParty } : {}),
      ...(rContractText.trim() ? { contractText: rContractText } : {}),
      attachments,
    };
  }

  async function submitReviewOrder(): Promise<void> {
    setSubmitErrors([]);
    const intake = buildReviewIntake();
    const check = validateContractsIntake(intake);
    if (!check.ok) { setSubmitErrors(check.errors); return; }

    setSubmitting(true);
    try {
      const supabase = createBrowserClient();
      const { data: { user } } = await supabase.auth.getUser();
      const { data: profile } = user
        ? await supabase.from("profiles").select("display_name, phone, email").eq("id", user.id).single()
        : { data: null };

      const contractLabel = CONTRACT_TYPES.find(c => c.id === contractType)?.title;
      const intake: Record<string, unknown> = {
        ...(check.value as unknown as Record<string, unknown>),
        ...(linkedContract ? { contractId: linkedContract.id, contractTitle: linkedContract.title } : {}),
      };
      const order = await createServiceOrder({
        service: "contracts",
        title: `محترف العقود — ${contractLabel ? `مراجعة ${contractLabel}` : "مراجعة عقد"}`,
        description: [rPartyFocus, rFears].filter(Boolean).join(" — ").slice(0, 200),
        intake,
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

  const nextStep = useCallback(async () => {
    const idx = currentStepIndex;
    if (idx >= currentSteps.length - 1) return;
    // No step processes anything on the way (L13 writes the contract on the
    // last step), so moving on is immediate — the 1.4 s "معالجة..." delay
    // after the parties and clauses steps was theatre and is gone.
    setStep(currentSteps[idx + 1].key);
  }, [currentStepIndex, currentSteps, setStep]);

  function prevStep() {
    if (currentStepIndex <= 0) return;
    setStep(currentSteps[currentStepIndex - 1].key);
  }

  return {
    step, setStep, processing, setProcessing, copied, setCopied,
    contractMode, setContractMode, currentSteps, currentStepIndex,
    contractComplexity, setContractComplexity,
    nextStep, prevStep, canProceed,
    party1Data, setParty1Data, party2Data, setParty2Data,
    contractType, setContractType, contractLanguage, setContractLanguage,
    customLanguageName, setCustomLanguageName, customLanguageLayout, setCustomLanguageLayout, customLanguageBase, setCustomLanguageBase,
    contractDesc, setContractDesc, courtType, setCourtType,
    clauses, setClauses, clauseEdits, setClauseEdits, newClause, setNewClause, additionalClauses, setAdditionalClauses,
    bpSearching, setBpSearching, bpDone, setBpDone, appliedBP, setAppliedBP, skipBP, setSkipBP, deepSearch, setDeepSearch, startBPSearch,
    shareLink, setShareLink, sharePasscode, setSharePasscode, linkCopied, setLinkCopied, clientEmail, setClientEmail, clientPhone, setClientPhone, generateShareLink, shareGenerating, shareError,
    rPartyFocus, setRPartyFocus, rFears, setRFears, rOtherParty, setROtherParty, rContractText, setRContractText, rClauseDecisions, setRClauseDecisions,
    paraEdits, setParaEdits, generalEdits, setGeneralEdits,
    submitting, submitErrors, submitOrder,
    attachments, uploading, attachError, attachFile, attachFiles, removeAttachment, clearAttachError, submitReviewOrder,
  };
}
