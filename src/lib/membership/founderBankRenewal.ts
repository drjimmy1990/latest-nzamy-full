/**
 * founderBankRenewal.ts — release 33 track A (owner v10, 19 Dec 2026, R30 Q2:
 * «يُحتسب التجديد الذي يسجله فريق الإدارة بعد التحصيل البنكي الفعلي»): the pure
 * rules of POST /api/v1/admin/founder/plans/renewal, and the one check that
 * keeps the subscriptions routes from replacing a founder's yearly plan. The
 * renewal itself is founder_bank_renewal (20270122_10), in one transaction.
 *
 * Relative imports only: `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { toLatinDigits } from "../forms/latinDigits.ts";
import { formatHalalas } from "../payments/catalog.ts";
import { isCalendarDay } from "../pricing/campaigns.ts";
import { FOUNDER_PLAN_CAMPAIGN_IDS } from "./founderCampaigns.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The same limits as the database function. */
export const BANK_REFERENCE_MIN = 4;
export const BANK_REFERENCE_MAX = 64;
export const BANK_NOTE_MAX = 300;

/** A typed amount in riyals → whole halalas, or null. Never through a float: «1.1» is 110. */
export function parseSarToHalalas(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = toLatinDigits(String(value)).replace(/[,٬\s]/g, "").replace("٫", ".");
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) return null;
  const halalas = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return halalas > 0 ? halalas : null;
}

export type BankRenewalInput = {
  ok: true; seatId: string; amountHalalas: number; reference: string; transferDate: string; note: string | null;
  /** The team pressed «تأكيد المبلغ والتسجيل» after the answer named the price. */
  confirmAmount: boolean;
};
type Bad = { ok: false; error: string };
const bad = (error: string): Bad => ({ ok: false, error });

export function parseBankRenewal(body: unknown): BankRenewalInput | Bad {
  const b = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  if (typeof b.seatId !== "string" || !UUID.test(b.seatId)) return bad("اختر المؤسس الذي تسجّل تجديده");
  const amountHalalas = parseSarToHalalas(b.amountSar);
  if (amountHalalas === null) return bad("اكتب المبلغ المحوّل بالريال، بمنزلتين عشريتين على الأكثر");
  const reference = typeof b.reference === "string" ? b.reference.trim() : "";
  // what the function compares: letters and digits, without the spaces, hyphens and slashes around them
  const bare = reference.replace(/[\s\u00A0\u061C\u200B-\u200F\u202A-\u202F\u2066-\u2069\u2010-\u2015\u2212/\\-]/g, "").length;
  if (bare < BANK_REFERENCE_MIN || reference.length > BANK_REFERENCE_MAX) {
    return bad(`اكتب الرقم المرجعي للتحويل كما في كشف البنك (من ${BANK_REFERENCE_MIN} إلى ${BANK_REFERENCE_MAX} خانة)`);
  }
  if (!isCalendarDay(b.transferDate)) return bad("تاريخ التحويل غير صالح");
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (note.length > BANK_NOTE_MAX) return bad(`الملاحظة أطول من ${BANK_NOTE_MAX} حرف`);
  return { ok: true, seatId: b.seatId, amountHalalas, reference, transferDate: b.transferDate, note: note || null, confirmAmount: b.confirmAmount === true };
}

export const BANK_RENEWAL_UNAVAILABLE_AR = "تسجيل التجديد بتحويل بنكي غير متاح بعد. لم يُسجَّل شيء.";

const ANSWERS: Readonly<Record<string, { status: number; message: string }>> = {
  recorded: { status: 200, message: "سُجّل التجديد: أُضيفت سنة إلى الباقة واستمرت صفة المؤسس، وصدر إيصال بالمبلغ." },
  already: { status: 200, message: "هذا التحويل مسجَّل من قبل للحساب نفسه، ولم يتغيّر شيء." },
  invalid: { status: 400, message: "البيانات غير مكتملة. راجع المبلغ والرقم المرجعي وتاريخ التحويل." },
  future_date: { status: 400, message: "تاريخ التحويل لم يأتِ بعد. يُسجَّل التجديد بعد وصول المبلغ." },
  not_authorized: { status: 403, message: "هذا الإجراء للمشرف العام وحده." },
  reference_used: { status: 409, message: "الرقم المرجعي مسجَّل من قبل لتجديد آخر أو بمبلغ أو تاريخ مختلف. راجع كشف البنك." },
  not_founder: { status: 409, message: "ليس لهذا الحساب صفة عميل مؤسس أو شركة مؤسسة." },
  lapsed: { status: 409, message: "انتهت صفة المؤسس لهذا الحساب بعد فوات مهلة التجديد، ولا تعود بتجديد لاحق." },
  frozen: { status: 409, message: "الحساب موقوف الآن. ارفع الإيقاف أولاً ثم سجّل التجديد." },
  test_account: { status: 409, message: "هذا حساب تجريبي، ولا يُسجَّل له تحويل بنكي." },
  too_early: { status: 409, message: "تاريخ التحويل قبل نهاية السنة بأكثر من ٦٠ يوماً. يُسجَّل التجديد خلال الستين يوماً الأخيرة منها." },
  too_late: { status: 409, message: "تاريخ التحويل بعد انتهاء مهلة التجديد." },
  below_price: { status: 409, message: "المبلغ أقل من سعر تجديد الباقة السنوي شاملاً الضريبة." },
  no_price: { status: 409, message: "السعر السنوي لهذه الباقة غير مضبوط في قائمة الباقات، فلم يُسجَّل شيء." },
  other_plan: { status: 409, message: "لدى الحساب باقة أخرى سارية غير باقة المؤسس، فلم تُلغَ ولم يُسجَّل شيء. راجع اشتراكه أولاً، أو سجّل التجديد بعد انتهائها وقبل آخر مهلة التجديد." },
  confirm_amount: { status: 409, message: "المبلغ المكتوب ليس سعر التجديد السنوي لهذه الباقة، ولم يُسجَّل شيء. راجع المبلغ." },
};

/** founder_bank_renewal's answer → the HTTP answer. */
export function bankRenewalAnswer(data: unknown): { status: number; message: string; confirmAmount?: true } {
  const a = typeof data === "object" && data !== null ? (data as { state?: unknown; min_halalas?: unknown; expected_halalas?: unknown }) : {};
  if (typeof a.state !== "string" || !Object.hasOwn(ANSWERS, a.state)) {
    return { status: 503, message: "تعذّر تسجيل التجديد. لم يتغيّر شيء، حاول مجددًا." };
  }
  const known = ANSWERS[a.state];
  if (a.state === "below_price" && typeof a.min_halalas === "number" && Number.isSafeInteger(a.min_halalas) && a.min_halalas > 0) {
    return { ...known, message: `المبلغ أقل من سعر تجديد الباقة السنوي، وهو ${formatHalalas(a.min_halalas)} شاملاً الضريبة.` };
  }
  // asked once, and only with the price in the question: the second press sends confirmAmount
  if (a.state === "confirm_amount" && typeof a.expected_halalas === "number" && Number.isSafeInteger(a.expected_halalas) && a.expected_halalas > 0) {
    return { ...known, confirmAmount: true, message: `المبلغ المكتوب يزيد على سعر التجديد السنوي، وهو ${formatHalalas(a.expected_halalas)} شاملاً الضريبة. لم يُسجَّل شيء بعد. إن كان هذا المبلغ هو ما وصل فعلاً في كشف البنك فاضغط «تأكيد المبلغ والتسجيل»، وإلا فصحّحه.` };
  }
  return known;
}

export const FOUNDER_SUBSCRIPTION_REFUSED_AR =
  "هذا الحساب عميل مؤسس أو شركة مؤسسة، وتغيير باقته من هنا يُنهي سنته المدفوعة وصفته. لتسجيل تجديد مدفوع بتحويل بنكي استخدم «تسجيل تجديد بتحويل بنكي» في صفحة «حملة المؤسس».";
const FOUNDER_READ_FAILED_AR = "تعذّر التحقق من صفة المؤسس لهذا الحساب. لم يتغيّر شيء، حاول مجددًا.";

/**
 * The subscriptions routes' question before they replace, extend or change a
 * plan: does this account hold a running client / company founder seat? Its
 * status follows the yearly plan a PAID order stands behind
 * (founder_sync_continuity), and a plan given there has none. The lawyer
 * founder's membership is not a plan row and is not asked about. A failed read
 * refuses. Never throws. null = go on.
 */
export async function founderSubscriptionRefusal(
  admin: SupabaseClient,
  userId: string,
): Promise<{ status: 409 | 503; error: string } | null> {
  try {
    const { data, error } = await admin
      .from("founder_seats")
      .select("id")
      .eq("user_id", userId)
      .in("campaign_id", [...FOUNDER_PLAN_CAMPAIGN_IDS])
      .in("status", ["active", "pending_verification"])
      .limit(1);
    if (!error && Array.isArray(data)) return data.length > 0 ? { status: 409, error: FOUNDER_SUBSCRIPTION_REFUSED_AR } : null;
    console.error("[founder-plans] reading the account's founder seat failed:", error?.code ?? "shape");
  } catch (err) {
    console.error("[founder-plans] reading the account's founder seat threw:", err instanceof Error ? err.name : "error");
  }
  return { status: 503, error: FOUNDER_READ_FAILED_AR };
}
