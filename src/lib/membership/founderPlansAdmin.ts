/**
 * founderPlansAdmin.ts — release 30 track A (owner v9, 16 Dec 2026, file 10):
 * the pure rules of the client / company founder part of «حملة المؤسس»:
 *   GET    /api/v1/admin/founder/plans         — seats, founders, refund cases
 *   PATCH  /api/v1/admin/founder/plans         — one campaign's pause, seats, dates
 *   POST   /api/v1/admin/founder/plans/manual  — the super admin's seat without a payment
 *   DELETE /api/v1/admin/founder/plans/manual  — …and taking such a seat back
 * The lawyer's campaign keeps its own routes (founderAdmin.ts).
 *
 * Relative imports only: `node --test` loads it.
 */
import { FOUNDER_CAPACITY_MAX, isCalendarDay } from "../pricing/campaigns.ts";
import { FOUNDER_PLAN_CAMPAIGNS, isFounderPlanCampaignId, type FounderPlanCampaignId, type FounderPlanState } from "./founderCampaigns.ts";

type Bad = { ok: false; error: string };
const bad = (error: string): Bad => ({ ok: false, error });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const STATE_AR: Readonly<Record<FounderPlanState, string>> = {
  open: "معروض للبيع",
  paused: "البيع موقوف، ولا يُعرض للشراء",
  full: "اكتملت المقاعد",
  ended: "انتهت فترة الحملة",
  pre: "لم تبدأ الحملة بعد",
  closed: "إعداد الحملة غير مكتمل، والبيع مغلق",
};
export const founderPlanStateAr = (s: FounderPlanState): string => STATE_AR[s];

/**
 * The screen's pause / open button (review M2). The company campaign is set
 * up paused (20270119_10): the owner has not decided to sell a plan whose
 * features are still «قريباً» on /pricing, so opening it says so first.
 */
export function founderPlanPauseAction(id: FounderPlanCampaignId, state: FounderPlanState): { salePaused: boolean; labelAr: string; confirmAr: string } {
  const name = `«${FOUNDER_PLAN_CAMPAIGNS[id].statusAr}»`;
  if (state !== "paused") {
    return {
      salePaused: true,
      labelAr: `إيقاف بيع باقة ${name} مؤقتًا`,
      confirmAr: `إيقاف بيع باقة ${name} مؤقتًا؟ من حجز مقعدًا قبل دقائق يستطيع إكمال الدفع.`,
    };
  }
  const coming = id === "business-founder-2026"
    ? " عدد من مزايا الباقة الاحترافية للشركات ما زال «قريباً» في صفحة الأسعار، فافتحه بعد قرار المالك بذلك."
    : "";
  return { salePaused: false, labelAr: `فتح بيع باقة ${name}`, confirmAr: `فتح بيع باقة ${name} الآن؟${coming}` };
}

// ── one campaign's setting ───────────────────────────────────────────────────

export interface FounderPlanPatch { sale_paused?: boolean; capacity?: number; starts_on?: string; ends_on?: string }
const PATCH_KEYS = new Set(["campaign", "salePaused", "capacity", "startsOn", "endsOn"]);
const isCapacity = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= FOUNDER_CAPACITY_MAX;

export function parseFounderPlanPatch(body: unknown): { ok: true; campaign: FounderPlanCampaignId; patch: FounderPlanPatch } | Bad {
  if (!isObject(body)) return bad("بيانات غير صالحة");
  const unknown = Object.keys(body).filter((k) => !PATCH_KEYS.has(k));
  if (unknown.length) return bad(`حقول غير معروفة: ${unknown.join("، ")}`);
  if (!isFounderPlanCampaignId(body.campaign)) return bad("حدّد الباقة: العميل المؤسس أو الشركة المؤسسة");
  const patch: FounderPlanPatch = {};
  if ("salePaused" in body) {
    if (typeof body.salePaused !== "boolean") return bad("حالة الإيقاف يجب أن تكون نعم أو لا");
    patch.sale_paused = body.salePaused;
  }
  if ("capacity" in body) {
    if (!isCapacity(body.capacity)) return bad(`عدد المقاعد يجب أن يكون عددًا صحيحًا بين 1 و ${FOUNDER_CAPACITY_MAX}`);
    patch.capacity = body.capacity;
  }
  for (const [from, to, label] of [["startsOn", "starts_on", "تاريخ البداية"], ["endsOn", "ends_on", "تاريخ النهاية"]] as const) {
    if (!(from in body)) continue;
    const day = body[from];
    if (!isCalendarDay(day)) return bad(`${label} غير صالح`);
    patch[to] = day;
  }
  return Object.keys(patch).length ? { ok: true, campaign: body.campaign, patch } : bad("لا يوجد تغيير للحفظ");
}

/** The patch over the stored value; a malformed stored value contributes nothing. */
export function mergeFounderPlanSetting(stored: unknown, patch: FounderPlanPatch): unknown {
  return { ...(isObject(stored) ? stored : {}), ...patch };
}

/** The write check: exactly the shape founder_plan_config (20270119_10) reads as configured. null when acceptable. */
export function founderPlanSettingIssue(value: unknown): string | null {
  if (!isObject(value) || Object.keys(value).sort().join() !== "capacity,ends_on,sale_paused,starts_on") {
    return "إعداد الحملة غير مكتمل — أرسل البداية والنهاية وعدد المقاعد معًا";
  }
  if (!isCalendarDay(value.starts_on) || !isCalendarDay(value.ends_on)) return "تاريخ البداية أو النهاية غير صالح";
  if (value.starts_on > value.ends_on) return "تاريخ البداية يجب ألا يكون بعد تاريخ النهاية";
  if (!isCapacity(value.capacity)) return `عدد المقاعد يجب أن يكون عددًا صحيحًا بين 1 و ${FOUNDER_CAPACITY_MAX}`;
  return typeof value.sale_paused === "boolean" ? null : "حالة الإيقاف يجب أن تكون نعم أو لا";
}

// ── the exception (file 10 §5, acceptance 1) ────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The same limits as the database function. */
export const MANUAL_NOTE_MIN = 10;
export const MANUAL_NOTE_MAX = 300;
function noteOf(v: unknown): string | null {
  const note = typeof v === "string" ? v.trim() : "";
  return note.length >= MANUAL_NOTE_MIN && note.length <= MANUAL_NOTE_MAX ? note : null;
}
const NOTE_AR = `اكتب سبب الإجراء (من ${MANUAL_NOTE_MIN} إلى ${MANUAL_NOTE_MAX} حرف)`;

/** `account`: the registered e-mail, or the account id (an account opened by mobile number may have no e-mail). */
export function parseManualGrant(body: unknown): { ok: true; campaign: FounderPlanCampaignId; email: string | null; userId: string | null; note: string } | Bad {
  if (!isObject(body) || !isFounderPlanCampaignId(body.campaign)) return bad("حدّد الباقة: العميل المؤسس أو الشركة المؤسسة");
  const account = typeof body.account === "string" ? body.account.trim() : "";
  const userId = UUID.test(account) ? account : null;
  if (!userId && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account) || account.length > 254)) return bad("اكتب بريد الحساب كما هو مسجّل في المنصة، أو معرّف الحساب");
  const note = noteOf(body.note);
  return note ? { ok: true, campaign: body.campaign, email: userId ? null : account, userId, note } : bad(NOTE_AR);
}

export function parseManualRevoke(body: unknown): { ok: true; seatId: string; note: string } | Bad {
  if (!isObject(body) || typeof body.seatId !== "string" || !UUID.test(body.seatId)) return bad("معرّف المقعد غير صالح");
  const note = noteOf(body.note);
  return note ? { ok: true, seatId: body.seatId, note } : bad(NOTE_AR);
}

const ANSWERS: Readonly<Record<string, { status: number; message: string }>> = {
  granted: { status: 200, message: "فُعّلت الباقة وصفة المؤسس، واحتُسب المقعد، وسُجّل السبب." },
  revoked: { status: 200, message: "سُحبت صفة المؤسس والباقة التي مُنحت معها، وسُجّل السبب." },
  invalid: { status: 400, message: "البيانات غير مكتملة، أو إعداد الحملة غير مضبوط." },
  not_authorized: { status: 403, message: "هذا الإجراء للمشرف العام وحده." },
  not_found: { status: 404, message: "لا يوجد مقعد ممنوح يدويًا بهذا الرقم. المقعد المدفوع يُلغى بالاسترداد." },
  not_eligible: { status: 409, message: "نوع الحساب لا يطابق هذه الباقة: العميل المؤسس لحسابات الأفراد، والشركة المؤسسة لحسابات الشركات." },
  already_member: { status: 409, message: "لهذا الحساب مقعد مؤسس قائم أو دفعة لم تكتمل بعد." },
  full: { status: 409, message: "اكتملت مقاعد هذه الباقة، ولا يتجاوز الاستثناء عددها." },
  higher_plan: { status: 409, message: "لدى الحساب باقة أعلى سارية أو مفتوحة المدة، فلم تُستبدل." },
};
/** founder_manual_grant / founder_manual_revoke's answer → the HTTP answer. */
export function manualAnswer(data: unknown): { status: number; message: string } {
  const state = isObject(data) && typeof data.state === "string" ? data.state : "";
  return Object.hasOwn(ANSWERS, state) ? ANSWERS[state] : { status: 503, message: "تعذّر تنفيذ الإجراء — لم يتغيّر شيء، حاول مجددًا." };
}

// ── founders and refund cases ───────────────────────────────────────────────

export interface FounderPlanMemberDto {
  seatId: string;
  campaignId: FounderPlanCampaignId;
  name: string | null;
  email: string | null;
  status: "active" | "lapsed";
  activatedAt: string | null;
  endsAt: string | null;
  /** Given by the super admin, without a payment. */
  manual: boolean;
}

/**
 * metadata.founder of a paid plan order that gave nothing (founder_plan_activate,
 * 20270119_10). Anything else on an order flagged already_entitled means its seat
 * was given back because a higher plan runs (grantPurchase.grantFounderPlan).
 */
const REFUND_AR: Readonly<Record<string, string>> = {
  full: "اكتملت المقاعد قبل تأكيد الدفع",
  already_member: "الحساب مؤسس بالفعل بعملية أخرى",
  not_eligible: "نوع الحساب لا يطابق الباقة",
};
const HIGHER_PLAN_AR = "لدى الحساب باقة أعلى سارية";

export interface FounderPlanOrderRow {
  id: string;
  user_id: string | null;
  item_id: string;
  status: string;
  total_halalas?: number | null;
  receipt_number?: string | null;
  paid_at?: string | null;
  live?: boolean | null;
  metadata?: Record<string, unknown> | null;
}
export interface FounderPlanRefundDto {
  id: string;
  campaignId: FounderPlanCampaignId;
  name: string | null;
  email: string | null;
  reasonAr: string;
  totalHalalas: number;
  receiptNumber: string | null;
  paidAt: string | null;
  live: boolean | null;
}
/** The paid orders the fulfilment flagged for the refund review (metadata.already_entitled). */
export function founderPlanRefundOrders(
  orders: readonly FounderPlanOrderRow[],
  people: ReadonlyMap<string, { name: string | null; email: string | null }>,
): FounderPlanRefundDto[] {
  return orders.flatMap((o) => {
    const why = o.metadata?.founder;
    if (o.status !== "paid" || !isFounderPlanCampaignId(o.item_id) || o.metadata?.already_entitled !== true) return [];
    const who = o.user_id ? people.get(o.user_id) : undefined;
    return [{
      id: o.id,
      campaignId: o.item_id,
      name: who?.name ?? null,
      email: who?.email ?? null,
      reasonAr: typeof why === "string" && Object.hasOwn(REFUND_AR, why) ? REFUND_AR[why] : HIGHER_PLAN_AR,
      totalHalalas: typeof o.total_halalas === "number" ? o.total_halalas : 0,
      receiptNumber: o.receipt_number ?? null,
      paidAt: o.paid_at ?? null,
      live: o.live ?? null,
    }];
  });
}
