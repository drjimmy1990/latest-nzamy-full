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

/** Why a paid order is owed back, as the orders page words it. */
export const WAITING_REFUND_REASON_AR = {
  licence_rejected: "رُفض توثيق الرخصة، والباقة لم تُفعَّل",
  founder_not_verified: "رُفض توثيق المحامي، ومقعد المؤسس لم يُفعَّل",
  licence_superseded: "فُعّلت الباقة الأعلى، وبقيت هذه الباقة دون تفعيل",
  // review L-1 (release 30): the other orders owed back, so none waits off the list
  licence_higher_plan: "اعتُمد التوثيق ولديه باقة أعلى سارية، فلم تُفعَّل هذه الباقة",
  licence_review: "دُفعت وتوثيق الرخصة مرفوض أو موقوف، فلم تُفعَّل الباقة",
  owed: "دُفع ولم يُفعَّل به شيء؛ راجع الاسترداد",
  // review M-2: a held order whose licence was rejected, the mark never written
  held_rejected: "توثيق الرخصة مرفوض أو موقوف، ولم تُسجَّل على الطلب علامة الاسترداد",
} as const;

export type WaitingRefundReason = keyof typeof WAITING_REFUND_REASON_AR;

/**
 * A PAID order marked as owed back (already_entitled), with why, or null.
 * `settling` (review L-2): its refund was claimed and the provider's answer was
 * unclear — it stays on the list, never with a button (a second refund could
 * move the money twice). A finished one is gone.
 */
export function waitingRefundRow(order: { status?: unknown; metadata?: unknown }): { reason: WaitingRefundReason; settling: boolean } | null {
  if (order.status !== "paid" || typeof order.metadata !== "object" || order.metadata === null) return null;
  const m = order.metadata as Record<string, unknown>;
  if (m.already_entitled !== true) return null;
  const job = m.refund_job as { state?: unknown } | null | undefined;
  if (job && job.state === "done") return null;
  const settling = !!job && job.state !== "retryable";
  const reason: WaitingRefundReason =
    m.licence_rejected === true ? "licence_rejected"
    : m.founder === "not_verified" ? "founder_not_verified"
    : m.licence_superseded === true ? "licence_superseded"
    : m.licence_higher_plan === true ? "licence_higher_plan"
    : m.licence_review === true ? "licence_review"
    : "owed";
  return { reason, settling };
}

/**
 * Why this order's refund waits, or null: only one whose refund has not started.
 * A started one is never offered as a new refund.
 */
export function waitingRefundReason(order: { status?: unknown; metadata?: unknown }): WaitingRefundReason | null {
  const row = waitingRefundRow(order);
  return row && !row.settling ? row.reason : null;
}

/**
 * Review M-2: the marks a held order gets before its refund, the same the two
 * settlements write (heldPlanActivation.ts refundHeld, founderVerification.ts
 * reject) — the refund relies on them.
 */
export const HELD_REFUND_MARKS = Object.freeze({
  plan: Object.freeze({ licence_pending: false, licence_rejected: true, already_entitled: true }),
  membership: Object.freeze({ founder: "not_verified", already_entitled: true }),
});

/** What a settlement reports (HeldPlanResult): the orders left waiting for a refund. */
export function ordersWaiting(r: { review: readonly string[]; unmarked?: readonly string[]; notGranted?: readonly string[] }): string[] {
  return r.review.filter((id) => !r.unmarked?.includes(id) && !r.notGranted?.includes(id));
}

/** The orders whose refund mark could not be written: on no list until someone names them. */
export function ordersUnmarked(r: { review: readonly string[]; unmarked?: readonly string[] }): string[] {
  return r.review.filter((id) => r.unmarked?.includes(id));
}

/** The reviewer's line when a mark could not be written (review M-2). */
export function REVIEWER_REFUND_UNRECORDED_AR(orderIds: readonly string[]): string {
  return `ولم يُسجَّل الاسترداد المنتظر على ${orderIds.length > 1 ? "الطلبات" : "الطلب"} ${orderIds.join("، ")}؛ أبلغ المشرف الرئيسي برقم الطلب.`;
}

/**
 * Owner v10 (19 Dec 2026, R30 Q21): the written reason of a refund a licence decision
 * runs by itself. A rejection carries the words the reviewer typed.
 */
export function automaticRefundReasonAr(decision: "approve" | "reject", typed?: string | null): string {
  if (decision === "approve") return "رد تلقائي: اعتُمد توثيق الرخصة وفُعّلت باقة أعلى، وبقيت هذه الباقة دون تفعيل";
  return `رد تلقائي: رُفض توثيق الرخصة${typed?.trim() ? `. السبب المكتوب: ${typed.trim()}` : ""}`;
}

/** Review L-3: the line in the rejection notice when what he paid was not refunded at once. */
export const REJECTION_MONEY_WAITS_AR = "وما دفعته لم يُفعَّل، والمبلغ بانتظار رده كاملاً إلى وسيلة الدفع نفسها.";
