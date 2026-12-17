import { isFounderPlanCampaignId } from "../membership/founderCampaigns.ts";
/**
 * A paid order is voided (not refunded) only within this long of paid_at.
 * Moyasar says a void works for about 2 hours; 90 minutes leaves a margin for
 * clock drift and a slow admin click (B1 final review).
 */
export const VOID_WINDOW_MS = 90 * 60 * 1000;
export interface RefundUsage { pointsUsedFromOrderLot: number; planPointsUsedPct: number }
export interface RefundOrder { status: string; kind: string; paid_at: string | null; item_id?: string | null }
export function refundDecision(order: RefundOrder, now: Date, usage: RefundUsage) {
  const paidAt = order.paid_at ? Date.parse(order.paid_at) : NaN;
  if (order.status !== "paid" || !Number.isFinite(paidAt) || paidAt > now.getTime()) return null;
  if (!["plan", "library", "topup", "membership"].includes(order.kind)) return null;
  // P3: a membership grants no points lot; refundCore revokes it with founder_revoke(order, 'refund')
  const reverse: Array<"cancel_plan" | "end_library_grant" | "revoke_lot" | "revoke_founder"> = order.kind === "plan" ? ["cancel_plan", "revoke_lot"] : order.kind === "library" ? ["end_library_grant"] : order.kind === "membership" ? ["revoke_founder"] : ["revoke_lot"];
  const warnings: string[] = [];
  // release 30 (owner v9, 16 Dec 2026): a client / company founder plan holds a seat and a status too
  if (order.kind === "plan" && isFounderPlanCampaignId(order.item_id)) {
    reverse.unshift("revoke_founder");
    warnings.push("يُنهي الاسترداد باقة المؤسس التي منحتها هذه العملية: الباقة السنوية وصفة المؤسس وخصمها، ويعود المقعد إلى الحملة ما دامت مفتوحة.");
  }
  if (order.kind === "membership") warnings.push("يُلغي الاسترداد عضوية المؤسس التي منحتها هذه العملية: المقعد والرصيد المتبقي من الأعمال والمخرجات ووصول المكتبة والشارة؛ راجع ما استُخدم منها وشروط الاسترداد.");
  if (order.kind === "plan" && usage.planPointsUsedPct > 5) warnings.push("استُخدم أكثر من ٥٪ من نقاط الباقة؛ راجع شروط الانسحاب قبل الاسترداد.");
  if (usage.pointsUsedFromOrderLot > 0) warnings.push("استُخدمت بعض نقاط هذه العملية. تُلغى النقاط المتبقية فقط ولا يصبح الرصيد سالباً.");
  if (order.kind === "library") warnings.push("يُنهي الاسترداد الوصول الذي منحته هذه العملية؛ راجع استخدام المحتوى وشروط الاسترداد.");
  return { method: now.getTime() - paidAt < VOID_WINDOW_MS ? "void" as const : "refund" as const, reverse, warnings };
}
/** The admin list shows the refund button only where the route can act. */
export function canOfferRefund(order: { status: string; merchant: string; live: boolean | null }): boolean {
  return order.status === "paid" && order.merchant === "platform" && typeof order.live === "boolean";
}
