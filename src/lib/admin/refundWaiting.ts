/**
 * refundWaiting.ts — release 30, M7 (owner v9 ح٢١, 16 Dec 2026): a refund is
 * claimed by the super admin only, also the one a licence decision causes. When
 * any other member of the team rejects a licence whose holder has already paid
 * (or approves one that held two plans), the decision is recorded, the order is
 * marked as owed back, and the money waits for the super admin on «عمليات الدفع
 * والاسترداد». The database refuses the claim as well (20270119_52).
 *
 * Pure: no imports, so `node --test` loads it and the orders page can use it.
 */

/** Does a refund this member's licence decision causes wait for the super admin? */
export function refundWaitsForSuperAdmin(role: unknown): boolean {
  return role !== "super_admin";
}

/** The reply the settlement gets instead of a refund: the order keeps its marks and the administrators are told. */
export const REFUND_WAITS_REPLY = Object.freeze({
  status: 409,
  body: Object.freeze({ error: "ينتظر تنفيذ المشرف الرئيسي من صفحة المدفوعات", code: "waits_for_super_admin" }),
});

/** What the reviewer reads after a decision that left money waiting. */
export const REVIEWER_REFUND_WAITS_AR = {
  reject: "وعلى هذا الحساب مبلغ مدفوع يلزم رده، وهو الآن بانتظار تنفيذ المشرف الرئيسي.",
  approve: "وبقي مبلغ مدفوع بانتظار مراجعة المشرف الرئيسي في صفحة المدفوعات.",
} as const;

/** The licence decisions that leave a paid order owed back, as the orders page words them. */
export const WAITING_REFUND_REASON_AR = {
  licence_rejected: "رُفض توثيق الرخصة، والباقة لم تُفعَّل",
  founder_not_verified: "رُفض توثيق المحامي، ومقعد المؤسس لم يُفعَّل",
  licence_superseded: "فُعّلت الباقة الأعلى، وبقيت هذه الباقة دون تفعيل",
} as const;

export type WaitingRefundReason = keyof typeof WAITING_REFUND_REASON_AR;

/**
 * Why this order's refund waits, or null. Only a PAID order marked as owed back
 * (already_entitled) whose refund has not started: a started one is the orders
 * page's «استرداد قيد المعالجة», and must never be offered as a new refund.
 */
export function waitingRefundReason(order: { status?: unknown; metadata?: unknown }): WaitingRefundReason | null {
  if (order.status !== "paid" || typeof order.metadata !== "object" || order.metadata === null) return null;
  const m = order.metadata as Record<string, unknown>;
  if (m.already_entitled !== true) return null;
  const job = m.refund_job as { state?: unknown } | null | undefined;
  if (job && job.state !== "retryable") return null;
  if (m.licence_rejected === true) return "licence_rejected";
  if (m.founder === "not_verified") return "founder_not_verified";
  if (m.licence_superseded === true) return "licence_superseded";
  return null;
}
