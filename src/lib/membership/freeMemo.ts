/**
 * freeMemo.ts — the LAWYER30 v4 free memo (owner package v4.5, 1 Dec 2026:
 * file 03 §2–§5, file 00 §2, TC-10..TC-13; batch l21 «memo»).
 *
 * The rule in one place:
 *   - redeeming LAWYER30 gives a NON-FOUNDER verified advocate ONE credit on
 *     the founder package's table (membership_credits: drafting_work, total
 *     1, 30 days, source 'lawyer30_offer_v4') — SQL 20261220_20, inside
 *     redeem_verified_lawyer_trial_coupon;
 *   - the credit pays for ANY of the owner's SEVEN kinds (file 03 §2:
 *     «الأنواع السبعة» — صحيفة دعوى، مذكرة جوابية/رد، مذكرة تكميلية، مذكرة
 *     ختامية، استئناف، نقض، التماس إعادة نظر; l21 fixer: the rejoinder is a
 *     founder kind only, not a free memo), with no price difference to him;
 *     the estimate (200 / 500 / 800 / 1,500 points) is kept for the CFO;
 *   - the team writes it: /ai/draft?use=free-memo → POST
 *     /api/v1/ai/free-memo → free_memo_request_create (status
 *     pending_manual_fulfillment, campaign_code LAWYER30). The automatic path
 *     (الصائغ القانوني spends the credit) is NOT built in this code
 *     (FREE_MEMO_AUTO_PATH_BUILT = false, l21 fixer review M3): whatever
 *     platform_settings.sayegh_v2_enabled says, the page stays manual and no
 *     points are ever charged for the free memo. The sayegh branch's stage D
 *     turns it on (code + SQL together);
 *   - the request's status belongs to the team (SQL trg_01): a session never
 *     changes it; a request the TEAM cancels before delivery gives the
 *     credit back once. l23 (owner س٨): the lawyer may cancel it HIMSELF
 *     through ONE server function (free_memo_self_cancel, 20261223_30) —
 *     only while it is pending_manual_fulfillment, unassigned and
 *     undelivered, and only once per credit (FREE_MEMO_SELF_CANCEL_LIMIT);
 *     POST /api/v1/ai/free-memo/cancel, «إلغاء الطلب» on the order page;
 *   - the day-3 popup: days 3..14 after the credit, unused, no request, at
 *     most every 48 h after «لاحقاً», never after «لا تذكرني», never after
 *     the LAWYER30 «إيقاف العروض» (the redemption's followups_stopped_at).
 *
 * Customer text never names the internal path (owner file 03 §6): no
 * «يدوي», «المراجعة التشغيلية», «الصائغ v2», lib-m1 or n8n — the request is
 * «صياغة ومراجعة محكّمة وفق منهجية الصائغ القانوني وباعتماد المحامي».
 *
 * Pure: relative, type-only imports, so `node --test` loads it.
 */
import { DRAFT_KINDS, type DraftKindId, isDraftKind } from "../ai/draftKinds.ts";
import { toArabicDigits } from "../services/arabicCount.ts";

export const FREE_MEMO_SOURCE = "lawyer30_offer_v4";
export const FREE_MEMO_CAMPAIGN_CODE = "LAWYER30";
export const FREE_MEMO_STATUS = "pending_manual_fulfillment";
/** The CTA every page links to (landing, popup, WhatsApp). */
export const FREE_MEMO_HREF = "/ai/draft?use=free-memo";
export const FREE_MEMO_USE_PARAM = "free-memo";
export const FREE_MEMO_ENDPOINT = "/api/v1/ai/free-memo";
export const FREE_MEMO_NUDGE_ENDPOINT = "/api/v1/ai/free-memo/nudge";
/** The WhatsApp template the day-3 nudge asks n8n to send (owner file 03 §4). */
export const FREE_MEMO_DAY3_TEMPLATE = "nezamy_lib30_day3_free_memo_v1";

/**
 * The owner's seven kinds (file 03 §2, «الأنواع السبعة»), in his order and
 * with his names — the ONE list the memo flow, the landing pages, the popup
 * and the admin screen read (l21 fixer). The rejoinder (تعقيب) is not one.
 */
export const FREE_MEMO_KIND_LABELS_AR: Readonly<Partial<Record<DraftKindId, string>>> = Object.freeze({
  claim: "صحيفة دعوى",
  reply: "مذكرة جوابية/رد",
  supplementary: "مذكرة تكميلية",
  closing: "مذكرة ختامية",
  appeal: "استئناف",
  cassation: "نقض",
  petition: "التماس إعادة نظر",
});

/** The kinds the free memo pays for — the owner's seven, in his order. */
export const FREE_MEMO_KINDS: readonly DraftKindId[] = Object.freeze(
  Object.keys(FREE_MEMO_KIND_LABELS_AR) as DraftKindId[],
);

/** The owner's name of a free-memo kind; the drafter's label for anything else. */
export function freeMemoKindLabel(kind: DraftKindId): string {
  return FREE_MEMO_KIND_LABELS_AR[kind] ?? DRAFT_KINDS[kind].label;
}

/** «٢٠٠» — grouped Arabic digits. */
function groupedAr(n: number): string {
  return toArabicDigits(String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "٬"));
}

/** The seven kinds' price range from the drafter's code prices: «٢٠٠–١٬٥٠٠». */
export function freeMemoRangeAr(): string {
  const prices = FREE_MEMO_KINDS.map((k) => DRAFT_KINDS[k].price);
  return `${groupedAr(Math.min(...prices))}–${groupedAr(Math.max(...prices))}`;
}

/**
 * The automatic path (الصائغ القانوني spends the free memo credit) is not in
 * this code: false keeps /ai/draft?use=free-memo on the team's request even
 * when sayegh_v2_enabled is true, so the switch can never charge a lawyer for
 * his free memo. The sayegh branch's stage D sets it with its credit run.
 */
export const FREE_MEMO_AUTO_PATH_BUILT = false;

export function isFreeMemoKind(v: unknown): v is DraftKindId {
  return isDraftKind(v) && (FREE_MEMO_KINDS as readonly string[]).includes(v);
}

// ── customer copy (no internal terms) ───────────────────────────────────────

export const FREE_MEMO_TITLE_AR = "مذكرتك القانونية المجانية";
export const FREE_MEMO_METHOD_AR = "صياغة ومراجعة محكّمة وفق منهجية الصائغ القانوني وباعتماد المحامي";
export const FREE_MEMO_BANNER_AR =
  "تستخدم الآن مذكرتك المجانية من عرض المكتبة: اختر أي نوع من المذكرات وأكمل البيانات، ولن تُخصم منك أي نقاط.";
export const FREE_MEMO_SUBMIT_AR = "أرسل مذكرتي المجانية";
export const FREE_MEMO_SENT_AR = "استلمنا طلب مذكرتك المجانية، وسنُعلمك فور جاهزيتها.";
export const FREE_MEMO_NONE_AR =
  "لا يوجد في حسابك رصيد مذكرة مجانية. يُمنح مع تفعيل عرض المكتبة للمحامي المرخّص، مرة واحدة لكل محامٍ.";
export const FREE_MEMO_USED_AR = "استخدمت مذكرتك المجانية من قبل؛ يمكنك متابعة طلبك من صفحة طلباتك.";
export const FREE_MEMO_EXPIRED_AR = "انتهت مدة مذكرتك المجانية (٣٠ يوماً من تفعيل العرض).";
export const FREE_MEMO_KIND_AR =
  "اختر نوع المذكرة من الأنواع السبعة: صحيفة دعوى، أو مذكرة جوابية/رد، أو مذكرة تكميلية، أو مذكرة ختامية، أو استئناف، أو نقض، أو التماس إعادة نظر.";
export const FREE_MEMO_ARTICLE18_AR =
  "المذكرة المجانية للمحامي المرخّص الممارس فقط التزاماً بالمادة ١٨ من نظام المحاماة السعودي.";
export const FREE_MEMO_UNAVAILABLE_AR = "تعذّر إرسال طلب المذكرة المجانية الآن، حاول مرة أخرى بعد قليل.";
/** The licence is no longer verified (l21 fixer, review L5). */
export const FREE_MEMO_LICENCE_AR = "تُستخدم المذكرة المجانية بعد توثيق رخصة المحاماة؛ رخصتك غير موثّقة حالياً.";
/**
 * The requester asked to cancel his free memo request through the generic
 * PATCH (l21 fixer, review H1). l23 (owner س٨): his own cancel is the
 * order page's «إلغاء الطلب» (once, before the team starts); otherwise support.
 */
export const FREE_MEMO_CANCEL_BY_TEAM_AR =
  "يُلغى طلب المذكرة المجانية من زر «إلغاء الطلب» في صفحة الطلب، مرة واحدة وقبل أن يبدأ فريق نظامي العمل عليه؛ وفيما عدا ذلك تواصل معنا عبر الدعم.";

/** A service request opened by free_memo_request_create (metadata.free_memo = true). */
export function isFreeMemoRequest(metadata: unknown): boolean {
  return !!metadata && typeof metadata === "object" && !Array.isArray(metadata)
    && (metadata as Record<string, unknown>).free_memo === true;
}
/** The switch is on: the drafter itself writes the memo with the credit. */
export const FREE_MEMO_AUTO_AR = "مذكرتك المجانية تُكتب الآن مباشرة عبر الصائغ القانوني في الخطوة التالية.";

/** The customer's label of the new status (never «يدوي»). */
export const FREE_MEMO_STATUS_LABEL_AR = "قيد الإعداد";

// ── the SQL answer → the route's reply ──────────────────────────────────────

export type FreeMemoReply =
  | { status: 201 | 200; body: { data: { id: string; kind: string; href: string; replayed: boolean } } }
  | { status: 400 | 403 | 409 | 503; body: { error: string; code: string } };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isRequestUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** free_memo_request_create's jsonb → the HTTP reply. Anything unexpected is a 503 (never a guess). */
export function freeMemoReplyFromAnswer(data: unknown): FreeMemoReply {
  const fail = (status: 400 | 403 | 409 | 503, error: string, code: string): FreeMemoReply => ({ status, body: { error, code } });
  if (!data || typeof data !== "object" || Array.isArray(data)) return fail(503, FREE_MEMO_UNAVAILABLE_AR, "free_memo_unavailable");
  const a = data as Record<string, unknown>;
  if (a.ok === true) {
    const id = a.request_id;
    const kind = a.kind;
    if (!isRequestUuid(id) || !isFreeMemoKind(kind)) return fail(503, FREE_MEMO_UNAVAILABLE_AR, "free_memo_unavailable");
    const replayed = a.replayed === true;
    return { status: replayed ? 200 : 201, body: { data: { id, kind, href: `/ai/orders/${id}`, replayed } } };
  }
  switch (a.error) {
    case "no_credit":
      if (a.reason === "used") return fail(409, FREE_MEMO_USED_AR, "free_memo_used");
      if (a.reason === "expired") return fail(409, FREE_MEMO_EXPIRED_AR, "free_memo_expired");
      return fail(403, FREE_MEMO_NONE_AR, "free_memo_none");
    case "invalid_kind":
      return fail(400, FREE_MEMO_KIND_AR, "free_memo_kind");
    case "invalid_title":
      return fail(400, FREE_MEMO_KIND_AR, "free_memo_kind");
    case "not_advocate_lawyer":
      return fail(403, FREE_MEMO_ARTICLE18_AR, "free_memo_article18");
    case "licence_not_verified":
      return fail(403, FREE_MEMO_LICENCE_AR, "free_memo_licence");
    case "auto_mode":
      // Only the sayegh stage D answers it (SQL). Without the code's automatic
      // path this build never sends the page to a run that could charge.
      return FREE_MEMO_AUTO_PATH_BUILT
        ? fail(409, FREE_MEMO_AUTO_AR, "free_memo_auto_mode")
        : fail(503, FREE_MEMO_UNAVAILABLE_AR, "free_memo_unavailable");
    case "request_id_taken":
      return fail(409, FREE_MEMO_UNAVAILABLE_AR, "free_memo_request_id");
    default:
      return fail(503, FREE_MEMO_UNAVAILABLE_AR, "free_memo_unavailable");
  }
}

/** The request's title, built by the server from the kind (never the client's text). */
export function freeMemoTitle(kind: DraftKindId, legalBranch: unknown): string {
  const branch = typeof legalBranch === "string" && legalBranch.trim() ? legalBranch.trim().slice(0, 80) : "عام";
  return `${freeMemoKindLabel(kind)} — ${branch}`;
}

// ── the lawyer's own cancel (l23, owner س٨; SQL 20261223_30) ───────────────

/**
 * «يُردّ رصيد المذكرة مرة واحدة فقط (self_cancel_limit = 1)»: the lawyer
 * cancels his free-memo request himself at most once per credit (one credit
 * per lawyer, ever). The SQL function holds the same constant (v_limit) and
 * the durable count (membership_credits.self_cancel_count).
 */
export const FREE_MEMO_SELF_CANCEL_LIMIT = 1;
export const FREE_MEMO_CANCEL_ENDPOINT = "/api/v1/ai/free-memo/cancel";

export const FREE_MEMO_SELF_CANCEL_BUTTON_AR = "إلغاء الطلب";
export const FREE_MEMO_SELF_CANCEL_NOTE_AR =
  "يمكنك إلغاء طلب مذكرتك المجانية بنفسك مرة واحدة فقط، ما دام فريق نظامي لم يبدأ العمل عليه، وتعود إليك المذكرة لتطلبها من جديد.";
export const FREE_MEMO_SELF_CANCEL_TITLE_AR = "إلغاء طلب المذكرة المجانية؟";
export const FREE_MEMO_SELF_CANCEL_CONFIRM_AR = "نعم، ألغِ الطلب";
export const FREE_MEMO_SELF_CANCEL_BACK_AR = "تراجع";
export const FREE_MEMO_SELF_CANCEL_STARTED_AR =
  "بدأ فريق نظامي العمل على طلبك، فلم يعد إلغاؤه متاحاً من صفحة الطلب؛ ويمكنك التواصل معنا عبر الدعم.";
export const FREE_MEMO_SELF_CANCEL_ONCE_AR =
  "سبق أن ألغيت طلب مذكرتك المجانية مرة، والإلغاء بنفسك متاح مرة واحدة فقط؛ ويسعد فريق نظامي بمساعدتك عبر الدعم.";
export const FREE_MEMO_SELF_CANCEL_CANCELLED_AR = "هذا الطلب ملغى بالفعل.";
export const FREE_MEMO_SELF_CANCEL_NOT_FOUND_AR = "لم نجد طلب مذكرة مجانية بهذا الرقم في حسابك.";
export const FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR = "تعذّر إلغاء الطلب الآن، حاول مرة أخرى بعد قليل.";
/** The order page's cancelled panel for a free memo cancelled before delivery. */
export const FREE_MEMO_SELF_CANCEL_DONE_AR = "عادت مذكرتك المجانية إلى رصيدك، ويمكنك طلبها من جديد ما دامت مدتها سارية.";
export const FREE_MEMO_SELF_CANCEL_AGAIN_AR = "اطلب مذكرتك المجانية من جديد";

/** The dialog's body: once only, the memo comes back, and the end date (or that it has passed). */
export function freeMemoSelfCancelBodyAr(endsAt: string | null, now: Date): string {
  const once = "يمكنك إلغاء الطلب بنفسك مرة واحدة فقط؛ وأي إلغاء بعدها يكون عبر الدعم.";
  const end = ms(endsAt);
  if (end !== null && end <= now.getTime()) {
    return `سيُلغى طلبك، لكن مدة مذكرتك المجانية انتهت، فلن تتمكن من طلبها من جديد بعد الإلغاء. ${once}`;
  }
  const date = end === null ? "" : ` قبل ${dateAr(end)}`;
  return `سيُلغى طلبك وتعود إليك مذكرتك المجانية لتطلبها من جديد${date}. ${once}`;
}

/** «١٥ ديسمبر ٢٠٢٦» — the Gregorian day in Riyadh, Arabic digits. */
function dateAr(t: number): string {
  const months = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  const d = new Date(t + 3 * 3_600_000); // Asia/Riyadh is UTC+3 all year
  return `${toArabicDigits(d.getUTCDate())} ${months[d.getUTCMonth()]} ${toArabicDigits(d.getUTCFullYear())}`;
}

/**
 * Whether the order page should ASK the server about a self-cancel at all: a
 * free memo, still pending_manual_fulfillment, unassigned, undelivered. The
 * server (free_memo_self_cancel, check-only) decides; this only spares the
 * request on every other order.
 */
export function freeMemoSelfCancelCandidate(order: {
  status?: unknown;
  assigned_to?: unknown;
  metadata?: unknown;
} | null | undefined): boolean {
  if (!order || !isFreeMemoRequest(order.metadata)) return false;
  if (order.status !== FREE_MEMO_STATUS || order.assigned_to) return false;
  const deliverable = (order.metadata as Record<string, unknown>).deliverable;
  const deliveredAt = deliverable && typeof deliverable === "object" && !Array.isArray(deliverable)
    ? (deliverable as Record<string, unknown>).deliveredAt
    : undefined;
  return !(typeof deliveredAt === "string" && deliveredAt.trim());
}

export type FreeMemoSelfCancelRefusal = { error: string; code: string };

export type FreeMemoSelfCancelReply =
  | { status: 200; body: { data: { id: string; replayed: boolean; endsAt: string | null } } }
  | { status: 404 | 409 | 503; body: FreeMemoSelfCancelRefusal };

function selfCancelRefusal(a: Record<string, unknown>): { status: 404 | 409 | 503; body: FreeMemoSelfCancelRefusal } {
  const fail = (status: 404 | 409 | 503, error: string, code: string) => ({ status, body: { error, code } });
  switch (a.error) {
    case "not_found":
      return fail(404, FREE_MEMO_SELF_CANCEL_NOT_FOUND_AR, "free_memo_cancel_not_found");
    case "not_cancellable":
      return a.reason === "cancelled"
        ? fail(409, FREE_MEMO_SELF_CANCEL_CANCELLED_AR, "free_memo_cancel_cancelled")
        : fail(409, FREE_MEMO_SELF_CANCEL_STARTED_AR, "free_memo_cancel_started");
    case "already_self_cancelled":
      return fail(409, FREE_MEMO_SELF_CANCEL_ONCE_AR, "free_memo_cancel_once");
    default:
      return fail(503, FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR, "free_memo_cancel_unavailable");
  }
}

/** free_memo_self_cancel's jsonb (a write) → the HTTP reply. Anything unexpected is a 503. */
export function freeMemoSelfCancelReplyFromAnswer(data: unknown): FreeMemoSelfCancelReply {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { status: 503, body: { error: FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR, code: "free_memo_cancel_unavailable" } };
  }
  const a = data as Record<string, unknown>;
  if (a.ok === true && a.check_only !== true && isRequestUuid(a.request_id)) {
    return {
      status: 200,
      body: {
        data: {
          id: a.request_id,
          replayed: a.replayed === true,
          endsAt: typeof a.credit_ends_at === "string" ? a.credit_ends_at : null,
        },
      },
    };
  }
  if (a.ok === true) {
    return { status: 503, body: { error: FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR, code: "free_memo_cancel_unavailable" } };
  }
  return selfCancelRefusal(a);
}

/** GET …/free-memo/cancel: may this lawyer cancel this request himself now? */
export interface FreeMemoSelfCancelCheck {
  allowed: boolean;
  /** The refusal's code when not allowed (free_memo_cancel_started | _once | _cancelled). */
  code: string | null;
  /** The refusal's Arabic sentence when not allowed. */
  reason: string | null;
  endsAt: string | null;
  limit: number;
}

/** free_memo_self_cancel's jsonb (check-only) → the GET reply. */
export function freeMemoSelfCancelCheckFromAnswer(data: unknown):
  | { status: 200; body: FreeMemoSelfCancelCheck }
  | { status: 404 | 503; body: FreeMemoSelfCancelRefusal } {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { status: 503, body: { error: FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR, code: "free_memo_cancel_unavailable" } };
  }
  const a = data as Record<string, unknown>;
  if (a.ok === true && a.check_only === true) {
    return {
      status: 200,
      body: {
        allowed: true,
        code: null,
        reason: null,
        endsAt: typeof a.credit_ends_at === "string" ? a.credit_ends_at : null,
        limit: FREE_MEMO_SELF_CANCEL_LIMIT,
      },
    };
  }
  if (a.ok === true) {
    return { status: 503, body: { error: FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR, code: "free_memo_cancel_unavailable" } };
  }
  const refusal = selfCancelRefusal(a);
  if (refusal.status === 409) {
    return {
      status: 200,
      body: { allowed: false, code: refusal.body.code, reason: refusal.body.error, endsAt: null, limit: FREE_MEMO_SELF_CANCEL_LIMIT },
    };
  }
  return { status: refusal.status, body: refusal.body };
}

/** Parse the GET reply on the page; null (no button) on anything malformed. */
export function parseFreeMemoSelfCancelCheck(body: unknown): FreeMemoSelfCancelCheck | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.allowed !== "boolean") return null;
  return {
    allowed: b.allowed,
    code: typeof b.code === "string" ? b.code : null,
    reason: typeof b.reason === "string" ? b.reason : null,
    endsAt: typeof b.endsAt === "string" ? b.endsAt : null,
    limit: typeof b.limit === "number" ? b.limit : FREE_MEMO_SELF_CANCEL_LIMIT,
  };
}

// ── the lawyer's standing (GET /api/v1/ai/free-memo) ───────────────────────

export interface FreeMemoCreditRow {
  id: string;
  total: number;
  remaining: number;
  ends_at: string;
  created_at: string;
}

export interface FreeMemoUseRow {
  request_id: string;
  kind: string;
  used_at: string;
  restored_at: string | null;
}

export interface FreeMemoNudgeRow {
  popup_dismissed_at: string | null;
  popup_never_at: string | null;
}

export type FreeMemoState = "none" | "available" | "requested" | "used" | "expired";

export interface FreeMemoView {
  state: FreeMemoState;
  mode: "manual" | "auto";
  endsAt: string | null;
  /** The open request's order page, when one exists. */
  requestHref: string | null;
  /** The day-3 popup is due now. */
  popupDue: boolean;
}

const DAY_MS = 86_400_000;
/** The popup's window: from day 3 to day 14 after the credit (owner file 03 §4). */
export const FREE_MEMO_POPUP_FROM_DAYS = 3;
export const FREE_MEMO_POPUP_UNTIL_DAYS = 14;
/** «لاحقاً» hides it for 48 hours. */
export const FREE_MEMO_POPUP_SNOOZE_MS = 48 * 3_600_000;

function ms(v: string | null | undefined): number | null {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/**
 * The day-3 popup is due: an unused, unexpired credit; no open request;
 * days 3..14 since the credit; never after «لا تذكرني»; 48 h after «لاحقاً».
 * Day 3 counts from the credit: ≥ 48 h after it (the start of the third day).
 */
export function freeMemoPopupDue(input: {
  credit: Pick<FreeMemoCreditRow, "remaining" | "ends_at" | "created_at"> | null;
  openRequest: boolean;
  nudge: FreeMemoNudgeRow | null;
  now: Date;
  /** The lawyer stopped the LAWYER30 offers («إيقاف العروض»: followups_stopped_at set). */
  offersStopped?: boolean;
  /**
   * l28 (fix round 1, review M4): the credit came with a PAID /laws-offer order
   * (he has no LAWYER30 redemption). The popup speaks of LAWYER30 and no
   * paid-stage copy exists yet, so a payer gets none.
   */
  payer?: boolean;
}): boolean {
  const { credit, nudge, now } = input;
  if (!credit || input.openRequest || credit.remaining < 1 || input.offersStopped === true || input.payer === true) return false;
  const t = now.getTime();
  const created = ms(credit.created_at);
  const ends = ms(credit.ends_at);
  if (created === null || ends === null || ends <= t) return false;
  const age = t - created;
  if (age < (FREE_MEMO_POPUP_FROM_DAYS - 1) * DAY_MS || age >= FREE_MEMO_POPUP_UNTIL_DAYS * DAY_MS) return false;
  if (nudge?.popup_never_at) return false;
  const dismissed = ms(nudge?.popup_dismissed_at ?? null);
  if (dismissed !== null && t - dismissed < FREE_MEMO_POPUP_SNOOZE_MS) return false;
  return true;
}

/** The lawyer's free memo as the page and the popup read it. */
export function freeMemoView(input: {
  credit: FreeMemoCreditRow | null;
  uses: readonly FreeMemoUseRow[];
  nudge: FreeMemoNudgeRow | null;
  autoMode: boolean;
  now: Date;
  /** «إيقاف العروض» on his LAWYER30 redemption: no popup. */
  offersStopped?: boolean;
  /** l28 (review M4): a payer's credit (no LAWYER30 redemption): no popup; the memo itself is unchanged. */
  payer?: boolean;
}): FreeMemoView {
  const { credit, now } = input;
  // l21 fixer (M3): «auto» only when this code has the automatic path
  const mode = input.autoMode && FREE_MEMO_AUTO_PATH_BUILT ? "auto" : "manual";
  const open = input.uses.find((u) => !u.restored_at) ?? null;
  const requestHref = open && isRequestUuid(open.request_id) ? `/ai/orders/${open.request_id}` : null;
  if (!credit) return { state: "none", mode, endsAt: null, requestHref: null, popupDue: false };
  const ends = ms(credit.ends_at);
  let state: FreeMemoState;
  if (open) state = "requested";
  else if (credit.remaining < 1) state = "used";
  else if (ends === null || ends <= now.getTime()) state = "expired";
  else state = "available";
  return {
    state,
    mode,
    endsAt: credit.ends_at,
    requestHref,
    popupDue: state === "available" && freeMemoPopupDue({ credit, openRequest: false, nudge: input.nudge, now, offersStopped: input.offersStopped, payer: input.payer }),
  };
}

/** Parse GET /api/v1/ai/free-memo (the popup and the page); null on anything malformed. */
export function parseFreeMemoView(body: unknown): FreeMemoView | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const states: readonly FreeMemoState[] = ["none", "available", "requested", "used", "expired"];
  if (!states.includes(b.state as FreeMemoState)) return null;
  return {
    state: b.state as FreeMemoState,
    mode: b.mode === "auto" ? "auto" : "manual",
    endsAt: typeof b.endsAt === "string" ? b.endsAt : null,
    requestHref: typeof b.requestHref === "string" && b.requestHref.startsWith("/ai/orders/") ? b.requestHref : null,
    popupDue: b.popupDue === true,
  };
}

/**
 * The popup's copy (owner file 03 §4). The range is the seven kinds' own
 * prices (claim 200 … petition 1,500): «بقيمة ٢٠٠–١٬٥٠٠ ر.س», the same as the
 * landing page (l21 fixer; the file's «٥٠٠–١٬٥٠٠» left out the claim).
 */
export function freeMemoPopupCopy(endsAt: string | null, now: Date): { title: string; body: string; cta: string } {
  const end = ms(endsAt);
  const daysLeft = end === null ? null : Math.max(0, Math.ceil((end - now.getTime()) / DAY_MS));
  const left = daysLeft === null ? "" : ` يتبقى ${toArabicDigits(daysLeft)} ${daysLeft === 1 ? "يوم" : daysLeft === 2 ? "يومان" : daysLeft <= 10 ? "أيام" : "يوماً"} على انتهائها.`;
  return {
    title: "مذكرتك القانونية المجانية بانتظارك",
    body: `ما زالت لديك مذكرة قانونية مجانية واحدة لأي نوع من الأنواع السبعة (بقيمة ${freeMemoRangeAr()} ر.س): ${FREE_MEMO_METHOD_AR}.${left}`,
    cta: "ابدأ مذكرتك المجانية الآن",
  };
}

// ── the admin memo-usage screen (owner file 03 §5) ──────────────────────────

export interface MemoUsageRow {
  row_type: "credit" | "use" | "single";
  user_id: string;
  source: "lawyer30" | "founder" | "single";
  path: "manual" | "auto" | null;
  kind: string | null;
  status: string | null;
  requested_at: string | null;
  delivered_at: string | null;
  request_id: string | null;
  run_id: string | null;
  credit_id: string | null;
  credit_total: number | null;
  credit_remaining: number | null;
  credit_ends_at: string | null;
}

export interface MemoPerson {
  name: string | null;
  email: string | null;
  phone: string | null;
  licence: string | null;
  isFounder: boolean;
}

export type MemoUsageFilter = "all" | "lawyer30_waiting" | "lawyer30_delivered" | "manual" | "auto";

export const MEMO_USAGE_FILTERS: ReadonlyArray<{ key: MemoUsageFilter; label: string }> = Object.freeze([
  { key: "all", label: "الكل" },
  { key: "lawyer30_waiting", label: "مفعّل LAWYER30 لم يطلب مذكرته بعد (فرصة متابعة)" },
  { key: "lawyer30_delivered", label: "طلبها وتسلّمها (مرشّح للترقية للمؤسس)" },
  { key: "manual", label: "تنفيذ الفريق" },
  { key: "auto", label: "تنفيذ آلي" },
]);

export const MEMO_SOURCE_AR: Readonly<Record<MemoUsageRow["source"], string>> = Object.freeze({
  lawyer30: "منحة LAWYER30",
  founder: "مؤسس (٦)",
  single: "شراء منفرد",
});

export const MEMO_PATH_AR: Readonly<Record<"manual" | "auto", string>> = Object.freeze({
  manual: "تنفيذ الفريق (طلب خدمة)",
  auto: "آلي (الصائغ القانوني)",
});

/** Status labels for the admin table (the admin side may name the queue). */
export const MEMO_STATUS_AR: Readonly<Record<string, string>> = Object.freeze({
  pending_manual_fulfillment: "بانتظار تنفيذ الفريق",
  pending_assignment: "جديد",
  in_review: "قيد التنفيذ",
  completed: "مُسلَّم",
  cancelled: "ملغى",
  running: "قيد التشغيل",
  review: "قيد المراجعة",
  succeeded: "مُسلَّم",
  failed: "تعذّر",
});

export function memoKindLabel(kind: string | null): string {
  if (kind && isDraftKind(kind)) return freeMemoKindLabel(kind);
  if (kind === "case") return freeMemoKindLabel("claim");
  return kind ? kind : "—";
}

export interface MemoUsageLine {
  userId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  whatsappHref: string | null;
  licence: string | null;
  /** عرض مكتبة / مؤسس / مدفوع */
  standing: "lawyer30" | "founder" | "paid";
  source: MemoUsageRow["source"];
  path: "manual" | "auto" | null;
  kind: string | null;
  status: string | null;
  requestedAt: string | null;
  deliveredAt: string | null;
  requestId: string | null;
  /** «المستخدم / المتبقي» of this credit (null for a single purchase). */
  used: number | null;
  remaining: number | null;
  creditEndsAt: string | null;
}

/** wa.me link for a Saudi mobile kept as E.164 (+9665…); null for anything else. */
export function whatsappHref(phone: string | null | undefined): string | null {
  if (typeof phone !== "string") return null;
  const digits = phone.replace(/[^\d]/g, "");
  if (!/^9665\d{8}$/.test(digits)) return null;
  return `https://wa.me/${digits}`;
}

/**
 * The SQL rows → one line per credit / use / single work. A credit with an
 * open use is shown through its use (with the credit's used / remaining); a
 * credit with no use shows as «لم يطلب بعد».
 */
export function memoUsageLines(rows: readonly MemoUsageRow[], people: ReadonlyMap<string, MemoPerson>): MemoUsageLine[] {
  const credits = new Map<string, MemoUsageRow>();
  for (const r of rows) if (r.row_type === "credit" && r.credit_id) credits.set(r.credit_id, r);
  const usedCredits = new Set<string>();
  const lines: MemoUsageLine[] = [];
  const base = (r: MemoUsageRow): Omit<MemoUsageLine, "used" | "remaining" | "creditEndsAt"> => {
    const p = people.get(r.user_id);
    return {
      userId: r.user_id,
      name: p?.name ?? null,
      email: p?.email ?? null,
      phone: p?.phone ?? null,
      whatsappHref: whatsappHref(p?.phone),
      licence: p?.licence ?? null,
      standing: p?.isFounder ? "founder" : r.source === "lawyer30" ? "lawyer30" : "paid",
      source: r.source,
      path: r.path,
      kind: r.kind,
      status: r.status,
      requestedAt: r.requested_at,
      deliveredAt: r.delivered_at,
      requestId: r.request_id,
    };
  };
  for (const r of rows) {
    if (r.row_type === "credit") continue;
    const c = r.credit_id ? credits.get(r.credit_id) : undefined;
    if (c?.credit_id) usedCredits.add(c.credit_id);
    lines.push({
      ...base(r),
      used: c && c.credit_total !== null && c.credit_remaining !== null ? c.credit_total - c.credit_remaining : null,
      remaining: c?.credit_remaining ?? null,
      creditEndsAt: c?.credit_ends_at ?? null,
    });
  }
  for (const c of credits.values()) {
    if (c.credit_id && usedCredits.has(c.credit_id)) continue;
    lines.push({
      ...base(c),
      status: "not_requested",
      used: c.credit_total !== null && c.credit_remaining !== null ? c.credit_total - c.credit_remaining : null,
      remaining: c.credit_remaining,
      creditEndsAt: c.credit_ends_at,
    });
  }
  lines.sort((a, b) => (Date.parse(b.requestedAt ?? "") || 0) - (Date.parse(a.requestedAt ?? "") || 0));
  return lines;
}

const DELIVERED = new Set(["completed", "succeeded"]);

export function memoUsageFilter(lines: readonly MemoUsageLine[], filter: MemoUsageFilter, now: Date): MemoUsageLine[] {
  switch (filter) {
    case "lawyer30_waiting":
      return lines.filter((l) => l.source === "lawyer30" && l.status === "not_requested" && (l.remaining ?? 0) > 0
        && (ms(l.creditEndsAt) ?? 0) > now.getTime());
    case "lawyer30_delivered":
      return lines.filter((l) => l.source === "lawyer30" && l.status !== null && DELIVERED.has(l.status));
    case "manual":
      return lines.filter((l) => l.path === "manual");
    case "auto":
      return lines.filter((l) => l.path === "auto");
    default:
      return [...lines];
  }
}

export function parseMemoUsageRows(data: unknown): MemoUsageRow[] | null {
  if (!Array.isArray(data)) return null;
  const out: MemoUsageRow[] = [];
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const int = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
  for (const raw of data) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (!["credit", "use", "single"].includes(r.row_type as string) || !str(r.user_id)) continue;
    if (!["lawyer30", "founder", "single"].includes(r.source as string)) continue;
    out.push({
      row_type: r.row_type as MemoUsageRow["row_type"],
      user_id: r.user_id as string,
      source: r.source as MemoUsageRow["source"],
      path: r.path === "manual" || r.path === "auto" ? r.path : null,
      kind: str(r.kind),
      status: str(r.status),
      requested_at: str(r.requested_at),
      delivered_at: str(r.delivered_at),
      request_id: str(r.request_id),
      run_id: str(r.run_id),
      credit_id: str(r.credit_id),
      credit_total: int(r.credit_total),
      credit_remaining: int(r.credit_remaining),
      credit_ends_at: str(r.credit_ends_at),
    });
  }
  return out;
}
