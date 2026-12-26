/**
 * tools.ts — the registry of AI tools (docs/plans/2026-10-26-ai-services-n8n-plan.md
 * §1, §5). One entry per tool: who may use it, what it costs, how long it may
 * take, which n8n webhook runs it, and the shape of its input and output.
 * Everything the run pipeline (runCore.ts) checks BEFORE the webhook comes
 * from here, so a tool is only ever as open as its entry says.
 *
 * Runtime overrides (mode, daily limit) live in platform_settings.ai_tools
 * (aiToolsConfig.ts) and are editable from admin without a deploy.
 *
 * Pure: no imports outside src/lib/ai except the pure national-ID rule
 * (services/clientIdentityRules.ts, itself import-free), so `node --test` runs it.
 */
import { LEGAL_RESEARCH_PRICE, LEGAL_RESEARCH_TOOL, legalResearchInput, legalResearchOutput, researchLimits } from "./legalResearch.ts";
import { LEGAL_STUDY_PRICE, LEGAL_STUDY_TOOL, legalStudyInput, legalStudyOutput } from "./legalStudy.ts";
import { DUE_DILIGENCE_PRICE, DUE_DILIGENCE_TOOL, dueDiligenceInput, dueDiligenceOutput } from "./dueDiligence.ts";
import { extractLegalRefs, missingLegalRefs } from "./legalRefs.ts";
import { strictNationalId } from "../services/clientIdentityRules.ts";
import { DRAFT_KINDS, draftKindPrice, isDraftKind } from "./draftKinds.ts";
import { measurePaste } from "./pageCount.ts";
import type { RetrievalLimits } from "./retrieval.ts";
import type { FileRules } from "./aiFiles.ts";
import type { FilesFactsKind } from "./filesFacts.ts";
import { citedSourceIds, normalizeCitationMarkers, stripCitationMarkers } from "./citationMarkers.ts";
import { courtReadiness } from "./memoBlanks.ts";
import {
  isNegotiationInput, negotiationInput, NEGOTIATION_OPEN, negotiationOutput, negotiationPrior, negotiationTexts, negotiationTurn, ROUNDS_MAX,
} from "../contracts/negotiation.ts";
import {
  isMemoReviewInput, MEMO_EDITS_MAX, MEMO_REVIEW_OPEN, memoReviewFromPrior, memoReviewInput, memoReviewOutput, memoReviewTurn,
} from "./memoReview.ts";
import {
  isStagedInput, isStagedStage, mapMarkers, STAGED_PATH, STAGED_RUNS_MAX, STAGED_STAGES, stagedCarry, stagedFromPrior, stagedPrior, stagedTurn,
  type CarryPlan, type PriorRun, type StagedStage,
} from "./sayeghStaged.ts";
import { V2_DONE_STAGES } from "./sayeghV2Platform.ts";
import {
  SIMPLE_CONTRACT_DEFAULT_PRICE,
  SIMPLE_CONTRACT_NOTICE_AR,
  SIMPLE_CONTRACT_PRICE_KEY,
  SIMPLE_CONTRACT_ROLES,
  SIMPLE_CONTRACT_SERVICES_HREF,
  SIMPLE_CONTRACT_TOOL,
  simpleContractPriceFrom,
} from "./simpleContract.ts";
import {
  SECTION_EDIT_COPY,
  SECTION_EDIT_MAX_PER_MEMO,
  SECTION_EDIT_PHASE,
  SECTION_INSTRUCTION_MAX,
  countSectionEdits,
  sectionEditLimitText,
  sectionEditPrice,
  sectionEditsExhausted,
  type SectionEditCounts,
} from "./sectionEdits.ts";
import {
  asksForCourtPaper, BUSINESS_LETTER_OUTLINE_STAMP_AR, BUSINESS_LETTER_OUTLINE_TYPE, BUSINESS_LETTER_ROLES, BUSINESS_LETTER_TOOL, isBusinessLetterType,
  outlinePleadingIssue,
} from "./businessLetter.ts";
import { LIBRARY_RESEARCH_ORIGIN } from "./libraryHistory.ts";
import { libraryIntent } from "./libraryIntent.ts";
import { withFollowups } from "./followups.ts";
import { LEVEL_RISK, mandatoryFlag, reviewLevel, type MandatoryFlag } from "../contracts/reviewLevels.ts";
import { quoteFinder } from "../contracts/quoteCheck.ts";
import {
  carryFlags, clausesChoices, clausesFromMap, mapChoices, REVIEW_MAP_CLAUSES_MAX, REVIEW_RUNS, reviewTurn, stillSkipped, unmentioned, type MapClause,
} from "../contracts/reviewStaging.ts";
import { DEAL_RUNS, DEAL_SIDES, DEAL_STAGE_COPY, dealOutput, dealTurn, draftChoices, draftFromDeal } from "../contracts/dealStaging.ts";

export type AiToolClass = "fast" | "job";
export type AiModelTier = "fast" | "deep";
/** staff: live for admins only, to test a tool on production before anyone else sees it. */
export type AiToolMode = "off" | "staff" | "review" | "live";

export type InputCheck =
  | { ok: true; input: Record<string, unknown> }
  | { ok: false; error: string };

export interface AiToolSpec {
  id: string;
  /** n8n webhook path under N8N_AI_BASE_URL. */
  n8nPath: string;
  class: AiToolClass;
  tier: AiModelTier;
  /** profiles.user_type values that may run the tool; admins always may. */
  roles: readonly string[];
  /** Art. 18: a consultant (practice_kind) may not run it. */
  consultantBlocked: boolean;
  /**
   * Owner decision (22-23 Nov 2026): an independent consultant runs ONLY the
   * tools that say so here (today: the library assistant). The default is
   * closed, so a tool added tomorrow is shut to him until someone opens it.
   */
  consultantAllowed?: true;
  /**
   * Owner س٢١٤ (25 Nov 2026, batch l16): a professional DRAFTING tool — its
   * output is a document the lawyer files, signs or sends (a pleading, a
   * contract, an opinion, a formal letter). It runs only once the account's
   * licence is verified (aiToolsConfig.toolNeedsLicence, runCore). The
   * analysis tools (case brief, simulator, strength, assistant, board card) do
   * not carry it — except the memo review (brief-check), by the owner's rule in
   * package v3 (memo review). Never on a tool open to individuals.
   */
  licenceRequired?: true;
  /**
   * The price in points, from the validated input (metered tools read `pages`).
   * `priorSectionEdits`: the memo's section edits so far, read by runCore from
   * the conversation's runs for a `sectionEdit` run only (owner ٤١٠).
   * `draftPrices`: l12 (owner N6) the admin's ai_draft_prices, read by runCore
   * for legal-drafter runs; absent → the code defaults (draftKinds.ts).
   */
  price: (
    input: Record<string, unknown>,
    ctx: { pages: number | null; turn?: number; priorSectionEdits?: SectionEditCounts; draftPrices?: Readonly<Partial<Record<string, number>>>; settingPrice?: number },
  ) => number;
  /**
   * Batch l12 simpledraft (owner ١٢٣): the price is an admin setting. runCore
   * reads platform_settings `key` right before `price` and hands the parsed
   * points in as ctx.settingPrice (absent when the row is missing or
   * malformed: `price` then falls back to its default). A failed read refuses
   * the run, uncharged.
   */
  priceSetting?: { key: string; parse: (value: unknown) => number | null };
  /**
   * Owner ٤١٠ (legal-drafter): a run whose input.phase is `phase` edits one
   * section of the memo. runCore counts the memo's earlier section edits for
   * `price`, and starts it through public.ai_start_section_edit, which counts
   * again under the start lock (sectionEdits.ts). Such a run never spends a
   * founder credit.
   */
  sectionEdit?: { phase: string };
  /**
   * A library tool's run that may succeed citing none of the texts it was sent
   * (stored as is, unflagged). Owner ٤١٠: a section edit of a section that cited
   * nothing (the parties' data, a reworded preamble).
   */
  citationsOptional?: (input: Record<string, unknown>) => boolean;
  /**
   * Owner ٣٠ (18 Nov 2026, batch l7 decision 6; replaces owner ٤١٢'s daily
   * free quick question): the account's free questions, ONCE — 10 for a
   * lawyer, 5 for an individual (platform_settings
   * free_questions_by_account_type; freeQuestion.ts). runCore spends one,
   * with no opt-in, while the status says some are left: the run starts at
   * price 0 through public.ai_start_free_question, which recounts under the
   * start lock; if it refuses (the last one taken meanwhile), the same request
   * is charged the normal price it showed.
   */
  freeQuestions?: boolean;
  /**
   * Q181 (ب, batch l13): a tool that runs ONLY as one of the account's free
   * questions («مساعد نظامي», `floating`). runCore refuses it, uncharged,
   * when no free question applies (none left, not the account's free tool,
   * not verified), and when ai_start_free_question refuses it never falls
   * back to a paid start. Admins run it free. Needs `freeQuestions`.
   */
  freeQuestionsOnly?: true;
  /** Runs per user per Riyadh day while nothing else limits them (plan §1.2). */
  dailyLimit: number;
  /** The mode until an admin sets one in platform_settings.ai_tools. */
  defaultMode: AiToolMode;
  /** Job tools: how long until the sweeper fails and refunds the run. */
  jobDeadlineSeconds?: number;
  /**
   * A chat tool (L4): runs share a conversation_id, the earlier turns are read
   * back from ai_runs (never taken from the browser) and sent as `history`, and
   * `price` gets the 0-based `turn`. A conversation holds `maxMessages` runs.
   * `turnMax` (Q458): the longest text one history turn carries, cut on the
   * server whatever the stored run holds.
   */
  conversation?: {
    maxMessages: number;
    historyPairs: number;
    field: string;
    replyField: string;
    turnMax?: number;
    /** l27 P0: a chat whose short follow-up («نعم») is searched with the conversation (runCore followUpSearchText). */
    chat?: boolean;
    /** The earlier runs are read with their ids (a later stage takes its texts from one of them). */
    ids?: true;
  };
  /**
   * A conversation tool whose turns are different steps (L14: the analysis,
   * then the draft): the Arabic refusal of a turn out of order, or null. Runs
   * after the conversation's earlier runs are read and before the charge.
   */
  checkTurn?: (
    input: Record<string, unknown>,
    turn: number,
    prior: readonly PriorRun[],
    /** Owner ١٦٦ (l13): the memo's included section edits (admin setting), read by runCore for a section edit. */
    ctx?: { sectionEditsIncluded?: number },
  ) => string | null;
  /**
   * Rebuilds, from the conversation's stored runs, the parts of the input the
   * server already holds, so the browser's copy is never trusted (owner ٤١٠:
   * the section being edited as it now reads, whether it cited, the memo's
   * frame). Runs right after checkTurn passed; a refusal is uncharged.
   */
  fromPrior?: (input: Record<string, unknown>, prior: readonly PriorRun[]) => InputCheck;
  /** C2: a later turn reads the files the first one was started with (ai_runs.file_ids), never the browser's list. */
  filesFromFirstTurn?: boolean;
  /** `false`: the run keeps its files for the check of its references, and the workflow is not sent them (it read them in an earlier stage). */
  sendsFiles?: false;
  /**
   * R2 «الصائغ المرحلي»: the settings an input runs under, when they are not the tool's own. The tool stays one (its id,
   * gate, prices and texts); its stage decides the workflow, the search and the shape of the answer. Asked once the
   * input is valid, and again when its result arrives. null = the tool's own settings.
   */
  variant?: (input: Record<string, unknown>) => AiToolSpec | null;
  /** The super admin alone runs it, whatever the tool's mode is: a stage tried on a tool that is already open. */
  superAdminOnly?: boolean;
  /** The library's gate is asked though this run reads no text of it: the work it starts will. */
  asksLibrary?: true;
  /** The input field that holds signed library texts (sealedTexts.ts): opened before the charge, refused when one is not this user's. */
  sealedTexts?: string;
  /** Library texts taken from an earlier run of the conversation, before a search or instead of it (carriedSources.ts). */
  carry?: (input: Record<string, unknown>) => CarryPlan | null;
  /** The input of a run whose `optional` texts cannot be read (kept by no release before 26 Dec 2026): asked before anything is stored. */
  withoutCarried?: (input: Record<string, unknown>) => Record<string, unknown>;
  /** What the workflow reads of the earlier runs' own work: sent as `prior`, never stored in the run's input. */
  priorForPackage?: (input: Record<string, unknown>, prior: readonly PriorRun[]) => Record<string, unknown> | null;
  /** The earlier runs' memos are read with the blanks the lawyer filled (blankFillCore.ts); the stored runs stay as written. */
  priorFilled?: true;
  /** C2: how many runs one work takes; the day's limit is multiplied by it, so it counts works. */
  runsPerUse?: number;
  /** The input says its facts are in the files (L14): the run is refused, before the charge, without any. */
  filesRequired?: (input: Record<string, unknown>) => boolean;
  /** What `filesRequired` says when the general «مستندات الوقائع» copy would name the wrong thing. */
  filesRequiredCopy?: string;
  /**
   * The input field the user may paste text into instead of uploading: the text
   * reaches n8n as one virtual text/plain file (runCore, the link in
   * fileTextServe.ts), so the tool's workflow does not change. The field stays
   * in ai_runs.input, because the link reads it there, and is left out of the
   * package's input, so the text travels once.
   */
  pasteAsFile?: { field: string; name: string; maxChars: number };
  /**
   * Wave 3: the tool reads the user's vault files (aiFiles.ts). The files are
   * checked, counted and signed before the charge, and `price` gets the total
   * `pages`. A tool without this refuses any fileIds.
   */
  files?: FileRules;
  /** Letter-type tools sign with the user's name (plan §2.2); every other tool gets null. */
  sendsDisplayName?: boolean;
  /**
   * Owner Q485: the input field that must not ask for a memo / claim / appeal
   * (draftingRequest.ts). Such a message is refused right after validateInput,
   * before anything is charged or sent to n8n.
   */
  draftingGuard?: { field: string };
  /**
   * Owner ١٣ / ٢٢ (MANDATORY before launch): the free-text field checked for a
   * prompt-extraction attempt before anything is charged or sent to n8n, and
   * the reply field checked for the prompt coming back before it is stored
   * (extractionGuard.ts, assistantGuard.ts, runCore).
   */
  promptGuard?: { field: string; replyField: string };
  /**
   * T17a (batch l11): the input field naming one of the caller's own cases.
   * The run route reads that case server-side (assistantCase.ts, RLS + own
   * rows only) before the charge and sends its summary as the package's
   * `case`; a case that is not his refuses the run, uncharged.
   */
  caseFrom?: string;
  /**
   * Wave 2: the tool answers from library texts the app retrieves (retrieval.ts).
   * Such a tool passes the library gate and the assistant's tier rule before
   * the charge, is refunded when nothing in the library matches, and fails
   * (refunded) when its answer cites none of the texts it was given.
   */
  retrieval?: RetrievalLimits & {
    /** The input field the searches are written from. */
    from: string;
    /** The input field naming an article to send first, whatever the searches find (L5 «اشرح لي»). */
    pinFrom?: string;
    /** The input field naming ONE merged regulation item under that article («اشرح لي» on its block; owner v9, OWN15-07 ب). */
    pinRegulationFrom?: string;
    /** The input field naming the law page the user is on: searched before the whole library (L5). */
    scopeFrom?: string;
    /**
     * T14-Q485 (batch l11): the limits for this input, when they depend on it
     * (the library assistant's type chips); null or absent → the limits above.
     */
    limitsFor?: (input: Record<string, unknown>) => RetrievalLimits | null;
    /**
     * Owner ٤١٣ option A (quick-answer only): an answer that cites none of the
     * texts is stored with `ungrounded: true` and charged, instead of failing
     * and refunding. `field` is the output's answer text: when it is only the
     * model's «لا تجيب النصوص المتاحة…» sentence (isLibraryNoAnswer), the run
     * still fails as ungrounded and is refunded — nobody pays for a refusal.
     */
    allowUngrounded?: { field: string };
    /** The text searched with is a whole case, never searched inside one law it mentions (RetrievalPin.wholeCase). */
    wholeCase?: true;
    /**
     * l27 P0 (owner item ٢): true when this input's facts are in the attached
     * files only — runCore reads them (deps.readFilesFacts) and searches with them.
     */
    seedFromFiles?: (input: Record<string, unknown>) => boolean;
    /** What those files are, so they are read as that; a case when absent. */
    filesKind?: FilesFactsKind;
    /**
     * l27 P1 (owner ٥.٣): keep the court principles the search found and the answer
     * did not cite on the output (`consulted_sources`, runCore.consultedSources), so
     * the page lists them under the sources and source-preview opens them.
     */
    keepConsulted?: boolean;
    /** OP-2: the searches the app ran travel in the package as `searches`, so the result can say where it looked. */
    sendSearches?: boolean;
    /** A search that broke down fails the run, though its answer may cite nothing: «no basis» must mean the library holds none. */
    orFail?: true;
    /** The texts are stored on the run beside their references: a later stage of the memo is sent the same ones (carriedSources.ts). */
    keepTexts?: true;
    /**
     * l28 fix round 1, item 11 (owner ٩: «إمدادهما بالجراف والمكتبة»): the library
     * texts are a help to the tool, never a gate. The library's own gate refusing
     * the account (the Pro tier, the closed switch) or a caller without the
     * library (no libraryAccess / retrieve) runs the tool WITHOUT texts — the
     * paywalled texts never reach an account the library refuses — and no
     * searches, nothing found or the sources not stored go on without them
     * (runCore). Pair it with `citationsOptional` so an answer citing no text is
     * never refunded. A tool with this flag is not a «library tool» (no
     * library_tier refusal on its page).
     */
    optional?: boolean;
  };
  validateInput: (raw: unknown) => InputCheck;
  /**
   * The output that may be stored and shown, or null when it breaks the tool's
   * shape. `input` is the validated input the run was started with, for tools
   * whose output must keep something of it (منقح ناجز keeps every reference).
   */
  validateOutput: (raw: unknown, input: Record<string, unknown>) => Record<string, unknown> | null;
}

/** The fast tools' wait for n8n's «Respond to Webhook» (nginx in front of the app cuts at 60 s). */
export const FAST_TIMEOUT_MS = 50_000;
/** A fast run's deadline for the sweeper: past the wait, in case the server died mid-call. */
export const FAST_DEADLINE_SECONDS = 90;
export const DEFAULT_JOB_DEADLINE_SECONDS = 15 * 60;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Trimmed text of 1..max characters, or null. */
export function boundedText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 && t.length <= max ? t : null;
}

// ── wave 0: the two round-trip tests (plan §5, «Wave 0», N0) ────────────────
// Off by default. An admin turns one on, runs it, and turns it off again. They
// cost 1 point so the charge and the refund show in the ledger.
function echoInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const text = boundedText(raw.text, 500);
  if (!text) return { ok: false, error: "النص مطلوب (حتى ٥٠٠ حرف)" };
  return { ok: true, input: { text, use_model: raw.use_model === true } };
}

function echoOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const echo = boundedText(raw.echo, 2000);
  return echo ? { echo } : null;
}

const ECHO_ROLES = ["lawyer", "firm"] as const;

/**
 * Every registered customer account type: profiles.user_type minus `admin`.
 * Owner ٤١٧, answer of 8 Nov 2026 (it reverses his 7 Nov answer, which had
 * opened every tool to every registered account): only the general guidance
 * tools stay open to all of these — the quick answer (the two legal-opinion
 * types were too, until owner ١٢٢ closed them to lawyers and firms). Every one of these types can buy points (priceBook top-ups). An admin
 * passes every tool anyway (toolRoleRefusal). Art. 18's consultant lock is the
 * separate `consultantBlocked` flag, and a tool that searches the library still
 * needs the library AI's own tier (runs/route.ts).
 */
export const REGISTERED_ROLES = ["individual", "lawyer", "firm", "corporate", "micro", "provider", "government", "ngo"] as const;

/**
 * Owner ٤١٧, answer of 8 Nov 2026: «الصائغ القانوني» و«محترف العقود» و«مفاوض
 * العقود» و«إحاطة القضية وطلبات الموكل» are for licensed lawyers and law firms only;
 * individuals and companies get only the general guidance tools. The controller
 * ruling applies the same line to every working tool (drafter, contracts and
 * the review inside it, negotiator, case brief, simulator, strength, najiz,
 * brief check, communicator, assistant, case-board card, contract drafter).
 * The /ai pages these tools live on follow it too (src/lib/ai/lawyerOnlyTools.ts).
 */
export const LAWYER_FIRM_ROLES = ["lawyer", "firm"] as const;

// ── wave 1: text only, fast, no retrieval (plan §5, «Wave 1») ───────────────
// Both start off: D10 (personal data sent to a provider outside the Kingdom)
// must be disclosed before a tool goes live. An admin switches them on.

export const COMMUNICATE_TYPES = ["letter", "email", "wa", "notice", "reply"] as const;
export type CommunicateType = (typeof COMMUNICATE_TYPES)[number];
export const COMMUNICATE_TONES = ["رسمي جداً", "رسمي", "دبلوماسي", "حازم", "تسوية ودية"] as const;
export const COMMUNICATE_BODY_MAX = 3000;
export const COMMUNICATE_TEXT_MAX = 6000;

/** L1 المتحدث الذكي: what to say → the message, in the chosen channel and tone. */
function communicateInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  if (!(COMMUNICATE_TYPES as readonly unknown[]).includes(raw.type)) return { ok: false, error: "اختر نوع الرسالة" };
  if (!(COMMUNICATE_TONES as readonly unknown[]).includes(raw.tone)) return { ok: false, error: "اختر الأسلوب" };
  const body = boundedText(raw.body, COMMUNICATE_BODY_MAX);
  if (!body) return { ok: false, error: "اكتب ما تريد قوله (حتى ٣٬٠٠٠ حرف)" };
  const optional = (v: unknown, max: number): string | null | false => {
    if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) return null;
    return boundedText(v, max) ?? false;
  };
  const recipient = optional(raw.recipient, 150);
  if (recipient === false) return { ok: false, error: "اسم المستلم طويل (حتى ١٥٠ حرفاً)" };
  const subject = optional(raw.subject, 200);
  if (subject === false) return { ok: false, error: "الموضوع طويل (حتى ٢٠٠ حرف)" };
  return { ok: true, input: { type: raw.type, tone: raw.tone, recipient, subject, body } };
}

function communicateOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const text = boundedText(raw.text, COMMUNICATE_TEXT_MAX);
  return text ? { text } : null;
}

/**
 * Owner v9 (16 Dec 2026), rule ح١٢: the message input, its three business kinds only.
 * Owner v10 (19 Dec 2026), OWN18-07: a court paper is no longer refused; the
 * server sets the kind to the simplified outline (the browser cannot choose it).
 */
function businessLetterInput(raw: unknown): InputCheck {
  if (isPlainObject(raw) && !isBusinessLetterType(raw.type)) return { ok: false, error: "اختر نوع الخطاب" };
  const checked = communicateInput(raw);
  if (!checked.ok) return checked;
  const { recipient, subject, body } = checked.input as { recipient: string | null; subject: string | null; body: string };
  return asksForCourtPaper({ recipient, subject, body }) ? { ok: true, input: { ...checked.input, type: BUSINESS_LETTER_OUTLINE_TYPE } } : checked;
}

/**
 * OWN18-07: an outline's own check. It must carry the workflow's `outline`
 * mark (a workflow not yet re-imported writes a letter: refunded, not
 * delivered), no article number and no pleading formula (refunded); the
 * owner's stamp is added here, so it is always there. A letter is as before.
 */
function businessLetterOutput(raw: unknown, input?: Record<string, unknown>): Record<string, unknown> | null {
  const checked = communicateOutput(raw);
  if (!checked || input?.type !== BUSINESS_LETTER_OUTLINE_TYPE) return checked;
  if (!isPlainObject(raw) || raw.outline !== true) return null;
  const text = String(checked.text);
  if (outlinePleadingIssue(text)) return null;
  return { text: `${text}\n\n${BUSINESS_LETTER_OUTLINE_STAMP_AR}`, outline: true };
}

/**
 * The one Najiz limit the platform states and enforces: R5 refuses a memo
 * within it and returns one no longer than it; /ai/najiz-optimizer shows it.
 * (A 10,000 figure for Najiz's own field is unverified and is not used.)
 */
export const NAJIZ_TARGET_CHARS = 9_000;
/** The longest cleaned memo R5 accepts. */
export const NAJIZ_INPUT_MAX = 40_000;

/**
 * L2 منقح ناجز R5: a memo still over the limit after the free R1–R4 rules (run
 * in the browser) → the same memo in ≤ 9,000 characters. A memo already within
 * 9,000 is refused, so nobody pays for nothing. The references are extracted
 * here, sent to the model as `must_keep`, and checked again on the output.
 */
function najizInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw) || typeof raw.text !== "string") return { ok: false, error: "المدخلات غير صالحة" };
  const text = raw.text.trim();
  if (text.length <= NAJIZ_TARGET_CHARS) {
    return { ok: false, error: "النص ضمن الحد بعد التنقيح؛ لا يحتاج إلى اختصار" };
  }
  if (text.length > NAJIZ_INPUT_MAX) return { ok: false, error: "النص أطول من ٤٠٬٠٠٠ حرف؛ قسّمه إلى مذكرتين" };
  return { ok: true, input: { text, must_keep: extractLegalRefs(text) } };
}

/**
 * Owner ٤١٦ (rule v5.2): the free cleanup marks an unfilled field with this
 * (src/app/ai/najiz-optimizer/_blankFields.ts); the paid condense must keep
 * every one, or the lawyer loses the reminder he paid to keep.
 */
export const NAJIZ_NEEDS_CHECK = "[يحتاج تحقق]";

/** How many «[يحتاج تحقق]» markers `text` holds. */
export function countNeedsCheck(text: string): number {
  return text.split(NAJIZ_NEEDS_CHECK).length - 1;
}

function najizOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const text = boundedText(raw.text, NAJIZ_TARGET_CHARS);
  if (!text) return null;
  // Recomputed from the input text, not read from the stored list: the proof
  // that nothing was dropped never rests on data that passed through n8n.
  // No input to check against (never for a fast run) means nothing is proven.
  if (typeof input.text !== "string") return null;
  const required = extractLegalRefs(input.text);
  if (missingLegalRefs(required, text).length > 0) return null;
  // A dropped «[يحتاج تحقق]» fails the run, which refunds it (owner ٤١٦).
  if (countNeedsCheck(text) < countNeedsCheck(input.text)) return null;
  return { text, kept_refs: required };
}

// ── wave 2: answers from the library (plan §5, «Wave 2») ────────────────────

/** n8n's search writer: a question → 2–4 short library searches (retrieval.ts). */
export const LIB_QUERIES_PATH = "nzamy-ai/lib-queries";

export const QUICK_ANSWER_QUESTION_MAX = 1000;
export const QUICK_ANSWER_MAX = 6000;

/** L3 سؤال قانوني سريع: one question → a short answer cited to library texts. */
function quickAnswerInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const question = boundedText(raw.question, QUICK_ANSWER_QUESTION_MAX);
  if (!question || question.length < 8) return { ok: false, error: "اكتب سؤالك (من ٨ إلى ١٬٠٠٠ حرف)" };
  return { ok: true, input: { question } };
}

// l28 Track F: the model's suggested next questions ride with the answer (followups.ts; none → no key).
function quickAnswerOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const answer = boundedText(raw.answer, QUICK_ANSWER_MAX);
  return answer ? withFollowups({ answer }, raw.followups) : null;
}

/**
 * l28 Track F: «مساعد نظامي» (floating) runs quick-answer's workflow, which
 * asks the model for suggested questions; the window shows none, so the
 * package says so (`no_followups`: the rule is not sent and the parser keeps
 * none). Only this checker sets it: quick-answer's drops whatever a client sends.
 */
function floatingInput(raw: unknown): InputCheck {
  const checked = quickAnswerInput(raw);
  return checked.ok ? { ok: true, input: { ...checked.input, no_followups: true } } : checked;
}

/** …and its result never keeps them either. The answer is quick-answer's, unchanged. */
function floatingOutput(raw: unknown): Record<string, unknown> | null {
  const out = quickAnswerOutput(raw);
  return out ? { answer: out.answer } : null;
}

/**
 * Every account type: the library assistant is the library's, not the
 * lawyers' (owner ٢٠٦ / ٢٠٧ / ٢٠٩). Who may use it is the tier rule (Pro or
 * higher, or an admin), which the run route checks for every library tool.
 */
const LIBRARY_ROLES = ["individual", "lawyer", "firm", "corporate", "provider", "micro", "government", "ngo"] as const;

export const LIBRARY_MESSAGE_MAX = 4000;
export const LIBRARY_REPLY_MAX = 6000;
/**
 * Owner Q458: the library assistant answers a follow-up with the last six
 * question/answer turns of its conversation (read back from ai_runs, never
 * from the browser), each turn cut to LIBRARY_HISTORY_TURN_MAX characters. A
 * conversation holds LIBRARY_MESSAGES_PER_CONVERSATION questions; the next
 * starts a new one. Every question still costs 5 points (owner ٢٥٧ / ١٥).
 */
export const LIBRARY_HISTORY_PAIRS = 6;
export const LIBRARY_HISTORY_TURN_MAX = 1500;
export const LIBRARY_MESSAGES_PER_CONVERSATION = 30;
/** Article ids are slugs such as `labor-law__art-80` (library.articles.id). */
const ARTICLE_ID = /^[\p{L}\p{N}_.\-]{1,200}$/u;
const LAW_SLUG = /^[\p{L}\p{N}_.\-]{1,200}$/u;
const REGULATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Explicit chips override inferred intent. All four have keyword fallback. */
export const LIBRARY_SCOPES = ["laws", "principles", "orders", "fiqh"] as const;
export type LibraryScope = (typeof LIBRARY_SCOPES)[number];
export const LIBRARY_SCOPES_LIVE: readonly LibraryScope[] = LIBRARY_SCOPES;
const LIBRARY_SCOPE_LIMITS: Readonly<Record<LibraryScope, RetrievalLimits>> = {
  laws: { laws: 8, principles: 0 },
  principles: { laws: 0, principles: 6 },
  orders: { laws: 0, principles: 0, decrees: 6 },
  fiqh: { laws: 0, principles: 0, feqh: 6 },
};

/** The retrieval limits of a library-assistant input with a scope, or null for «الكل». */
export function libraryScopeLimits(input: Record<string, unknown>): RetrievalLimits | null {
  const scope = input.scope;
  if ((!scope || scope === "all") && typeof input.message === "string") {
    const intent = libraryIntent(input.message);
    if (intent.only === "principle") return LIBRARY_SCOPE_LIMITS.principles;
    if (intent.only === "decree") return LIBRARY_SCOPE_LIMITS.orders;
    if (intent.only === "feqh") return LIBRARY_SCOPE_LIMITS.fiqh;
    if (intent.decree || intent.fiqh) return {
      laws: intent.laws ? 6 : 0, principles: intent.principles || intent.laws ? 3 : 0,
      ...(intent.decree ? { decrees: 3 } : {}), ...(intent.fiqh ? { feqh: 3 } : {}),
    };
  }
  return typeof scope === "string" && (LIBRARY_SCOPES as readonly string[]).includes(scope) ? LIBRARY_SCOPE_LIMITS[scope as LibraryScope] : null;
}

/** L5 مساعد المكتبة: a question inside /laws, optionally about the article the user has open. */
function libraryAssistantInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const message = boundedText(raw.message, LIBRARY_MESSAGE_MAX);
  if (!message || message.length < 2) return { ok: false, error: "اكتب سؤالك (حتى ٤٬٠٠٠ حرف)" };
  // T14-Q485: a chip other than «الكل»; anything else is refused, never guessed.
  let scope: LibraryScope | null = null;
  if (raw.scope !== undefined && raw.scope !== null && raw.scope !== "" && raw.scope !== "all") {
    if (typeof raw.scope !== "string" || !(LIBRARY_SCOPES as readonly string[]).includes(raw.scope)) return { ok: false, error: "نوع البحث غير صالح" };
    scope = raw.scope as LibraryScope;
  }
  // l28 Track H: the research studio marks its questions (libraryHistory.LIBRARY_RESEARCH_ORIGIN),
  // so its history lists them; only that one value, and only when sent.
  let origin: string | null = null;
  if (raw.origin !== undefined && raw.origin !== null && raw.origin !== "") {
    if (raw.origin !== LIBRARY_RESEARCH_ORIGIN) return { ok: false, error: "المدخلات غير صالحة" };
    origin = raw.origin;
  }
  const scoped = (input: Record<string, unknown>): InputCheck => ({
    ok: true,
    input: { ...input, ...(scope ? { scope } : {}), ...(origin ? { origin } : {}) },
  });
  // The law page the chat is on (owner's live test 29 Oct: two different laws
  // got the same labour-law answer because the whole library was searched).
  let law_slug: string | null = null;
  if (raw.law_slug !== undefined && raw.law_slug !== null && raw.law_slug !== "") {
    if (typeof raw.law_slug !== "string" || !LAW_SLUG.test(raw.law_slug)) return { ok: false, error: "معرّف النظام غير صالح" };
    law_slug = raw.law_slug;
  }
  if (raw.article_id === undefined || raw.article_id === null || raw.article_id === "") {
    return scoped({ message, article_id: null, law_slug });
  }
  if (typeof raw.article_id !== "string" || !ARTICLE_ID.test(raw.article_id)) {
    return { ok: false, error: "معرّف المادة غير صالح" };
  }
  // Owner v9 (OWN15-07 ب): the block «اشرح لي» was pressed on — one
  // article_regulations row under this article, read by its id (retrieval.ts).
  if (raw.regulation_id !== undefined && raw.regulation_id !== null && raw.regulation_id !== "") {
    if (typeof raw.regulation_id !== "string" || !REGULATION_ID.test(raw.regulation_id)) return { ok: false, error: "معرّف مادة اللائحة غير صالح" };
    return scoped({ message, article_id: raw.article_id, law_slug, regulation_id: raw.regulation_id });
  }
  return scoped({ message, article_id: raw.article_id, law_slug });
}

function libraryAssistantOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const reply = boundedText(raw.reply, LIBRARY_REPLY_MAX);
  return reply ? withFollowups({ reply }, raw.followups) : null;
}

export const ASSISTANT_CONTEXTS = ["general", "case", "contract", "research"] as const;
export type AssistantContext = (typeof ASSISTANT_CONTEXTS)[number];
/**
 * Q481 / P1-26: «مباشر» answers at once (today's behaviour, and the default);
 * «استجوبني» (Grill-Me) first asks the lawyer the clarifying questions the
 * texts raise, then answers. Sent with every turn; `direct` is NOT written into
 * the input, so a run without the field is exactly what it was before.
 */
export const ASSISTANT_MODES = ["direct", "grill"] as const;
export type AssistantMode = (typeof ASSISTANT_MODES)[number];
export const ASSISTANT_MESSAGE_MAX = 4000;
export const ASSISTANT_REPLY_MAX = 8000;
/**
 * D3: one price buys a conversation of this many messages; the next starts a
 * new one. Owner ٤١١ (7 Nov 2026): 30 points for 15 messages (was 100 for 5).
 */
export const ASSISTANT_MESSAGES_PER_CONVERSATION = 15;
export const ASSISTANT_CONVERSATION_PRICE = 30;

/**
 * The sentence the library tools' prompts tell the model to write when the
 * texts do not answer (n8n/ai/workflows.mjs). A reply that is only this
 * sentence is a refusal, never an answer, so it is never charged (owner ٤١٣).
 */
export const LIBRARY_NO_ANSWER = "لا تجيب النصوص المتاحة في المكتبة عن هذا السؤال";

/** The sentence and the rewordings a model writes for it: «لم تُجب…», «… لا تجيب عن…», without «في المكتبة» or «هذا». */
const NO_ANSWER_FORMS = [
  /(?:لا|لم) (?:تجيب|تجب) النصوص المتاحة(?: في المكتبة)? عن (?:هذا )?السؤال/,
  /النصوص المتاحة(?: في المكتبة)? (?:لا تجيب|لم تجب) عن (?:هذا )?السؤال/,
];

/** True when `text` is the no-answer sentence alone (with punctuation or a few words around it). */
export function isLibraryNoAnswer(text: unknown): boolean {
  if (typeof text !== "string") return false;
  // Diacritics («تُجب») and spacing do not make it a different sentence.
  const t = text.replace(/[\u064B-\u0652\u0640]/g, "").replace(/\s+/g, " ").trim();
  return t.length <= LIBRARY_NO_ANSWER.length + 80 && NO_ANSWER_FORMS.some((re) => re.test(t));
}

/** L4 المستشار الذكي: a lawyer's chat, each message answered from the library. */
function assistantInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const context = raw.context === undefined ? "general" : raw.context;
  if (!(ASSISTANT_CONTEXTS as readonly unknown[]).includes(context)) return { ok: false, error: "اختر نوع السياق" };
  const message = boundedText(raw.message, ASSISTANT_MESSAGE_MAX);
  if (!message || message.length < 2) return { ok: false, error: "اكتب رسالتك (حتى ٤٬٠٠٠ حرف)" };
  const mode = raw.mode === undefined || raw.mode === null ? "direct" : raw.mode;
  if (!(ASSISTANT_MODES as readonly unknown[]).includes(mode)) return { ok: false, error: "اختر طريقة الرد: مباشر أو استجوبني" };
  // T17a: «قضية محددة» may name one of the caller's cases (checked server-side
  // in the run route, assistantCase.ts); no other context carries one.
  let case_id: string | null = null;
  if (raw.case_id !== undefined && raw.case_id !== null && raw.case_id !== "") {
    if (context !== "case" || typeof raw.case_id !== "string" || !ASSISTANT_CASE_ID.test(raw.case_id)) {
      return { ok: false, error: "القضية المختارة غير صالحة" };
    }
    case_id = raw.case_id;
  }
  const input: Record<string, unknown> = { context, message };
  if (mode === "grill") input.mode = mode;
  if (case_id) input.case_id = case_id;
  return { ok: true, input };
}

/** A case id (service_requests.id, text: a UUID or «REQ-…»): the same shape assistantCase.ts checks again. */
const ASSISTANT_CASE_ID = /^[A-Za-z0-9_-]{1,64}$/;

function assistantOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const reply = boundedText(raw.reply, ASSISTANT_REPLY_MAX);
  return reply ? withFollowups({ reply }, raw.followups) : null;
}

/** L6: the cards the lawyer selected, as the model reads them. */
export const CANVAS_CARDS_MAX = 8;
export const CANVAS_SUGGESTIONS_MAX = 3;
const CANVAS_CARD_TYPES = ["person", "doc", "law", "event", "evidence", "custom", "link", "checklist"] as const;
const CANVAS_TEXT_MAX = 2000;

/**
 * L6 بطاقة الكانفاس الذكية: the selected cards of a case board → 1–3 law cards,
 * each tied to a library text the app sent (owner ٢٩١: manual cards stay free).
 * `text` is what the searches are written from.
 */
function canvasCardInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw) || !Array.isArray(raw.cards)) return { ok: false, error: "اختر بطاقة واحدة على الأقل" };
  const cards: Array<{ type: string; title: string; desc: string }> = [];
  for (const c of raw.cards.slice(0, CANVAS_CARDS_MAX)) {
    if (!isPlainObject(c)) continue;
    const title = boundedText(c.title, 200);
    if (!title) continue;
    const type = (CANVAS_CARD_TYPES as readonly unknown[]).includes(c.type) ? String(c.type) : "custom";
    const desc = typeof c.desc === "string" ? c.desc.trim().slice(0, 400) : "";
    cards.push({ type, title, desc });
  }
  if (cards.length === 0) return { ok: false, error: "اختر بطاقة واحدة على الأقل فيها عنوان" };
  const text = cards.map((c) => [c.title, c.desc].filter(Boolean).join(": ")).join("\n").slice(0, CANVAS_TEXT_MAX);
  return { ok: true, input: { cards, text } };
}

function canvasCardOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.cards)) return null;
  const cards: Array<{ sid: string; why: string }> = [];
  for (const c of raw.cards) {
    if (!isPlainObject(c) || typeof c.sid !== "string" || !/^S\d{1,3}$/.test(c.sid)) continue;
    const why = boundedText(c.why, 300);
    if (!why || cards.some((x) => x.sid === c.sid)) continue;
    cards.push({ sid: c.sid, why });
    if (cards.length >= CANVAS_SUGGESTIONS_MAX) break;
  }
  // No pick («لا_يوجد») is a valid shape with no citation: runCore refunds it
  // as ungrounded, with the message that says nothing matched.
  return { cards };
}

// ── wave 3: documents (plan §5, «Wave 3») ───────────────────────────────────

/** L7: the owner's two tiers (٢٨٣), and the limits checked before the charge. */
export const CASE_BRIEF_SMALL_PAGES = 5;
export const CASE_BRIEF_PRICES = { small: 30, large: 150 } as const;
export const CASE_BRIEF_FILES: FileRules = { max: 5, maxPages: 30, maxBytes: 22 * 1024 * 1024 };

const BRIEF_KINDS = ["error", "warning", "info"] as const;
const BRIEF_LEVELS = ["strong", "medium", "weak"] as const;
const BRIEF_PRIORITIES = ["critical", "high", "normal"] as const;
const BRIEF_REQUEST_TYPES = ["document", "info", "witness", "financial"] as const;
const NOT_STATED = "غير مذكور";

const text = (v: unknown, max: number, fallback = ""): string => boundedText(v, max) ?? fallback;
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  (list as readonly unknown[]).includes(v) ? (v as T) : fallback;
/**
 * Owner ١٧٤ / ١١٥ (batch l13): a rating the model did not give (a level, an
 * assessment, a severity) stays null — the screen says «لم يُحدَّد» — instead
 * of a made-up «متوسط» shown as if the engine had judged it.
 */
const ratingOf = <T extends string>(v: unknown, list: readonly T[]): T | null =>
  (list as readonly unknown[]).includes(v) ? (v as T) : null;
const listOf = <T>(v: unknown, max: number, map: (x: unknown) => T | null): T[] =>
  (Array.isArray(v) ? v : []).map(map).filter((x): x is T => x !== null).slice(0, max);

/** L7 «إحاطة القضية وطلبات الموكل» (l28 E, owner ٩): who the lawyer acts for, and whether to list what to ask the client for. */
function caseBriefInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const roleNote = boundedText(raw.role_note, 1000);
  if (!roleNote || roleNote.length < 3) return { ok: false, error: "اكتب صفتك في القضية ومن تمثّل (حتى ١٬٠٠٠ حرف)" };
  return { ok: true, input: { role_note: roleNote, want_requests: raw.want_requests !== false } };
}

/**
 * The model's BriefResult, rebuilt field by field: every string bounded, every
 * level from its fixed list, no field the screen does not show. No link comes
 * from the model (the old mock's options[].tool.href is not part of the shape).
 */
function caseBriefOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !isPlainObject(raw.caseCard)) return null;
  const story = boundedText(raw.story, 4000);
  if (!story) return null;
  const c = raw.caseCard;
  return {
    caseCard: {
      type: text(c.type, 200, NOT_STATED),
      stage: text(c.stage, 200, NOT_STATED),
      position: text(c.position, 300, NOT_STATED),
      parties: text(c.parties, 600, NOT_STATED),
      court: text(c.court, 300, NOT_STATED),
      caseNo: text(c.caseNo, 120, NOT_STATED),
      claim: text(c.claim, 800, NOT_STATED),
    },
    story,
    highlights: listOf(raw.highlights, 12, (h) =>
      isPlainObject(h) && boundedText(h.text, 500) ? { kind: oneOf(h.kind, BRIEF_KINDS, "info"), text: text(h.text, 500) } : null,
    ),
    assessment: ratingOf(raw.assessment, BRIEF_LEVELS),
    assessmentReason: text(raw.assessmentReason, 1000),
    options: listOf(raw.options, 6, (o) =>
      isPlainObject(o) && boundedText(o.label, 200) ? { label: text(o.label, 200), requires: text(o.requires, 400) } : null,
    ),
    questions: listOf(raw.questions, 12, (q) => boundedText(q, 400)),
    clientRequests: listOf(raw.clientRequests, 12, (r) =>
      isPlainObject(r) && boundedText(r.request, 400)
        ? {
            request: text(r.request, 400),
            reason: text(r.reason, 500),
            priority: oneOf(r.priority, BRIEF_PRIORITIES, "normal"),
            type: oneOf(r.type, BRIEF_REQUEST_TYPES, "document"),
          }
        : null,
    ),
  };
}

/** L8: one memo, the gaps report (the full revision stays a team order). */
export const BRIEF_CHECK_PRICE = 200;
// `optional`: the memo may be pasted instead. filesRequired below still refuses a
// run with neither, because a doc job with no file never calls back.
export const BRIEF_CHECK_FILES: FileRules = { max: 1, maxPages: 30, maxBytes: 22 * 1024 * 1024, optional: true };
export const BRIEF_CHECK_PASTE_MIN = 200;
export const BRIEF_CHECK_PASTE_MAX = 60_000;
const FINDING_SEVERITIES = ["high", "medium", "low"] as const;

/**
 * A pasted text (AiToolSpec.pasteAsFile): absent, or within its limits after
 * trim. Over the limit is refused, never cut: the user sees what was not sent.
 * The limits are counted characters (owner ٤٣٩, pageCount.measurePaste: no
 * tashkeel, no tatweel, one space a run), the same count as the paste box; the
 * text kept and sent is the trimmed original.
 */
function pastedText(v: unknown, limits: { min: number; max: number; tooShort: string; tooLong: string }): { text: string | null } | { error: string } {
  const text = typeof v === "string" ? v.trim() : "";
  const m = measurePaste(text, limits);
  if (m.empty) return { text: null };
  if (m.tooShort) return { error: limits.tooShort };
  if (m.tooLong) return { error: limits.tooLong };
  return { text };
}

/** L8 مراجعة وتدقيق مذكرة: the client's capacity and the case's frame for the memo's gaps report. */
function briefCheckInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  if (raw.path !== undefined) return memoReviewInput(raw);
  const capacity = boundedText(raw.client_capacity, 100);
  if (!capacity) return { ok: false, error: "اختر صفة موكّلك" };
  const optional = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const memo = pastedText(raw.memo_text, {
    min: BRIEF_CHECK_PASTE_MIN,
    max: BRIEF_CHECK_PASTE_MAX,
    tooShort: "النص الملصق قصير — الصق المذكرة كاملة (٢٠٠ حرف على الأقل)",
    tooLong: "النص الملصق أطول من ٦٠٬٠٠٠ حرف — ارفعه ملفاً",
  });
  if ("error" in memo) return { ok: false, error: memo.error };
  return {
    ok: true,
    input: {
      client_capacity: capacity,
      court: optional(raw.court, 150),
      case_type: optional(raw.case_type, 150),
      notes: optional(raw.notes, 2000),
      ...(memo.text ? { memo_text: memo.text } : {}),
    },
  };
}

/**
 * The model's report: the findings, a summary, and `cited` — what the memo
 * cites, as written. runCore's enricher (citationCheck.ts) then replaces
 * `cited` with the library's verdict on each one, so the stored result never
 * carries the model's opinion on whether an article exists.
 */
function briefCheckOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const summary = boundedText(raw.summary, 3000);
  if (!summary) return null;
  return {
    summary,
    findings: listOf(raw.findings, 25, (f) =>
      isPlainObject(f) && boundedText(f.issue, 800)
        ? {
            severity: ratingOf(f.severity, FINDING_SEVERITIES),
            location: text(f.location, 200, "عام"),
            issue: text(f.issue, 800),
            fix: text(f.fix, 800),
          }
        : null,
    ),
    cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [],
  };
}

// ── wave 4: case analysis (plan §5, «Wave 4») ───────────────────────────────
// Both read the lawyer's summary, and the case files when there are any. No
// number anywhere: owner ١٩٣ bans a chance of winning on every tool, so levels
// are words and the court target describes what the court will examine, never
// how it will rule. Cited articles go through the library check (runCore).

/**
 * Owner ٤٠٩ / ruling R1 (7 Nov 2026): the simulation is 150, and 75 when the
 * lawyer picks exactly one target («جولة واحدة»); the strength analysis alone
 * is 75. Each tool has its own constant (the old shared 250 is gone).
 */
export const WARGAMING_PRICE = 150;
export const WARGAMING_SINGLE_TARGET_PRICE = 75;
export const ANALYZE_STRENGTH_PRICE = 75;
export const WAVE4_FILES: FileRules = { max: 6, maxPages: 30, maxBytes: 22 * 1024 * 1024, optional: true };
export const WARGAMING_PASTE_MIN = 50;
export const WARGAMING_PASTE_MAX = 30_000;
export const CASE_SUMMARY_MIN = 20;
export const CASE_SUMMARY_MAX = 6000;

export const WARGAMING_ROLES = ["plaintiff", "defendant", "advisor"] as const;
export const WARGAMING_TARGETS = ["opponent", "court", "critique", "plea"] as const;
export type WargamingTarget = (typeof WARGAMING_TARGETS)[number];

/**
 * What a simulation of `targets` costs: 75 for exactly one known target, 150
 * otherwise (none, unknown, or two and more). Counted the way the validator
 * keeps them (known ids, once each), so the page and the charge agree.
 */
export function wargamingPrice(targets: unknown): number {
  const known = Array.isArray(targets) ? WARGAMING_TARGETS.filter((t) => (targets as unknown[]).includes(t)) : [];
  return known.length === 1 ? WARGAMING_SINGLE_TARGET_PRICE : WARGAMING_PRICE;
}
const SEVERITIES = ["high", "medium", "low"] as const;
const optionalText = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The case summary: CASE_SUMMARY_MIN..MAX characters, or null. */
function caseSummary(v: unknown): string | null {
  const t = boundedText(v, CASE_SUMMARY_MAX);
  return t && t.length >= CASE_SUMMARY_MIN ? t : null;
}
const SUMMARY_ERROR = `اكتب ملخص القضية (من ${CASE_SUMMARY_MIN.toLocaleString("ar-SA")} إلى ${CASE_SUMMARY_MAX.toLocaleString("ar-SA")} حرف)`;

/**
 * L9 المحاكي الشامل: the case, the targets, and for «نقض المذكرة» the memo —
 * pasted (memo_text) or among the files (memo_in_files, set by the screen
 * when the memo's own upload is sent).
 */
function wargamingInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  if (!(WARGAMING_ROLES as readonly unknown[]).includes(raw.role)) return { ok: false, error: "اختر صفتك أو صفة موكّلك" };
  // Optional: unnamed, the workflow asks the model to infer it from the facts.
  const area = optionalField(raw.area, 150);
  if (area === null) return { ok: false, error: "تخصص القضية أطول من المسموح" };
  const summary = caseSummary(raw.case_summary);
  if (!summary) return { ok: false, error: SUMMARY_ERROR };
  const targets = Array.isArray(raw.targets) ? WARGAMING_TARGETS.filter((t) => (raw.targets as unknown[]).includes(t)) : [];
  if (targets.length === 0) return { ok: false, error: "اختر هدفاً واحداً على الأقل" };
  const memoText = optionalText(raw.memo_text, 15000);
  const memoInFiles = raw.memo_in_files === true;
  if (targets.includes("critique") && !memoText && !memoInFiles) {
    return { ok: false, error: "«نقض المذكرة» يحتاج نص المذكرة أو ملفها" };
  }
  const docs = pastedText(raw.docs_text, {
    min: WARGAMING_PASTE_MIN,
    max: WARGAMING_PASTE_MAX,
    tooShort: "النص الملصق قصير — الصق المستندات كاملة (٥٠ حرفاً على الأقل)",
    tooLong: "النص الملصق أطول من ٣٠٬٠٠٠ حرف — ارفعه ملفاً",
  });
  if ("error" in docs) return { ok: false, error: docs.error };
  return {
    ok: true,
    input: {
      role: raw.role,
      area: area ?? null,
      case_summary: summary,
      targets,
      memo_text: targets.includes("critique") ? memoText : null,
      memo_in_files: targets.includes("critique") && memoInFiles,
      ...(docs.text ? { docs_text: docs.text } : {}),
    },
  };
}

/** The simulation's points, kept only for the targets asked for; the plea script only when «تدريب المرافعة» was. */
function wargamingOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const summary = boundedText(raw.summary, 3000);
  if (!summary) return null;
  const asked = (Array.isArray(input.targets) ? input.targets : []) as string[];
  const points = listOf(raw.points, 30, (p) =>
    isPlainObject(p) && asked.includes(String(p.source)) && boundedText(p.title, 300) && boundedText(p.detail, 1500)
      ? {
          source: p.source as WargamingTarget,
          severity: ratingOf(p.severity, SEVERITIES),
          title: text(p.title, 300),
          detail: text(p.detail, 1500),
          counter: text(p.counter, 1500),
        }
      : null,
  );
  const plea = asked.includes("plea") ? text(raw.plea_script, 6000) : "";
  // Every target he chose has its points, or the run fails and its points go back: a simulation that
  // says nothing of the court must not read as one with nothing to say of it (v14 BT42-02).
  if (asked.some((t) => !points.some((p) => p.source === t) && !(t === "plea" && plea))) return null;
  if (points.length === 0) return null;
  return {
    summary,
    points,
    plea_script: plea,
    cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [],
  };
}

export const STRENGTH_ROLES = ["plaintiff", "defendant", "other"] as const;
const LEVELS = ["strong", "medium", "weak"] as const;
const MOVE_KINDS = ["attack", "defense"] as const;
const DEVIL_SEVERITIES = ["critical", "high", "medium"] as const;

/** L10 محلل قوة الموقف: the case, the evidence notes and what the opponent has said, if any. */
function analyzeStrengthInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  if (!(STRENGTH_ROLES as readonly unknown[]).includes(raw.role)) return { ok: false, error: "اختر صفتك أو صفة موكّلك" };
  const summary = caseSummary(raw.case_summary);
  if (!summary) return { ok: false, error: SUMMARY_ERROR };
  return {
    ok: true,
    input: {
      role: raw.role,
      case_summary: summary,
      evidence_notes: optionalText(raw.evidence_notes, 3000),
      opponent_points: optionalText(raw.opponent_points, 4000),
    },
  };
}

/**
 * l28 fix round 1, item 11: a text that may carry the library's [S…] markers is
 * held to its cap without them (the markers are the platform's, not the
 * analysis's words), and never more than CITED_TEXT_ROOM over it.
 */
const CITED_TEXT_ROOM = 200;
function boundedCitedText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  const bare = stripCitationMarkers(normalizeCitationMarkers(t)).trim();
  return bare.length > 0 && bare.length <= max && t.length <= max + CITED_TEXT_ROOM ? t : null;
}
const citedText = (v: unknown, max: number, fallback = ""): string => boundedCitedText(v, max) ?? fallback;

/** Four tabs of words: the grounds' level, the opponent's moves, the procedural risks, the devil's advocate. */
function analyzeStrengthOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !isPlainObject(raw.grounds)) return null;
  const g = raw.grounds;
  // l28 item 11: the texts may cite the library ([S1]); each cap counts the words only.
  const summary = boundedCitedText(g.summary, 2000);
  if (!summary) return null;
  const lines = (v: unknown) => listOf(v, 8, (s) => boundedCitedText(s, 500));
  return {
    grounds: {
      level: ratingOf(g.level, LEVELS),
      summary,
      strengths: lines(g.strengths),
      weaknesses: lines(g.weaknesses),
      recommendations: lines(g.recommendations),
    },
    opponent: listOf(raw.opponent, 10, (m) =>
      isPlainObject(m) && boundedCitedText(m.move, 600)
        ? { kind: oneOf(m.kind, MOVE_KINDS, "attack"), move: citedText(m.move, 600), counter: citedText(m.counter, 800) }
        : null,
    ),
    risks: listOf(raw.risks, 10, (r) =>
      isPlainObject(r) && boundedCitedText(r.risk, 400)
        ? { risk: citedText(r.risk, 400), level: ratingOf(r.level, SEVERITIES), mitigation: citedText(r.mitigation, 600) }
        : null,
    ),
    devil: listOf(raw.devil, 6, (d) =>
      isPlainObject(d) && boundedCitedText(d.text, 1000)
        ? { label: citedText(d.label, 150, "ملاحظة"), text: citedText(d.text, 1000), severity: ratingOf(d.severity, DEVIL_SEVERITIES) }
        : null,
    ),
    cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [],
  };
}

// ── wave 5: documents the AI writes (plan §5, «Wave 5») ─────────────────────

/** L11: the six types of /ai/contract-drafter (contractTypes.ts ids). */
export const CONTRACT_TYPES = ["rent", "service", "employment", "partnership", "sale", "other"] as const;
export type ContractTypeId = (typeof CONTRACT_TYPES)[number];
export const CONTRACT_DRAFT_PRICE = 500;
const CONTRACT_FIELDS_MAX = 15;
export const CONTRACT_FIELD_MAX = 2000;

/**
 * L11 محترف العقود المختصر: the type and the form's fields, each as its Arabic
 * label and the value typed, so the model reads what the user read.
 */
function contractDraftInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  if (!(CONTRACT_TYPES as readonly unknown[]).includes(raw.type)) return { ok: false, error: "اختر نوع العقد" };
  if (!Array.isArray(raw.fields)) return { ok: false, error: "أكمل بيانات العقد" };
  if (raw.fields.length > CONTRACT_FIELDS_MAX) return { ok: false, error: "بيانات العقد أكثر من المسموح" };
  // A blank field is left out; a field too long is refused, never cut or dropped.
  const fields: Array<{ label: string; value: string }> = [];
  for (const f of raw.fields) {
    if (!isPlainObject(f) || typeof f.value !== "string" || !f.value.trim()) continue;
    const label = boundedText(f.label, 80);
    if (!label) return { ok: false, error: "بيانات العقد غير صالحة" };
    const value = boundedText(f.value, CONTRACT_FIELD_MAX);
    if (!value) return { ok: false, error: `«${label}» أطول من ${CONTRACT_FIELD_MAX.toLocaleString("ar-SA")} حرف` };
    fields.push({ label, value });
  }
  if (fields.length < 2) return { ok: false, error: "أكمل بيانات العقد (طرفان على الأقل وموضوعه)" };
  return { ok: true, input: { type: raw.type, fields } };
}

/**
 * The draft: a title, the preamble, numbered sections; `cited` becomes the
 * library's verdict (runCore). All or nothing: one bad or over-long section
 * refuses the whole draft (refunded) rather than handing over a contract with
 * a clause silently missing.
 */
function contractDraftOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.sections)) return null;
  const title = boundedText(raw.title, 200);
  if (!title || raw.sections.length < 2 || raw.sections.length > 40) return null;
  const sections: Array<{ heading: string; body: string }> = [];
  for (const s of raw.sections) {
    const heading = isPlainObject(s) ? boundedText(s.heading, 200) : null;
    const body = isPlainObject(s) ? boundedText(s.body, 12000) : null;
    if (!heading || !body) return null;
    sections.push({ heading, body });
  }
  const preamble = raw.preamble == null || raw.preamble === "" ? "" : boundedText(raw.preamble, 4000);
  if (preamble === null) return null;
  return {
    title,
    preamble,
    sections,
    cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [],
  };
}
/**
 * l12 simpledraft (owner ١٢٣) «صائغ العقود المبسّط»: the same draft shape as
 * L11, plus the app's own guidance line and link, so a stored run, its page
 * and anything copied from it always carry them, whatever the model wrote.
 */
function simpleContractOutput(raw: unknown): Record<string, unknown> | null {
  const draft = contractDraftOutput(raw);
  return draft ? { ...draft, notice: SIMPLE_CONTRACT_NOTICE_AR, notice_href: SIMPLE_CONTRACT_SERVICES_HREF } : null;
}

/**
 * L12 الرأي الفصل: consultation and letter, the two output types built first.
 * Owner ٤١٠ (7 Nov 2026): the consultation is 100 points and the letter 50
 * (both were the D4 400 tier; study / memo / research stay the team's order).
 * Two tools, not one with a type
 * field: the consultation answers from library texts (retrieval, refunded when
 * it cites none of them); the letter is a document checked by the L8 citation
 * check, and the retrieval rule would refund almost every letter.
 */
export const LEGAL_CONSULT_PRICE = 100;
export const LEGAL_LETTER_PRICE = 50;
export const LEGAL_OPINION_QUESTION_MIN = 20;
export const LEGAL_OPINION_QUESTION_MAX = 6000;
export const LETTER_SUBJECT_MIN = 10;
export const LETTER_SUBJECT_MAX = 4000;
export const LETTER_SENDER_ROLES = ["individual", "company"] as const;
export const LETTER_RECIPIENT_TYPES = ["individual", "company", "government"] as const;
export const LETTER_DEADLINE_DAYS = [5, 10, 15, 30] as const;
const LETTER_ANNEXES_MAX = 10;

/** The question, and the legal area's Arabic label when one was picked (the quick box has none). */
function legalConsultInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const question = boundedText(raw.question, LEGAL_OPINION_QUESTION_MAX);
  if (!question || question.length < LEGAL_OPINION_QUESTION_MIN) {
    return {
      ok: false,
      error: `اكتب سؤالك ووقائعه (من ${LEGAL_OPINION_QUESTION_MIN.toLocaleString("ar-SA")} إلى ${LEGAL_OPINION_QUESTION_MAX.toLocaleString("ar-SA")} حرف)`,
    };
  }
  let area: string | null = null;
  if (raw.area !== undefined && raw.area !== null && raw.area !== "") {
    area = boundedText(raw.area, 80);
    if (!area) return { ok: false, error: "المجال القانوني غير صالح" };
  }
  return { ok: true, input: { area, question } };
}

/**
 * The answer: a short conclusion and headed sections, the [S…] markers inside
 * them. All or nothing, like the contract: one bad section refuses the answer.
 */
function legalConsultOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.sections)) return null;
  const summary = boundedText(raw.summary, 2000);
  if (!summary || raw.sections.length < 1 || raw.sections.length > 8) return null;
  const sections: Array<{ heading: string; body: string }> = [];
  for (const s of raw.sections) {
    const heading = isPlainObject(s) ? boundedText(s.heading, 200) : null;
    const body = isPlainObject(s) ? boundedText(s.body, 6000) : null;
    if (!heading || !body) return null;
    sections.push({ heading, body });
  }
  return { summary, sections };
}

/**
 * The letter's facts as the form collected them. The sender is the one the
 * user typed (a client's company, or the user), never the account's name.
 */
function legalLetterInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const type = boundedText(raw.type, 120);
  if (!type) return { ok: false, error: "اختر نوع الخطاب" };
  if (!(LETTER_SENDER_ROLES as readonly unknown[]).includes(raw.sender_role)) return { ok: false, error: "اختر صفة المرسِل" };
  const sender = boundedText(raw.sender_name, 200);
  if (!sender) return { ok: false, error: "اكتب اسم المرسِل (حتى ٢٠٠ حرف)" };
  if (!(LETTER_RECIPIENT_TYPES as readonly unknown[]).includes(raw.recipient_type)) return { ok: false, error: "اختر نوع المستلِم" };
  const recipient = boundedText(raw.recipient_name, 200);
  if (!recipient) return { ok: false, error: "اكتب اسم المستلِم (حتى ٢٠٠ حرف)" };
  let gov: string | null = null;
  if (raw.recipient_type === "government" && typeof raw.gov_entity === "string" && raw.gov_entity.trim()) {
    gov = boundedText(raw.gov_entity, 200);
    if (!gov) return { ok: false, error: "اسم الجهة الحكومية أطول من المسموح" };
  }
  const subject = boundedText(raw.subject, LETTER_SUBJECT_MAX);
  if (!subject || subject.length < LETTER_SUBJECT_MIN) {
    return {
      ok: false,
      error: `اشرح موضوع الخطاب والمطلوب (من ${LETTER_SUBJECT_MIN.toLocaleString("ar-SA")} إلى ${LETTER_SUBJECT_MAX.toLocaleString("ar-SA")} حرف)`,
    };
  }
  let legalRef: string | null = null;
  if (typeof raw.legal_ref === "string" && raw.legal_ref.trim()) {
    legalRef = boundedText(raw.legal_ref, 500);
    if (!legalRef) return { ok: false, error: "النص النظامي المرجعي أطول من ٥٠٠ حرف" };
  }
  let deadline: number | null = null;
  if (raw.deadline_days !== undefined && raw.deadline_days !== null) {
    if (!(LETTER_DEADLINE_DAYS as readonly unknown[]).includes(raw.deadline_days)) return { ok: false, error: "مهلة الرد غير صالحة" };
    deadline = raw.deadline_days as number;
  }
  const annexes: string[] = [];
  if (raw.annexes !== undefined && raw.annexes !== null) {
    if (!Array.isArray(raw.annexes) || raw.annexes.length > LETTER_ANNEXES_MAX) return { ok: false, error: "المرفقات أكثر من عشرة" };
    for (const a of raw.annexes) {
      const name = boundedText(a, 150);
      if (!name) return { ok: false, error: "اسم مرفق فارغ أو أطول من ١٥٠ حرفاً" };
      annexes.push(name);
    }
  }
  return {
    ok: true,
    input: {
      type,
      sender_role: raw.sender_role,
      sender_name: sender,
      recipient_type: raw.recipient_type,
      recipient_name: recipient,
      gov_entity: gov,
      subject,
      legal_ref: legalRef,
      deadline_days: deadline,
      annexes,
    },
  };
}

// ── L13 محترف العقود (plan §5, «Wave 5») ────────────────────────────────────

/**
 * L13: the contract types of /ai/contracts (components/contracts/constants.ts
 * ids, kept equal by a test), each under the name the model reads.
 */
export const CONTRACTS_PRO_TYPES: Readonly<Record<string, string>> = {
  labor: "عقد عمل",
  rent: "عقد إيجار",
  trade: "عقد تجاري (بيع أو توريد أو وكالة)",
  corporate: "عقد شركة (تأسيس أو شراكة أو اندماج)",
  construction: "عقد مقاولة",
  tech: "عقد تقني (برمجيات أو ترخيص أو خدمة سحابية)",
  finance: "عقد مالي (قرض أو رهن أو ضمان)",
  services: "عقد خدمات مهنية أو استشارية",
  employment_exec: "عقد عمل تنفيذي أو إداري",
  employment_remote: "عقد عمل عن بُعد",
  employment_equity: "خطة حوافز وأسهم للموظفين",
  hr_handbook: "دليل الموظف ولوائح العمل الداخلية",
  termination: "اتفاقية إنهاء خدمة",
  nca: "اتفاقية عدم منافسة وسرية",
  pip: "خطة تحسين الأداء الوظيفي",
  ip_license: "عقد ترخيص ملكية فكرية",
  ip_assignment: "عقد نقل ملكية فكرية",
  ip_nda: "اتفاقية عدم إفصاح (سرية)",
  ip_trademark: "عقد علامة تجارية",
  ip_opensource: "سياسة الامتثال لتراخيص المصادر المفتوحة",
  arbitration_clause: "اتفاق تحكيم (شرط تحكيم)",
  arbitration_req: "طلب تحكيم",
  settlement: "اتفاقية تسوية وصلح",
  demand_letter: "خطاب مطالبة وإنذار",
  litigation_hold: "تعليمات حفظ الأدلة والمستندات",
  governance_board: "قرار مجلس إدارة",
  governance_agm: "قرار جمعية عامة",
  governance_coi: "سياسة تعارض المصالح",
  shareholders: "اتفاقية مساهمين (شركاء)",
  investment: "اتفاقية استثمار",
  whistleblower: "سياسة الإبلاغ عن المخالفات",
  pdpl_privacy: "سياسة خصوصية وفق نظام حماية البيانات الشخصية",
  pdpl_dpa: "اتفاقية معالجة بيانات شخصية",
  pdpl_cookie: "سياسة ملفات تعريف الارتباط",
  compliance_aml: "سياسة مكافحة غسل الأموال",
  data_breach: "خطة الاستجابة لتسرب البيانات",
  franchise: "عقد امتياز تجاري",
  other: "عقد",
};
// Plan §5: 1,000 points. /pricing, the hub and the plan cards read it through
// toolPointsDisplay.ts (Wave 1 task 4); the owner's repricing is Wave 2.
export const CONTRACTS_PRO_PRICE = 1000;
export const CONTRACTS_PRO_DESC_MIN = 20;
export const CONTRACTS_PRO_DESC_MAX = 4000;
export const CONTRACTS_PRO_CLAUSE_MAX = 300;
// An outline holds 40 clauses at most (the output check); 6 are left for the
// standard ones (parties, subject, term, price, disputes, final provisions).
const CONTRACTS_PRO_CLAUSES_MAX = 34;
const PARTY_FIELDS_MAX = 8;
const PARTY_FIELD_MAX = 300;
const PARTY_KIND: Readonly<Record<string, string>> = { company: "شركة أو منشأة", individual: "شخص طبيعي", government: "جهة حكومية" };
/**
 * The label of the representative's ID / iqama field (owner package §3.5-3b).
 * The parties arrive as labelled fields, so this label is how the check below
 * finds it; the wizard (contractsProRun.ts) sends it under this constant.
 */
export const CONTRACTS_PRO_REP_ID_LABEL = "رقم هوية الممثل / الإقامة";
const LANGUAGE_NAME: Readonly<Record<string, string>> = { ar: "العربية", en: "الإنجليزية" };
// A custom language is a name the user typed: letters, spaces and hyphens only.
const CUSTOM_LANGUAGE = /^\p{L}[\p{L} -]{1,39}$/u;

/**
 * The contract's language(s): `primary` is the text every clause is written
 * in, `alt` the facing translation of a bilingual contract (null otherwise).
 */
function contractsProLanguage(raw: unknown): { primary: string; alt: string | null } | null {
  if (raw == null) return { primary: LANGUAGE_NAME.ar, alt: null };
  if (!isPlainObject(raw)) return null;
  if (raw.mode === "ar" || raw.mode === "en") return { primary: LANGUAGE_NAME[raw.mode], alt: null };
  if (raw.mode === "ar_en") return { primary: LANGUAGE_NAME.ar, alt: LANGUAGE_NAME.en };
  if (raw.mode !== "custom") return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!CUSTOM_LANGUAGE.test(name)) return null;
  if (raw.layout === "single") return { primary: name, alt: null };
  const base = raw.base === "en" ? LANGUAGE_NAME.en : LANGUAGE_NAME.ar;
  return base === name ? { primary: base, alt: null } : { primary: base, alt: name };
}

/**
 * L13 محترف العقود: the wizard's answers. The two parties come as labelled
 * fields (the model reads what the user read), then the idea, the court and
 * the clauses the user ticked or added. A field too long is refused, never cut.
 */
function contractsProInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  const complexity = raw.complexity === "detailed" || raw.complexity === "simple" ? raw.complexity : null;
  if (!complexity) return { ok: false, error: "اختر مستوى تفصيل العقد" };
  const type = raw.type == null || raw.type === "" ? null : raw.type;
  if (type !== null && (typeof type !== "string" || !Object.prototype.hasOwnProperty.call(CONTRACTS_PRO_TYPES, type))) {
    return { ok: false, error: "نوع العقد غير معروف" };
  }
  const language = contractsProLanguage(raw.language);
  if (!language) return { ok: false, error: "لغة العقد غير صالحة" };

  if (!Array.isArray(raw.parties) || raw.parties.length !== 2) return { ok: false, error: "أدخل بيانات الطرفين" };
  const parties: Array<{ role: string; kind: string; fields: Array<{ label: string; value: string }> }> = [];
  for (const [n, p] of raw.parties.entries()) {
    const role = n === 0 ? "الطرف الأول" : "الطرف الثاني";
    if (!isPlainObject(p) || typeof p.kind !== "string" || !Object.prototype.hasOwnProperty.call(PARTY_KIND, p.kind) || !Array.isArray(p.fields)) {
      return { ok: false, error: `بيانات ${role} غير صالحة` };
    }
    if (p.fields.length > PARTY_FIELDS_MAX) return { ok: false, error: `بيانات ${role} أكثر من المسموح` };
    const fields: Array<{ label: string; value: string }> = [];
    for (const f of p.fields) {
      if (!isPlainObject(f) || typeof f.value !== "string" || !f.value.trim()) continue;
      const label = boundedText(f.label, 80);
      if (!label) return { ok: false, error: `بيانات ${role} غير صالحة` };
      const value = boundedText(f.value, PARTY_FIELD_MAX);
      if (!value) return { ok: false, error: `«${label}» (${role}) أطول من ${PARTY_FIELD_MAX.toLocaleString("ar-SA")} حرف` };
      if (label === CONTRACTS_PRO_REP_ID_LABEL) {
        // Optional, but typed it is a Saudi ID / iqama: 10 digits, 1 or 2 first.
        const id = strictNationalId(value);
        if (!id) return { ok: false, error: `«${label}» (${role}) عشرة أرقام تبدأ بـ ١ أو ٢` };
        fields.push({ label, value: id });
        continue;
      }
      fields.push({ label, value });
    }
    if (fields.length === 0) return { ok: false, error: `أدخل اسم ${role}` };
    parties.push({ role, kind: PARTY_KIND[p.kind], fields });
  }

  const desc = typeof raw.description === "string" ? raw.description.trim() : "";
  if (desc.length < CONTRACTS_PRO_DESC_MIN) {
    return { ok: false, error: `صف فكرة العقد في ${CONTRACTS_PRO_DESC_MIN.toLocaleString("ar-SA")} حرفاً على الأقل` };
  }
  if (desc.length > CONTRACTS_PRO_DESC_MAX) {
    return { ok: false, error: `وصف الفكرة أطول من ${CONTRACTS_PRO_DESC_MAX.toLocaleString("ar-SA")} حرف` };
  }
  const noCourt = raw.court == null || (typeof raw.court === "string" && !raw.court.trim());
  const court = noCourt ? null : boundedText(raw.court, 200);
  if (!noCourt && !court) return { ok: false, error: "الجهة المختصة غير صالحة" };

  const clauses: string[] = [];
  if (raw.clauses != null) {
    if (!Array.isArray(raw.clauses) || raw.clauses.length > CONTRACTS_PRO_CLAUSES_MAX) {
      return { ok: false, error: "البنود المطلوبة أكثر من المسموح" };
    }
    for (const c of raw.clauses) {
      if (typeof c !== "string" || !c.trim()) continue;
      const clause = boundedText(c, CONTRACTS_PRO_CLAUSE_MAX);
      if (!clause) return { ok: false, error: `بند مطلوب أطول من ${CONTRACTS_PRO_CLAUSE_MAX.toLocaleString("ar-SA")} حرف` };
      if (!clauses.includes(clause)) clauses.push(clause);
    }
  }

  return {
    ok: true,
    input: {
      type,
      type_name: CONTRACTS_PRO_TYPES[type ?? "other"],
      complexity,
      language,
      parties,
      description: desc,
      court,
      clauses,
    },
  };
}
/** The letter: a title and its full text; `cited` becomes the library's verdict (runCore). */
function legalLetterOutput(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const title = boundedText(raw.title, 200);
  const body = boundedText(raw.body, 10000);
  if (!title || !body) return null;
  return { title, body, cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 20) : [] };
}

/**
 * The roles of /ai/legal-opinion's two built types. Owner ١٢٢ (register 14
 * #19, batch l12): lawyers and law firms only. It was open to every registered
 * account (owner ٤١٧); any other account now gets the lock notice with
 * «اطلب من محامٍ» (lawyerOnlyTools.ts, LawyerOnlyToolNotice).
 */
const LEGAL_OPINION_ROLES = LAWYER_FIRM_ROLES;

/**
 * The assembled contract (n8n drafts the outline, then each clause on its own
 * call): a title, the preamble and the clauses, each with its facing
 * translation when the contract is bilingual. All or nothing: one missing or
 * over-long clause, or a missing translation, refuses (and refunds) the whole
 * contract rather than handing over one with a clause silently gone.
 */
function contractsProOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.sections)) return null;
  const lang = isPlainObject(input.language) ? input.language : {};
  const primary = typeof lang.primary === "string" ? lang.primary : LANGUAGE_NAME.ar;
  const alt = typeof lang.alt === "string" && lang.alt ? lang.alt : null;
  const title = boundedText(raw.title, 200);
  if (!title || raw.sections.length < 2 || raw.sections.length > 40) return null;
  const titleAlt = alt ? boundedText(raw.title_alt, 200) : null;
  if (alt && !titleAlt) return null;
  const sections: Array<Record<string, unknown>> = [];
  for (const s of raw.sections) {
    if (!isPlainObject(s)) return null;
    const heading = boundedText(s.heading, 200);
    const body = boundedText(s.body, 12000);
    if (!heading || !body) return null;
    const basis = clauseBasis(s.basis);
    if (!alt) {
      sections.push({ heading, body, ...basis });
      continue;
    }
    const headingAlt = boundedText(s.heading_alt, 200);
    const bodyAlt = boundedText(s.body_alt, 12000);
    if (!headingAlt || !bodyAlt) return null;
    sections.push({ heading, body, heading_alt: headingAlt, body_alt: bodyAlt, ...basis });
  }
  const optional = (v: unknown, max: number) => (v == null || v === "" ? "" : boundedText(v, max));
  const preamble = optional(raw.preamble, 4000);
  const preambleAlt = alt ? optional(raw.preamble_alt, 4000) : "";
  if (preamble === null || preambleAlt === null) return null;
  return {
    title,
    ...(alt ? { title_alt: titleAlt } : {}),
    language: { primary, alt },
    preamble,
    ...(alt ? { preamble_alt: preambleAlt } : {}),
    sections,
    cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [],
  };
}

/** C3: the articles one clause's own call listed; the library's word on each is in citation_check. */
function clauseBasis(raw: unknown): { basis?: Array<{ law: string; article: number }> } {
  if (!Array.isArray(raw)) return {};
  return {
    basis: raw.flatMap((b) => {
      const law = isPlainObject(b) ? boundedText(b.law, 200) : null;
      const article = isPlainObject(b) ? Number(b.article) : 0;
      return law && Number.isInteger(article) && article > 0 ? [{ law, article }] : [];
    }).slice(0, 6),
  };
}

/**
 * C3 (owner 20 Dec 2026): the first stage carries the wizard's answers and whom the user drafts
 * for; the second only his decisions (dealStaging.ts). No stage: the contract in one run, as a
 * tab opened before the stages sends it.
 */
function contractsProStageInput(raw: unknown): InputCheck {
  if (isPlainObject(raw) && raw.stage === "draft") return draftChoices(raw);
  const checked = contractsProInput(raw);
  if (!checked.ok || !isPlainObject(raw) || raw.stage === undefined || raw.stage === null) return checked;
  if (raw.stage !== "deal") return { ok: false, error: DEAL_STAGE_COPY.badInput };
  if (!(DEAL_SIDES as readonly unknown[]).includes(raw.side)) return { ok: false, error: DEAL_STAGE_COPY.side };
  return { ok: true, input: { ...checked.input, stage: "deal", side: raw.side } };
}

/**
 * C3: the output of the stage the run was started for. A workflow from before the stages answers
 * the first one with the whole contract: it is delivered as such, and the page shows it at once,
 * so the app and the workflow may be updated in either order.
 */
function contractsProStageOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  if (input.stage === "deal" && isPlainObject(raw) && !Array.isArray(raw.sections)) {
    const deal = dealOutput(raw, input);
    // Owner ١٩٣: no percentage the user did not state himself.
    return deal && percentsOutsideInput(deal, [String(input.description), ...(input.clauses as string[])]).length === 0 ? deal : null;
  }
  const output = contractsProOutput(raw, input);
  return output && input.stage === "draft" ? { ...output, stage: "draft", protection: input.protection } : output;
}

// ── contract review and the negotiator (the owner's canonical pricing, items 9, 10) ─
// Owner q296: the price is kept in the system and neither shown nor sold until the
// tool's real analysis is connected. So both are off until an admin opens them, and
// their screens print the price only once GET /api/v1/ai/tool-status says usable.

/**
 * Owner ١٩٣: no chance and no percentage in a result, in any digit system (JavaScript's
 * \d is ASCII only). Owner ٤٤٠ (8 Nov 2026): the one exception is a rate the input
 * contract itself states — see percentsOutsideInput. A rate in words («خمسة في
 * المئة») is not matched at all.
 */
export const PERCENT_PATTERN = /[0-9٠-٩۰-۹]+([.,٫][0-9٠-٩۰-۹]+)?\s*[%٪]/u;
const PERCENT_PATTERN_ALL = new RegExp(PERCENT_PATTERN.source, "gu");

/** Does any string under `v` hold a percentage? Walks arrays and plain objects. */
export function hasPercent(v: unknown): boolean {
  if (typeof v === "string") return PERCENT_PATTERN.test(v);
  if (Array.isArray(v)) return v.some(hasPercent);
  return isPlainObject(v) && Object.values(v).some(hasPercent);
}

/**
 * One percentage as a value: Arabic-Indic and Persian digits as Latin, any decimal
 * separator («٫», «,», «.») as «.», no leading zeros, no trailing zeros after the
 * separator. The sign (% or ٪) and the space before it are dropped. So «١٢٫٥٠ ٪»,
 * «12.5%» and «12,5%» are one rate.
 */
export function canonicalPercent(match: string): string {
  const latin = match.replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/gu, (d) => String(d.charCodeAt(0) - 0x06f0));
  const number = latin.replace(/\s*[%٪]$/u, "");
  const [whole, fraction = ""] = number.split(/[.,٫]/u);
  const w = whole.replace(/^0+(?=\d)/, "");
  const f = fraction.replace(/0+$/, "");
  return f ? `${w}.${f}` : w;
}

function percentsIn(v: unknown, into: string[]): string[] {
  if (typeof v === "string") for (const m of v.matchAll(PERCENT_PATTERN_ALL)) into.push(canonicalPercent(m[0]));
  else if (Array.isArray(v)) for (const x of v) percentsIn(x, into);
  else if (isPlainObject(v)) for (const x of Object.values(v)) percentsIn(x, into);
  return into;
}

/**
 * Owner ٤٤٠ (8 Nov 2026): the percentages in a contract tool's output that the
 * input contract does not state. A rate passes only when the same rate appears in
 * the contract text the user gave (digits and separator normalised, as
 * canonicalPercent); with no contract text — an uploaded file the server never
 * reads — every percentage fails, as before. Empty means the output may pass.
 */
export function percentsOutsideInput(output: unknown, inputTexts: readonly string[]): string[] {
  const stated = new Set(percentsIn(inputTexts, []));
  return percentsIn(output, []).filter((p) => !stated.has(p));
}

/**
 * A negotiation's answer with nothing in it he could not put in his contract: no source's mark, and in place
 * of a rate none of his texts gives, a blank for his client to set. (A round answers up to ten issues at once:
 * refusing it whole over one penalty clause would lose the nine others.)
 */
function negotiationWords(output: unknown, inputTexts: readonly string[]): unknown {
  const stated = new Set(percentsIn(inputTexts, []));
  const clean = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(clean);
    if (isPlainObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
    if (typeof v !== "string") return v;
    return stripCitationMarkers(normalizeCitationMarkers(v)).replace(PERCENT_PATTERN_ALL, (rate, _fraction, at: number, all: string) => {
      if (stated.has(canonicalPercent(rate))) return rate;
      const inBlank = all.lastIndexOf("[", at) > all.lastIndexOf("]", at);
      return inBlank ? "نسبة يحددها الموكّل" : "[نسبة يحددها الموكّل]";
    });
  };
  return clean(output);
}

/**
 * The accounts /ai/contracts admits: contracts-pro and the review inside it (R21).
 * Owner ٤١٧ (answer of 8 Nov 2026): lawyers and law firms only.
 */
export const CONTRACTS_PRO_ROLES = LAWYER_FIRM_ROLES;

export const CONTRACT_REVIEW_PRICE = 250;
// `optional`: the contract may be pasted instead. filesRequired below still refuses a
// run with neither, because a doc job with no file never calls back.
export const CONTRACT_REVIEW_FILES: FileRules = { max: 1, maxPages: 15, maxBytes: 22 * 1024 * 1024, optional: true };
export const CONTRACT_REVIEW_PASTE_MIN = 100;
/** 15 pages by textPages: a paste this long is priced and capped like the file it replaces. */
export const CONTRACT_REVIEW_PASTE_MAX = 45_000;
export const REVIEW_RISKS = ["high", "medium", "low"] as const;
const REVIEW_RISK_AR: Readonly<Record<string, (typeof REVIEW_RISKS)[number]>> = { "مرتفع": "high", "متوسط": "medium", "منخفض": "low" };

/** The word the model meant: spaces and case aside, and the three Arabic words. Anything else is null, and refuses the run. */
function reviewRisk(v: unknown): (typeof REVIEW_RISKS)[number] | null {
  if (typeof v !== "string") return null;
  const word = v.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(REVIEW_RISK_AR, word)) return REVIEW_RISK_AR[word];
  return (REVIEW_RISKS as readonly string[]).includes(word) ? (word as (typeof REVIEW_RISKS)[number]) : null;
}
export const REVIEW_CATEGORIES = ["obligations", "payment", "liability", "termination", "dispute", "confidentiality", "ip", "compliance", "other"] as const;
const CONTRACT_REVIEW_CLAUSES_MAX = 40;
const CONTRACT_REVIEW_MISSING_MAX = 15;

/** Who the user acts for, what worries him, and the contract when it is pasted. A field too long is refused, never cut. */
function contractReviewInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  // C2: the second stage brings the user's decisions alone; the rest is read from the first run (clausesFromMap).
  if (raw.stage === "clauses") return clausesChoices(raw);
  if (raw.stage !== undefined && raw.stage !== "map") return { ok: false, error: "المدخلات غير صالحة" };
  const choices = raw.stage === "map" ? mapChoices(raw, REVIEW_CATEGORIES) : null;
  if (choices && !choices.ok) return choices;
  const party = typeof raw.represented_party === "string" ? raw.represented_party.trim() : "";
  if (!party) return { ok: false, error: "حدّد الطرف الذي تمثّله" };
  if (party.length > 150) return { ok: false, error: "اسم الطرف الذي تمثّله أطول من ١٥٠ حرفاً" };
  const concerns = optionalField(raw.concerns, 2000);
  if (concerns === null) return { ok: false, error: "المخاوف ونقاط التركيز أطول من ٢٬٠٠٠ حرف" };
  const otherParty = optionalField(raw.other_party, 150);
  if (otherParty === null) return { ok: false, error: "اسم الطرف الآخر أطول من ١٥٠ حرفاً" };
  const contractType = optionalField(raw.contract_type, 80);
  if (contractType === null) return { ok: false, error: "نوع العقد أطول من ٨٠ حرفاً" };
  const contract = pastedText(raw.contract_text, {
    min: CONTRACT_REVIEW_PASTE_MIN,
    max: CONTRACT_REVIEW_PASTE_MAX,
    tooShort: "النص الملصق قصير — الصق العقد كاملاً (١٠٠ حرف على الأقل)",
    tooLong: "النص الملصق أطول من ٤٥٬٠٠٠ حرف (١٥ صفحة) — ارفعه ملفاً",
  });
  if ("error" in contract) return { ok: false, error: contract.error };
  return {
    ok: true,
    input: {
      ...(choices?.input ?? {}),
      represented_party: party,
      concerns: concerns ?? null,
      other_party: otherParty ?? null,
      contract_type: contractType ?? null,
      ...(contract.text ? { contract_text: contract.text } : {}),
    },
  };
}

/**
 * l28 Track M item D (owner ٩): «مفاوض العقود» is deleted and each reviewed clause
 * may carry its three negotiation stances (حازم / متوازن / مرن) and a fallback.
 * The prompt asks for one or two sentences each (≤ 250 characters); a longer one
 * is dropped, never cut.
 */
export const REVIEW_STANCES = ["firm", "balanced", "flexible"] as const;
export const REVIEW_STANCE_MAX = 600;

/** An optional text of the review: a non-blank string within the limit, naming no rate the pasted contract does not state (owner ٤٤٠). */
function reviewPosition(v: unknown, contract: readonly string[], max = REVIEW_STANCE_MAX): string | null {
  const text = boundedText(v, max);
  return text && percentsOutsideInput(text, contract).length === 0 ? text : null;
}

/** The stances that fit; none at all → undefined (an older reply keeps its exact shape). */
function reviewStances(v: unknown, contract: readonly string[]): Record<string, string> | undefined {
  if (!isPlainObject(v)) return undefined;
  const out: Record<string, string> = {};
  for (const stance of REVIEW_STANCES) {
    const text = reviewPosition(v[stance], contract);
    if (text) out[stance] = text;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * C1: the clause's flag against a mandatory rule, with the article it rests on. Lenient:
 * a field that does not fit is dropped, the flag never is. Whether it counts as a breach
 * is the screen's to decide, from the library's verdict on that article (reviewVerdict.ts).
 */
function reviewMandatory(v: unknown, contract: readonly string[]): { status: MandatoryFlag; basis?: string; note?: string } | undefined {
  if (!isPlainObject(v)) return undefined;
  const status = mandatoryFlag(v.status);
  if (!status) return undefined;
  const basis = reviewPosition(v.basis, contract, 300);
  const note = reviewPosition(v.note, contract);
  return { status, ...(basis ? { basis } : {}), ...(note ? { note } : {}) };
}

/** C1: the clause's level, also when the reply wrote it where the three-word risk belongs. */
const clauseLevel = (c: Record<string, unknown>) => reviewLevel(c.level) ?? (reviewRisk(c.risk) ? null : reviewLevel(c.risk));

/** C1: neutral and favourable clauses are listed for completeness. Past the limit the last of them are left out; a finding never is. */
function withinClauseLimit(clauses: readonly unknown[]): readonly unknown[] {
  let surplus = clauses.length - CONTRACT_REVIEW_CLAUSES_MAX;
  if (surplus <= 0) return clauses;
  const plain = (c: unknown) => isPlainObject(c) && ["neutral", "favourable"].includes(clauseLevel(c) ?? "") && !reviewMandatory(c.mandatory, []);
  return [...clauses].reverse().filter((c) => !(surplus > 0 && plain(c) && surplus--)).reverse();
}

function reviewClause(c: unknown, contract: readonly string[], inContract: ((quote: string) => boolean) | null): Record<string, unknown> | null {
  if (!isPlainObject(c)) return null;
  // C1: the level is the owner's six; the risk stays the three words the matrix and older runs use.
  const level = clauseLevel(c);
  const risk = level ? LEVEL_RISK[level] : reviewRisk(c.risk);
  if (!risk) return null;
  const issue = boundedText(c.issue, 1200);
  const ref = optionalField(c.ref, 200);
  const quote = optionalField(c.quote, 600);
  const defensive = optionalField(c.defensive_edit, 3000);
  const negotiating = optionalField(c.negotiating_edit, 3000);
  if (!issue || ref === null || quote === null || defensive === null || negotiating === null) return null;
  const clause: Record<string, unknown> = {
    ref: ref ?? "",
    quote: quote ?? "",
    category: oneOf(c.category, REVIEW_CATEGORIES, "other"),
    risk,
    issue,
    defensive_edit: defensive ?? "",
    negotiating_edit: negotiating ?? "",
  };
  // l28 D: optional, and lenient — a stance or fallback that does not fit is
  // dropped (a rate the contract does not state included, so it cannot refuse a
  // run a reply without stances would pass). The clause itself never is.
  const stances = reviewStances(c.stances, contract);
  if (stances) clause.stances = stances;
  const fallback = reviewPosition(c.fallback, contract);
  if (fallback) clause.fallback = fallback;
  if (level) clause.level = level;
  // C2: the article the remark rests on; the screen says «غير متحقق منه» where there is none.
  const basis = reviewPosition(c.basis, contract, 300);
  if (basis) clause.basis = basis;
  const mandatory = reviewMandatory(c.mandatory, contract);
  if (mandatory) clause.mandatory = mandatory;
  if (quote && inContract) clause.quote_in_text = inContract(quote);
  return clause;
}

/**
 * The report. All or nothing, as the contract drafter: a clause that does not fit
 * refuses (and refunds) the run rather than handing over a report with a risk
 * silently gone. `cited` becomes the library's verdict (runCore's enricher).
 */
function contractReviewOutput(raw: unknown, input: Record<string, unknown> = {}): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.clauses)) return null;
  const summary = boundedText(raw.summary, 3000);
  const overallLevel = reviewLevel(raw.overall_risk);
  const overallRisk = reviewRisk(raw.overall_risk) ?? (overallLevel && LEVEL_RISK[overallLevel]);
  if (!summary || !overallRisk) return null;
  const listed = withinClauseLimit(raw.clauses);
  if (listed.length < 1 || listed.length > CONTRACT_REVIEW_CLAUSES_MAX) return null;
  // Owner ٤٤٠: only a rate the pasted contract states verbatim; an uploaded file is not read here.
  const contract = typeof input.contract_text === "string" ? [input.contract_text] : [];
  const inContract = contract.length > 0 ? quoteFinder(contract[0]) : null;
  const clauses: Array<Record<string, unknown>> = [];
  for (const c of listed) {
    const clause = reviewClause(c, contract, inContract);
    if (!clause) return null;
    clauses.push(clause);
  }
  const rawMissing = raw.missing ?? [];
  if (!Array.isArray(rawMissing) || rawMissing.length > CONTRACT_REVIEW_MISSING_MAX) return null;
  const missing: Array<{ title: string; why: string; basis?: string; wording?: string }> = [];
  for (const m of rawMissing) {
    if (!isPlainObject(m)) return null;
    const title = boundedText(m.title, 200);
    const why = optionalField(m.why, 800);
    if (!title || why === null) return null;
    // C1: the article and a wording, each only when it fits.
    const basis = reviewPosition(m.basis, contract, 300);
    const wording = reviewPosition(m.wording, contract, 1500);
    missing.push({ title, why: why ?? "", ...(basis ? { basis } : {}), ...(wording ? { wording } : {}) });
  }
  const output = {
    summary,
    overall_risk: overallRisk,
    clauses,
    missing,
    cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [],
  };
  return percentsOutsideInput(output, contract).length > 0 ? null : output;
}

/** C2: the first stage — the contract's clauses in order and the flags. All or nothing, as the report: no clause is silently gone. */
function contractMapOutput(raw: Record<string, unknown>, input: Record<string, unknown>): Record<string, unknown> | null {
  const contract = typeof input.contract_text === "string" ? [input.contract_text] : [];
  const summary = boundedText(raw.summary, 3000);
  if (!summary || !Array.isArray(raw.map) || raw.map.length < 1 || raw.map.length > REVIEW_MAP_CLAUSES_MAX) return null;
  const map: MapClause[] = [];
  for (const [n, row] of raw.map.entries()) {
    if (!isPlainObject(row)) return null;
    const ref = reviewPosition(row.ref, contract, 200);
    const title = reviewPosition(row.title, contract, 200);
    const mandatory = reviewMandatory(row.mandatory, contract);
    map.push({
      ref: ref ?? title ?? `بند ${(n + 1).toLocaleString("ar-SA")}`,
      title: title ?? "",
      category: oneOf(row.category, REVIEW_CATEGORIES, "other"),
      ...(mandatory ? { mandatory } : {}),
    });
  }
  const type = reviewPosition(raw.contract_type, contract, 150);
  const output = {
    stage: "map",
    // Read back by the screen, days later too: which clauses «الفحص البؤري» opens with.
    mode: input.mode,
    ...(input.focus ? { focus: input.focus } : {}),
    summary,
    ...(type ? { contract_type: type } : {}),
    map,
    cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [],
  };
  return percentsOutsideInput(output, contract).length > 0 ? null : output;
}

/**
 * C2: the output of the stage the run was started for. A workflow from before the stages
 * answers the first one with the whole report: it is delivered as such, and the page shows
 * it at once, so the app and the workflow may be updated in either order.
 */
function contractReviewStageOutput(raw: unknown, input: Record<string, unknown> = {}): Record<string, unknown> | null {
  if (input.stage === "map" && isPlainObject(raw) && Array.isArray(raw.map)) return contractMapOutput(raw, input);
  const output = contractReviewOutput(raw, input);
  if (!output || input.stage !== "clauses") return output;
  const clauses = carryFlags(output.clauses as Array<Record<string, unknown>>, input.approved);
  return {
    ...output,
    stage: "clauses",
    clauses,
    skipped: stillSkipped(clauses, input.skipped),
    unmentioned: unmentioned(clauses, input.approved),
  };
}

// ── مفاوض العقود: three positions for each clause the user pastes ─────────────
export const CONTRACT_NEGOTIATOR_PRICE = 150;
export const NEGOTIATOR_CLAUSES_MAX = 10;
export const NEGOTIATOR_STANCES = ["firm", "balanced", "flexible"] as const;
const NEGOTIATOR_ALTERNATIVES_MAX = 3;

function contractNegotiatorInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  if (raw.path !== undefined) return negotiationInput(raw);
  const party = typeof raw.our_party === "string" ? raw.our_party.trim() : "";
  if (!party) return { ok: false, error: "حدّد الطرف الذي تمثّله" };
  if (party.length > 150) return { ok: false, error: "اسم الطرف الذي تمثّله أطول من ١٥٠ حرفاً" };
  const contractType = optionalField(raw.contract_type, 150);
  if (contractType === null) return { ok: false, error: "نوع العقد أطول من ١٥٠ حرفاً" };
  if (!Array.isArray(raw.clauses) || raw.clauses.length < 1 || raw.clauses.length > NEGOTIATOR_CLAUSES_MAX) {
    return { ok: false, error: "ألصق بنداً واحداً على الأقل (حتى ١٠ بنود)" };
  }
  const clauses: Array<Record<string, string | null>> = [];
  for (const c of raw.clauses) {
    if (!isPlainObject(c)) return { ok: false, error: "المدخلات غير صالحة" };
    const text = typeof c.text === "string" ? c.text.trim() : "";
    if (text.length < 20) return { ok: false, error: "نص البند قصير — ألصق البند كاملاً (٢٠ حرفاً على الأقل)" };
    if (text.length > 4000) return { ok: false, error: "نص البند أطول من ٤٬٠٠٠ حرف" };
    const demand = optionalField(c.their_demand, 1500);
    if (demand === null) return { ok: false, error: "طلب الطرف الآخر أطول من ١٬٥٠٠ حرف" };
    const goal = optionalField(c.our_goal, 1500);
    if (goal === null) return { ok: false, error: "هدفك من البند أطول من ١٬٥٠٠ حرف" };
    clauses.push({ text, their_demand: demand ?? null, our_goal: goal ?? null });
  }
  return { ok: true, input: { our_party: party, contract_type: contractType ?? null, clauses } };
}

function negotiatorAlternative(a: unknown): Record<string, string> | null {
  if (!isPlainObject(a) || !(NEGOTIATOR_STANCES as readonly unknown[]).includes(a.stance)) return null;
  const text = boundedText(a.text, 4000);
  const rationale = optionalField(a.rationale, 1500);
  if (!text || rationale === null) return null;
  return { stance: a.stance as string, text, rationale: rationale ?? "" };
}

function negotiatorClause(c: unknown, position: number): Record<string, unknown> | null {
  // The answer to clause N says it is clause N: anything else answers a clause that was not asked.
  if (!isPlainObject(c) || c.index !== position) return null;
  const risk = reviewRisk(c.risk);
  if (!risk) return null;
  const issue = optionalField(c.issue, 1500);
  const fallback = optionalField(c.fallback, 1500);
  if (issue === null || fallback === null) return null;
  if (!Array.isArray(c.alternatives) || c.alternatives.length < 1 || c.alternatives.length > NEGOTIATOR_ALTERNATIVES_MAX) return null;
  const alternatives: Array<Record<string, string>> = [];
  for (const a of c.alternatives) {
    const alternative = negotiatorAlternative(a);
    if (!alternative) return null;
    alternatives.push(alternative);
  }
  return { index: position, issue: issue ?? "", risk, alternatives, fallback: fallback ?? "" };
}

/**
 * The negotiation. All or nothing: one answer for each clause the user gave, in his
 * order, or the run fails and is refunded. A clause the model invented or skipped
 * cannot reach the screen. `cited` becomes the library's verdict (runCore's enricher).
 */
function contractNegotiatorOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.clauses) || !Array.isArray(input.clauses)) return null;
  const summary = boundedText(raw.summary, 3000);
  if (!summary || raw.clauses.length !== input.clauses.length) return null;
  const clauses: Array<Record<string, unknown>> = [];
  for (let position = 0; position < raw.clauses.length; position += 1) {
    const clause = negotiatorClause(raw.clauses[position], position);
    if (!clause) return null;
    clauses.push(clause);
  }
  const output = { summary, clauses, cited: Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [] };
  // Owner ٤٤٠: only a rate one of the pasted clauses states verbatim (not the demand or the goal).
  const contract = input.clauses.flatMap((c) => (isPlainObject(c) && typeof c.text === "string" ? [c.text] : []));
  return percentsOutsideInput(output, contract).length > 0 ? null : output;
}

// ── L14 الصائغ القانوني: two steps of one work ──────────────────────────────
// Turn 0 «issues»: the facts → the issues, the proposed defences and requests,
// which the lawyer confirms or edits. Turn 1 «draft»: what he confirmed → the
// pleading. One conversation of two runs: the analysis is charged the kind's
// price (draftKinds.ts), the draft nothing, and a failed draft may be tried
// again without a second charge (failed runs are not counted as turns).

export const DRAFTER_FILES: FileRules = { max: 6, maxPages: 30, maxBytes: 22 * 1024 * 1024, optional: true };
export const DRAFT_FACTS_MIN = 30;
export const DRAFT_FACTS_MAX = 12000;
const DRAFT_ROLES = ["plaintiff", "defendant"] as const;
const DRAFT_SEARCH_MAX = 3000;

export const DRAFT_COPY = {
  kind: "اختر نوع المذكرة",
  role: "اختر صفة موكّلك في القضية",
  facts: `اكتب الوقائع (${DRAFT_FACTS_MIN.toLocaleString("ar-SA")} حرفاً على الأقل) أو أرفق مستنداتها`,
  factsLong: `الوقائع أطول من ${DRAFT_FACTS_MAX.toLocaleString("ar-SA")} حرف — اختصرها أو أرفقها ملفاً`,
  issues: "أبقِ مسألة واحدة على الأقل",
  defenses: "اعتمد دفعاً واحداً على الأقل",
  tooLong: (label: string) => `«${label}» أطول من المسموح`,
  firstStep: "ابدأ بتحليل الوقائع أولاً",
  waitAnalysis: "لم يكتمل التحليل بعد — انتظره ثم اكتب المذكرة",
  kindChanged: "نوع المذكرة يختلف عن التحليل — ابدأ صياغة جديدة",
} as const;

/** Blank → undefined; over-long → null (refused, never cut); else the trimmed text. */
function optionalField(v: unknown, max: number): string | undefined | null {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return undefined;
  return t.length <= max ? t : null;
}

/** An array of 0..max strings of up to `len` each, blanks dropped; null when anything is wrong. */
function textList(v: unknown, max: number, len: number): string[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max) return null;
  const out: string[] = [];
  for (const x of v) {
    const t = optionalField(x, len);
    if (t === null) return null;
    if (t) out.push(t);
  }
  return out;
}

/** An array of {title, <second>} rows of 1..max, each title required; null when anything is wrong. */
function titledList(v: unknown, max: number, second: string, secondMax: number, extra?: string): Array<Record<string, unknown>> | null {
  if (!Array.isArray(v) || v.length > max) return null;
  const out: Array<Record<string, unknown>> = [];
  for (const x of v) {
    if (!isPlainObject(x)) return null;
    const title = boundedText(x.title, 200);
    const more = optionalField(x[second], secondMax);
    if (!title || more === null) return null;
    const row: Record<string, unknown> = { title, [second]: more ?? "" };
    if (extra && Number.isInteger(x[extra]) && (x[extra] as number) >= 1 && (x[extra] as number) <= 50) row[extra] = x[extra];
    out.push(row);
  }
  return out;
}

type PleadingFrame =
  | { ok: true; branch: string | null; fields: Record<string, string>; judgment: Record<string, string> | null }
  | { ok: false; error: string };

/** What a pleading names beside its facts — the branch, the parties, the notes, the judgment. All optional, none ever cut. */
function pleadingFrame(raw: Record<string, unknown>): PleadingFrame {
  // Optional: unnamed, the workflow asks the model to infer it from the facts.
  const branchField = optionalField(raw.branch, 60);
  if (branchField === null) return { ok: false, error: "الفرع القانوني أطول من المسموح" };
  const fields: Record<string, string> = {};
  for (const [key, label, max] of [
    ["plaintiff_name", "اسم المدعي", 200],
    ["defendant_name", "اسم المدعى عليه", 200],
    ["notes", "ملاحظاتك", 3000],
  ] as const) {
    const v = optionalField(raw[key], max);
    if (v === null) return { ok: false, error: DRAFT_COPY.tooLong(label) };
    if (v) fields[key] = v;
  }
  let judgment: Record<string, string> | null = null;
  if (raw.judgment !== undefined && raw.judgment !== null) {
    if (!isPlainObject(raw.judgment)) return { ok: false, error: "بيانات الحكم غير صالحة" };
    const j: Record<string, string> = {};
    for (const [key, label, max] of [
      ["court", "المحكمة", 200],
      ["number", "رقم الحكم", 100],
      ["date", "تاريخ الحكم", 40],
      ["text", "منطوق الحكم", 8000],
      ["reasons", "أسباب الحكم", 8000],
    ] as const) {
      const v = optionalField(raw.judgment[key], max);
      if (v === null) return { ok: false, error: DRAFT_COPY.tooLong(label) };
      if (v) j[key] = v;
    }
    if (Object.keys(j).length > 0) judgment = j;
  }
  return { ok: true, branch: branchField ?? null, fields, judgment };
}

function legalDrafterInput(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  if (raw.phase !== "issues" && raw.phase !== "draft" && raw.phase !== SECTION_EDIT_PHASE) return { ok: false, error: "المدخلات غير صالحة" };
  if (!isDraftKind(raw.kind)) return { ok: false, error: DRAFT_COPY.kind };
  if (!(DRAFT_ROLES as readonly unknown[]).includes(raw.client_role)) return { ok: false, error: DRAFT_COPY.role };
  const frame = pleadingFrame(raw);
  if (!frame.ok) return frame;
  const { branch, fields, judgment } = frame;
  const requests = textList(raw.requests, 10, 500);
  if (!requests) return { ok: false, error: DRAFT_COPY.tooLong("الطلبات") };

  const factsRaw = typeof raw.facts === "string" ? raw.facts.trim() : "";
  if (factsRaw.length > DRAFT_FACTS_MAX) return { ok: false, error: DRAFT_COPY.factsLong };
  const base = { phase: raw.phase, kind: raw.kind, client_role: raw.client_role, branch, ...fields, judgment, requests };

  if (raw.phase === "issues") {
    // The facts may be in the files alone (plan: «a file without typed facts
    // fails MIN_CASE_TEXT»); then runCore refuses the run without files.
    const factsInFiles = raw.facts_in_files === true;
    if (!factsInFiles && factsRaw.length < DRAFT_FACTS_MIN) return { ok: false, error: DRAFT_COPY.facts };
    const search = factsRaw || judgment?.reasons || judgment?.text || [branch, DRAFT_KINDS[raw.kind].label].filter(Boolean).join(" ");
    return { ok: true, input: { ...base, facts: factsRaw, facts_in_files: factsInFiles, search_text: search.slice(0, DRAFT_SEARCH_MAX) } };
  }

  if (raw.phase === SECTION_EDIT_PHASE) return sectionEditInput(raw, base);

  // The draft: what the lawyer confirmed on the analysis screen.
  if (factsRaw.length < DRAFT_FACTS_MIN) return { ok: false, error: DRAFT_COPY.facts };
  const issues = titledList(raw.issues, 12, "detail", 2000);
  if (!issues || issues.length === 0) return { ok: false, error: issues ? DRAFT_COPY.issues : DRAFT_COPY.tooLong("المسائل") };
  const defenses = titledList(raw.defenses, 15, "basis", 3000);
  if (!defenses || defenses.length === 0) return { ok: false, error: defenses ? DRAFT_COPY.defenses : DRAFT_COPY.tooLong("الدفوع") };
  const words = [...searchedIssues(issues), ...defenses.map((d) => d.title), ...defenses.map((d) => stripCitationMarkers(String(d.basis ?? "")))];
  return { ok: true, input: { ...base, facts: factsRaw, issues, defenses, search_text: words.filter(Boolean).join("\n").slice(0, DRAFT_SEARCH_MAX) } };
}

/** An issue that a law does not apply names it only to set it aside: searched for, it would fill the memo's sources. */
const SETS_LAW_ASIDE = /(?<!\p{L})(?:(?:عدم|لا)\s+(?:انطباق|سريان|تطبيق|ينطبق|تنطبق|يسري|تسري)|استبعاد)(?!\p{L})/u;
const searchedIssues = (issues: readonly Record<string, unknown>[]) => issues.map((i) => String(i.title)).filter((t) => !SETS_LAW_ASIDE.test(t));

const DRAFT_SECTIONS_MAX = 30;
const SECTION_BODY_MAX = 12000;

/**
 * Owner ٤١٠ «عدّل هذا القسم»: from the browser only the section's index and
 * the lawyer's instruction count. Anything else it sends about the memo (the
 * section's text, whether it cited, the title, the outline, the facts) is
 * dropped: sectionFromDraft rebuilds all of it from the stored runs once
 * checkTurn has passed. Until then `had_citations` is absent, which
 * citationsOptional reads as "it cited" (the stricter rule).
 */
function sectionEditInput(raw: Record<string, unknown>, base: Record<string, unknown>): InputCheck {
  const index = raw.section_index;
  if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= DRAFT_SECTIONS_MAX) {
    return { ok: false, error: SECTION_EDIT_COPY.badSection };
  }
  const instruction = boundedText(raw.instruction, SECTION_INSTRUCTION_MAX);
  if (!instruction) return { ok: false, error: SECTION_EDIT_COPY.instruction };
  return {
    ok: true,
    input: { phase: SECTION_EDIT_PHASE, kind: base.kind, section_index: index, instruction, search_text: instruction },
  };
}

/**
 * The section as the memo now reads it, from this user's own runs of the
 * conversation (oldest first, as runCore reads them): the succeeded draft's
 * section, replaced by the newest succeeded edit of it. The texts its [S…]
 * markers stand for are that run's: `texts_from` names them, this run is given
 * them first, as S1, S2… (sectionCarry), and the markers are renumbered so. The
 * library is searched again too, for the words alone. `had_citations` remembers whether it had any,
 * for citationsOptional. The memo's frame (parties, facts, issues, defenses,
 * requests) is the draft run's own stored input.
 */
function sectionFromDraft(
  input: Record<string, unknown>,
  prior: ReadonlyArray<{ id?: unknown; input: unknown; output: unknown; status: string }>,
): InputCheck {
  if (input.phase !== SECTION_EDIT_PHASE) return { ok: true, input };
  const draftRun = prior.find((r) => isPlainObject(r.input) && r.input.phase === "draft" && r.status === "succeeded");
  if (!draftRun || !isPlainObject(draftRun.input) || !isPlainObject(draftRun.output)) return { ok: false, error: SECTION_EDIT_COPY.needDraft };
  const sections = (Array.isArray(draftRun.output.sections) ? draftRun.output.sections : []).map((s) =>
    isPlainObject(s) && typeof s.heading === "string" && typeof s.body === "string" ? { heading: s.heading, body: s.body, run: draftRun.id } : null,
  );
  for (const r of prior) {
    if (r.status !== "succeeded" || !isPlainObject(r.input) || r.input.phase !== SECTION_EDIT_PHASE || !isPlainObject(r.output)) continue;
    const i = r.output.section_index;
    if (!Number.isInteger(i) || (i as number) < 0 || (i as number) >= sections.length) continue;
    if (typeof r.output.heading !== "string" || typeof r.output.body !== "string") continue;
    sections[i as number] = { heading: r.output.heading, body: r.output.body, run: r.id };
  }
  const index = input.section_index;
  const current = Number.isInteger(index) ? sections[index as number] : undefined;
  if (!current) return { ok: false, error: SECTION_EDIT_COPY.badSection };
  const heading = boundedText(current.heading, MEMO_HEADING_MAX);
  const rawBody = boundedText(current.body, SECTION_BODY_MAX);
  const body = rawBody ? stripCitationMarkers(rawBody).trim() : "";
  if (!heading || !rawBody || !body) return { ok: false, error: SECTION_EDIT_COPY.section };
  const { search_text: _s, phase: _p, ...frame } = draftRun.input;
  void _s; void _p;
  const title = boundedText(draftRun.output.title, MEMO_TITLE_MAX);
  const instruction = typeof input.instruction === "string" ? input.instruction : "";
  const sids = citedSourceIds(rawBody);
  const own = typeof current.run === "string" && sids.length > 0 ? { run: current.run, sids } : null;
  return {
    ok: true,
    input: {
      ...frame,
      phase: SECTION_EDIT_PHASE,
      section_index: index,
      instruction,
      section: { heading, body: own ? mapMarkers(rawBody, (sid) => `[S${sids.indexOf(sid) + 1}]`).trim() : body },
      ...(own ? { texts_from: own } : {}),
      had_citations: /\[S\d{1,3}\]/.test(rawBody),
      ...(title ? { title } : {}),
      outline: sections.map((s) => s?.heading ?? "").filter(Boolean),
      search_text: [heading, instruction, body].join("\n").slice(0, DRAFT_SEARCH_MAX),
    },
  };
}

/** The texts an edited section was written from (sectionFromDraft). */
function sectionCarry(input: Record<string, unknown>): CarryPlan | null {
  const from = input.phase === SECTION_EDIT_PHASE && isPlainObject(input.texts_from) ? input.texts_from : null;
  return from ? { runId: String(from.run), sids: from.sids as string[], drop: [], added: [], search: true, optional: true } : null;
}
function sectionWithoutTexts({ texts_from: _from, ...input }: Record<string, unknown>): Record<string, unknown> {
  void _from;
  const section = input.section as { heading: string; body: string };
  return { ...input, section: { ...section, body: stripCitationMarkers(section.body).trim() } };
}

// l21 (T04, zero tech leak): `engine` is not kept — it names the models and the
// prompts' source; the run's usage carries the models (T12). `intake` is the
// optional first stage's brief.
const LAWYER_NOTES_KEYS = ["intake", "extraction", "adversary", "refine", "skipped"] as const;
const LAWYER_NOTES_MAX_JSON = 100_000;
/** The v2 stage names a «skipped» note may name (n8n/ai/legalDrafterV2.mjs V2_STAGES). */
const V2_SKIPPABLE_STAGES: ReadonlySet<string> = new Set(["extraction", "adversary", "refine", "najiz"]);

/** A skipped stage as the lawyer may read it: the stage and whether time ran out — never the workflow's English reason. */
function skippedOf(raw: unknown): Array<{ stage: string; reason: "deadline" | "error" }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((x): x is Record<string, unknown> => isPlainObject(x) && typeof x.stage === "string" && V2_SKIPPABLE_STAGES.has(x.stage))
    .slice(0, 8)
    .map((x) => ({ stage: x.stage as string, reason: x.reason === "deadline" ? "deadline" : "error" }));
}

/** The lawyer's internal notes of the v2 pipeline: known keys only, bounded in size. */
function lawyerNotesOf(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const out: Record<string, unknown> = {};
  for (const key of LAWYER_NOTES_KEYS) {
    if (raw[key] === undefined) continue;
    if (key === "skipped") {
      const skipped = skippedOf(raw.skipped);
      if (skipped && skipped.length) out.skipped = skipped;
      continue;
    }
    out[key] = raw[key];
  }
  if (!Object.keys(out).length) return null;
  try {
    return JSON.stringify(out).length <= LAWYER_NOTES_MAX_JSON ? out : null;
  } catch {
    return null;
  }
}

/** The Najiz-ready copy: its text, its length, and whether it is over the limit. */
function najizOf(raw: unknown): { text: string; chars: number; over_limit: boolean; markers_kept: boolean } | null {
  if (!isPlainObject(raw)) return null;
  const text = boundedText(raw.text, 20000);
  if (!text) return null;
  return {
    text,
    chars: Number.isInteger(raw.chars) ? (raw.chars as number) : text.length,
    over_limit: raw.over_limit === true,
    markers_kept: raw.markers_kept !== false,
  };
}

/** A memo's title names both parties and what is asked: real ones ran 192 to 201 characters, and 200 refused the whole memo. */
const MEMO_TITLE_MAX = 600;
const MEMO_HEADING_MAX = 400;

/**
 * The analysis or the draft, by the run's phase. All or nothing, as L11: one
 * bad row refuses the result (refunded for the analysis) rather than handing
 * the lawyer an issue or a section silently missing.
 */
function legalDrafterOutput(raw: unknown, input: Record<string, unknown>): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const cited = Array.isArray(raw.cited) ? raw.cited.slice(0, 40) : [];
  if (input.phase === SECTION_EDIT_PHASE) {
    // One section, which replaces the one asked for and nothing else.
    const heading = boundedText(raw.heading, MEMO_HEADING_MAX);
    const body = boundedText(raw.body, SECTION_BODY_MAX);
    if (!heading || !body) return null;
    return { phase: SECTION_EDIT_PHASE, section_index: input.section_index, heading, body, cited };
  }
  if (input.phase === "draft") {
    const title = boundedText(raw.title, MEMO_TITLE_MAX);
    if (!title || !Array.isArray(raw.sections) || raw.sections.length < 2 || raw.sections.length > 30) return null;
    const sections: Array<{ heading: string; body: string }> = [];
    for (const s of raw.sections) {
      const heading = isPlainObject(s) ? boundedText(s.heading, MEMO_HEADING_MAX) : null;
      const body = isPlainObject(s) ? boundedText(s.body, 12000) : null;
      if (!heading || !body) return null;
      sections.push({ heading, body });
    }
    const requests = textList(raw.requests, 15, 1000);
    if (!requests) return null;
    // v2 pipeline extras (legal-drafter-v2): optional, and dropped silently when
    // they are not the expected shape, so an L14 reply is unchanged.
    const lawyer_notes = lawyerNotesOf(raw.lawyer_notes);
    const najiz = najizOf(raw.najiz);
    return {
      phase: "draft", title, sections, requests, cited,
      ...(lawyer_notes ? { lawyer_notes } : {}),
      ...(najiz ? { najiz } : {}),
    };
  }
  const facts_summary = boundedText(raw.facts_summary, 6000);
  const issues = titledList(raw.issues, 12, "detail", 2000);
  const defenses = titledList(raw.defenses, 15, "basis", 3000, "issue");
  const requests = textList(raw.requests, 10, 500);
  // Advice to the lawyer, and nothing he approves: cut, not refused. The model often writes more than ten.
  const missing = cutList(raw.missing, 20, 600);
  if (!facts_summary || !issues?.length || !defenses?.length || !requests) return null;
  return { phase: "issues", facts_summary, issues, defenses, requests, missing, cited };
}

/**
 * Turn 0 is the analysis; turn 1 the draft of that same kind, once the analysis
 * succeeded; every later turn a section edit (owner ٤١٠) of that draft, once it
 * succeeded, naming one of its sections, up to the memo's included revisions
 * (owner ١٦٦, the admin setting; 5 until saved). A second draft is refused (it
 * would be a free second memo).
 */
function legalDrafterTurn(
  input: Record<string, unknown>,
  turn: number,
  prior: ReadonlyArray<{ input: unknown; output: unknown; status: string }>,
  ctx?: { sectionEditsIncluded?: number },
): string | null {
  if (turn === 0) return input.phase === "issues" ? null : DRAFT_COPY.firstStep;
  if (turn === 1) {
    if (input.phase === SECTION_EDIT_PHASE) return SECTION_EDIT_COPY.needDraft;
    if (input.phase !== "draft") return DRAFT_COPY.kindChanged;
    const first = prior[0];
    if (!first || first.status !== "succeeded") return DRAFT_COPY.waitAnalysis;
    return isPlainObject(first.input) && first.input.kind === input.kind ? null : DRAFT_COPY.kindChanged;
  }
  if (input.phase !== SECTION_EDIT_PHASE) return SECTION_EDIT_COPY.draftDone;
  const draft = prior.find((r) => isPlainObject(r.input) && r.input.phase === "draft");
  if (!draft) return SECTION_EDIT_COPY.needDraft;
  if (draft.status !== "succeeded" || !isPlainObject(draft.output)) return SECTION_EDIT_COPY.waitDraft;
  if (!isPlainObject(draft.input) || draft.input.kind !== input.kind) return DRAFT_COPY.kindChanged;
  const sections = Array.isArray(draft.output.sections) ? draft.output.sections : [];
  const index = input.section_index;
  if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= sections.length) return SECTION_EDIT_COPY.badSection;
  if (sectionEditsExhausted(countSectionEdits(prior), ctx?.sectionEditsIncluded)) return sectionEditLimitText(ctx?.sectionEditsIncluded);
  return null;
}

/** The stages the v2 workflow runs after the write stage, in its order (legalDrafterV2.mjs V2_STAGES). */
const V2_LATER_STAGES = V2_DONE_STAGES.filter((s) => s !== "intake" && s !== "write");

/**
 * Sayegh v2 (owner decision, 21 Nov 2026: a registry tool of its own beside legal-drafter). One run
 * is the whole pipeline on the n8n workflow legal-drafter-v2: a single turn, no analysis screen.
 * What that workflow does not have is refused here, not faked: a later stage alone, a case dossier
 * or a parent run. `stage` is `pipeline` (every stage) or `draft` (the write stage only); it reaches
 * n8n as `input.stages`.
 *
 * l26 (the studio in /ai/draft): the input is always phase «draft» — the workflow runs its later
 * stages only for that phase (without it, a v2 run was the analysis prompt alone). `intake: true`
 * (the screen sends it when files are attached) puts the attachment digest stage first; the later
 * stages are then listed by name, because the workflow keeps only the named ones once `stages` is
 * sent. The registry's filesRequired refuses an intake run with no file, before any charge.
 *
 * 20 Dec 2026: the branch, the parties' names and the judgment the lawyer typed in the wizard are
 * kept, as legal-drafter's (they used to be dropped here, and the memo had blanks for them). The
 * workflow fills what he left empty from the files.
 */
function sayeghV2Input(raw: unknown): InputCheck {
  if (!isPlainObject(raw)) return { ok: false, error: "المدخلات غير صالحة" };
  if (raw.path !== undefined) return stagedInput(raw);
  const stage = raw.stage === undefined || raw.stage === null ? "pipeline" : raw.stage;
  if (stage !== "pipeline" && stage !== "draft") return { ok: false, error: "هذه المرحلة غير متاحة منفردة بعد — شغّل المسار كاملاً أو مرحلة الكتابة فقط" };
  if (raw.dossier_id !== undefined || raw.parent_run_id !== undefined) return { ok: false, error: "ملف القضية والتشغيل الأب غير متاحين بعد" };
  if (raw.intake !== undefined && typeof raw.intake !== "boolean") return { ok: false, error: "المدخلات غير صالحة" };
  const intake = raw.intake === true;
  if (!isDraftKind(raw.kind)) return { ok: false, error: DRAFT_COPY.kind };
  if (!(DRAFT_ROLES as readonly unknown[]).includes(raw.client_role)) return { ok: false, error: DRAFT_COPY.role };
  const facts = typeof raw.facts === "string" ? raw.facts.trim() : "";
  if (facts.length > DRAFT_FACTS_MAX) return { ok: false, error: DRAFT_COPY.factsLong };
  // l27 P0 (owner item ٢): with files the digest stage writes the facts, so they may
  // be left empty (filesRequired still refuses an intake run without files).
  if (!intake && facts.length < DRAFT_FACTS_MIN) return { ok: false, error: DRAFT_COPY.facts };
  const frame = pleadingFrame(raw);
  if (!frame.ok) return frame;
  const { branch, fields, judgment } = frame;
  const onError = raw.on_stage_error === undefined || raw.on_stage_error === null ? "fail" : raw.on_stage_error;
  if (onError !== "fail" && onError !== "skip") return { ok: false, error: "المدخلات غير صالحة" };
  // Empty facts (files only): what he typed of the judgment, else the branch and the kind, beside the files' facts.
  const search = (facts || judgment?.reasons || judgment?.text || [branch, DRAFT_KINDS[raw.kind].label].filter(Boolean).join(" ")).slice(0, DRAFT_SEARCH_MAX);
  const stages = intake ? ["intake", ...(stage === "draft" ? [] : V2_LATER_STAGES)] : stage === "draft" ? [] : null;
  return {
    ok: true,
    input: {
      phase: "draft",
      pipeline: "v2",
      kind: raw.kind,
      client_role: raw.client_role,
      facts,
      ...(branch ? { branch } : {}),
      ...fields,
      ...(judgment ? { judgment } : {}),
      on_stage_error: onError,
      ...(stages ? { stages } : {}),
      search_text: search,
    },
  };
}

const STAGED_LIMITS = { feedback: 1500, ownTexts: 5, ownText: 4000, tokens: 10, token: 40_000, reason: 600 } as const;
const STAGED_INPUT_COPY = {
  invalid: "المدخلات غير صالحة",
  ownText: `كل نص تلصقه له عنوان ونص لا يزيد على ${STAGED_LIMITS.ownText.toLocaleString("ar-SA")} حرف، وبحد أقصى ${STAGED_LIMITS.ownTexts.toLocaleString("ar-SA")} نصوص`,
  requests: "الطلبات أطول من المسموح",
  feedback: "اكتب تعقيبك على هذه المرحلة",
} as const;

/** Texts the lawyer pasted: a title and the words, none cut. */
function ownTextsOf(v: unknown): Array<{ title: string; text: string }> | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > STAGED_LIMITS.ownTexts) return null;
  const out: Array<{ title: string; text: string }> = [];
  for (const x of v) {
    const title = isPlainObject(x) ? boundedText(x.title, 200) : null;
    const text = isPlainObject(x) ? boundedText(x.text, STAGED_LIMITS.ownText) : null;
    if (!title || !text) return null;
    out.push({ title, text });
  }
  return out;
}

/**
 * One stage of «الصائغ المرحلي» as the browser sends it: the lawyer's decisions on that stage, and nothing it says of
 * another (stagedFromPrior takes those from the stored runs).
 */
function stagedInput(raw: Record<string, unknown>): InputCheck {
  const refuse = (error: string): InputCheck => ({ ok: false, error });
  if (raw.path !== STAGED_PATH || !isStagedStage(raw.stage)) return refuse(STAGED_INPUT_COPY.invalid);
  const { stage } = raw;
  const base = { path: STAGED_PATH, stage, phase: stage === "issues" ? "issues" : "draft", pipeline: "v2" };
  // The stage once more as he had approved it: his comment is all the browser adds.
  if (raw.again === true) {
    const feedback = optionalField(raw.feedback, STAGED_LIMITS.feedback);
    return feedback ? { ok: true, input: { ...base, again: true, feedback } } : refuse(feedback === null ? DRAFT_COPY.tooLong("تعقيبك") : STAGED_INPUT_COPY.feedback);
  }

  if (stage === "intake" || stage === "issues") {
    if (!isDraftKind(raw.kind)) return refuse(DRAFT_COPY.kind);
    if (!(DRAFT_ROLES as readonly unknown[]).includes(raw.client_role)) return refuse(DRAFT_COPY.role);
    const frame = pleadingFrame(raw);
    if (!frame.ok) return frame;
    const caseNumber = optionalField(raw.case_number, 100);
    if (caseNumber === null) return refuse(DRAFT_COPY.tooLong("رقم القضية"));
    const facts = typeof raw.facts === "string" ? raw.facts.trim() : "";
    if (facts.length > DRAFT_FACTS_MAX) return refuse(DRAFT_COPY.factsLong);
    if (stage === "issues" && facts.length < DRAFT_FACTS_MIN) return refuse(DRAFT_COPY.facts);
    const { branch, fields, judgment } = frame;
    return { ok: true, input: {
      ...base, kind: raw.kind, client_role: raw.client_role, ...(branch ? { branch } : {}), ...fields, ...(judgment ? { judgment } : {}),
      ...(caseNumber ? { case_number: caseNumber } : {}), ...(facts ? { facts } : {}),
      ...(stage === "issues" ? { search_text: facts.slice(0, DRAFT_SEARCH_MAX) } : {}),
    } };
  }
  if (stage === "sources") {
    const issues = titledList(raw.issues, 12, "detail", 2000);
    if (!issues?.length) return refuse(issues ? DRAFT_COPY.issues : DRAFT_COPY.tooLong("المسائل"));
    const defenses = titledList(raw.defenses, 15, "basis", 3000);
    if (!defenses?.length) return refuse(defenses ? DRAFT_COPY.defenses : DRAFT_COPY.tooLong("الدفوع"));
    const requests = textList(raw.requests, 10, 500);
    if (!requests) return refuse(STAGED_INPUT_COPY.requests);
    const words = [...defenses.map((d) => d.title), ...searchedIssues(issues), ...defenses.map((d) => stripCitationMarkers(String(d.basis)))];
    return { ok: true, input: { ...base, issues, defenses, requests, search_text: words.filter(Boolean).join("\n").slice(0, DRAFT_SEARCH_MAX) } };
  }
  if (stage === "write") {
    const dropped = raw.dropped_sids ?? [];
    if (!Array.isArray(dropped) || dropped.length > 99 || dropped.some((s) => typeof s !== "string" || !/^S\d{1,3}$/.test(s))) return refuse(STAGED_INPUT_COPY.invalid);
    const own = ownTextsOf(raw.own_texts);
    return own ? { ok: true, input: { ...base, dropped_sids: dropped, own_texts: own } } : refuse(STAGED_INPUT_COPY.ownText);
  }
  if (stage === "adversary") {
    const dropped = raw.dropped_items ?? [];
    const tokens = raw.library_texts ?? [];
    if (!Array.isArray(dropped) || dropped.length > 60 || dropped.some((n) => !Number.isInteger(n))) return refuse(STAGED_INPUT_COPY.invalid);
    if (!Array.isArray(tokens) || tokens.length > STAGED_LIMITS.tokens || tokens.some((t) => typeof t !== "string" || t.length > STAGED_LIMITS.token)) return refuse(STAGED_INPUT_COPY.invalid);
    const own = ownTextsOf(raw.gap_texts);
    return own ? { ok: true, input: { ...base, dropped_items: dropped, gap_texts: own, library_texts: tokens } } : refuse(STAGED_INPUT_COPY.ownText);
  }
  if (stage === "refine") {
    if (!Array.isArray(raw.decisions) || raw.decisions.length > 40) return refuse(STAGED_INPUT_COPY.invalid);
    const decisions: Array<{ n: number; accept: boolean; reason: string }> = [];
    for (const d of raw.decisions) {
      const reason = isPlainObject(d) ? optionalField(d.reason, STAGED_LIMITS.reason) : null;
      if (!isPlainObject(d) || !Number.isInteger(d.n) || typeof d.accept !== "boolean" || reason === null) return refuse(STAGED_INPUT_COPY.invalid);
      decisions.push({ n: d.n as number, accept: d.accept, reason: reason ?? "" });
    }
    return { ok: true, input: { ...base, decisions } };
  }
  return { ok: true, input: base };
}

/** What one stage answers: the drafter's own shapes (the memo's page and every reader of a stage know them), marked with its stage. */
function stagedOutput(raw: unknown, stage: StagedStage): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const mark = { path: STAGED_PATH, stage };
  if (stage === "issues") {
    const analysis = legalDrafterOutput(raw, { phase: "issues" });
    return analysis && { ...analysis, ...mark };
  }
  if (stage === "write" || stage === "refine") {
    const memo = sayeghV2Output({ ...raw, najiz: undefined, lawyer_notes: undefined });
    const notes = stage === "refine" ? stageNote(raw, "refine") : null;
    return memo && { ...memo, ...mark, ...(notes ? { lawyer_notes: { refine: { changes: noteRows(notes.changes, 60, { where: 300, what: 600 }, "what") } } } : {}) };
  }
  if (stage === "najiz") {
    const najiz = najizOf(raw.najiz);
    return najiz && { ...mark, phase: "najiz", najiz };
  }
  const note = stageNote(raw, stage);
  const read = note && readStageNote(note, stage);
  return read && { ...mark, lawyer_notes: { [stage]: read } };
}

const stageNote = (raw: Record<string, unknown>, stage: string) =>
  isPlainObject(raw.lawyer_notes) && isPlainObject(raw.lawyer_notes[stage]) ? raw.lawyer_notes[stage] : null;
const cutText = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const cutList = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v : []).map((x) => cutText(x, len)).filter(Boolean).slice(0, max);
/** Rows of short texts, each with its `key` text; what is not named is dropped. */
const noteRows = (v: unknown, max: number, fields: Readonly<Record<string, number>>, key: string) =>
  (Array.isArray(v) ? v : []).filter(isPlainObject).slice(0, max)
    .map((r) => Object.fromEntries(Object.entries(fields).map(([k, len]) => [k, cutText(r[k], len)])))
    .filter((r) => r[key]);

const CASE_FIELDS = { plaintiff_name: 200, defendant_name: 200, court: 200, case_number: 100, judgment_number: 100, judgment_date: 40, ruling: 8000, reasons: 8000 } as const;

function readStageNote(note: Record<string, unknown>, stage: "intake" | "sources" | "extraction" | "adversary"): Record<string, unknown> | null {
  if (stage === "intake") {
    const brief = cutText(note.brief, 60_000);
    if (!brief) return null;
    const c = isPlainObject(note.case) ? note.case : {};
    const pages = isPlainObject(note.pages) ? note.pages : {};
    const keys = Object.keys(CASE_FIELDS) as Array<keyof typeof CASE_FIELDS>;
    const said = keys.map((k) => [k, cutText(c[k], CASE_FIELDS[k])] as const).filter(([, v]) => v);
    return {
      brief, facts: cutList(note.facts, 60, 600), case_facts: cutText(note.case_facts, DRAFT_FACTS_MAX), case: Object.fromEntries(said),
      pages: Object.fromEntries(said.map(([k]) => [k, pages[k]]).filter(([, p]) => Number.isInteger(p) && (p as number) > 0)),
    };
  }
  if (stage === "sources") {
    const numbers = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 15) : []);
    const uses = (Array.isArray(note.uses) ? note.uses : []).filter(isPlainObject)
      .filter((u) => typeof u.sid === "string" && /^S\d{1,3}$/.test(u.sid)).slice(0, 60)
      .map((u) => ({ sid: u.sid, defenses: numbers(u.defenses), why: cutText(u.why, 400) }));
    const missing = (Array.isArray(note.missing) ? note.missing : []).filter(isPlainObject)
      .map((m) => ({ what: cutText(m.what, 400), defense: numbers([m.defense])[0] ?? null })).filter((m) => m.what).slice(0, 20);
    return { uses, missing };
  }
  if (stage === "extraction") {
    if (!Array.isArray(note.items)) return null;
    const items = note.items.filter(isPlainObject).slice(0, 60).map((x) => ({
      sid: cutText(x.sid, 8), law: cutText(x.law, 200), article: Number.isInteger(x.article) ? x.article : null,
      verbatim: cutText(x.verbatim, 1500), supports: cutText(x.supports, 400), verified: x.verified === true,
    })).filter((x) => x.verbatim);
    return { items, gaps: cutList(note.gaps, 20, 600), conflicts: cutList(note.conflicts, 20, 600) };
  }
  if (!Array.isArray(note.findings)) return null;
  const severity = (v: unknown) => (v === "high" || v === "low" ? v : "medium");
  const findings = note.findings.filter(isPlainObject).slice(0, 40)
    .map((f) => ({ severity: severity(f.severity), where: cutText(f.where, 300), issue: cutText(f.issue, 1200), suggestion: cutText(f.suggestion, 1200) }))
    .filter((f) => f.issue);
  return { verdict: cutText(note.verdict, 1200), findings };
}

/** An intake run reads the attachments: refused with none (runCore filesRequired, before the charge). */
function sayeghV2NeedsFiles(input: Record<string, unknown>): boolean {
  return Array.isArray(input.stages) && input.stages.includes("intake");
}

/**
 * The v2 output: the memo exactly as legal-drafter's draft, plus the lawyer's
 * report and the najiz copy, kept apart. l21: the report and the copy go through
 * the same filters as legal-drafter's (lawyerNotesOf, najizOf) — known keys only —
 * and T09 (owner س٢٢٥): `court_ready` and `blanks` are computed here from the
 * memo and its Najiz copy; the workflow's own `court_ready: false` only makes it
 * stricter. An export is refused while court_ready is false (memoBlanks.ts).
 */
function sayeghV2Output(raw: unknown): Record<string, unknown> | null {
  const memo = legalDrafterOutput(raw, { phase: "draft" });
  if (!memo || !isPlainObject(raw)) return null;
  const out: Record<string, unknown> = { ...memo, pipeline: "v2" };
  const preamble = boundedText(raw.preamble, 4000);
  if (preamble) out.preamble = preamble;
  const { court_ready, blanks } = courtReadiness(out, raw.court_ready);
  out.court_ready = court_ready;
  out.blanks = blanks;
  return out;
}

export const AI_TOOLS: Readonly<Record<string, AiToolSpec>> = {
  "echo-fast": {
    id: "echo-fast",
    n8nPath: "nzamy-ai/echo-fast",
    class: "fast",
    tier: "fast",
    roles: ECHO_ROLES,
    consultantBlocked: false,
    price: () => 1,
    dailyLimit: 30,
    defaultMode: "off",
    validateInput: echoInput,
    validateOutput: echoOutput,
  },
  "echo-job": {
    id: "echo-job",
    n8nPath: "nzamy-ai/echo-job",
    class: "job",
    tier: "fast",
    roles: ECHO_ROLES,
    consultantBlocked: false,
    price: () => 1,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 5 * 60,
    validateInput: echoInput,
    validateOutput: echoOutput,
  },
  communicate: {
    id: "communicate",
    n8nPath: "nzamy-ai/communicate",
    class: "fast",
    tier: "fast",
    roles: LAWYER_FIRM_ROLES,
    consultantBlocked: false,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    price: () => 5,
    dailyLimit: 40,
    defaultMode: "off",
    sendsDisplayName: true,
    validateInput: communicateInput,
    validateOutput: communicateOutput,
  },
  // Owner v9 (16 Dec 2026), rule ح١٢: «خطاب رسمي» for the company and the small
  // establishment, written by the workflow the short message already uses.
  [BUSINESS_LETTER_TOOL]: {
    id: BUSINESS_LETTER_TOOL,
    n8nPath: "nzamy-ai/communicate",
    class: "fast",
    tier: "fast",
    roles: BUSINESS_LETTER_ROLES,
    consultantBlocked: false,
    price: () => 5,
    dailyLimit: 40,
    defaultMode: "off",
    sendsDisplayName: true,
    validateInput: businessLetterInput,
    validateOutput: businessLetterOutput,
  },
  "najiz-optimizer": {
    id: "najiz-optimizer",
    n8nPath: "nzamy-ai/najiz-optimizer",
    class: "fast",
    tier: "fast",
    roles: LAWYER_FIRM_ROLES,
    // CONSULTANT_BLOCKED_PREFIXES has /ai/najiz-optimizer (Art. 18).
    consultantBlocked: true,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    // Owner ٤١٦ (7 Nov 2026): the AI condense is 15 points; the rule-based
    // cleanup on the page stays free. Every label reads it from here
    // (toolPointsDisplay.ts).
    price: () => 15,
    dailyLimit: 20,
    defaultMode: "off",
    validateInput: najizInput,
    validateOutput: najizOutput,
  },
  "quick-answer": {
    id: "quick-answer",
    n8nPath: "nzamy-ai/quick-answer",
    class: "fast",
    tier: "fast",
    roles: REGISTERED_ROLES,
    consultantBlocked: false,
    // Owner P-12 (1 Dec 2026, batch l21): 5 points everywhere (was 10, owner
    // ٤١٢), the library researcher's rate. Its daily free question was replaced
    // by the once-per-account free questions (owner ٣٠, 18 Nov; batch l7).
    price: () => 5,
    // Register 4 / 36 (batch l9): an INDIVIDUAL's 5 free questions are here,
    // on the general assistant (freeQuestion.freeQuestionToolFor); a lawyer's
    // stay on the library assistant.
    freeQuestions: true,
    dailyLimit: 30,
    defaultMode: "off",
    // Owner ٤١٣ option A: an answer that cites none of the texts is kept,
    // labelled and charged (runCore settleRunWith); the refusal sentence is not.
    retrieval: { from: "question", laws: 8, principles: 4, allowUngrounded: { field: "answer" } },
    // Owner ١٣: every AI agent is hardened against instruction extraction.
    promptGuard: { field: "question", replyField: "answer" },
    validateInput: quickAnswerInput,
    validateOutput: quickAnswerOutput,
  },
  // Q181 (ب, batch l13): «مساعد نظامي», the site's floating help window,
  // answers an INDIVIDUAL's free legal questions (the individual's default
  // free tool since 20261203_50; freeQuestion.ts). The same workflow, search
  // and guards as quick-answer, under its own id so the free-question
  // accounting (ai_free_question_tool = 'floating') and the run log tell the
  // two apart. Free questions only: price 0 and `freeQuestionsOnly`, so it is
  // never charged — after the last one the window points to the paid tools.
  floating: {
    id: "floating",
    n8nPath: "nzamy-ai/quick-answer",
    class: "fast",
    tier: "fast",
    roles: ["individual"],
    consultantBlocked: false,
    price: () => 0,
    freeQuestions: true,
    freeQuestionsOnly: true,
    // The allowance (5) is the real cap; this only stops a burst.
    dailyLimit: 10,
    // Off until switched on; 20261203_50 copies quick-answer's stored mode
    // into platform_settings.ai_tools.floating once, so it opens wherever
    // the general assistant is already open.
    defaultMode: "off",
    retrieval: { from: "question", laws: 8, principles: 4, allowUngrounded: { field: "answer" } },
    promptGuard: { field: "question", replyField: "answer" },
    validateInput: floatingInput,
    validateOutput: floatingOutput,
  },
  "library-assistant": {
    id: "library-assistant",
    n8nPath: "nzamy-ai/library-assistant",
    class: "fast",
    tier: "fast",
    roles: LIBRARY_ROLES,
    consultantBlocked: false,
    consultantAllowed: true,
    // Owner ٢٥٧: 5 points flat, the chat and «اشرح لي» alike.
    price: () => 5,
    // Owner ٣٠ (18 Nov, batch l7): the account's free questions, once —
    // 10 for a lawyer (an individual's 5 are on quick-answer since l9;
    // freeQuestion.ts).
    freeQuestions: true,
    dailyLimit: 60,
    defaultMode: "off",
    // l27 P1 (owner ٥.٣): the principles it was given and did not cite are listed under «المصادر».
    retrieval: { from: "message", pinFrom: "article_id", pinRegulationFrom: "regulation_id", scopeFrom: "law_slug", laws: 6, principles: 3, limitsFor: libraryScopeLimits, keepConsulted: true },
    // Owner Q485: it explains texts; it never writes a memo or a pleading.
    // Owner ٢٢: nor a contract (referred to «محترف العقود»).
    draftingGuard: { field: "message" },
    // Owner ١٣ / ٢٢: never hands out its instructions.
    promptGuard: { field: "message", replyField: "reply" },
    // Owner Q458 / L3: the last six turns go with a follow-up, and the turns
    // stay in ai_runs so the panel lists them on any device. The price above
    // ignores the turn: 5 points a question, first or thirtieth.
    conversation: {
      maxMessages: LIBRARY_MESSAGES_PER_CONVERSATION,
      historyPairs: LIBRARY_HISTORY_PAIRS,
      field: "message",
      replyField: "reply",
      turnMax: LIBRARY_HISTORY_TURN_MAX,
      chat: true,
    },
    validateInput: libraryAssistantInput,
    validateOutput: libraryAssistantOutput,
  },
  assistant: {
    id: "assistant",
    n8nPath: "nzamy-ai/assistant",
    class: "fast",
    tier: "deep",
    roles: LAWYER_FIRM_ROLES,
    consultantBlocked: false,
    // D3: the conversation's first message pays for the whole conversation.
    price: (_input, ctx) => ((ctx.turn ?? 0) === 0 ? ASSISTANT_CONVERSATION_PRICE : 0),
    // Every turn counts: 90 is six full 15-message conversations a day (owner ٤١١).
    dailyLimit: 90,
    defaultMode: "off",
    retrieval: { from: "message", laws: 8, principles: 4 },
    conversation: { maxMessages: ASSISTANT_MESSAGES_PER_CONVERSATION, historyPairs: 3, field: "message", replyField: "reply", chat: true },
    // Owner ١٣: every AI agent is hardened against instruction extraction.
    promptGuard: { field: "message", replyField: "reply" },
    // T17a: «قضية محددة» sends the caller's own case as context.
    caseFrom: "case_id",
    validateInput: assistantInput,
    validateOutput: assistantOutput,
  },
  "canvas-card": {
    id: "canvas-card",
    n8nPath: "nzamy-ai/canvas-card",
    class: "fast",
    tier: "fast",
    // Owner ٤١٧ (8 Nov 2026) + controller ruling: lawyers and law firms only (the
    // button sits on the lawyer and firm case boards; the company board hides it).
    roles: LAWYER_FIRM_ROLES,
    consultantBlocked: false,
    price: () => 10,
    dailyLimit: 40,
    defaultMode: "off",
    retrieval: { from: "text", laws: 6, principles: 0 },
    validateInput: canvasCardInput,
    validateOutput: canvasCardOutput,
  },
  "case-brief": {
    id: "case-brief",
    n8nPath: "nzamy-ai/case-brief",
    class: "job",
    tier: "deep",
    roles: LAWYER_FIRM_ROLES,
    consultantBlocked: false,
    // Owner ٢٨٣: 30 points for 1–5 pages, 150 for 6–30 (scanned pages included).
    price: (_input, ctx) => ((ctx.pages ?? 0) <= CASE_BRIEF_SMALL_PAGES ? CASE_BRIEF_PRICES.small : CASE_BRIEF_PRICES.large),
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    files: CASE_BRIEF_FILES,
    validateInput: caseBriefInput,
    validateOutput: caseBriefOutput,
  },
  "brief-check": {
    id: "brief-check",
    n8nPath: "nzamy-ai/brief-check",
    class: "job",
    tier: "deep",
    roles: LAWYER_FIRM_ROLES,
    // CONSULTANT_BLOCKED_PREFIXES has /ai/brief-check (Art. 18).
    consultantBlocked: true,
    // Owner package v3 (memo review): «المطلوب فحص الأهلية قبل إدخال البيانات… لا
    // تجاوز لشرط الرخصة» — the review tab's LawyerReviewGate and the run path ask for it.
    licenceRequired: true,
    price: () => BRIEF_CHECK_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    files: BRIEF_CHECK_FILES,
    filesRequired: (input) => !input.memo_text,
    filesRequiredCopy: "أرفق ملفاً واحداً على الأقل",
    pasteAsFile: { field: "memo_text", name: "نص المذكرة (ملصق).txt", maxChars: BRIEF_CHECK_PASTE_MAX },
    variant: (input) => (isMemoReviewInput(input) ? memoReviewSpec(input) : null),
    validateInput: briefCheckInput,
    validateOutput: briefCheckOutput,
  },
  wargaming: {
    id: "wargaming",
    n8nPath: "nzamy-ai/wargaming",
    class: "job",
    tier: "deep",
    roles: LAWYER_FIRM_ROLES,
    // CONSULTANT_BLOCKED_PREFIXES has /ai/wargaming (Art. 18).
    consultantBlocked: true,
    price: (input) => wargamingPrice(input.targets),
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    files: WAVE4_FILES,
    pasteAsFile: { field: "docs_text", name: "نص المستندات (ملصق).txt", maxChars: WARGAMING_PASTE_MAX },
    // SIM-2 (owner 20 Dec 2026, A-G4): the library and the graph, as for analyze-strength below.
    retrieval: { from: "case_summary", laws: 6, principles: 0, optional: true },
    citationsOptional: () => true,
    validateInput: wargamingInput,
    validateOutput: wargamingOutput,
  },
  "analyze-strength": {
    id: "analyze-strength",
    n8nPath: "nzamy-ai/analyze-strength",
    class: "job",
    tier: "deep",
    roles: LAWYER_FIRM_ROLES,
    // Part of the simulator (ruling R1): CONSULTANT_BLOCKED_PREFIXES has /ai/analyze-strength (Art. 18).
    consultantBlocked: true,
    price: () => ANALYZE_STRENGTH_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    files: WAVE4_FILES,
    // l28 fix round 1, item 11 (owner ٩: «إمدادهما بالجراف والمكتبة»): the library's
    // laws (and the graph, through the query embedding) as a help, never a gate or a
    // refund (`optional` + citationsOptional). principles 0: CASE_FRAME forbids citing
    // judgments, and that line stays as it is (ruling in the l28 report).
    retrieval: { from: "case_summary", laws: 6, principles: 0, optional: true },
    citationsOptional: () => true,
    validateInput: analyzeStrengthInput,
    validateOutput: analyzeStrengthOutput,
  },
  "contract-drafter": {
    id: "contract-drafter",
    n8nPath: "nzamy-ai/contract-drafter",
    class: "job",
    tier: "deep",
    // Owner ٤١٧ (8 Nov 2026) + controller ruling: lawyers and law firms only.
    roles: LAWYER_FIRM_ROLES,
    consultantBlocked: false,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    price: () => CONTRACT_DRAFT_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    retrieval: { from: "type", laws: 5, principles: 0, optional: true },
    citationsOptional: () => true,
    validateInput: contractDraftInput,
    validateOutput: contractDraftOutput,
  },
  [SIMPLE_CONTRACT_TOOL]: {
    id: SIMPLE_CONTRACT_TOOL,
    n8nPath: `nzamy-ai/${SIMPLE_CONTRACT_TOOL}`,
    class: "job",
    tier: "deep",
    // Owner ١٢٣ (20 Nov 2026, raw log [25]): the individual and the business
    // only; never the lawyer or the firm (they have «محترف العقود»).
    roles: SIMPLE_CONTRACT_ROLES,
    consultantBlocked: false,
    // q١٢٣ (100 or 150) is open: platform_settings simple_contract_price, 100 until set.
    price: (_input, ctx) => ctx.settingPrice ?? SIMPLE_CONTRACT_DEFAULT_PRICE,
    priceSetting: { key: SIMPLE_CONTRACT_PRICE_KEY, parse: simpleContractPriceFrom },
    dailyLimit: 5,
    // Off until its n8n workflow (n8n/ai/simple-contract.json) is imported and tested.
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    retrieval: { from: "type", laws: 5, principles: 0, optional: true },
    citationsOptional: () => true,
    validateInput: contractDraftInput,
    validateOutput: simpleContractOutput,
  },
  "legal-opinion-consult": {
    id: "legal-opinion-consult",
    n8nPath: "nzamy-ai/legal-opinion-consult",
    class: "job",
    tier: "deep",
    roles: LEGAL_OPINION_ROLES,
    // Owner ١٤٦ (batch l12): closed to the consultant until his account type
    // opens; a paid term already running keeps it to its end.
    consultantBlocked: true,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    price: () => LEGAL_CONSULT_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    retrieval: { from: "question", laws: 8, principles: 4 },
    validateInput: legalConsultInput,
    validateOutput: legalConsultOutput,
  },
  // OP-2 (owner Q10-RS, 20 Dec 2026) «البحث القانوني» of «الرأي الفصل»: the consultation's class and
  // rules. Off until its workflow (n8n/ai/legal-research.json) is imported and the owner names its price.
  [LEGAL_RESEARCH_TOOL]: {
    id: LEGAL_RESEARCH_TOOL,
    n8nPath: `nzamy-ai/${LEGAL_RESEARCH_TOOL}`,
    class: "job",
    tier: "deep",
    roles: LEGAL_OPINION_ROLES,
    consultantBlocked: true,
    licenceRequired: true,
    price: () => LEGAL_RESEARCH_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    retrieval: { from: "question", laws: 6, principles: 4, limitsFor: researchLimits, sendSearches: true },
    validateInput: legalResearchInput,
    validateOutput: legalResearchOutput,
  },
  // OP-3 (owner's study prompt v4.5) «الدراسة القانونية»: the same class and rules, files optional as the
  // drafter's; what they say leads the search. Off until n8n/ai/legal-study.json is imported and priced.
  [LEGAL_STUDY_TOOL]: {
    id: LEGAL_STUDY_TOOL,
    n8nPath: `nzamy-ai/${LEGAL_STUDY_TOOL}`,
    class: "job",
    tier: "deep",
    roles: LEGAL_OPINION_ROLES,
    consultantBlocked: true,
    licenceRequired: true,
    price: () => LEGAL_STUDY_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 20 * 60,
    files: DRAFTER_FILES,
    retrieval: { from: "question", laws: 8, principles: 4, seedFromFiles: () => true },
    validateInput: legalStudyInput,
    validateOutput: legalStudyOutput,
  },
  // OP-4 (owner's prompt BIZ-02, mode «عناية واجبة»): the same class and rules. The papers are its ground;
  // the library is a help and never a refund, as for the strength report: what has no source is marked.
  [DUE_DILIGENCE_TOOL]: {
    id: DUE_DILIGENCE_TOOL,
    n8nPath: `nzamy-ai/${DUE_DILIGENCE_TOOL}`,
    class: "job",
    tier: "deep",
    roles: LEGAL_OPINION_ROLES,
    consultantBlocked: true,
    licenceRequired: true,
    price: () => DUE_DILIGENCE_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 20 * 60,
    files: DRAFTER_FILES,
    retrieval: { from: "question", laws: 10, principles: 0, optional: true },
    citationsOptional: () => true,
    validateInput: dueDiligenceInput,
    validateOutput: dueDiligenceOutput,
  },
  "legal-opinion-letter": {
    id: "legal-opinion-letter",
    n8nPath: "nzamy-ai/legal-opinion-letter",
    class: "job",
    tier: "deep",
    roles: LEGAL_OPINION_ROLES,
    consultantBlocked: true,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    price: () => LEGAL_LETTER_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    retrieval: { from: "subject", laws: 5, principles: 0, optional: true },
    citationsOptional: () => true,
    validateInput: legalLetterInput,
    validateOutput: legalLetterOutput,
  },
  "contracts-pro": {
    id: "contracts-pro",
    n8nPath: "nzamy-ai/contracts-pro",
    class: "job",
    tier: "deep",
    // The lawyer, firm and business sidebars and the public navbar all open /ai/contracts.
    roles: CONTRACTS_PRO_ROLES,
    // Owner ١٤٦ (batch l12): contract drafting is closed to the consultant like
    // the legal opinion (a paid term already running keeps it); contract review
    // on the same page stays open to him.
    consultantBlocked: true,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    // C3: «فهمي للصفقة» pays for the whole contract; the draft that follows it is free, once (dealTurn).
    price: (_input, ctx) => ((ctx.turn ?? 0) === 0 ? CONTRACTS_PRO_PRICE : 0),
    dailyLimit: 5,
    runsPerUse: DEAL_RUNS,
    defaultMode: "off",
    // One call for the outline, then one per clause (up to 25): longer than L11.
    jobDeadlineSeconds: 20 * 60,
    // No history goes to the model: the first stage has no `note`, and its result is in the input.
    // One turn more than the two stages, so a third gets dealTurn's own words.
    conversation: { maxMessages: DEAL_RUNS + 1, historyPairs: 1, field: "note", replyField: "kind" },
    checkTurn: dealTurn,
    fromPrior: draftFromDeal,
    retrieval: {
      from: "description", laws: 5, principles: 0, optional: true,
      limitsFor: (input) => (input.stage === "draft" ? { laws: 8, principles: 0 } : null),
    },
    citationsOptional: () => true,
    validateInput: contractsProStageInput,
    validateOutput: contractsProStageOutput,
  },
  "contract-review": {
    id: "contract-review",
    // NOT the human service of the same id in CLIENT_SERVICE_CATALOG (600/800 SAR):
    // the two namespaces never meet (preflight R19, contractReview.test.ts).
    n8nPath: "nzamy-ai/contract-review",
    class: "job",
    tier: "deep",
    roles: CONTRACTS_PRO_ROLES,
    consultantBlocked: false,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    // C2: the map pays for the whole review; the clauses that follow it are free, once (reviewTurn).
    price: (_input, ctx) => ((ctx.turn ?? 0) === 0 ? CONTRACT_REVIEW_PRICE : 0),
    dailyLimit: 5,
    runsPerUse: REVIEW_RUNS,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    files: CONTRACT_REVIEW_FILES,
    filesFromFirstTurn: true,
    // No history goes to the model: the first stage has no `note`, and its map is in the input.
    // One turn more than the two stages, so a third gets reviewTurn's own words.
    conversation: { maxMessages: REVIEW_RUNS + 1, historyPairs: 1, field: "note", replyField: "summary" },
    checkTurn: reviewTurn,
    fromPrior: clausesFromMap,
    filesRequired: (input) => !input.contract_text,
    filesRequiredCopy: "أرفق ملف العقد أو الصق نصه",
    pasteAsFile: { field: "contract_text", name: "نص العقد (ملصق).txt", maxChars: CONTRACT_REVIEW_PASTE_MAX },
    retrieval: {
      from: "contract_text", laws: 5, principles: 0, optional: true,
      limitsFor: (input) => (input.stage === "clauses" ? { laws: 8, principles: 0 } : null),
      seedFromFiles: (input) => !input.contract_text && input.stage !== "clauses",
      filesKind: "contract",
    },
    citationsOptional: () => true,
    validateInput: contractReviewInput,
    validateOutput: contractReviewStageOutput,
  },
  "contract-negotiator": {
    id: "contract-negotiator",
    n8nPath: "nzamy-ai/contract-negotiator",
    class: "job",
    tier: "deep",
    // Owner ٤١٧ (8 Nov 2026): «مفاوض العقود» is for lawyers and law firms only.
    roles: LAWYER_FIRM_ROLES,
    consultantBlocked: false,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    price: () => CONTRACT_NEGOTIATOR_PRICE,
    dailyLimit: 5,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    retrieval: { from: "clauses", laws: 5, principles: 0, optional: true },
    citationsOptional: () => true,
    variant: (input) => (isNegotiationInput(input) ? negotiationSpec() : null),
    validateInput: contractNegotiatorInput,
    validateOutput: contractNegotiatorOutput,
  },
  "legal-drafter": {
    id: "legal-drafter",
    n8nPath: "nzamy-ai/legal-drafter",
    class: "job",
    tier: "deep",
    roles: LAWYER_FIRM_ROLES,
    // Pleadings: a consultant does not plead (Art. 18 of نظام المحاماة).
    consultantBlocked: true,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool
    // Charged once, on the analysis; the draft that follows it is free. A
    // section edit (owner ١٦٦, batch l13): included in the memo price up to the
    // admin's number (5), refused after it — never charged (sectionEdits.ts).
    price: (input, ctx) =>
      input.phase === SECTION_EDIT_PHASE
        ? sectionEditPrice(ctx.priorSectionEdits, input.section_index)
        : (ctx.turn ?? 0) === 0 ? draftKindPrice(input.kind, ctx.draftPrices) : 0,
    // An analysis and its draft are two runs. Section edits are not held to this
    // limit (ai_start_section_edit): the memo's included revisions bound them; and
    // since 20261108_41 they are not counted against it either, and the draft
    // of a succeeded analysis is never refused for the day.
    dailyLimit: 10,
    defaultMode: "off",
    jobDeadlineSeconds: 15 * 60,
    files: DRAFTER_FILES,
    // Its texts are kept for the one second try of a wrong reference (stagedCorrection.ts), and for the edits of its sections.
    retrieval: { from: "search_text", laws: 8, principles: 4, wholeCase: true, keepTexts: true, seedFromFiles: (input) => input.phase === "issues" && input.facts_in_files === true },
    // The draft's searches are written with the facts the analysis was searched with.
    // The analysis, the draft, then up to 30 section edits; one more turn so the
    // 31st edit gets checkTurn's own words, not «اكتملت هذه المحادثة».
    conversation: { maxMessages: 2 + SECTION_EDIT_MAX_PER_MEMO + 1, historyPairs: 1, field: "search_text", replyField: "facts_summary", ids: true },
    checkTurn: legalDrafterTurn,
    fromPrior: sectionFromDraft,
    carry: sectionCarry,
    withoutCarried: sectionWithoutTexts,
    sectionEdit: { phase: SECTION_EDIT_PHASE },
    citationsOptional: (input) => input.phase === SECTION_EDIT_PHASE && input.had_citations === false,
    filesRequired: (input) => input.phase === "issues" && input.facts_in_files === true,
    validateInput: legalDrafterInput,
    validateOutput: legalDrafterOutput,
  },
  "sayegh-v2": {
    id: "sayegh-v2",
    n8nPath: "nzamy-ai/legal-drafter-v2",
    class: "job",
    tier: "deep",
    roles: LAWYER_FIRM_ROLES,
    consultantBlocked: true,
    licenceRequired: true, // owner س٢١٤ (l16): a drafting tool waits for the verified licence, as legal-drafter
    // One run, one price by pleading kind (the same as legal-drafter's work), refunded whole if a stage fails.
    // l21 T14: the admin's prices (ai_draft_prices, read by runCore) as legal-drafter's; the code defaults otherwise.
    price: (input, ctx) => draftKindPrice(input.kind, ctx.draftPrices),
    dailyLimit: 10,
    // The day's limit counts memos: one written stage by stage is a run a stage, and the database counts them all.
    runsPerUse: STAGED_STAGES.length,
    variant: (input) => (isStagedInput(input) ? stagedSpec(input.stage) : null),
    // Staff only until the owner opens it: admins run it on production first.
    defaultMode: "staff",
    jobDeadlineSeconds: 20 * 60,
    files: DRAFTER_FILES,
    // l26: the attachment digest stage is asked for with the files it reads.
    filesRequired: sayeghV2NeedsFiles,
    filesRequiredCopy: "أرفق المستندات التي تُقرأ في مرحلة التهيئة، أو ابدأ دونها",
    // 20 Dec: the files' facts lead the search whenever files are read, typed facts or not (the owner's run of
    // 10 Dec had both, and only his typed lines were searched); and a whole memo is written from more texts.
    retrieval: { from: "search_text", laws: 12, principles: 6, regulations: 6, wholeCase: true, seedFromFiles: sayeghV2NeedsFiles },
    validateInput: sayeghV2Input,
    validateOutput: sayeghV2Output,
  },
};

/** The stages whose answer must stand on a library text: the analysis and the two that write the memo. */
const STAGED_CITING: ReadonlySet<StagedStage> = new Set(["issues", "write", "refine"]);

/** sayegh-v2 for one stage of «الصائغ المرحلي» (sayeghStaged.ts). */
function stagedSpec(stage: StagedStage): AiToolSpec {
  const base = AI_TOOLS["sayegh-v2"];
  const searches = stage === "issues" || stage === "sources";
  return {
    ...base,
    n8nPath: "nzamy-ai/legal-drafter-stages",
    // The memo's price is paid with its first stage; every stage after it, and doing one again, is part of it.
    price: (input, ctx) => ((ctx.turn ?? 0) === 0 ? base.price(input, ctx) : 0),
    conversation: { maxMessages: STAGED_RUNS_MAX, historyPairs: 1, field: "path", replyField: "none", ids: true },
    checkTurn: stagedTurn,
    fromPrior: stagedFromPrior,
    carry: stagedCarry,
    priorForPackage: stagedPrior,
    filesFromFirstTurn: true,
    filesRequired: () => stage === "intake",
    filesRequiredCopy: "أرفق ملف القضية أو الحكم ليُستخلص منه",
    ...(stage === "intake" ? {} : { sendsFiles: false as const }),
    ...(stage === "adversary" ? { sealedTexts: "library_texts" } : {}),
    ...(stage === "najiz" ? { priorFilled: true as const } : {}),
    retrieval: stage === "intake"
      ? undefined
      : { from: "search_text", laws: stage === "sources" ? 14 : 12, principles: stage === "sources" ? 8 : 6, regulations: 6, wholeCase: true, ...(searches ? { keepTexts: true as const } : {}) },
    citationsOptional: () => !STAGED_CITING.has(stage),
    validateOutput: (raw) => stagedOutput(raw, stage),
  };
}

/** brief-check for one stage of «مراجعة المذكرة فقرة فقرة» (memoReview.ts). */
function memoReviewSpec(input: Record<string, unknown>): AiToolSpec {
  const base = AI_TOOLS["brief-check"];
  const reads = input.stage === "read";
  return {
    ...base,
    n8nPath: "nzamy-ai/brief-check-stages",
    superAdminOnly: !MEMO_REVIEW_OPEN,
    // Paid once, with its first run; the review of a memo read from its file, and the edits, are part of it.
    price: (given, ctx) => ((ctx.turn ?? 0) === 0 ? base.price(given, ctx) : 0),
    conversation: { maxMessages: MEMO_EDITS_MAX + 4, historyPairs: 1, field: "path", replyField: "none" },
    // The day's limit counts memos; the database counts runs.
    runsPerUse: MEMO_EDITS_MAX + 2,
    checkTurn: memoReviewTurn,
    fromPrior: memoReviewFromPrior,
    asksLibrary: true,
    files: reads ? base.files : undefined,
    filesRequired: () => reads,
    pasteAsFile: undefined,
    retrieval: input.search_text === undefined
      ? undefined
      : { from: "search_text", ...(input.stage === "edit" ? { laws: 6, principles: 4, regulations: 3 } : { laws: 14, principles: 8, regulations: 6 }), orFail: true },
    // A note with no basis is said to have none; memoReviewSettle.ts judges what the answer names.
    citationsOptional: () => true,
    validateOutput: memoReviewOutput,
  };
}

/** contract-negotiator for one round of a negotiation (negotiation.ts). */
function negotiationSpec(): AiToolSpec {
  const base = AI_TOOLS["contract-negotiator"];
  return {
    ...base,
    n8nPath: "nzamy-ai/contract-negotiator-rounds",
    superAdminOnly: !NEGOTIATION_OPEN,
    // Paid once, with its first round.
    price: (given, ctx) => ((ctx.turn ?? 0) === 0 ? base.price(given, ctx) : 0),
    // One more than it may have, so that a round too many gets checkTurn's own words.
    conversation: { maxMessages: ROUNDS_MAX + 1, historyPairs: 1, field: "path", replyField: "none" },
    // The day's limit counts negotiations; the database counts runs.
    runsPerUse: ROUNDS_MAX,
    checkTurn: negotiationTurn,
    priorForPackage: negotiationPrior,
    retrieval: { from: "search_text", laws: 12, principles: 6, regulations: 4, orFail: true },
    // «No basis in the library» is said as such; negotiationSettle.ts judges what the answer names.
    citationsOptional: () => true,
    validateOutput: (raw, input) => negotiationOutput(negotiationWords(raw, negotiationTexts(input)), input),
  };
}

export function getAiTool(id: unknown): AiToolSpec | null {
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(AI_TOOLS, id)) return null;
  return AI_TOOLS[id];
}
