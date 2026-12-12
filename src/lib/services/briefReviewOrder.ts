/**
 * briefReviewOrder.ts — «مراجعة وتدقيق مذكرة», the team order that was.
 *
 * Owner decision (registry Q77, answered 28 Sep) made the memo review a
 * service the TEAM performed: the client uploaded the memo, named the client's
 * capacity (صفة الموكل) and picked a gaps report or a full revision, and the
 * page POSTed it to /api/v1/service-requests as an `ai_draft` order in the
 * `ai_workspace` queue, told apart by `metadata.service === "brief_review"`.
 *
 * Owner package v3 («مراجع المذكرات AI وفق قرار المالك»): the memo review is
 * the AI review only — the brief-check run on /ai/draft?tab=review. The form's
 * builder is gone, and the route refuses a NEW order (briefReviewOrderRefusal,
 * 410). What stays is what the existing orders' readers use: the service id
 * and its labels (isBriefReviewOrder — every type-keyed label map must ask it
 * first, or the order reads «صياغة مذكرة»), the client roles and the two
 * scopes as stored, the server check of an old order's shape, and the memo
 * picker rule the AI review's tab still uses.
 *
 * INTAKE VALUES WERE STORED IN ARABIC, not as machine ids: the order page and
 * the admin brief render intake through intakeValues.ts, whose `reviewScope`
 * key reads «المطلوب».
 *
 * Pure: no I/O, no clock, no React — `node --test` loads it directly.
 */

import { documentIdStr, isRecord, str } from "./orderIntake.ts";

export const BRIEF_REVIEW_SERVICE = "brief_review" as const;
export const BRIEF_REVIEW_TITLE_AR = "مراجعة وتدقيق مذكرة";
/** The short form for badges and list chips (admin queue, request lists). */
export const BRIEF_REVIEW_SHORT_LABEL_AR = "مراجعة مذكرة";

// ─── Picker vocabularies ─────────────────────────────────────────────────────

export type BriefClientRoleId = "plaintiff" | "defendant" | "appellant" | "appellee" | "other";

export const BRIEF_CLIENT_ROLES: readonly { id: BriefClientRoleId; label: string }[] = [
  { id: "plaintiff", label: "مدعٍ" },
  { id: "defendant", label: "مدعى عليه" },
  { id: "appellant", label: "مستأنِف" },
  { id: "appellee", label: "مستأنَف ضده" },
  { id: "other", label: "أخرى" },
];

export type BriefReviewScopeId = "gaps_report" | "full_revision";

/**
 * `short` is the order TITLE. It deliberately leaves out the service name:
 * the admin brief's heading is `# ${serviceTitleAr} — ${title}`
 * (orderPrompt.ts) and the order page prints serviceTitleAr under the title,
 * so repeating «مراجعة وتدقيق مذكرة» in the title printed it twice — the
 * other wizards' titles omit it for the same reason.
 */
export const BRIEF_REVIEW_SCOPES: readonly { id: BriefReviewScopeId; label: string; short: string }[] = [
  {
    id: "gaps_report",
    label: "تقرير بالثغرات في الأسانيد والتسلسل والدفوع والطلبات والوقائع",
    short: "تقرير بثغرات المذكرة",
  },
  {
    id: "full_revision",
    label: "مراجعة المذكرة وتنقيحها كاملة",
    short: "تنقيح المذكرة كاملة",
  },
];

// ─── Limits ──────────────────────────────────────────────────────────────────

export const MAX_ROLE_OTHER_LENGTH = 100;
export const MAX_COURT_LENGTH = 150;
export const MAX_CASE_TYPE_LENGTH = 150;
export const MAX_NOTES_LENGTH = 2000;

/**
 * The memo must be a document (PDF or Word), not a photograph: the platform-wide
 * rule (fileValidation.ts) also admits images, so this narrower rule applies on
 * top of it. The AI review then reads what its flag allows (isAiReadable).
 */
export const MEMO_FILE_EXTENSIONS = ["pdf", "doc", "docx"] as const;
export const MEMO_FILE_ACCEPT = ".pdf,.doc,.docx";

/** Arabic refusal for a file that is not PDF/Word, or null when it is. */
export function memoFileRejection(fileName: string): string | null {
  const dot = fileName.lastIndexOf(".");
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  if (!(MEMO_FILE_EXTENSIONS as readonly string[]).includes(ext)) {
    return "المذكرة يجب أن تكون ملف PDF أو Word.";
  }
  return null;
}

// ─── No new order (owner package v3, memo review) ────────────────────────────

/**
 * «مراجع المذكرات AI وفق قرار المالك»: the memo review is the AI review only
 * (the brief-check run on /ai/draft?tab=review). POST /api/v1/service-requests
 * calls this right after its shape check and answers a NEW order that names
 * `brief_review` — in `metadata.service` or `metadata.intake.service`, the two
 * places checkOrderIntake reads, or in `metadata.serviceType`, the services
 * wizard's key (servicesWizardRequest.ts; its «مراجعة مذكرة» option is gone) —
 * with 410 and this message, before anything is read, charged or written.
 * Only that exact value: every other service type passes. The orders that exist are untouched: reading
 * them, the admin queue, status changes and delivery go through other routes.
 */
export const BRIEF_REVIEW_AI_ONLY_CODE = "brief_review_ai_only" as const;
export const BRIEF_REVIEW_AI_ONLY_AR =
  "تتم مراجعة المذكرات الآن بالذكاء الاصطناعي، ولا تُرسل إلى فريق نظامي — راجع مذكرتك من «الصائغ القانوني»، تبويب «مراجعة وفحص ثغرات مذكرة PDF».";

export function briefReviewOrderRefusal(
  metadata: unknown,
): { status: 410; body: { error: string; code: typeof BRIEF_REVIEW_AI_ONLY_CODE } } | null {
  if (!isRecord(metadata)) return null;
  const intake = metadata.intake;
  const named =
    metadata.service === BRIEF_REVIEW_SERVICE ||
    (isRecord(intake) && intake.service === BRIEF_REVIEW_SERVICE) ||
    metadata.serviceType === BRIEF_REVIEW_SERVICE;
  return named ? { status: 410, body: { error: BRIEF_REVIEW_AI_ONLY_AR, code: BRIEF_REVIEW_AI_ONLY_CODE } } : null;
}

// ─── Who may place one (l28 item F) ──────────────────────────────────────────

/**
 * l28 item F (owner ٩): the page that placed a memo review, /ai/brief-check, was
 * the lawyer's and the firm's at the edge (owner ٤١٧ / ٤٤٣; routeAccess.ts reads
 * profiles.user_type, and the admin passes every rule). It is a tab of /ai/draft
 * now, which every account opens, so the order route holds the same rule itself;
 * a consultant is refused there too (Art. 18, assertCourtPractice).
 */
export const BRIEF_REVIEW_ORDER_ACCOUNT_TYPES: readonly string[] = ["lawyer", "firm", "admin"];
export const BRIEF_REVIEW_ROLE_REFUSAL_AR = "مراجعة وتدقيق المذكرات للمحامين ومكاتب المحاماة المرخّصة.";
/** The profile could not be read: the order is refused, never assumed allowed. */
export const BRIEF_REVIEW_ACCOUNT_UNREAD_AR = "تعذّر التحقق من نوع حسابك — حاول مجدداً بعد قليل.";

export function briefReviewOrderAllowed(userType: string | null | undefined): boolean {
  return typeof userType === "string" && BRIEF_REVIEW_ORDER_ACCOUNT_TYPES.includes(userType);
}

// ─── Reading an order back ───────────────────────────────────────────────────

/** True when an order's metadata says it is a memo review. */
export function isBriefReviewOrder(metadata: unknown): boolean {
  return isRecord(metadata) && metadata.service === BRIEF_REVIEW_SERVICE;
}

// ─── Server-side check (review of 2026-09-29) ───────────────────────────────

/**
 * The POST route stores `metadata` as sent, and intakeGuard lets an unknown
 * `metadata.service` through — so without this a direct POST could create a
 * memo review with no memo and no scope, an order the team cannot work.
 * intakeGuard.checkOrderIntake calls this for every request that names
 * `brief_review`, in `metadata.service` or in `metadata.intake.service`.
 * It re-checks what the old team form wrote: the client's capacity, one of
 * the two scopes (stored as its Arabic label), and ≥ 1 attached file. Since
 * owner package v3 the service-requests route refuses such an order before
 * this runs (briefReviewOrderRefusal); the check stays for any other caller
 * of checkOrderIntake.
 */
export function validateBriefReviewMetadata(metadata: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(metadata)) return ["بيانات طلب المراجعة غير صالحة"];
  const intake = metadata.intake;
  if (!isRecord(intake) || intake.service !== BRIEF_REVIEW_SERVICE) {
    return ["بيانات طلب المراجعة غير مكتملة"];
  }
  const role = str(intake.clientRole);
  if (!role) errors.push("اختر صفة الموكل");
  else if (role.length > MAX_ROLE_OTHER_LENGTH + 20) errors.push("صفة الموكل طويلة جداً");
  const scope = str(intake.reviewScope);
  if (!BRIEF_REVIEW_SCOPES.some((s) => s.label === scope)) errors.push("اختر المطلوب: تقرير بالثغرات أو تنقيح كامل");
  const files = Array.isArray(metadata.attachments) ? metadata.attachments : [];
  if (!files.some((f) => isRecord(f) && documentIdStr(f.documentId) !== "")) {
    errors.push("ارفع المذكرة المراد مراجعتها");
  }
  return errors;
}
