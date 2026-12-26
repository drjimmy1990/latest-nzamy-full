/**
 * runCore.ts — the AI run pipeline (docs/plans/2026-10-26-ai-services-n8n-plan.md
 * §1, §1.2, §2). The app does every check and the charge BEFORE the webhook,
 * sends n8n one complete package, and settles the money on the answer:
 *
 *   startRunWith     the browser's POST /api/v1/ai/runs, after the route has
 *                    signed the user in and refused a frozen account:
 *                      tool → role → Art. 18 → mode → input → key → files
 *                      → pasted text (its limits, refused here when off)
 *                      → [library tool: the library gate + tier rule]
 *                      → ai_start_run (daily limit + balance + debit, one
 *                        transaction) — or, when the body asks `useCredit`
 *                        and the run qualifies, ai_start_run_with_credit
 *                        (a founder credit instead of points, P3; a
 *                        founder's library-assistant question spends his
 *                        library points the same way with no opt-in, and
 *                        falls back to points when none are left) — or, for a
 *                        drafter section edit (owner ٤١٠), ai_start_section_edit
 *                        (the memo's free edits counted again under the lock) —
 *                        or, for one of the account's free library-assistant
 *                        questions (owner ٣٠, l7; once, no opt-in),
 *                        ai_start_free_question (recounted under the lock; a
 *                        refusal falls back to the credit or the price)
 *                    A job tool answers 202 here, with the route's `defer`
 *                    running the rest after the reply (nginx cuts at 60 s, and
 *                    a consultation's searches alone can take most of that).
 *                    So does a library-assistant question whose page polls
 *                    (`poll: true`, POLLED_FAST_TOOLS — l24, owner item ١٥).
 *   dispatchRunWith  [library tool: searches → texts, refunded when none]
 *                      → the package → n8n
 *                    fast tool: n8n's reply is settled here, in the request;
 *                    job tool:  n8n's 202 leaves the run `running`.
 *                    Every way out of a charged run refunds it, a throw
 *                    included (dispatchSafely), and a run left `running` past
 *                    its deadline, by a restart for one, is ai_sweep_runs' to
 *                    fail and refund.
 *   settleRunWith    a result (the fast reply or the job callback) → the
 *                    output checked against the tool's shape, citations kept
 *                    only when they name a source the app sent, the run
 *                    marked succeeded; anything wrong → ai_fail_run (refund).
 *   callbackWith     POST /api/v1/ai/callback (n8n only): progress steps and
 *                    job results.
 *
 * Every write goes through the SERVICE-ROLE client: ai_runs has no session
 * write, and the money functions are granted to service_role alone.
 *
 * Pure: relative imports only (type-only for Supabase), so `node --test` runs it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { CONSULTANT_BLOCKED_MESSAGE, CONSULTANT_RESERVED_MESSAGE, type PracticeKind } from "../auth/practiceKind.ts";
import { CONSULTANT_PLEADING_TOOL_IDS } from "../auth/consultantScope.ts";
import { resolveToolRuntime, toolAvailability, toolNeedsLicence, toolRoleRefusal } from "./aiToolsConfig.ts";
import { licenceRefusalBody, type VerifiedProviderDecision } from "../auth/verifiedProvider.ts";
import { officePlanRefusalBody, OFFICE_PLAN_UNAVAILABLE_AR, type OfficeGateDecision } from "../auth/officePlan.ts";
import { toolNeedsOfficePlan } from "./officeAiGate.ts";
import type { N8nCall, N8nOutcome } from "./n8nClient.ts";
import {
  cleanQueries,
  type PackageSource,
  type RetrievalLimits,
  type RetrievalPin,
  type Retrieved,
  type RetrieveGraphOptions,
} from "./retrieval.ts";
import type { AiFile, FileRules, FilesCheck } from "./aiFiles.ts";
import type { FilesFactsKind, FilesFactsResult } from "./filesFacts.ts";
import { answerPresentationFor, workflowRoleFor, type AnswerPresentation } from "./answerPresentation.ts";
import { needsPracticalRewrite } from "./practicalAnswer.ts";
import { DOCUMENT_TOOLS, documentQuestion, checkDocumentRefs, formFaults, namesHeldArticle, unsupportedCitation, type FormFaults } from "./draftingSources.ts";
import { attachmentText } from "./fileTextServe.ts";
import { enrichBriefCheck } from "./citationCheck.ts";
import { clientReferenceNoticeAr } from "./citationLabels.ts";
import { SIMPLE_CONTRACT_TOOL } from "./simpleContract.ts";
import { articleRefs, bareArticleNumbers } from "./questionRefs.ts";
import { creditKindForRun, FOUNDER_LIBRARY_TOOL } from "../membership/founderPlan.ts";
import { contractDraftingRefusal, draftingRefusal, draftingRequestKind } from "./draftingRequest.ts";
import { checkMinuteLimit, extractionRefusal, guardMessage, logFlagged, type PromptGuardState } from "./assistantGuard.ts";
import { detectExtraction, isExtractionRefusalReply, leaksPrompt } from "./extractionGuard.ts";
import { FILE_TEXT_TTL_MS } from "./fileTextToken.ts";
import { AI_MODEL_DEFAULT, AI_MODEL_SETTING, parseAiModel } from "./aiModel.ts";
import { citedSourceIds, normalizeCitationMarkers } from "./citationMarkers.ts";
import { FOLLOWUPS_KEY } from "./followups.ts";
import { memoPurityIssue } from "./memoPurityGate.ts";
import {
  SECTION_EDIT_COPY,
  countSectionEdits,
  readSectionEditsIncluded,
  sectionEditLimitText,
  type SectionEditCounts,
} from "./sectionEdits.ts";
import { FREE_QUESTION_COPY, freeQuestionFallsBack, freeQuestionToolFor } from "./freeQuestion.ts";
import {
  PLAN_ALLOWANCE_COPY,
  PLAN_ALLOWANCE_TOPUP_HREF,
  planAllowanceKindFor,
  planAllowanceRefused,
  type PlanAllowanceKind,
  type PlanAllowanceState,
} from "./planAllowance.ts";
import { textPages } from "./textExtract.ts";
import { withBlankFills } from "./blankFillCore.ts";
import { keptTexts, readCarried, withCarried, type Sent, type SentSource } from "./carriedSources.ts";
import { withinSources, type PriorRun } from "./sayeghStaged.ts";
import { correctsForm, correctionLabelAr, sendCorrection, settledCorrection, type CorrectionDeps, type RefusedAnswer } from "./stagedCorrection.ts";
import { isMemoReviewInput } from "./memoReview.ts";
import { settleMemoReview } from "./memoReviewSettle.ts";
import { isNegotiationInput } from "../contracts/negotiation.ts";
import { settleNegotiation } from "./negotiationSettle.ts";
import type { SealedText } from "./sealedTexts.ts";
import { readDraftPrices } from "./draftKinds.ts";
import {
  SAYEGH_V2_LAWYER_PATH_BUILT,
  SAYEGH_V2_TOOL,
  freeMemoMode,
  promptLeakIn,
  promptsPackage,
  readActivePrompts,
  readSayeghV2Enabled,
  readStaffRoleSafe,
  sayeghV2StaffRefusedWith,
  stageDoneLineAr,
  stageDoneOf,
} from "./sayeghV2Platform.ts";
import {
  STEP_LABEL_AR,
  cleanLabel,
  fileEvents,
  queryEvents,
  sourceEvents,
  toSourceRefs,
  verifyEvent,
  type ProgressEvent,
} from "./progressEvents.ts";

/**
 * Tools whose result the app completes from its own data before storing it.
 * L8, L9, L10: the library decides each cited article's status, never the model.
 */
const OUTPUT_ENRICHERS: Readonly<Partial<Record<string, (admin: SupabaseClient, output: Record<string, unknown>) => Promise<Record<string, unknown>>>>> = {
  "brief-check": (admin, output) => enrichBriefCheck(admin as never, output),
  wargaming: (admin, output) => enrichBriefCheck(admin as never, output),
  "analyze-strength": (admin, output) => enrichBriefCheck(admin as never, output),
  "contract-drafter": (admin, output) => enrichBriefCheck(admin as never, output),
  // l12 simpledraft: the simplified contract's articles get the same library verdict.
  "simple-contract": (admin, output) => enrichBriefCheck(admin as never, output),
  // L12: the letter. The consultation needs none: it stands on the library texts it was sent.
  "legal-opinion-letter": (admin, output) => enrichBriefCheck(admin as never, output),
  "contracts-pro": (admin, output) => enrichBriefCheck(admin as never, output),
  "contract-review": (admin, output) => enrichBriefCheck(admin as never, output),
  "contract-negotiator": (admin, output) => enrichBriefCheck(admin as never, output),
  "legal-drafter": (admin, output) => enrichBriefCheck(admin as never, output),
  // l21 (T05): Sayegh v2's memo gets the same library verdict on each cited article.
  "sayegh-v2": (admin, output) => enrichBriefCheck(admin as never, output),
};
import {
  DEFAULT_JOB_DEADLINE_SECONDS,
  FAST_DEADLINE_SECONDS,
  FAST_TIMEOUT_MS,
  LIB_QUERIES_PATH,
  getAiTool,
  isLibraryNoAnswer,
  type AiToolSpec,
} from "./tools.ts";
import { todayLine } from "./todayLine.ts";

export interface RouteReply {
  status: number;
  body: Record<string, unknown>;
}

export interface RunActor {
  userId: string;
  userType: string;
  practiceKind: PracticeKind;
  displayName: string | null;
  /**
   * Q121 (batch l12): the tool that carries this account's free questions,
   * read by the route from the setting (freeQuestion.freeQuestionToolOf).
   * Absent → freeQuestionToolFor(userType) with the default (floating since Q181,
   * for an individual, the library assistant for everyone else).
   */
  freeQuestionTool?: string;
  /** True for a consultant who is an active member of a firm (see ToolCaller.firmMember). */
  firmMember?: boolean;
  /**
   * OWN16-23 (release 30): the level the route read for this viewer, the team's mark on
   * his entity included (presentationForViewer). Absent → his account type alone.
   */
  presentation?: AnswerPresentation;
}

export interface StartRunDeps {
  /** callN8n with the base URL and key already bound. */
  n8n: (call: Pick<N8nCall, "path" | "mode" | "body" | "timeoutMs">) => Promise<N8nOutcome>;
  callbackUrl: string;
  now?: () => Date;
  /**
   * Library tools only: the library gate and the assistant's tier rule, and
   * for the library's own AI the library lock (readQuota.isLibraryAiTool),
   * before the charge. `toolId` is the registry id. A reply refuses the run;
   * null lets it go on.
   */
  libraryAccess?: (toolId: string) => Promise<RouteReply | null>;
  /**
   * Called once, right after ai_start_run CREATED the run (never for a
   * refusal or a duplicate request): the route's «نشاط المكتبة» tally
   * (libraryRunAccess.libraryRunCreated). `toolId` is the registry id.
   */
  onRunCreated?: (toolId: string) => void;
  /**
   * The founder's library points (owner ٨ / ١٥ / ١٨, SQL 20261124_10): true
   * when `userId` holds a 'library_question' membership credit with questions
   * left. Asked only for a non-admin, priced library-assistant run; a run it
   * says yes to starts through ai_start_run_with_credit (price 0, one
   * question spent, given back by ai_fail_run on a failure). No dep, false or
   * a throw → the ordinary 5-point charge.
   */
  founderLibraryCredit?: (userId: string) => Promise<boolean>;
  /**
   * Owner ٣٠ (batch l7): true when `userId` has free questions left
   * (freeQuestion.freeQuestionStatusWith). Asked only for a non-admin, priced
   * run of a `freeQuestions` tool; yes → ai_start_free_question. No dep,
   * false or a throw → the normal path.
   */
  freeQuestions?: (userId: string) => Promise<boolean>;
  /**
   * Owner ق٢٦-٦ (batch l19, SQL 20261209_70 / 20270117_10): the ind-ai fair use of
   * this subscription year (planAllowance.planAllowanceStateWith). Asked only for a non-admin
   * INDIVIDUAL's priced run of a counted tool (quick-answer = a question,
   * simple-contract = a work) that no free question, credit or section edit
   * pays for. `left` → ai_start_plan_allowance_run (price 0, counted under
   * the lock); `used` → the normal price; `unavailable` (the counter could not
   * answer), a malformed answer or a throw → 503, nothing started or charged
   * (fail closed, owner v9, 16 Dec 2026). No dep or `none` → the normal path.
   */
  planAllowance?: (userId: string, kind: PlanAllowanceKind) => Promise<PlanAllowanceState>;
  /** The library texts behind signed tokens this user was shown (sealedTexts.openSealedTexts); null when one is not valid. */
  openTexts?: (tokens: unknown, userId: string) => SealedText[] | null;
  /** Library tools only: the searches → the texts (retrieval.retrieveLibrary). */
  retrieve?: (
    queries: string[],
    limits: RetrievalLimits,
    pin: RetrievalPin,
    options?: RetrieveGraphOptions,
  ) => Promise<Retrieved>;
  /**
   * Optional semantic query embedder for Hybrid Legal GraphRAG. Runs in parallel
   * with `lib-queries` so semantic vector + 1-hop graph search adds ~0 ms of
   * serial latency and rescues colloquial Arabic questions when `lib-queries`
   * produces zero formal keyword phrases.
   */
  embedQuery?: (text: string) => Promise<{ modelId: string; literal: string } | null>;
  /**
   * T17a: a tool with `caseFrom` — the caller's OWN case as model context
   * (assistantCase.loadAssistantCase on the caller's RLS client). null = not
   * his / not there (refused, uncharged); a throw = unavailable (uncharged).
   */
  loadCase?: (userId: string, caseId: string) => Promise<Record<string, unknown> | null>;
  /** File tools only: the caller's vault files checked, counted and signed (aiFiles.resolveAiFiles). */
  resolveFiles?: (userId: string, fileIds: unknown, rules: FileRules) => Promise<FilesCheck>;
  /**
   * l27 P0 (owner item ٢): the facts the run's files hold (filesFacts.readFilesFacts),
   * read before the search of a tool whose retrieval.seedFromFiles says its facts
   * are in the files. Best effort: a failure or a throw leaves the search as it was.
   */
  readFilesFacts?: (files: AiFile[], kind?: FilesFactsKind) => Promise<FilesFactsResult>;
  /**
   * Pasted text (AiToolSpec.pasteAsFile): the signed link n8n fetches it from.
   * Absent while NZAMY_AI_TEXT_FILES is off: a paste is then refused, uncharged.
   */
  pastedFileUrl?: (runId: string, userId: string, field: string) => string;
  /** The clock for the fast tools' time budget, in ms (tests replace it). */
  clock?: () => number;
  /**
   * Runs a job tool's dispatch after the reply (`after` from next/server). With
   * no `defer`, or when it throws, the dispatch stays in the request.
   */
  defer?: (task: () => Promise<void>) => void;
  /**
   * The run's waiting screen: file names, searches, law titles (R7, never a text,
   * a token or a link). Fire-and-forget, never awaited on the money path, and a
   * throw is swallowed by `report`.
   */
  progress?: ProgressReporter;
  /**
   * Owner ١٣ / ٢٢: the anti-extraction counters (blocks after repeated
   * attempts, the per-minute limit) for a tool with `promptGuard`. The route
   * passes assistantGuard.assistantGuardState; without it the detector, the
   * refusal and the output filter still run, only the counters are skipped.
   */
  promptGuard?: PromptGuardState;
  /**
   * Owner س٢١٤ (batch l16): is this account's licence verified? Asked only
   * for a non-admin run of a drafting tool (aiToolsConfig.toolNeedsLicence),
   * right after the role checks and before the mode, the input and any charge.
   * The route passes verifiedProviderRead + verifiedProviderDecision (the
   * contracts / invoices rule). A refusal is 403 provider_not_verified with the
   * verification link; a failed read (503) refuses too — fail closed. A throw
   * is the 503.
   */
  verifiedProvider?: (userId: string, userType: string) => Promise<VerifiedProviderDecision>;
  /**
   * 2026-12-13 (user decision, reversing owner ق٢٦-٥ for AI): has this office
   * no paid office plan? Asked only for an office account (user_type firm) and
   * a tool outside its free plan (officeAiGate.toolNeedsOfficePlan), after the
   * licence and before the mode, the input and any charge. The routes pass
   * officeAiGate.readOfficeAiGate (office_features_locked, service client).
   * "locked" is 403 office_plan_required with the prices link; "unavailable"
   * or a throw is 503 — fail closed; a missing function is allowed, as the
   * office write gate.
   */
  officeLocked?: (userId: string) => Promise<OfficeGateDecision>;
}

export type ProgressReporter = (runId: string, userId: string, events: ProgressEvent[]) => void;

/** The source map stored on the run: short id in the prompt → the library item. */
export type SourceMap = Record<string, { kind: string; id: string; title?: string; url?: string; given?: { title: string; text: string } }>;

export const AI_COPY = {
  unknownTool: "أداة غير معروفة",
  role: "هذه الأداة غير متاحة لنوع حسابك",
  off: "هذه الأداة غير متاحة حالياً",
  key: "مفتاح الطلب غير صالح — أعد المحاولة",
  noFiles: "هذه الأداة لا تقبل ملفات",
  sealedTexts: "انتهت صلاحية نص أضفته من المكتبة — أعد البحث عن الفجوة وأضفه من جديد",
  caseNotFound: "لم نجد هذه القضية بين قضاياك — اخترها من القائمة مرة أخرى",
  points: "رصيدك من النقاط لا يكفي لهذه الأداة",
  daily: "بلغت الحد اليومي لهذه الأداة — حاول غداً",
  duplicate: "هذا الطلب أُرسل من قبل",
  notReady: "خدمة الذكاء الاصطناعي غير مفعّلة بعد",
  unavailable: "تعذّر بدء الأداة الآن — حاول بعد قليل",
  failed: "تعذّر إكمال الطلب، وأُعيدت نقاطك",
  timeout: "استغرق الطلب وقتاً أطول من المسموح، وأُعيدت نقاطك — حاول مرة أخرى",
  // CHAT-13 (owner v10, 19 Dec 2026): a reply cut at the model's length limit. Points, a credit, a free question
  // or the yearly allowance may have paid, so it names no refund of points: all of them go back with ai_fail_run.
  truncated: "انقطع الرد قبل أن يكتمل، فلم يُحسب عليك شيء من نقاطك ولا من حصتك — أعد المحاولة، وإن تكرّر ذلك فاختصر الطلب أو قسّمه",
  noSources: "لم أجد في مكتبة الأنظمة نصوصاً تتعلق بسؤالك، وأُعيدت نقاطك — جرّب صياغة أخرى",
  ungrounded: "لم تُجب نصوص المكتبة التي وجدتها عن سؤالك، وأُعيدت نقاطك — جرّب صياغة أخرى",
  // Release 29 (C1): why a document with an unconfirmed reference was not delivered.
  citationInvented: "تضمّنت النتيجة إحالة نظامية لا نجدها في مكتبتنا ولا في نص مستندك، فلم نسلّمها وأُعيدت نقاطك — أعد المحاولة",
  citationUnreadFile: "تضمّنت النتيجة إحالة نظامية لا نجدها في مكتبتنا، ولم نتمكن من قراءة نص مرفقك للتأكد من أنها منه، فلم نسلّمها وأُعيدت نقاطك — اكتب نص الإحالة في الطلب أو ارفع المرفق بصيغة Word",
  citationMalformed: "تضمّنت النتيجة إحالة ناقصة لا يمكن التحقق منها، فلم نسلّمها وأُعيدت نقاطك — أعد المحاولة",
  citationUnavailable: "تعذّر التحقق من الإحالات النظامية مؤقتاً، وأُعيدت نقاطك — أعد المحاولة بعد قليل",
  citationLimit: "تضمّنت النتيجة إحالات نظامية أكثر مما يمكن التحقق منه في طلب واحد، فلم نسلّمها وأُعيدت نقاطك — قسّم الطلب على جزأين",
  conversation: "معرّف المحادثة غير صالح — ابدأ محادثة جديدة",
  conversationFull: "اكتملت هذه المحادثة — ابدأ محادثة جديدة لتكمل",
  priceChanged: "تغيّر سعر هذا الطلب — راجع السعر وأكّد من جديد",
  filesRequired: "أرفق مستندات الوقائع أو اكتبها",
  noCredit: "لا يتبقى لك رصيد من باقة المؤسس لهذه الأداة",
  creditNotEligible: "هذه الأداة لا تُدفع من رصيد باقة المؤسس",
  pasteUnavailable: "لصق النص غير متاح بعد — ارفع ملفاً",
  pasteOrFile: "اختر طريقة واحدة: ملف أو نص ملصق",
  pastedPages: (n: number) => `عدد الصفحات أكثر من ${n.toLocaleString("ar-SA")} صفحة — قسّم الملفات على طلبين`,
} as const;

/**
 * The search writer's wait: short, so the answer keeps most of the fast budget.
 * Exported for the model-retry arithmetic (n8nWorkflows.test.ts, l26).
 */
export const LIB_QUERIES_TIMEOUT_MS = 15_000;
/** The least time the answer is given, whatever the searches took. */
const MIN_ANSWER_MS = 15_000;

/**
 * Owner package 1–2 Dec, item ١٥ (batch l24): the library assistant's
 * question, answered while the page polls. A request that waited for the
 * searches and the model could pass nginx's 60 s (the page then showed a 504
 * page while the run went on). When the page asks (`poll: true`, exactly),
 * the run is charged, answered 202 at once, and its searches and n8n call go
 * on after the reply — the job tools' way; the page polls GET
 * /api/v1/ai/runs/<id>. Only these tools, only when asked and only with a
 * `defer`: the extension and an old page keep the answer in the request.
 */
export const POLLED_FAST_TOOLS: ReadonlySet<string> = new Set(["library-assistant"]);
/**
 * A polled run's n8n wait ends this long before the run's deadline
 * (FAST_DEADLINE_SECONDS), so its answer is settled before the sweeper may
 * refund it: a late answer is a refund, never a charge.
 */
export const POLLED_DEADLINE_MARGIN_MS = 10_000;

/**
 * A fast tool's wait for n8n's answer. In the request: what is left of
 * FAST_TIMEOUT_MS after the searches (nginx cuts at 60 s), at least
 * MIN_ANSWER_MS. Polled: no request is waiting, so the full FAST_TIMEOUT_MS
 * (the longest call n8n already answers within), cut to end before the
 * run's deadline.
 */
export function fastAnswerTimeoutMs(polled: boolean, elapsedMs: number, untilDeadlineMs: number): number {
  if (!polled) return Math.max(MIN_ANSWER_MS, FAST_TIMEOUT_MS - elapsedMs);
  return Math.max(1_000, Math.min(FAST_TIMEOUT_MS, untilDeadlineMs - POLLED_DEADLINE_MARGIN_MS));
}

/** Error codes n8n may report; anything else is recorded as model_error. */
const N8N_ERROR_CODES: ReadonlySet<string> = new Set([
  "download_failed",
  "model_error",
  "model_refused",
  "output_truncated",
  "schema_invalid",
  "input_rejected",
]);
const PROGRESS_STEPS: ReadonlySet<string> = new Set(["reading", "drafting", "reviewing"]);
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,100}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isMissingFunction = (code: string | undefined) => code === "42883" || code === "PGRST202";

export async function readAiToolsSetting(admin: SupabaseClient): Promise<unknown> {
  const { data, error } = await admin.from("platform_settings").select("value").eq("key", "ai_tools").maybeSingle();
  // A read error leaves every tool on its registry default, which is "off"
  // until a tool is tested — closed, never accidentally live.
  if (error) {
    console.error("[ai] ai_tools setting read failed; tools keep their defaults:", error.code, error.message);
    return null;
  }
  return (data as { value?: unknown } | null)?.value ?? null;
}

/**
 * Owner س٢١٩ (batch l16): the model the run's n8n calls use, from the admin
 * setting platform_settings.ai_model (aiModel.ts). A read error or a missing
 * row is the default model — the one every workflow ran on before the setting
 * — so a settings hiccup never stops a run that is already charged.
 */
export async function readAiModel(admin: SupabaseClient): Promise<string> {
  try {
    const { data, error } = await admin.from("platform_settings").select("value").eq("key", AI_MODEL_SETTING).maybeSingle();
    if (error) {
      console.error("[ai] ai_model setting read failed; the default model is used:", error.code, error.message);
      return AI_MODEL_DEFAULT;
    }
    return parseAiModel((data as { value?: unknown } | null)?.value);
  } catch (err) {
    console.error("[ai] ai_model setting read threw; the default model is used:", errorName(err));
    return AI_MODEL_DEFAULT;
  }
}

/**
 * l12 simpledraft (owner ١٢٣): a tool whose price is an admin setting
 * (AiToolSpec.priceSetting). The parsed points, undefined when the row is
 * missing or malformed (the tool's default applies), or "error" when the read
 * failed: the run is then refused uncharged rather than charged a price the
 * admin may have changed.
 */
export async function readPriceSetting(
  admin: SupabaseClient,
  setting: { key: string; parse: (value: unknown) => number | null },
): Promise<number | undefined | "error"> {
  try {
    const { data, error } = await admin.from("platform_settings").select("value").eq("key", setting.key).maybeSingle();
    if (error) {
      console.error("[ai] price setting read failed:", setting.key, error.code, error.message);
      return "error";
    }
    return setting.parse((data as { value?: unknown } | null)?.value) ?? undefined;
  } catch (err) {
    console.error("[ai] price setting read threw:", setting.key, errorName(err));
    return "error";
  }
}

/**
 * What a run of `spec` with this input costs now, in points: the registry's
 * price over the admin's own settings. The one reading of it, for the run below
 * and for a quote before it (ext/ai/runs/quote; owner package v10, 19 Dec 2026),
 * so the two cannot differ. "error": an admin-set price could not be read.
 *
 * l12 (owner N6): the drafter's prices are the admin setting ai_draft_prices
 * (the code defaults when it cannot be read — never 0); l21 T14: sayegh-v2 is
 * priced by the same kinds and the same setting. l12 simpledraft: a tool's own
 * priceSetting.
 */
export async function readRunPrice(
  admin: SupabaseClient,
  spec: AiToolSpec,
  input: Record<string, unknown>,
  ctx: { pages: number | null; turn: number; priorSectionEdits?: SectionEditCounts },
): Promise<number | "error"> {
  const draftPrices = spec.id === "legal-drafter" || spec.id === SAYEGH_V2_TOOL ? await readDraftPrices(admin) : undefined;
  const settingPrice = spec.priceSetting ? await readPriceSetting(admin, spec.priceSetting) : undefined;
  if (settingPrice === "error") return "error";
  return spec.price(input, {
    pages: ctx.pages,
    turn: ctx.turn,
    ...(ctx.priorSectionEdits ? { priorSectionEdits: ctx.priorSectionEdits } : {}),
    ...(draftPrices ? { draftPrices } : {}),
    ...(settingPrice !== undefined ? { settingPrice } : {}),
  });
}

/** The membership credit kind the founder's library points are stored as (20261124_10). */
const FOUNDER_LIBRARY_CREDIT_KIND = "library_question";

/** deps.founderLibraryCredit, never throwing: a failed read charges points as usual. */
async function founderLibraryCreditSafe(read: (userId: string) => Promise<boolean>, userId: string): Promise<boolean> {
  try {
    return (await read(userId)) === true;
  } catch (err) {
    console.error("[ai] founder library credit read threw:", errorName(err));
    return false;
  }
}

/** deps.planAllowance, never throwing: a failed or malformed read is `unavailable` (fail closed, owner v9, 16 Dec 2026). */
async function planAllowanceSafe(
  read: (userId: string, kind: PlanAllowanceKind) => Promise<PlanAllowanceState>,
  userId: string,
  kind: PlanAllowanceKind,
): Promise<PlanAllowanceState> {
  try {
    const got = await read(userId, kind);
    return got && typeof got === "object" && typeof got.state === "string" ? got : { state: "unavailable" };
  } catch (err) {
    console.error("[ai] plan allowance read threw:", errorName(err));
    return { state: "unavailable" };
  }
}

/** The ind-ai counter could not answer: refused before any start, free or charged (owner v9, 16 Dec 2026, QA13-13). */
const PLAN_ALLOWANCE_UNAVAILABLE: RouteReply = {
  status: 503,
  body: { error: PLAN_ALLOWANCE_COPY.unavailable, code: "plan_allowance_unavailable" },
};

/** ai_start_run's own refusals, which the plan start passes through: answered as such, not as a broken counter. */
const START_RUN_REFUSALS: ReadonlySet<string> = new Set(["daily_limit", "insufficient_points"]);

/** deps.freeQuestions, never throwing: a failed read goes the normal way. */
async function freeQuestionsLeftSafe(read: (userId: string) => Promise<boolean>, userId: string): Promise<boolean> {
  try {
    return (await read(userId)) === true;
  } catch (err) {
    console.error("[ai] free questions read threw:", errorName(err));
    return false;
  }
}

/** Never the thrown value's message or body: it can carry a text, a token or a link. */
const errorName = (err: unknown) => (err as { name?: unknown } | null)?.name?.toString() ?? "error";

/** settleRunWith's failure code for an answer the output filter blocked (refunded). */
const OUTPUT_BLOCKED = "output_blocked";

/**
 * l16 E-S8 (file 10 §٤.١): the tools whose written memo passes the purity gate
 * (memoPurityGate.ts) before it is stored; a blocked memo is refunded and the
 * lawyer may run it again (a failed run is not a turn).
 */
const PURITY_GATED_TOOLS: ReadonlySet<string> = new Set(["legal-drafter", "sayegh-v2"]);
const PURITY_BLOCKED = "purity_blocked";

async function failRun(admin: SupabaseClient, runId: string, code: string, message: string): Promise<void> {
  // The sweeper retries a run left `running` past its deadline, so a failed
  // refund here is logged, not lost.
  try {
    const { error } = await admin.rpc("ai_fail_run", { p_run: runId, p_code: code, p_message: message.slice(0, 500) });
    if (error) console.error("[ai] ai_fail_run failed for", runId, error.code, error.message);
  } catch (err) {
    console.error("[ai] ai_fail_run threw for", runId, errorName(err));
  }
}

function report(progress: ProgressReporter | undefined, runId: string, userId: string, events: ProgressEvent[]): void {
  if (!progress || events.length === 0) return;
  try {
    progress(runId, userId, events);
  } catch (err) {
    // The waiting screen must never fail a run that is already charged.
    console.error("[ai] reporting progress threw for", runId, errorName(err));
  }
}

// ── settle ───────────────────────────────────────────────────────────────────

export type SettleOutcome =
  | { kind: "succeeded"; status: "succeeded"; output: Record<string, unknown>; citations: unknown[] }
  | { kind: "failed"; code: string }
  | { kind: "stale" };

/** l27 P1: at most this many consulted principles are kept on an answer. */
export const CONSULTED_MAX = 6;

/**
 * l27 P1 (owner ٥.٣): the court principles this run was given and its answer did
 * not cite, in the search's order, shaped like a citation (sid + the source map
 * entry). Articles are not listed: the answer's own citations name the law.
 */
export function consultedSources(sources: SourceMap, citations: unknown[], max: number = CONSULTED_MAX): unknown[] {
  const cited = new Set(citations.map((c) => (isPlainObject(c) && typeof c.sid === "string" ? c.sid : "")));
  const out: unknown[] = [];
  for (const [sid, entry] of Object.entries(sources)) {
    if (out.length >= max) break;
    if (cited.has(sid) || !isPlainObject(entry) || entry.kind !== "principle") continue;
    out.push({ sid, ...refOnly(entry) });
  }
  return out;
}

/** A source as the user may read it: the text kept for a later stage (carriedSources.keptTexts) stays on the server. */
function refOnly(entry: SourceMap[string]): Omit<SourceMap[string], "given"> {
  const { given: _given, ...ref } = entry;
  void _given;
  return ref;
}

export function mapCitations(raw: unknown, sources: SourceMap): unknown[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const sid of raw) {
    if (typeof sid !== "string" || seen.has(sid) || !Object.prototype.hasOwnProperty.call(sources, sid)) continue;
    seen.add(sid);
    out.push({ sid, ...refOnly(sources[sid]) });
    if (out.length >= 50) break;
  }
  return out;
}

function sanitizeUsage(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
  // l21 T12: a multi-model run (Sayegh v2) lists each stage's model and tokens, so
  // the admin AI usage page prices every stage at its own model (modelPrices.runCostUsd).
  const stages = Array.isArray(raw.stages)
    ? raw.stages
        .filter(isPlainObject)
        .slice(0, 12)
        .map((st) => ({
          stage: typeof st.stage === "string" ? st.stage.slice(0, 20) : null,
          model: typeof st.model === "string" ? st.model.slice(0, 80) : null,
          input_tokens: n(st.input_tokens),
          output_tokens: n(st.output_tokens),
          cache_read_tokens: n(st.cache_read_tokens),
        }))
    : [];
  return {
    model: typeof raw.model === "string" ? raw.model.slice(0, 60) : null,
    input_tokens: n(raw.input_tokens),
    output_tokens: n(raw.output_tokens),
    cache_read_tokens: n(raw.cache_read_tokens),
    ...(stages.length ? { stages } : {}),
  };
}

/** Owner ١٥٦ (l13): did this usage report any token? (Every run before l13 reported 0 / 0.) */
function usageHasTokens(u: Record<string, unknown> | null): boolean {
  return !!u && ((u.input_tokens as number) > 0 || (u.output_tokens as number) > 0);
}

/**
 * Owner ١٥٦ (l13): two sanitized usages added up — the library search writer's
 * call (lib-queries, stored on the run at dispatch) and the tool's own — so the
 * admin AI usage page bills the whole run. The tool's model names the run.
 */
export function mergeUsage(a: Record<string, unknown> | null, b: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!a || !usageHasTokens(a)) return b;
  if (!b || !usageHasTokens(b)) return { ...a, model: (b?.model as string | null | undefined) ?? a.model };
  const add = (k: string) => ((a[k] as number) || 0) + ((b[k] as number) || 0);
  // l21 T12: the search writer's call joins the stage list as its own stage, so the
  // stages still add up to the run's totals and each is priced at its own model.
  // A usage that lists its own stages (a first answer sent back to be corrected) keeps them.
  const stages = Array.isArray(b.stages)
    ? [
        ...(Array.isArray(a.stages) ? (a.stages as unknown[])
          : [{ stage: "search", model: (a.model as string | null) ?? null, input_tokens: a.input_tokens, output_tokens: a.output_tokens, cache_read_tokens: a.cache_read_tokens }]),
        ...(b.stages as unknown[]),
      ]
    : null;
  return {
    model: (b.model as string | null) ?? (a.model as string | null) ?? null,
    input_tokens: add("input_tokens"),
    output_tokens: add("output_tokens"),
    cache_read_tokens: add("cache_read_tokens"),
    ...(stages ? { stages } : {}),
  };
}

/** Is this run an edit of one section of a memo (AiToolSpec.sectionEdit)? */
const editsSection = (ctx: { spec: AiToolSpec; input: Record<string, unknown> }): boolean =>
  ctx.spec.sectionEdit !== undefined && ctx.input.phase === ctx.spec.sectionEdit.phase;

/**
 * A success is always stored as "succeeded" and shown. There is no way to
 * store "review" (held from the user) until Wave 3 builds the money-safe gate
 * (release / reject with a refund): before, a review run was charged and
 * never shown.
 */
export async function settleRunWith(
  admin: SupabaseClient,
  ctx: {
    spec: AiToolSpec;
    runId: string;
    sources: SourceMap;
    input: Record<string, unknown>;
    /** Owner ١٥٦ (l13): tokens already spent on this run (the library search writer), added to the reply's. */
    files?: { userId: string; ids: string[] };
    priorUsage?: unknown;
    /** A second try for a reference the library does not confirm (stagedCorrection.ts). */
    correct?: (refused: Omit<RefusedAnswer, "model">) => Promise<"sent" | "stale" | "no">;
  },
  raw: unknown,
): Promise<SettleOutcome> {
  let spent: Record<string, unknown> | null = null;
  const fail = async (code: string, message: string): Promise<SettleOutcome> => {
    // Owner ١٥٦ (l13): the model was called and billed even when its answer is
    // refused here (shape, citations, canary): its tokens stay on the run for
    // the admin AI usage page. Best effort, never in the way of the refund.
    if (spent && usageHasTokens(spent)) {
      try {
        await admin.from("ai_runs").update({ usage: spent, model: (spent.model as string | null) ?? null }).eq("id", ctx.runId).eq("status", "running");
      } catch (err) {
        console.error("[ai] storing a failed run's usage threw for", ctx.runId, errorName(err));
      }
    }
    await failRun(admin, ctx.runId, code, message);
    return { kind: "failed", code };
  };

  if (!isPlainObject(raw) || raw.run_id !== ctx.runId) return fail("bad_reply", "the result does not name this run");
  spent = mergeUsage(sanitizeUsage(ctx.priorUsage), sanitizeUsage(raw.usage));
  if (raw.status === "failed") {
    const err = isPlainObject(raw.error) ? raw.error : {};
    // l21 T10: the workflow's own prompt-leak refusal is the app's output_blocked (refunded).
    if (err.code === "prompt_leak") return fail(OUTPUT_BLOCKED, "the workflow refused a result that repeats a stage text");
    const code = typeof err.code === "string" && N8N_ERROR_CODES.has(err.code) ? err.code : "model_error";
    return fail(code, typeof err.message === "string" ? err.message : "the tool reported a failure");
  }
  if (raw.status !== "succeeded") return fail("bad_reply", "the result has no final status");

  // l16 (422 «ungrounded»): a library tool's answer that wrote its markers in
  // another form ([S1، S2], [S١]) is read as [S1] here too, so a workflow not
  // yet re-applied on n8n does not refund a grounded answer; its ids still
  // count only when they are sources this run sent (mapCitations).
  let rawOutput: unknown = raw.output;
  let rawCitations: unknown = raw.citations;
  if (ctx.spec.retrieval && isPlainObject(raw.output)) {
    const normalized: Record<string, unknown> = { ...raw.output };
    const fromText: string[] = [];
    for (const [k, v] of Object.entries(normalized)) {
      // l28 fix round 1, item 11: an optional-retrieval tool's answer is nested
      // (analyze-strength's grounds / opponent / risks / devil): every string in it.
      if (ctx.spec.retrieval.optional && k !== FOLLOWUPS_KEY) {
        normalized[k] = normalizeMarkersDeep(v, fromText);
        continue;
      }
      // l28 Track F: the suggested questions cite nothing (and are never strings here).
      if (k === FOLLOWUPS_KEY || typeof v !== "string") continue;
      normalized[k] = normalizeCitationMarkers(v);
      fromText.push(...citedSourceIds(v));
    }
    rawOutput = normalized;
    rawCitations = [...(Array.isArray(raw.citations) ? raw.citations : []), ...fromText];
  }

  const checked = ctx.spec.validateOutput(rawOutput, ctx.input);
  if (!checked) return fail("schema_invalid", "the output does not match the tool's shape");
  // Owner ١٣ / ٢٢: an answer that carries the prompt's canary or its own
  // wording is never stored (GET /ai/runs would hand it out) and is refunded.
  // The message names no text. The model's own refusal sentence is not an
  // answer either: refunded and shown as the refusal.
  if (ctx.spec.promptGuard) {
    const reply = checked[ctx.spec.promptGuard.replyField];
    if (leaksPrompt(reply)) return fail(OUTPUT_BLOCKED, "the answer quoted the hidden instructions");
    if (isExtractionRefusalReply(reply)) return fail(OUTPUT_BLOCKED, "the model refused an extraction attempt");
    // l28 Track F: the suggested questions are the model's text too.
    const followups = checked[FOLLOWUPS_KEY];
    if (Array.isArray(followups) && followups.some((f) => leaksPrompt(f))) {
      return fail(OUTPUT_BLOCKED, "a suggested question quoted the hidden instructions");
    }
  }
  if (PURITY_GATED_TOOLS.has(ctx.spec.id)) {
    const issue = memoPurityIssue(checked);
    if (issue) return fail(PURITY_BLOCKED, `the memo failed the purity gate: ${issue}`);
  }
  // l21 T10: Sayegh v2's result is checked against the stage texts it was sent
  // (read again here: they are never stored on the run). Unreadable → n8n's own
  // check, which ran first, stands.
  if (ctx.spec.id === SAYEGH_V2_TOOL) {
    const rows = await readActivePrompts(admin, SAYEGH_V2_TOOL);
    if (rows && promptLeakIn(checked, Object.values(promptsPackage(rows).prompts))) {
      return fail(OUTPUT_BLOCKED, "the memo repeats a stage text");
    }
  }
  // A tool worked on in several runs checks each of them its own way.
  const settle = isMemoReviewInput(ctx.input) ? settleMemoReview : isNegotiationInput(ctx.input) ? settleNegotiation : null;
  const enrich = settle ? undefined : OUTPUT_ENRICHERS[ctx.spec.id];
  let output = checked;
  const strict = !settle && DOCUMENT_TOOLS.has(ctx.spec.id);
  let refusal: ReturnType<typeof unsupportedCitation> = null;
  let form: FormFaults | null = null;
  const refuseForm = (code: string) => fail(code, "a reference is malformed or was not supplied to this run");
  if (settle) {
    try {
      const settled = await settle(admin as never, checked, ctx.input, ctx.sources);
      if (!settled.ok) return fail(settled.code, settled.message);
      output = settled.output;
      rawCitations = settled.cited;
    } catch (err) {
      console.error("[ai] checking the result failed for", ctx.runId, errorName(err));
      return fail("store_failed", "the result could not be completed");
    }
  } else if (strict) {
    refusal = unsupportedCitation(checked, rawCitations, ctx.sources) ??
      (isPlainObject(rawOutput) ? unsupportedCitation({ cited: rawOutput.cited }, [], ctx.sources) : null);
    if (refusal && refusal !== "citation_limit" && ctx.correct && correctsForm(ctx.spec.id)) {
      form = formFaults({ ...checked, ...(isPlainObject(rawOutput) ? { cited: rawOutput.cited } : {}) }, rawCitations, ctx.sources);
    }
    // One second try: what the library says of the other references goes with it.
    if (refusal && !form) return refuseForm(refusal);
  }
  if (strict || enrich) {
    try {
      // What the app itself can read of the user's files (Word and text); a PDF or an image it cannot.
      const texts: string[] = [];
      let partial = false;
      for (const id of ctx.files?.ids ?? []) {
        const body = await attachmentText(admin, { a: id, u: ctx.files!.userId }).catch(() => null);
        if (body) texts.push(body);
        else partial = true;
      }
      if (ctx.spec.id === "brief-check") {
        if (typeof ctx.input.memo_text === "string") texts.unshift(ctx.input.memo_text);
        // PDF/image passages assist extraction, never substitute for the library verdict.
        if (partial && isPlainObject(raw.output) && Array.isArray(raw.output.citation_passages)) {
          for (const line of raw.output.citation_passages.slice(0, 40)) {
            if (typeof line === "string") texts.push(line.slice(0, 600));
          }
        }
        output = await enrichBriefCheck(admin as never, checked, texts);
        if (partial || output.citation_limit_reached) {
          const reason = partial ? "تعذّرت القراءة النصية المستقلة لبعض المرفقات." : "تجاوزت المراجع حدّ الفحص.";
          output.summary = String(output.summary) + "\n" + reason + " راجع بقية الإحالات في الأصل.";
        }
      } else if (strict) {
        // Validators may discard a supplementary list: the reply's own `cited` is checked.
        const refs = await checkDocumentRefs(admin as never, {
          tool: ctx.spec.id, output: checked, raw: rawOutput, input: ctx.input, files: texts, unreadFile: partial, sources: ctx.sources,
        });
        // Sent again, or this answer was dealt with already: the run waits for the corrected one.
        const unconfirmed = refs.ok ? (form ? [] : null) : refs.unconfirmed;
        if (unconfirmed && ctx.correct &&
          (await ctx.correct({ answer: raw.output, output: checked, refs: unconfirmed, form, usage: spent })) !== "no") return { kind: "stale" };
        if (refusal) return refuseForm(refusal);
        if (!refs.ok) return fail(refs.code, `a reference in the document was not confirmed${refs.refs ? `: ${refs.refs}` : ""}`);
        const checks = settledCorrection(ctx.priorUsage, refs.checks,
          editsSection(ctx) || mapCitations(rawCitations, ctx.sources).some((c) => (c as { kind?: unknown }).kind === "article"));
        if (!checks) return fail(partial ? "citation_unread_file" : "citation_invented", "the second try struck out every article and stands on none");
        const { cited: _cited, ...document } = checked;
        void _cited;
        output = checks.length || enrich ? { ...document, citation_check: checks } : checked;
        const notice = ctx.spec.id === SIMPLE_CONTRACT_TOOL ? clientReferenceNoticeAr(refs.checks) : null;
        if (notice) output.reference_notice = notice;
      } else if (enrich) {
        output = await enrich(admin, checked);
      }
    } catch (err) {
      console.error("[ai] enriching the result failed for", ctx.runId, errorName(err));
      return refusal ? refuseForm(refusal) : fail("store_failed", "the result could not be completed");
    }
  }

  const citations = mapCitations(rawCitations, ctx.sources);
  // A library tool's answer stands on the texts it was given or not at all:
  // with no citation that resolves, it is the model's memory, not the library.
  // Owner ٤١٣ option A: quick-answer keeps such an answer, flagged and charged
  // (the page labels it); the bare «النصوص لا تجيب» sentence is still refunded.
  // Owner ٤١٠: a section edit of a section that cited nothing may cite nothing.
  // Any other edited section (the facts, the parties, one he asked to cut) may cite none too, when the library holds
  // an article it names; naming none, it is flagged, and the screen says it has no source (26 Dec 2026).
  if (ctx.spec.retrieval && citations.length === 0 && !ctx.spec.citationsOptional?.(ctx.input)) {
    const loose = ctx.spec.retrieval.allowUngrounded;
    const section = editsSection(ctx);
    if (!section && (!loose || isLibraryNoAnswer(output[loose.field]))) {
      return fail("ungrounded", "the answer cites none of the sources sent");
    }
    const held = section && Array.isArray(output.citation_check) && namesHeldArticle([String(output.heading ?? ""), String(output.body ?? "")], output.citation_check);
    if (!held) output = { ...output, ungrounded: true };
  }
  if (ctx.spec.retrieval?.keepConsulted) {
    const consulted = consultedSources(ctx.sources, citations);
    if (consulted.length > 0) output = { ...output, consulted_sources: consulted };
  }
  const usage = spent;
  const status = "succeeded";
  const { data, error } = await admin
    .from("ai_runs")
    .update({
      status,
      output,
      citations,
      usage,
      model: (usage?.model as string | null) ?? null,
      finished_at: new Date().toISOString(),
    })
    .eq("id", ctx.runId)
    .eq("status", "running")
    .select("id");
  if (error) {
    console.error("[ai] storing the result failed for", ctx.runId, error.code, error.message);
    return fail("store_failed", "the result could not be stored");
  }
  // No row: the run was already final (timed out and refunded, or settled by
  // an earlier delivery of the same callback). Nothing more to do.
  if (!Array.isArray(data) || data.length === 0) return { kind: "stale" };
  return { kind: "succeeded", status, output, citations };
}

// ── start ────────────────────────────────────────────────────────────────────

interface StartedRun {
  run_id: string;
  created: boolean;
  status: string;
  charged: boolean;
  charged_points: number;
  /** ai_start_run_with_credit only: true when this call spent a founder credit. */
  credit_used?: boolean;
}

/**
 * l28 fix round 1, item 11: every string in a nested answer with its source
 * markers rewritten as [S1] (normalizeCitationMarkers), the ids collected into
 * `ids` — for an optional-retrieval tool, whose answer is not flat.
 */
function normalizeMarkersDeep(value: unknown, ids: string[]): unknown {
  if (typeof value === "string") {
    ids.push(...citedSourceIds(value));
    return normalizeCitationMarkers(value);
  }
  if (Array.isArray(value)) return value.map((v) => normalizeMarkersDeep(v, ids));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = normalizeMarkersDeep(v, ids);
    return out;
  }
  return value;
}

/** What a charged run needs from startRunWith to go on, in the request or after it. */
export interface DispatchContext {
  spec: AiToolSpec;
  run: StartedRun;
  checked: { input: Record<string, unknown> };
  files: AiFile[];
  pages: number | null;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  conversationId: string | null;
  isAdmin: boolean;
  deadline: Date;
  startedAt: number;
  actor: RunActor;
  /** T17a: the caller's own case, read before the charge (tools with `caseFrom`); null otherwise. */
  caseContext?: Record<string, unknown> | null;
  /** l24: a fast run dispatched after its 202 (POLLED_FAST_TOOLS); set only once `defer` took it. */
  polled?: boolean;
  /**
   * l28 fix round 1, item 11: an optional-retrieval tool whose account the library
   * refused (or a caller without the library): decided before the charge, carried
   * to the dispatch (a job's runs after its 202), which then reads no library text.
   */
  skipRetrieval?: boolean;
  /** The conversation's earlier runs, for a tool that sends some of their work (AiToolSpec.priorForPackage). */
  prior?: readonly PriorRun[];
}

/**
 * A conversation's earlier turns, as `history` for n8n: this user's own
 * succeeded runs (the caller read them), the last `historyPairs` of them, each
 * text cut to `turnMax` when the tool sets one (owner Q458).
 *
 * `guarded` (a tool with promptGuard, owner ١٣): every stored turn goes
 * through the same extraction guard again — a question the detector flags, or
 * an answer that carries the prompt (leaksPrompt) or is the extraction
 * refusal, drops its whole pair. Stored turns passed the guard when they were
 * asked; this re-check keeps a turn stored before a rule was added out of the
 * prompt. Dropping is silent: it counts no attempt and refuses nothing.
 */
export function historyFromRuns(
  rows: ReadonlyArray<{ input: unknown; output: unknown; status: string }>,
  conversation: { historyPairs: number; field: string; replyField: string; turnMax?: number },
  guarded: boolean,
): Array<{ role: "user" | "assistant"; text: string }> {
  const { field, replyField, historyPairs, turnMax } = conversation;
  const cut = (s: string) => (turnMax && turnMax > 0 && s.length > turnMax ? s.slice(0, turnMax) : s);
  return rows
    .filter((r) => r.status === "succeeded" && isPlainObject(r.input) && isPlainObject(r.output))
    .flatMap((r) => {
      const q = (r.input as Record<string, unknown>)[field];
      const a = (r.output as Record<string, unknown>)[replyField];
      if (typeof q !== "string" || typeof a !== "string") return [];
      if (guarded && (detectExtraction(q).flagged || leaksPrompt(a) || isExtractionRefusalReply(a))) return [];
      return [[q, a] as const];
    })
    .slice(-historyPairs)
    .flatMap(([q, a]) => [
      { role: "user" as const, text: cut(q) },
      { role: "assistant" as const, text: cut(a) },
    ]);
}

/** A follow-up shorter than this cannot be searched alone («نعم», «وما مدته؟»). */
export const SHORT_FOLLOW_UP_CHARS = 40;
/** The last answer, as much of it as names the subject (a grill round's questions fit). */
const FOLLOW_UP_REPLY_CHARS = 600;

/**
 * What the search writer reads for one message of a conversation. A long one
 * stands on its own and goes with the question before it. A short one (owner
 * l27 P0: «نعم» to the grill questions, twice, searched «نعم» and found
 * nothing) goes with the earliest question still in the history (the
 * conversation's first, in a short one), the question before it
 * and the last answer, whose questions it answers.
 */
export function followUpSearchText(
  history: ReadonlyArray<{ role: "user" | "assistant"; text: string }>,
  question: string,
  chat: boolean,
): string {
  const users = history.filter((h) => h.role === "user").map((h) => h.text);
  if (users.length === 0) return question;
  const before = users[users.length - 1];
  // A tool whose turns are steps (L14: the analysis, then the draft) searches as before.
  if (!chat || question.trim().length >= SHORT_FOLLOW_UP_CHARS) return [before, question].join("\n");
  const reply = [...history].reverse().find((h) => h.role === "assistant")?.text ?? "";
  const parts = [users[0], before, reply.slice(0, FOLLOW_UP_REPLY_CHARS), question].filter((p) => p.trim().length > 0);
  return parts.filter((p, i) => parts.indexOf(p) === i || i === parts.length - 1).join("\n");
}

const chargedBody = (run: StartedRun, conversationId: string | null) => ({
  chargedPoints: run.charged_points,
  creditUsed: run.credit_used === true,
  ...(conversationId ? { conversationId } : {}),
});

export async function startRunWith(
  admin: SupabaseClient,
  deps: StartRunDeps,
  actor: RunActor,
  body: unknown,
): Promise<RouteReply> {
  const req = isPlainObject(body) ? body : {};
  let spec = getAiTool(req.tool);
  if (!spec) return { status: 404, body: { error: AI_COPY.unknownTool, code: "unknown_tool" } };

  const isAdmin = actor.userType === "admin";
  let libraryTool = spec.retrieval !== undefined;
  // The same helpers answer GET /api/v1/ai/tool-status (R5).
  const refused = toolRoleRefusal(spec, actor);
  if (refused === "role") return { status: 403, body: { error: AI_COPY.role, code: "role" } };
  if (refused === "consultant_blocked") {
    // Only the four pleading tools cite Art. 18; every other closed tool names the reservation.
    const message = CONSULTANT_PLEADING_TOOL_IDS.includes(spec.id) ? CONSULTANT_BLOCKED_MESSAGE : CONSULTANT_RESERVED_MESSAGE;
    return { status: 403, body: { error: message, code: "consultant_blocked" } };
  }
  // Owner س٢١٤ (batch l16): a drafting tool (licenceRequired) waits for the verified licence.
  if (!isAdmin && toolNeedsLicence(spec) && deps.verifiedProvider) {
    let decision: VerifiedProviderDecision;
    try {
      decision = await deps.verifiedProvider(actor.userId, actor.userType);
    } catch {
      decision = { ok: false, status: 503, error: AI_COPY.unavailable };
    }
    if (!decision.ok) {
      return decision.status === 403
        ? { status: 403, body: licenceRefusalBody(actor.userType) }
        : { status: 503, body: { error: decision.error, code: "unavailable" } };
    }
  }
  // 2026-12-13: an office's professional tools wait for a paid office plan.
  if (!isAdmin && deps.officeLocked && toolNeedsOfficePlan(spec.id, actor.userType)) {
    let gate: OfficeGateDecision;
    try {
      gate = await deps.officeLocked(actor.userId);
    } catch {
      gate = "unavailable";
    }
    if (gate === "locked") return { status: 403, body: officePlanRefusalBody("ai", "firm") };
    if (gate === "unavailable") return { status: 503, body: { error: OFFICE_PLAN_UNAVAILABLE_AR, code: "unavailable" } };
  }

  const runtime = resolveToolRuntime(spec, await readAiToolsSetting(admin));
  // "staff": only admins, so a tool can be tried on production before it opens.
  // A stored "review" arrives here as "staff" (aiToolsConfig.effectiveToolMode),
  // so it too is refused here, before ai_start_run charges anything.
  // l21 stage D (owner file 05 §٢): while sayegh-v2 is staff-only, a drafting-work
  // credit (founder / LAWYER30's free memo) may still run it once the admin flag
  // sayegh_v2_enabled is on — and only as a credit run (checked again below, and
  // ai_start_run_with_credit 20261220_51 requires a real credit for this tool).
  // The owner's stage texts must be loaded too (freeMemoMode): a lawyer's memo never
  // runs on the workflow's placeholder texts.
  // l23 (owner س١٢): the lawyers' side is not in this build (SAYEGH_V2_LAWYER_PATH_BUILT
  // false), so the flag alone opens nothing to a lawyer — the owner tries v2 first.
  const staffCreditRun =
    SAYEGH_V2_LAWYER_PATH_BUILT &&
    spec.id === SAYEGH_V2_TOOL && runtime.mode === "staff" && !isAdmin && req.useCredit === true && (await readSayeghV2Enabled(admin)) &&
    freeMemoMode(true, promptsPackage(await readActivePrompts(admin, SAYEGH_V2_TOOL))) === "auto";
  if (toolAvailability(runtime.mode, isAdmin) === "tool_off" && !staffCreditRun) {
    return { status: 423, body: { error: AI_COPY.off, code: "tool_off" } };
  }
  // l23 (owner س١٢): until sayegh-v2 is «live», the super_admin alone among the staff
  // runs it — not operations, auditor or partner_ops; an unreadable role is refused.
  if (await sayeghV2StaffRefusedWith(admin, spec.id, runtime.mode, isAdmin, actor.userId)) {
    return { status: 423, body: { error: AI_COPY.off, code: "tool_off" } };
  }

  const checked = spec.validateInput(req.input);
  if (!checked.ok) return { status: 422, body: { error: checked.error, code: "invalid_input" } };
  spec = spec.variant?.(checked.input) ?? spec;
  libraryTool ||= spec.retrieval !== undefined || spec.asksLibrary === true;
  if (spec.superAdminOnly && !(isAdmin && (await readStaffRoleSafe(admin, actor.userId)) === "super_admin")) {
    return { status: 423, body: { error: AI_COPY.off, code: "tool_off" } };
  }
  if (spec.sealedTexts && checked.input[spec.sealedTexts] !== undefined) {
    const texts = deps.openTexts?.(checked.input[spec.sealedTexts], actor.userId);
    if (!texts) return { status: 422, body: { error: AI_COPY.sealedTexts, code: "invalid_input" } };
    checked.input[spec.sealedTexts] = texts;
  }
  // Owner ١٣ / ٢٢ (assistantGuard.ts): a blocked user, or a message that asks
  // for the hidden instructions, is refused here, before the charge and n8n.
  if (spec.promptGuard) {
    const message = String(checked.input[spec.promptGuard.field] ?? "");
    const guarded = await guardMessage(spec.id, actor.userId, isAdmin, message, deps.promptGuard);
    if (guarded) return guarded;
  }
  // Owner Q485: a request to draft a memo or a pleading is refused here, before
  // the charge and the model; the drafter is offered to whoever may run it, a
  // lawyer to a client (owner v10, 19 Dec 2026).
  // Owner ٢٢: a contract likewise, with «محترف العقود» for whoever may run it.
  if (spec.draftingGuard) {
    const draftingText = String(checked.input[spec.draftingGuard.field] ?? "");
    const kind = draftingRequestKind(draftingText);
    if (kind === "contract") {
      const pro = getAiTool("contracts-pro");
      // Owner ٢٦ / س٢٦: an individual / business is offered the simplified
      // drafter first (a high-risk contract: a lawyer); others the lawyer link.
      return { status: 422, body: contractDraftingRefusal(pro !== null && toolRoleRefusal(pro, actor) === null, actor.userType, draftingText) };
    }
    if (kind === "pleading") {
      const drafter = getAiTool("legal-drafter");
      return { status: 422, body: draftingRefusal(drafter !== null && toolRoleRefusal(drafter, actor) === null, actor.userType) };
    }
  }
  if (spec.promptGuard) {
    const limited = checkMinuteLimit(spec.id, actor.userId, isAdmin, deps.promptGuard);
    if (limited) return limited;
  }
  if (typeof req.idempotencyKey !== "string" || !IDEMPOTENCY_KEY.test(req.idempotencyKey)) {
    return { status: 422, body: { error: AI_COPY.key, code: "invalid_key" } };
  }
  if (!spec.files && req.fileIds !== undefined && !(Array.isArray(req.fileIds) && req.fileIds.length === 0)) {
    return { status: 422, body: { error: AI_COPY.noFiles, code: "files_not_accepted" } };
  }

  // A job tool with nowhere to call back would charge and then only time out.
  if (spec.class === "job" && !/^https:\/\//.test(deps.callbackUrl)) {
    console.error("[ai] no https callback URL (NEXT_PUBLIC_SITE_URL); job tools are refused:", spec.id);
    return { status: 503, body: { error: AI_COPY.notReady, code: "not_ready" } };
  }

  // A library tool quotes server-only, paywalled texts: the library's own
  // gate and the assistant's tier rule apply before anything is charged, and
  // so does the library lock for the library's own AI (the route decides).
  // l28 fix round 1, item 11: for an optional-retrieval tool the library is a help,
  // never a gate — refused (or not wired) means the run goes on WITHOUT its texts.
  // (A stage that reads no text of the library asks too: the memo it starts will.)
  let skipRetrieval = false;
  if (libraryTool) {
    const optional = spec.retrieval?.optional === true;
    if (!deps.libraryAccess || !deps.retrieve) {
      if (!optional) {
        console.error("[ai] a library tool without libraryAccess / retrieve:", spec.id);
        return { status: 503, body: { error: AI_COPY.notReady, code: "not_ready" } };
      }
      skipRetrieval = true;
    } else if (optional) {
      // l28 integration (re-review N1): a gate that throws is "no texts", never a 500.
      let denied: Awaited<ReturnType<typeof deps.libraryAccess>> = null;
      try {
        denied = await deps.libraryAccess(spec.id);
      } catch (e) {
        console.error("[ai] library access check failed; running without texts:", spec.id, e instanceof Error ? e.message : e);
        skipRetrieval = true;
      }
      if (denied) skipRetrieval = true;
    } else {
      const denied = await deps.libraryAccess(spec.id);
      if (denied) return denied;
    }
  }

  // A chat tool: the conversation's earlier turns, read from ai_runs for this
  // user only, so a conversation id from another account reads as a new one.
  let conversationId: string | null = null;
  let history: Array<{ role: "user" | "assistant"; text: string }> = [];
  let prior: Array<PriorRun & { price_points?: unknown; file_ids?: unknown }> = [];
  let turn = 0;
  if (spec.conversation) {
    const cid = req.conversationId;
    if (cid !== undefined && cid !== null && (typeof cid !== "string" || !UUID.test(cid))) {
      return { status: 422, body: { error: AI_COPY.conversation, code: "invalid_conversation" } };
    }
    conversationId = typeof cid === "string" ? cid.toLowerCase() : globalThis.crypto.randomUUID();
    if (typeof cid === "string") {
      const read = await admin
        .from("ai_runs")
        .select(`${spec.conversation.ids ? "id, " : ""}input, output, status, price_points${spec.filesFromFirstTurn ? ", file_ids" : ""}`)
        .eq("user_id", actor.userId)
        .eq("tool", spec.id)
        .eq("conversation_id", conversationId)
        .in("status", ["running", "review", "succeeded"])
        .order("created_at", { ascending: true })
        .limit(spec.conversation.maxMessages + 1);
      if (read.error) {
        console.error("[ai] conversation read failed:", spec.id, read.error.code, read.error.message);
        return { status: 503, body: { error: AI_COPY.unavailable, code: "unavailable" } };
      }
      const rows = (Array.isArray(read.data) ? read.data : []) as unknown as typeof prior;
      const filled = spec.priorFilled ? await withBlankFills(admin, actor.userId, rows) : rows;
      if (!filled) return { status: 503, body: { error: AI_COPY.unavailable, code: "unavailable" } };
      prior = filled;
      turn = rows.length;
      if (turn >= spec.conversation.maxMessages) {
        return { status: 409, body: { error: AI_COPY.conversationFull, code: "conversation_full", conversationId } };
      }
      history = historyFromRuns(rows, spec.conversation, !!spec.promptGuard);
    }
  }
  // A tool whose turns are different steps refuses one out of order, uncharged.
  // Owner ١٦٦ (l13): a section edit is one of the memo's included revisions —
  // the admin's number (drafter_revisions_per_memo, 5) bounds the turn check,
  // the price (always 0) and the start under the lock alike.
  const sectionEditsIncluded =
    spec.sectionEdit && checked.input.phase === spec.sectionEdit.phase ? await readSectionEditsIncluded(admin) : undefined;
  if (spec.checkTurn) {
    const refusal = spec.checkTurn(checked.input, turn, prior, sectionEditsIncluded !== undefined ? { sectionEditsIncluded } : undefined);
    if (refusal) {
      // Owner ١٦٦ (l13): a section edit's refusal carries the memo's counts, so the screen's tally resyncs.
      const counts = sectionEditsIncluded !== undefined ? { details: { sectionEdits: countSectionEdits(prior) } } : {};
      return { status: 409, body: { error: refusal, code: "turn_refused", ...(conversationId ? { conversationId } : {}), ...counts } };
    }
  }
  // What the stored runs already hold is taken from them, never from the
  // browser (owner ٤١٠: the section's text and whether it cited).
  if (spec.fromPrior) {
    const rebuilt = spec.fromPrior(checked.input, prior);
    if (!rebuilt.ok) return { status: 409, body: { error: rebuilt.error, code: "turn_refused", ...(conversationId ? { conversationId } : {}) } };
    checked.input = rebuilt.input;
  }
  // Asked here, so that what is stored, sent and sent again (stagedCorrection.ts) is one input.
  const own = spec.carry?.(checked.input);
  if (own?.optional && spec.withoutCarried && !(await readCarried(admin, actor.userId, own))) checked.input = spec.withoutCarried(checked.input);

  // A file tool: every predictable refusal (type, size, pages, an unreadable
  // PDF, someone else's file) happens here, before the charge, and the page
  // total sets the price.
  let files: AiFile[] = [];
  let pages: number | null = null;
  // C2: a later stage reads the first one's files, as stored, whatever the browser sends.
  const fileIds = spec.filesFromFirstTurn && turn > 0 ? prior[0].file_ids : req.fileIds;
  const noFilesGiven = fileIds === undefined || fileIds === null || (Array.isArray(fileIds) && fileIds.length === 0);
  if (spec.files && !(spec.files.optional && noFilesGiven)) {
    if (!deps.resolveFiles) {
      console.error("[ai] a file tool without resolveFiles:", spec.id);
      return { status: 503, body: { error: AI_COPY.notReady, code: "not_ready" } };
    }
    const got = await deps.resolveFiles(actor.userId, fileIds, spec.files);
    if (!got.ok) {
      return { status: got.code === "files_unavailable" ? 503 : 422, body: { error: got.error, code: got.code } };
    }
    files = got.files;
    pages = got.pages;
  }
  // A pasted text becomes one more file after the run exists (it needs the run
  // id), so its refusals and its pages are settled here, before the charge.
  const paste = spec.pasteAsFile && spec.files ? spec.pasteAsFile : null;
  const pasted = paste && typeof checked.input[paste.field] === "string" ? (checked.input[paste.field] as string) : "";
  if (paste && pasted) {
    if (!deps.pastedFileUrl) return { status: 422, body: { error: AI_COPY.pasteUnavailable, code: "paste_unavailable" } };
    if (files.length + 1 > spec.files!.max) return { status: 422, body: { error: AI_COPY.pasteOrFile, code: "too_many_files" } };
    const total = (pages ?? 0) + textPages(pasted);
    if (total > spec.files!.maxPages) {
      return { status: 422, body: { error: AI_COPY.pastedPages(spec.files!.maxPages), code: "too_many_pages" } };
    }
    pages = total;
  }
  if (spec.filesRequired?.(checked.input) && files.length === 0) {
    return { status: 422, body: { error: spec.filesRequiredCopy ?? AI_COPY.filesRequired, code: "files_required" } };
  }
  // T17a: the named case is read here, before the charge — the caller's own
  // case only (assistantCase.ts); the id stays in the input, the summary goes
  // to n8n only.
  let caseContext: Record<string, unknown> | null = null;
  const caseId = spec.caseFrom ? checked.input[spec.caseFrom] : null;
  if (typeof caseId === "string" && caseId) {
    if (!deps.loadCase) {
      console.error("[ai] a case tool without loadCase:", spec.id);
      return { status: 503, body: { error: AI_COPY.notReady, code: "not_ready" } };
    }
    let loaded: Record<string, unknown> | null;
    try {
      loaded = await deps.loadCase(actor.userId, caseId);
    } catch (err) {
      console.error("[ai] reading the case failed for", spec.id, errorName(err));
      return { status: 503, body: { error: AI_COPY.unavailable, code: "unavailable" } };
    }
    if (!loaded) return { status: 404, body: { error: AI_COPY.caseNotFound, code: "case_not_found" } };
    caseContext = loaded;
  }
  // Owner ٤١٠: a section edit is priced from the memo's earlier edits, read
  // above from this user's own runs of this conversation (never the browser's).
  const sectionEdit = !!spec.sectionEdit && !!conversationId && checked.input.phase === spec.sectionEdit.phase;
  const priorSectionEdits: SectionEditCounts | undefined = sectionEdit ? countSectionEdits(prior) : undefined;
  const price = await readRunPrice(admin, spec, checked.input, { pages, turn, ...(priorSectionEdits ? { priorSectionEdits } : {}) });
  if (price === "error") return { status: 503, body: { error: AI_COPY.unavailable, code: "unavailable" } };
  // The screen showed a price before the user confirmed: a different one now is
  // refused, uncharged, with the counts to show again.
  if (req.expectedPrice !== undefined && req.expectedPrice !== price) {
    return {
      status: 409,
      body: {
        error: sectionEdit ? SECTION_EDIT_COPY.priceChanged : AI_COPY.priceChanged,
        code: "price_changed",
        price,
        ...(priorSectionEdits ? { details: { sectionEdits: priorSectionEdits } } : {}),
        ...(conversationId ? { conversationId } : {}),
      },
    };
  }
  const now = deps.now?.() ?? new Date();
  const deadline = new Date(
    now.getTime() + 1000 * (spec.class === "fast" ? FAST_DEADLINE_SECONDS : spec.jobDeadlineSeconds ?? DEFAULT_JOB_DEADLINE_SECONDS),
  );
  const startedAt = (deps.clock ?? (() => Date.now()))();

  // A founder credit pays instead of points when the client asks and the run
  // qualifies (founderPlan.creditKindForRun). The turn is the one read above
  // from this user's own runs, never the client's: a drafter's second turn reads
  // 1 there and so goes to plain ai_start_run at price 0. An exempt caller (admin)
  // never spends a credit. Anything else that asks falls back to points.
  // A section edit (owner ٤١٠) never spends a credit: it is not a drafting work.
  const creditKind = !isAdmin && !sectionEdit && req.useCredit === true ? creditKindForRun(spec.id, checked.input, turn) : null;
  // The staff gate was passed for a credit run only: no credit kind, no run.
  if (staffCreditRun && creditKind !== "drafting_work") {
    return { status: 423, body: { error: AI_COPY.off, code: "tool_off" } };
  }
  // Owner ٣٠ (18 Nov, batch l7): the account's free questions, once — first,
  // with no opt-in, while the status says some are left (freeQuestion.ts).
  // ai_start_free_question recounts under the start lock; a refusal falls back
  // below to the founder credit, else the price shown. Register 4 / 36 (l9):
  // only on the account's own free tool — quick-answer for an individual, the
  // library assistant for everyone else (freeQuestionToolFor, 20261129_60).
  // Q181 (batch l13): a free-questions-only tool (`floating`, price 0) asks too.
  const freeOnly = spec.freeQuestionsOnly === true && !!spec.freeQuestions;
  let freeQuestion =
    !!spec.freeQuestions && spec.id === (actor.freeQuestionTool ?? freeQuestionToolFor(actor.userType)) &&
    !creditKind && !isAdmin && !sectionEdit && (price > 0 || freeOnly) &&
    !!deps.freeQuestions && (await freeQuestionsLeftSafe(deps.freeQuestions, actor.userId));
  // Q181: such a tool runs only as a free question (an admin runs it free):
  // none applies → refused here, before anything is started or charged.
  const freeOnlyRefusal: RouteReply = { status: 402, body: { error: FREE_QUESTION_COPY.floatingNone, code: "free_questions_none" } };
  if (freeOnly && !isAdmin && !freeQuestion) return freeOnlyRefusal;
  // Owner ٨ / ١٥ / ١٨: a founder's library-assistant question is paid from his
  // 100 library points (20 'library_question' credits) from the first
  // question, with no opt-in; once they are gone (or before 20261124_10 runs:
  // credit_not_eligible) the same request is charged the normal points below.
  let libraryCredit =
    !creditKind && !isAdmin && !sectionEdit && !freeQuestion && price > 0 && spec.id === FOUNDER_LIBRARY_TOOL &&
    !!deps.founderLibraryCredit && (await founderLibraryCreditSafe(deps.founderLibraryCredit, actor.userId));
  // Owner ق٢٦-٦ (batch l19) / owner v9 (16 Dec 2026, 20270117_10): an individual's
  // ind-ai fair use — 60 questions (quick-answer) + 5 works (simple-contract) a
  // subscription year, at price 0, counted by ai_start_plan_allowance_run under
  // the start lock. Asked only when nothing else pays for the run (planAllowance.ts).
  const planKind =
    !isAdmin && !creditKind && !sectionEdit && price > 0 && actor.userType === "individual" && !!deps.planAllowance
      ? planAllowanceKindFor(spec.id)
      : null;
  let planState: PlanAllowanceState = { state: "none" };
  if (planKind && !freeQuestion && !libraryCredit) planState = await planAllowanceSafe(deps.planAllowance!, actor.userId, planKind);
  if (planState.state === "unavailable") return PLAN_ALLOWANCE_UNAVAILABLE;
  // A section edit starts through ai_start_section_edit (20261108_40): it takes
  // ai_start_run's lock, counts the memo's edits again and refuses a price that
  // is no longer right, so two edits at once cannot both take the last free one.
  let startFn = freeQuestion
    ? "ai_start_free_question"
    : sectionEdit
      ? "ai_start_section_edit"
      : creditKind || libraryCredit
        ? "ai_start_run_with_credit"
        : planState.state === "left" ? "ai_start_plan_allowance_run" : "ai_start_run";

  const startArgs = {
    p_user: actor.userId,
    p_tool: spec.id,
    p_variant: null,
    p_class: spec.class,
    p_price: price,
    // C2: the day's limit is on works; a tool whose work is two runs may start twice as many.
    p_daily_limit: runtime.dailyLimit * (spec.runsPerUse ?? 1),
    p_idempotency_key: req.idempotencyKey,
    p_deadline: deadline.toISOString(),
    p_exempt: isAdmin,
    p_input: checked.input,
    p_file_ids: files.map((f) => f.id),
    p_pages: pages,
    p_conversation: conversationId,
    p_source_ids: {},
  };
  let { data, error } = await admin.rpc(startFn, {
    ...startArgs,
    ...(creditKind ? { p_credit_kind: creditKind } : libraryCredit ? { p_credit_kind: FOUNDER_LIBRARY_CREDIT_KIND } : {}),
    ...(sectionEdit
      ? {
          // Owner ١٦٦: every edit up to N is free (price 0), edit N+1 is refused
          // (section_edit_limit) under the lock; there is no paid edit.
          p_section_index: checked.input.section_index,
          p_free_per_memo: sectionEditsIncluded,
          p_free_per_section: sectionEditsIncluded,
          p_paid_price: 0,
          p_max_per_memo: sectionEditsIncluded,
        }
      : {}),
  });
  // Owner ٣٠ (l7): the free question was refused — the last one taken
  // meanwhile, not this account's, or 20261127_40 not run yet. Nothing was
  // written, so the same request goes the normal way: the founder's library
  // credit when he holds one, else the price the screen showed.
  if (error && freeQuestion && freeQuestionFallsBack(error)) {
    // Q181: a free-questions-only tool never falls back to a paid start.
    if (freeOnly) return freeOnlyRefusal;
    freeQuestion = false;
    libraryCredit =
      !creditKind && !isAdmin && spec.id === FOUNDER_LIBRARY_TOOL &&
      !!deps.founderLibraryCredit && (await founderLibraryCreditSafe(deps.founderLibraryCredit, actor.userId));
    // ق٢٦-٦: an individual whose free questions sit on a counted tool (an
    // admin's setting) goes to his plan's allowance next.
    if (planKind && !libraryCredit) planState = await planAllowanceSafe(deps.planAllowance!, actor.userId, planKind);
    if (planState.state === "unavailable") return PLAN_ALLOWANCE_UNAVAILABLE;
    startFn = libraryCredit ? "ai_start_run_with_credit" : planState.state === "left" ? "ai_start_plan_allowance_run" : "ai_start_run";
    ({ data, error } = await admin.rpc(
      startFn,
      libraryCredit ? { ...startArgs, p_credit_kind: FOUNDER_LIBRARY_CREDIT_KIND } : startArgs,
    ));
  }
  // ق٢٦-٦: the allowance start refused or failed.
  //   * its own refusal (the year's last use taken meanwhile, or no plan):
  //     nothing was written, so the same request goes the normal way (points);
  //   * ai_start_run's refusal passed through (daily_limit) or a bad argument:
  //     answered below like any start;
  //   * anything else (the SQL not run yet, a broken counter) for an account
  //     the counter itself called a subscriber: fail closed — nothing started,
  //     nothing charged, he is asked to try again (owner v9, 16 Dec 2026).
  if (error && startFn === "ai_start_plan_allowance_run") {
    const refusedAs = planAllowanceRefused(error);
    if (refusedAs) {
      planState = refusedAs === "used" ? { state: "used", limit: planState.state === "left" ? planState.limit : 0 } : { state: "none" };
      startFn = "ai_start_run";
      ({ data, error } = await admin.rpc(startFn, startArgs));
    } else if (!START_RUN_REFUSALS.has(error.message ?? "") && error.code !== "22023") {
      console.error("[ai] ai_start_plan_allowance_run failed — the run is refused:", spec.id, error.code);
      return PLAN_ALLOWANCE_UNAVAILABLE;
    }
  }
  // The library points ran out between the check and the start (another
  // question took the last one), or 20261124_10 has not run yet: the credit
  // function wrote nothing, so the same request is charged the normal points.
  if (
    error && libraryCredit &&
    (error.message === "no_credit" || error.message === "credit_not_eligible" || isMissingFunction(error.code))
  ) {
    startFn = "ai_start_run";
    ({ data, error } = await admin.rpc(startFn, startArgs));
  }
  if (error) {
    // A credit request never falls back to points on these: the user asked to
    // spend a credit, so he is told why it was not.
    if (error.message === "no_credit") {
      return { status: 402, body: { error: AI_COPY.noCredit, code: "no_credit" } };
    }
    if (error.message === "credit_not_eligible") {
      return { status: 400, body: { error: AI_COPY.creditNotEligible, code: "credit_not_eligible" } };
    }
    if (error.message === "insufficient_points") {
      // ق٢٦-٦: the subscriber's year is used and his points do not cover the
      // run — told so, with the top-up (100 / 250).
      if (planKind && planState.state === "used") {
        return {
          status: 402,
          body: {
            error: PLAN_ALLOWANCE_COPY.refused(planKind, planState.limit),
            code: "plan_allowance_used",
            price,
            topupHref: PLAN_ALLOWANCE_TOPUP_HREF,
          },
        };
      }
      return { status: 402, body: { error: AI_COPY.points, code: "insufficient_points", price } };
    }
    if (error.message === "daily_limit") {
      return { status: 429, body: { error: AI_COPY.daily, code: "daily_limit" } };
    }
    if (sectionEdit) {
      const again = conversationId ? { conversationId } : {};
      if (error.message === "section_price_changed") {
        // Another edit took the free one first: the counts read before it are
        // stale, so the screen is told to read them again (its next confirm
        // gets the fresh price and counts from the check above).
        return { status: 409, body: { error: SECTION_EDIT_COPY.priceChanged, code: "price_changed", ...again } };
      }
      if (error.message === "section_edit_limit") {
        return {
          status: 409,
          body: { error: sectionEditLimitText(sectionEditsIncluded), code: "turn_refused", ...again, ...(priorSectionEdits ? { details: { sectionEdits: priorSectionEdits } } : {}) },
        };
      }
      if (error.message === "section_no_draft") {
        return { status: 409, body: { error: SECTION_EDIT_COPY.waitDraft, code: "turn_refused", ...again } };
      }
      // Before 20261108_40 is run there is no race-safe start: the edit is
      // refused, uncharged, rather than started without the lock.
      if (isMissingFunction(error.code)) {
        return { status: 503, body: { error: SECTION_EDIT_COPY.unavailable, code: "not_ready" } };
      }
    }
    if (isMissingFunction(error.code)) {
      return { status: 503, body: { error: AI_COPY.notReady, code: "not_ready" } };
    }
    console.error(`[ai] ${startFn} failed:`, spec.id, error.code, error.message);
    return { status: 503, body: { error: AI_COPY.unavailable, code: "unavailable" } };
  }
  const run = (Array.isArray(data) ? data[0] : data) as StartedRun | undefined;
  if (!run?.run_id) {
    console.error(`[ai] ${startFn} returned no run:`, spec.id);
    return { status: 503, body: { error: AI_COPY.unavailable, code: "unavailable" } };
  }
  if (!run.created) {
    return { status: 409, body: { error: AI_COPY.duplicate, code: "duplicate", runId: run.run_id, status: run.status } };
  }
  try {
    deps.onRunCreated?.(spec.id);
  } catch (err) {
    // A tally must never fail a run that is already charged.
    console.error("[ai] onRunCreated threw:", spec.id, err);
  }

  // The pasted text's file. p_file_ids above stays attachment ids only.
  if (paste && pasted) {
    try {
      const expiresAt = (deps.now?.() ?? new Date()).getTime() + FILE_TEXT_TTL_MS;
      files = [
        ...files,
        {
          id: `paste:${paste.field}`,
          name: paste.name,
          mime: "text/plain",
          bytes: new TextEncoder().encode(pasted).length,
          pages: textPages(pasted),
          url: deps.pastedFileUrl!(run.run_id, actor.userId, paste.field),
          url_expires_at: new Date(expiresAt).toISOString(),
        },
      ];
    } catch (err) {
      // Already charged: an exception would leave the refund to the sweeper.
      console.error("[ai] signing the pasted text's link failed for", run.run_id, (err as Error)?.name);
      await failRun(admin, run.run_id, "paste_link_failed", "the pasted text's link could not be signed");
      return { status: 502, body: { error: AI_COPY.failed, code: "tool_failed", runId: run.run_id } };
    }
  }

  // Files an earlier stage read stay on the run (the check of its references needs them); the workflow is not sent them again.
  const sentFiles = spec.sendsFiles === false ? [] : files;
  report(deps.progress, run.run_id, actor.userId, fileEvents(sentFiles));

  const ctx: DispatchContext = { spec, run, checked, files: sentFiles, pages, history, conversationId, isAdmin, deadline, startedAt, actor, caseContext, skipRetrieval, prior };
  // l24 (owner item ١٥): a page that polls asks for it; anything but `true` is the in-request answer.
  const polled = spec.class === "fast" && req.poll === true && POLLED_FAST_TOOLS.has(spec.id);
  if ((spec.class === "job" || polled) && deps.defer) {
    try {
      // Polled only once `defer` took it: a fallback below stays in the request, on the request's budget.
      const deferred: DispatchContext = polled ? { ...ctx, polled: true } : ctx;
      deps.defer(async () => {
        await dispatchSafely(admin, deps, deferred);
      });
      return { status: 202, body: { runId: run.run_id, status: "running", ...chargedBody(run, conversationId) } };
    } catch (err) {
      // `after` refused to schedule it, so nothing will run later: the dispatch
      // goes on in the request below, as it did before there was a defer.
      console.error("[ai] deferring the dispatch failed for", run.run_id, errorName(err));
    }
  }
  return dispatchSafely(admin, deps, ctx);
}

/** dispatchRunWith, where a throw refunds the run like any other failure. */
async function dispatchSafely(admin: SupabaseClient, deps: StartRunDeps, ctx: DispatchContext): Promise<RouteReply> {
  try {
    return await dispatchRunWith(admin, deps, ctx);
  } catch (err) {
    const name = errorName(err);
    console.error("[ai] the dispatch threw for", ctx.run.run_id, name);
    await failRun(admin, ctx.run.run_id, "internal", `the dispatch threw: ${name}`);
    return { status: 502, body: { error: AI_COPY.failed, code: "tool_failed", runId: ctx.run.run_id } };
  }
}

/**
 * A charged run, from its searches to n8n's answer. A job's caller may already
 * have had its 202, so a failure here reaches the user by polling, as the run's
 * error_code.
 */
export async function dispatchRunWith(admin: SupabaseClient, deps: StartRunDeps, ctx: DispatchContext): Promise<RouteReply> {
  const { spec, run, checked, files, history, conversationId, deadline, startedAt, actor } = ctx;
  const caseContext = ctx.caseContext ?? null;
  const clock = deps.clock ?? (() => Date.now());
  const charged = chargedBody(run, conversationId);
  let sources: SourceMap = {};
  // Owner ١٥٦ (l13): the library search writer's tokens, billed with the run.
  let searchUsage: Record<string, unknown> | null = null;
  // Owner س٢١٩ (l16): the admin's model, sent to every n8n call of this run.
  const model = await readAiModel(admin);
  // l16 (0 tokens): a run refused for finding no text still spent the search
  // writer's tokens; they stay on the run for the admin AI usage page.
  const failSearch = async (code: string, message: string) => {
    if (searchUsage) {
      try {
        await admin.from("ai_runs").update({ usage: searchUsage, model: (searchUsage.model as string | null) ?? null }).eq("id", run.run_id).eq("status", "running");
      } catch (err) {
        console.error("[ai] storing the search writer's usage threw for", run.run_id, errorName(err));
      }
    }
    await failRun(admin, run.run_id, code, message);
  };

  // Charged first, so the daily limit and the balance hold for the searches
  // too; every way out below refunds.
  let pkgSources: SentSource[] = [];
  // OP-2: the searches run, for a tool whose result says where it looked (retrieval.sendSearches).
  let searches: string[] = [];
  /** Stores what the run is sent, so its citations can be read back; false when it could not be. */
  const storeSources = async (sent: Sent): Promise<boolean> => {
    sources = sent.map as SourceMap;
    pkgSources = sent.sources;
    const source_ids = spec.retrieval?.keepTexts ? keptTexts(sent) : sources;
    const stored = await admin
      .from("ai_runs")
      .update(searchUsage ? { source_ids, usage: searchUsage } : { source_ids })
      .eq("id", run.run_id)
      .eq("status", "running");
    if (stored.error) console.error("[ai] storing the sources failed for", run.run_id, stored.error.code, stored.error.message);
    return !stored.error;
  };
  const plan = spec.carry?.(checked.input) ?? null;
  const carried = plan ? await readCarried(admin, actor.userId, plan) : null;
  if (plan && !carried) {
    await failRun(admin, run.run_id, "store_failed", "the approved sources could not be read");
    return { status: 502, body: { error: AI_COPY.failed, code: "tool_failed", runId: run.run_id } };
  }
  if (carried && !plan?.search) {
    if (!(await storeSources(carried))) {
      await failRun(admin, run.run_id, "store_failed", "the sources could not be stored");
      return { status: 502, body: { error: AI_COPY.failed, code: "tool_failed", runId: run.run_id } };
    }
  } else if (spec.retrieval && deps.retrieve && !ctx.skipRetrieval) {
    const { from, pinFrom, pinRegulationFrom, scopeFrom, limitsFor } = spec.retrieval;
    // T14-Q485: the type chips choose the limits; no chip → the tool's own.
    const limits = limitsFor?.(checked.input) ?? {
      laws: spec.retrieval.laws, principles: spec.retrieval.principles,
      ...(spec.retrieval.regulations ? { regulations: spec.retrieval.regulations } : {}),
    };
    const pinned = pinFrom ? checked.input[pinFrom] : null;
    const pinnedRegulation = pinRegulationFrom ? checked.input[pinRegulationFrom] : null;
    const scope = scopeFrom ? checked.input[scopeFrom] : null;
    let question = documentQuestion(spec.id, checked.input, String(checked.input[from] ?? ""));
    // l27 P0 (owner item ٢): facts only in the files were searched with the branch
    // and the memo kind alone («عمالي لائحة دعوى») and failed ungrounded — the
    // files' facts lead the search now. Never a refusal: on failure it is as before.
    let filesFactsMiss = "";
    if (spec.retrieval.seedFromFiles?.(checked.input) && files.length > 0 && deps.readFilesFacts) {
      let got: FilesFactsResult;
      try {
        got = await deps.readFilesFacts(files, spec.retrieval.filesKind);
      } catch (err) {
        got = { ok: false, code: `threw ${errorName(err)}` };
      }
      if (got.ok) question = [got.text, question].filter((p) => p.trim().length > 0).join("\n");
      else {
        filesFactsMiss = `files facts: ${got.code}`;
        console.error("[ai] reading the files' facts failed for", run.run_id, got.code);
      }
    }
    const pin: RetrievalPin = {
      question,
      ...(typeof pinned === "string" && pinned ? { articleId: pinned } : {}),
      ...(typeof pinnedRegulation === "string" && pinnedRegulation ? { regulationId: pinnedRegulation } : {}),
      ...(typeof scope === "string" && scope ? { lawSlug: scope } : {}),
      ...(spec.retrieval.wholeCase ? { wholeCase: true } : {}),
    };
    const searchSeedText = followUpSearchText(history, question, spec.conversation?.chat === true);
    const [asked, embedded] = await Promise.all([
      deps.n8n({
        path: LIB_QUERIES_PATH,
        mode: "sync",
        // A follow-up («وما مدته؟») is searched together with the question before it.
        body: {
          v: 1,
          run_id: run.run_id,
          tool: "lib-queries",
          model,
          input: {
            text: searchSeedText,
          },
        },
        timeoutMs: LIB_QUERIES_TIMEOUT_MS,
      }),
      deps.embedQuery ? deps.embedQuery(searchSeedText).catch(() => null) : Promise.resolve(null),
    ]);
    const reply = asked.kind === "result" && isPlainObject(asked.result) ? asked.result : null;
    const queries =
      reply && reply.run_id === run.run_id && reply.status === "succeeded" && isPlainObject(reply.output)
        ? cleanQueries(reply.output.queries)
        : [];
    if (spec.retrieval.sendSearches) searches = queries;
    // Owner ١٥٦ (l13): the search writer is a model call of this run too.
    const libUsage = reply && reply.run_id === run.run_id ? sanitizeUsage(reply.usage) : null;
    if (usageHasTokens(libUsage)) searchUsage = libUsage;
    // l16: why the search writer gave no searches, for ai_runs.error_message
    // (an n8n or model failure there shows up as no_queries / no_sources).
    const replyError = reply && isPlainObject(reply.error) ? reply.error : null;
    const searchFailure =
      asked.kind === "failed"
        ? `search writer: ${asked.code}: ${asked.detail}`
        : reply && reply.status === "failed"
          ? `search writer: ${String(replyError?.code ?? "failed")}: ${String(replyError?.message ?? "")}`
          : !reply
            ? "search writer: no result"
            : "";
    report(deps.progress, run.run_id, actor.userId, queryEvents(queries));
    // An open article, one the question names, or a semantic GraphRAG query
    // embedding is a source path even when the keyword writer found nothing.
    const named = articleRefs(question).length > 0 || (!!pin.lawSlug && bareArticleNumbers(question).length > 0);
    const hasVector = Boolean(embedded?.literal);
    // Owner ٤١٠: a section edit of a section that cited nothing (the parties'
    // data, a preamble) is not refused for finding no library text: it goes on
    // with no sources, as its answer may cite none (citationsOptional).
    // A stage that adds to approved texts goes on when the library holds no more, not when the search broke down.
    // An edited section has the texts it was written from (CarryPlan.optional), whatever the search does.
    const given = !!carried && plan?.optional === true;
    const mayFail = given || (!carried && !spec.retrieval.orFail);
    let sourcesOptional = given || (spec.citationsOptional?.(checked.input) === true && (mayFail || !searchFailure));
    let found: Sent = { sources: [], map: {} };
    if (queries.length === 0 && !hasVector && !pin.articleId && !named) {
      if (!sourcesOptional) {
        await failSearch("no_queries", `${searchFailure || "the search writer returned no searches"}${filesFactsMiss ? ` (${filesFactsMiss})` : ""}`);
        return { status: 502, body: { error: AI_COPY.failed, code: "tool_failed", runId: run.run_id } };
      }
    } else {
      try {
        const retrieveOpts: RetrieveGraphOptions | undefined = embedded?.literal
          ? { useGraph: true, queryEmbedding: embedded.literal, modelId: embedded.modelId }
          : deps.embedQuery
            ? { useGraph: true }
            : undefined;
        found = retrieveOpts
          ? await deps.retrieve(queries, limits, pin, retrieveOpts)
          : await deps.retrieve(queries, limits, pin);
      } catch (err) {
        console.error("[ai] retrieval threw for", run.run_id, errorName(err));
        found = { sources: [], map: {} };
        if (!mayFail) sourcesOptional = false;
      }
    }
    if (found.sources.length === 0 && !sourcesOptional) {
      await failSearch("no_sources", `no library text matched: ${queries.join(" | ")}${searchFailure ? ` (${searchFailure})` : ""}${filesFactsMiss ? ` (${filesFactsMiss})` : ""}`);
      return { status: 422, body: { error: AI_COPY.noSources, code: "no_sources", runId: run.run_id } };
    }
    const searchFound = toSourceRefs(found.sources as PackageSource[]);
    if (carried) found = withCarried(carried, found);
    if (found.sources.length > 0) {
      if (!(await storeSources(found))) {
        if (spec.retrieval.optional) {
          // l28 fix round 1, item 11: the callback could not resolve their markers, so
          // the tool runs without them rather than failing the run.
          sources = {};
          pkgSources = [];
        } else {
          await failRun(admin, run.run_id, "store_failed", "the sources could not be stored");
          return { status: 502, body: { error: AI_COPY.failed, code: "tool_failed", runId: run.run_id } };
        }
      }
      if (pkgSources.length > 0) report(deps.progress, run.run_id, actor.userId, sourceEvents(searchFound));
    }
  }

  const sync = spec.class === "fast";
  // A pasted text travels once, as the file; ai_runs.input keeps it for the link.
  const paste = spec.pasteAsFile && spec.files ? spec.pasteAsFile : null;
  const pkgInput = paste ? Object.fromEntries(Object.entries(checked.input).filter(([k]) => k !== paste.field)) : checked.input;
  // l21 stage D: Sayegh v2's stage texts (ai_prompts) and per-stage models ride the
  // package only — never ai_runs.input. Unreadable or empty → none sent, and the
  // workflow's own stand-ins run and say so in the lawyer's notes.
  const v2Extras = spec.id === SAYEGH_V2_TOOL ? promptsPackage(await readActivePrompts(admin, SAYEGH_V2_TOOL)) : null;
  const presentation = actor.presentation ?? answerPresentationFor(actor.userType);
  const earlier = spec.priorForPackage?.(checked.input, ctx.prior ?? []) ?? null;
  const pkg = {
    v: 1,
    run_id: run.run_id,
    tool: spec.id,
    variant: null,
    class: spec.class,
    model_tier: spec.tier,
    // Owner س٢١٩ (l16): the admin's model; n8n falls back to its own without it.
    model,
    locale: "ar",
    actor: {
      // Owner v9 (16 Dec 2026): the workflow writes for a practical reader on this word, so every
      // account that gets the practical answer carries it, whatever its own type.
      role: workflowRoleFor(actor.userType, presentation),
      practice_kind: actor.practiceKind,
      display_name: spec.sendsDisplayName ? actor.displayName : null,
    },
    input: pkgInput,
    sources: pkgSources,
    case: caseContext,
    history,
    files,
    respond: sync ? { mode: "sync" } : { mode: "async", callback_url: deps.callbackUrl },
    deadline_at: deadline.toISOString(),
    today: todayLine(deps.now?.() ?? new Date()),
    ...(searches.length ? { searches } : {}),
    ...(earlier ? { prior: withinSources(earlier, new Set(pkgSources.map((s) => s.sid))) } : {}),
    ...(v2Extras && Object.keys(v2Extras.prompts).length ? { prompts: v2Extras.prompts } : {}),
    ...(v2Extras && Object.keys(v2Extras.models).length ? { models: v2Extras.models } : {}),
  };

  report(deps.progress, run.run_id, actor.userId, [{ kind: "step", label: STEP_LABEL_AR.sent }]);
  const outcome = await deps.n8n({
    path: spec.n8nPath,
    mode: sync ? "sync" : "async",
    body: pkg,
    // The searches spent part of the fast budget (nginx cuts at 60 s); a polled run waits up to its deadline (l24).
    timeoutMs: sync
      ? fastAnswerTimeoutMs(ctx.polled === true, clock() - startedAt, deadline.getTime() - (deps.now?.() ?? new Date()).getTime())
      : 20_000,
  });

  if (outcome.kind === "failed") {
    await failRun(admin, run.run_id, outcome.code === "timeout" ? "timeout" : outcome.code, outcome.detail);
    const timedOut = outcome.code === "timeout";
    return {
      status: timedOut ? 504 : 502,
      body: { error: timedOut ? AI_COPY.timeout : AI_COPY.failed, code: timedOut ? "timeout" : "tool_failed", runId: run.run_id },
    };
  }
  if (outcome.kind === "accepted") {
    if (sync) {
      await failRun(admin, run.run_id, "bad_reply", "a fast tool answered 202");
      return { status: 502, body: { error: AI_COPY.failed, code: "tool_failed", runId: run.run_id } };
    }
    return { status: 202, body: { runId: run.run_id, status: "running", ...charged } };
  }

  // A job tool must answer 202; callN8n never returns a result for async.
  // Nothing is held for review (a stored "review" runs as "staff"; Wave 3).
  let finalResult = outcome.result;
  const needsRewrite = (value: unknown) => isPlainObject(value) && value.run_id === run.run_id &&
    value.status === "succeeded" && isPlainObject(value.output) && typeof value.output.answer === "string" &&
    needsPracticalRewrite(value.output.answer, pkgSources as PackageSource[]);
  if ((spec.id === "quick-answer" || spec.id === "floating") &&
      presentation === "practical" && needsRewrite(finalResult)) {
    // One regeneration inside this charged run; never send the copied answer back.
    const remaining = deadline.getTime() - (deps.now?.() ?? new Date()).getTime();
    const budget = Math.min(remaining - POLLED_DEADLINE_MARGIN_MS,
      ctx.polled ? FAST_TIMEOUT_MS : FAST_TIMEOUT_MS - (clock() - startedAt));
    if (budget >= 4000) {
      const retry = await deps.n8n({
        path: spec.n8nPath, mode: "sync", timeoutMs: budget,
        body: { ...pkg, input: { ...pkgInput, practical_rewrite: true } },
      }).catch(() => null);
      if (retry?.kind === "result") {
        if (isPlainObject(finalResult)) searchUsage = mergeUsage(searchUsage, sanitizeUsage(finalResult.usage));
        finalResult = retry.result;
      }
    }
    if (needsRewrite(finalResult) && isPlainObject(finalResult)) {
      finalResult = { run_id: run.run_id, status: "failed", usage: finalResult.usage, error: { code: "model_error" } };
    }
  }
  const settled = await settleRunWith(admin, { spec, runId: run.run_id, sources, input: checked.input, priorUsage: searchUsage }, finalResult);
  if (settled.kind === "succeeded") {
    const verified = verifyEvent(settled.output);
    if (verified) report(deps.progress, run.run_id, actor.userId, [verified]);
    return {
      status: 200,
      body: { runId: run.run_id, status: settled.status, output: settled.output, citations: settled.citations, ...charged },
    };
  }
  if (settled.kind === "stale") {
    return { status: 504, body: { error: AI_COPY.timeout, code: "timeout", runId: run.run_id } };
  }
  if (settled.code === "ungrounded") {
    return { status: 422, body: { error: AI_COPY.ungrounded, code: "ungrounded", runId: run.run_id } };
  }
  if (settled.code === "output_truncated") {
    return { status: 502, body: { error: AI_COPY.truncated, code: "output_truncated", runId: run.run_id } };
  }
  if (settled.code === OUTPUT_BLOCKED && spec.promptGuard) {
    // Counted like a flagged question; the log carries the question's hash, never a text.
    const asked = String(checked.input[spec.promptGuard.field] ?? "");
    await logFlagged("output", { toolId: spec.id, userId: actor.userId, rule: OUTPUT_BLOCKED, text: asked, runId: run.run_id }, deps.promptGuard, ctx.isAdmin);
    return { status: 422, body: { ...extractionRefusal(), runId: run.run_id } };
  }
  return { status: 502, body: { error: AI_COPY.failed, code: "tool_failed", runId: run.run_id } };
}

// ── the job callback ─────────────────────────────────────────────────────────

export async function callbackWith(
  admin: SupabaseClient,
  body: unknown,
  deps: { progress?: ProgressReporter; correct?: CorrectionDeps } = {},
): Promise<RouteReply> {
  if (!isPlainObject(body) || typeof body.run_id !== "string" || !UUID.test(body.run_id)) {
    return { status: 400, body: { error: "invalid run_id" } };
  }
  const runId = body.run_id;
  const { data, error } = await admin
    .from("ai_runs")
    .select("id, user_id, tool, status, class, source_ids, input, usage, file_ids, conversation_id, deadline_at")
    .eq("id", runId)
    .maybeSingle();
  if (error) {
    console.error("[ai/callback] run read failed:", runId, error.code, error.message);
    return { status: 503, body: { error: "unavailable" } };
  }
  const run = data as
    | { id: string; user_id: string; tool: string; status: string; class: string; source_ids: unknown; input: unknown; file_ids?: unknown; usage?: unknown; conversation_id?: unknown; deadline_at?: unknown }
    | null;
  if (!run) return { status: 404, body: { error: "unknown run" } };

  if (body.status === "progress") {
    if (typeof body.step !== "string" || !PROGRESS_STEPS.has(body.step)) {
      return { status: 400, body: { error: "invalid step" } };
    }
    await admin.from("ai_runs").update({ progress_step: body.step }).eq("id", runId).eq("status", "running");
    // n8n may add a line of its own (E6); a post that arrives after the run ended
    // adds nothing to a finished run's screen. Either side may be the older one: an
    // old n8n sends neither field, and an old app ignores both.
    if (run.status === "running") {
      const label = cleanLabel(body.detail) ?? STEP_LABEL_AR[body.step as keyof typeof STEP_LABEL_AR];
      report(deps.progress, runId, run.user_id, [{ kind: body.kind === "note" ? "note" : "step", label }]);
      // l21 stage D (TC-28): Sayegh v2 posts each finished stage (stage_done). It is
      // the memo before the purity gate, so it is kept server-side only
      // (ai_run_stages, 20261220_50) and the screen gets one Arabic line, never
      // the text. A repeated post keeps the first; a store failure never fails the run.
      const done = run.tool === SAYEGH_V2_TOOL ? stageDoneOf(body.stage_done) : null;
      if (done) {
        try {
          const { error: stageError } = await admin
            .from("ai_run_stages")
            .insert({ run_id: runId, stage: done.stage, skipped: done.skipped, output: done.output });
          if (stageError && stageError.code !== "23505") {
            console.error("[ai/callback] storing a stage failed:", runId, done.stage, stageError.code);
          }
        } catch (err) {
          console.error("[ai/callback] storing a stage threw:", runId, done.stage, errorName(err));
        }
        report(deps.progress, runId, run.user_id, [{ kind: "note", label: stageDoneLineAr(done) }]);
      }
    }
    return { status: 200, body: { ok: true } };
  }

  // Already final: answer 200 so n8n stops retrying; nothing changes.
  if (run.status !== "running") return { status: 200, body: { ok: true, final: run.status } };
  const tool = getAiTool(run.tool);
  if (!tool || run.class !== "job") {
    await failRun(admin, runId, "bad_reply", "a callback for a tool that does not call back");
    return { status: 200, body: { ok: true, final: "failed" } };
  }

  // No run is held for review until Wave 3's money-safe gate: a job started
  // while its tool was stored as "review" settles as succeeded and is shown.
  const sources = (isPlainObject(run.source_ids) ? run.source_ids : {}) as SourceMap;
  const input = (isPlainObject(run.input) ? run.input : {}) as Record<string, unknown>;
  const spec = tool.variant?.(input) ?? tool;
  // Owner ١٥٦ (l13): the search writer's tokens stored at dispatch join the job's own.
  const files = (spec.id === "brief-check" || DOCUMENT_TOOLS.has(spec.id)) && Array.isArray(run.file_ids)
    ? { userId: run.user_id, ids: run.file_ids.filter((id): id is string => typeof id === "string").slice(0, spec.files?.max) }
    : undefined;
  const correction = deps.correct;
  const correct: Parameters<typeof settleRunWith>[1]["correct"] = correction && (async (refused) => {
    const sent = await sendCorrection(admin, correction, spec, run, input, { ...refused, model: await readAiModel(admin) });
    if (sent === "sent") report(deps.progress, runId, run.user_id, [{ kind: "note", label: correctionLabelAr(refused) }]);
    return sent;
  });
  const settled = await settleRunWith(admin, { spec, runId, sources, input, files, priorUsage: run.usage ?? null, correct }, body);
  if (settled.kind === "succeeded") {
    const verified = verifyEvent(settled.output);
    if (verified) report(deps.progress, runId, run.user_id, [verified]);
  }
  return { status: 200, body: { ok: true, final: settled.kind === "succeeded" ? settled.status : settled.kind } };
}
