import { isFounderPlanCampaignId } from "../membership/founderCampaigns.ts";
import { toArabicDigits } from "../services/arabicCount.ts";
/**
 * A paid order is voided (not refunded) only within this long of paid_at.
 * Moyasar says a void works for about 2 hours; 90 minutes leaves a margin for
 * clock drift and a slow admin click (B1 final review).
 */
export const VOID_WINDOW_MS = 90 * 60 * 1000;
export interface RefundUsage { pointsUsedFromOrderLot: number; planPointsUsedPct: number }
export interface RefundOrder { status: string; kind: string; paid_at: string | null; item_id?: string | null; metadata?: unknown }

/**
 * What the refund of an extra-seat order ends (release 33; before it, the refund was
 * refused and nothing closed the seat). finish_payment_refund closes the seats this
 * order made and takes their unused points back (20270119_60); the running seat a
 * renewal follows is another order's and stays.
 */
function seatsRefundAr(metadata: unknown): string {
  const m = (typeof metadata === "object" && metadata !== null ? metadata : {}) as { already_entitled?: unknown; library_seats?: unknown };
  if (m.already_entitled === true) return "لم تُضف هذه العملية مقعداً، فلا يُغلق الاسترداد أي مقعد ولا يغيّر وصول أحد إلى المكتبة.";
  const s = (typeof m.library_seats === "object" && m.library_seats !== null ? m.library_seats : {}) as { count?: unknown; first_position?: unknown; renews_seat_id?: unknown };
  const first = Number.isSafeInteger(s.first_position) ? s.first_position as number : null;
  const count = Number.isSafeInteger(s.count) ? s.count as number : null;
  const no = (n: number) => toArabicDigits(n);
  if (s.renews_seat_id) {
    return `هذه العملية هي تجديد مقعد المكتبة${first === null ? "" : ` رقم ${no(first)}`}: يُلغي الاسترداد السنة التي أضافها التجديد، وينتهي معها وصول حامله إلى المكتبة، ولا يبقى له إلا ما بقي من سنته السابقة، وتُلغى نقاط التجديد غير المستخدمة.`;
  }
  if (first !== null && count === 1) return `يُغلق الاسترداد مقعد المكتبة رقم ${no(first)} الذي أضافته هذه العملية، وينتهي معه وصول حامله إلى المكتبة، وتُلغى نقاطه غير المستخدمة.`;
  const which = first !== null && count !== null && count > 1 ? ` من رقم ${no(first)} إلى رقم ${no(first + count - 1)}` : "";
  return `يُغلق الاسترداد مقاعد المكتبة${which} التي أضافتها هذه العملية، وينتهي معها وصول حامليها إلى المكتبة، وتُلغى نقاطها غير المستخدمة.`;
}
export function refundDecision(order: RefundOrder, now: Date, usage: RefundUsage) {
  const paidAt = order.paid_at ? Date.parse(order.paid_at) : NaN;
  if (order.status !== "paid" || !Number.isFinite(paidAt) || paidAt > now.getTime()) return null;
  if (!["plan", "library", "topup", "membership", "seats"].includes(order.kind)) return null;
  // P3: a membership grants no points lot; refundCore revokes it with founder_revoke(order, 'refund')
  const reverse: Array<"cancel_plan" | "end_library_grant" | "revoke_lot" | "revoke_founder" | "close_seats"> = order.kind === "plan" ? ["cancel_plan", "revoke_lot"] : order.kind === "library" ? ["end_library_grant"] : order.kind === "membership" ? ["revoke_founder"] : order.kind === "seats" ? ((order.metadata as { already_entitled?: unknown } | null | undefined)?.already_entitled === true ? [] : ["close_seats"]) : ["revoke_lot"];
  const warnings: string[] = [];
  // release 30 (owner v9, 16 Dec 2026): a client / company founder plan holds a seat and a status too
  if (order.kind === "plan" && isFounderPlanCampaignId(order.item_id)) {
    reverse.unshift("revoke_founder");
    warnings.push("يُنهي الاسترداد باقة المؤسس التي منحتها هذه العملية: الباقة السنوية وصفة المؤسس وخصمها، ويعود المقعد إلى الحملة ما دامت مفتوحة.");
  }
  if (order.kind === "membership") warnings.push("يُلغي الاسترداد عضوية المؤسس التي منحتها هذه العملية: المقعد والرصيد المتبقي من الأعمال والمخرجات ووصول المكتبة والشارة؛ راجع ما استُخدم منها وشروط الاسترداد.");
  if (order.kind === "plan" && usage.planPointsUsedPct > 5) warnings.push("استُخدم أكثر من ٥٪ من نقاط الباقة؛ راجع شروط الانسحاب قبل الاسترداد.");
  if (usage.pointsUsedFromOrderLot > 0) warnings.push("استُخدمت بعض نقاط هذه العملية. تُلغى النقاط المتبقية فقط ولا يصبح الرصيد سالباً.");
  if (order.kind === "seats") warnings.push(seatsRefundAr(order.metadata));
  if (order.kind === "library") warnings.push("يُنهي الاسترداد الوصول الذي منحته هذه العملية؛ راجع استخدام المحتوى وشروط الاسترداد.");
  return { method: now.getTime() - paidAt < VOID_WINDOW_MS ? "void" as const : "refund" as const, reverse, warnings };
}
/** The admin list shows the refund button only where the route can act: never on a bank transfer (release 33), which the card gateway does not hold. */
export function canOfferRefund(order: { status: string; merchant: string; live: boolean | null; source?: string | null }): boolean {
  return order.source !== "bank_transfer" && order.status === "paid" && order.merchant === "platform" && typeof order.live === "boolean";
}
