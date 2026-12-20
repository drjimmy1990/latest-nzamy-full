import type { SupabaseClient } from "@supabase/supabase-js";
import type { MoyasarClient } from "./moyasarClient.ts";
import { refundDecision } from "./refundDecision.ts";
import { BILLING_ORDER_COLUMNS } from "./billingCore.ts";
import { releaseCouponUsage } from "./couponServer.ts";
import { cleanOverrideReason, needsOverride, OVERRIDE_REQUIRED_AR, refundEligibility } from "./refundEligibility.ts";
import { readRefundEvidence } from "./refundEvidence.ts";
import { bundleSeatsRefundWarningAr } from "./refundBundleSeats.ts";
import { readRefundCreditWith, refundCreditLineAr, REFUND_CREDIT_UNREAD_AR, REFUND_OPEN_UPGRADE_AR } from "./refundCredit.ts";
import { buildAdminAuditRow } from "../auth/adminAuditRow.ts";
import { isFounderPlanCampaignId } from "../membership/founderCampaigns.ts";
import { syncFounderContinuity } from "../membership/founderPlanContinuity.ts";
interface RefundRow { id: string; user_id: string | null; merchant: string; source?: string | null; kind: string; item_id?: string | null; status: string; net_halalas: number; total_halalas: number; refunded_halalas?: number | null; paid_at: string | null; fulfilled_at: string | null; moyasar_payment_id: string | null; live: boolean | null; metadata: Record<string, unknown> }
interface RefundJob { token: string; state: string; method: "void" | "refund"; actor_id: string }
export interface RefundDeps {
  admin: SupabaseClient;
  gateway: () => Promise<Pick<MoyasarClient, "mode" | "fetchPayment" | "refund" | "void"> | null>;
  syncTier: (userId: string, tier: string) => Promise<void>;
  notify: (userId: string) => Promise<void>;
  now?: () => Date;
}
const fail = (status: number, error: string) => ({ status, body: { error } });
const unavailable = () => fail(503, "تعذّر إتمام الاسترداد مؤقتاً، حاول مرة أخرى");
/** A permanent refusal: this order's money is not in the platform account. */
export const REFUND_NOT_HERE_AR = "لا يمكن استرداد هذا الطلب من هنا؛ راجع حساب المكتب أو لوحة ميسّر";
/** Release 33: a renewal recorded from a bank transfer (founder_bank_renewal) was never a card payment. */
export const BANK_TRANSFER_REFUND_AR = "هذا المبلغ وصل بتحويل بنكي، فيُعاد من البنك لا من هنا. ولتصحيح تسجيله على المنصة تواصل مع الفريق التقني للمنصة.";
/** Card refunds take days to reach the bank account; never claim it is done. */
export const REFUND_NOTICE_AR = {
  title: "بدأ استرداد دفعتك",
  body: "بدأت إعادة المبلغ إلى وسيلة الدفع الأصلية، وقد يستغرق ظهوره في حسابك عدة أيام حسب البنك. وأُلغيت الصلاحيات المرتبطة بهذه العملية.",
};

/**
 * Batch l7 (decision 10). `enforceEligibility` is passed by the admin refund
 * route: a founder membership — and since batch l8 (owner ٦٤) a library pass
 * or a point top-up — that is not eligible (refundEligibility.ts) is an
 * exception to the policy and is logged as one.
 *
 * Owner v10 (19 Dec 2026, R30 Q21): EVERY refund that starts carries a written
 * reason, eligible or not, typed by the super admin or given by the system (a
 * rejected licence: automaticRefundReasonAr). It is written to
 * admin_audit_events BEFORE the claim; a failed write moves no money. Finishing
 * a refund already claimed asks for nothing: the money may have moved.
 */
export interface RefundOptions {
  enforceEligibility?: boolean;
  /** 10 to 500 characters (cleanOverrideReason). */
  reason?: unknown;
  /**
   * l21 (owner package v4.5, file 01 §2–§3): the actor is the executive
   * partner (partner_ops). A typed reason is required on the confirming call
   * and written to admin_audit_events BEFORE the claim (a failed write moves
   * no money), and an ineligible refund — the policy exception — stays the
   * super admin's (403). The review call answers `reasonRequired: true`.
   */
  monitored?: { role: string; reason: unknown };
}

/** Owner v10: no refund starts without a written reason. */
export const REFUND_REASON_REQUIRED_AR = "اكتب سبب الاسترداد في ١٠ أحرف على الأقل؛ يُسجَّل في سجل التدقيق قبل رد المبلغ.";
/** l21: the partner's refund needs a written reason. */
export const MONITORED_REASON_REQUIRED_AR = "اكتب سبب الاسترداد (10 أحرف على الأقل)؛ يُسجَّل في سجل التدقيق ويُبلَّغ به المشرف الرئيسي.";
/** l21: an ineligible refund (the policy exception) is the super admin's alone. */
export const OVERRIDE_SUPER_ADMIN_ONLY_AR = "هذه العملية غير مؤهلة للاسترداد وفق السياسة؛ الاستثناء منها للمشرف الرئيسي وحده.";

/** An uncertain gateway outcome leaves the claim in place: never resend blindly. */
export async function refundOrderWith(deps: RefundDeps, orderId: string, actorId: string, confirm: boolean, opts: RefundOptions = {}) {
  try {
    const result = await deps.admin.from("payment_orders").select(`${BILLING_ORDER_COLUMNS},user_id,merchant,source,kind,fulfilled_at,moyasar_payment_id,metadata`).eq("id", orderId).maybeSingle();
    if (result.error) return unavailable();
    const order = result.data as RefundRow | null;
    if (!order) return fail(404, "عملية الدفع غير موجودة");
    if (order.source === "bank_transfer") return fail(409, BANK_TRANSFER_REFUND_AR);
    if (order.status !== "paid" || !order.fulfilled_at || !order.moyasar_payment_id) return fail(409, "هذه العملية غير متاحة للاسترداد؛ راجع حالة الدفع والتفعيل");
    if (order.merchant !== "platform" || typeof order.live !== "boolean") return fail(409, REFUND_NOT_HERE_AR);
    // A claim already in flight (money may have moved) is finished, never re-judged.
    const pending = order.metadata?.refund_job as RefundJob | undefined;
    const fresh = !pending || pending.state === "retryable";
    // Owner v10 (19 Dec 2026): days a later order took off its price are not paid back.
    // Only a plan order is ever credited (upgradeProration.orderCreditable).
    if (fresh && order.kind === "plan") {
      const taken = await readRefundCreditWith(deps.admin, order, deps.now?.() ?? new Date());
      if (!taken.ok) return taken.reason === "open_upgrade" ? fail(409, REFUND_OPEN_UPGRADE_AR) : fail(503, REFUND_CREDIT_UNREAD_AR);
      if (taken.credit) return fail(409, refundCreditLineAr(taken.credit));
    }
    // A deleted account (metadata.no_user) has no subscription to look up;
    // finish_payment_refund handles the null user.
    if (order.kind === "plan" && order.user_id && !order.metadata?.already_entitled) {
      const granted = await deps.admin.from("subscriptions").select("id,status").eq("metadata->>order_id",order.id).eq("user_id",order.user_id).maybeSingle();
      if (granted.error) return unavailable();
      if (granted.data?.status === "cancelled") return fail(409, "استُبدلت هذه الباقة بعملية لاحقة؛ يلزم مراجعة فترات الاشتراك قبل الاسترداد");
    }
    // l7: a membership is read like every other order (it has no lot today;
    // finish_payment_refund revokes any lot keyed on the order either way).
    const isMembership = order.kind === "membership";
    const lots = await deps.admin.from("points_lots").select("id,points_total,points_left").eq("order_id", orderId);
    if (lots.error) return unavailable();
    const rows = (lots.data ?? []) as Array<{ id: string; points_total: number; points_left: number }>;
    const total = rows.reduce((n,l) => n + l.points_total,0);
    // l7: "used" = the lots' usage ledger rows net of usage_refund — never
    // points_total − points_left, which since 20261127_40 also counts points
    // emptied by EXPIRY. A failed ledger read falls back to that difference
    // and marks the verdict unverified (fail closed).
    let used = rows.reduce((n,l) => n + l.points_total - l.points_left,0);
    let lotsReadFailed = false;
    if (rows.length) {
      const ledger = await deps.admin.from("points_ledger").select("delta,reason").in("lot_id", rows.map(l => l.id)).in("reason", ["usage", "usage_refund"]);
      if (ledger.error) lotsReadFailed = true;
      else used = Math.max(0, ((ledger.data ?? []) as Array<{ delta: unknown }>).reduce((n, r) => n - (Number.isSafeInteger(r.delta) ? r.delta as number : 0), 0));
    }
    const decision = refundDecision(order, deps.now?.() ?? new Date(), { pointsUsedFromOrderLot: used, planPointsUsedPct: total ? used * 100 / total : 0 });
    if (!decision) return fail(409, "هذه العملية غير متاحة للاسترداد");
    const now = deps.now?.() ?? new Date();
    const verdict = !confirm || fresh ? refundEligibility(order, now, await readRefundEvidence(deps.admin, order, { total, used, readFailed: lotsReadFailed })) : null;
    if (!confirm) {
      // M5 (19 Dec 2026): a firm bundle's refund leaves the seats bought at its price
      const seatsWarning = await bundleSeatsRefundWarningAr(deps.admin, order);
      const warnings = seatsWarning ? [...decision.warnings, seatsWarning] : decision.warnings;
      return { status: 200, body: { review: true, method: decision.method, warnings, totalHalalas: order.total_halalas, eligibility: verdict, reasonRequired: fresh || !!opts.monitored } };
    }
    if (opts.monitored) {
      const reason = cleanOverrideReason(opts.monitored.reason);
      if (!reason) return { status: 400, body: { error: MONITORED_REASON_REQUIRED_AR, reasonRequired: true } };
      if (fresh && opts.enforceEligibility && verdict && needsOverride(verdict)) {
        return { status: 403, body: { error: OVERRIDE_SUPER_ADMIN_ONLY_AR, code: "forbidden_for_role", eligibility: verdict } };
      }
      if (fresh) {
        const audit = await deps.admin.from("admin_audit_events").insert(buildAdminAuditRow({
          actorId, action: "payment_refund_requested", targetType: "payment_order", targetId: order.id,
          before: { status: order.status },
          metadata: { reason, staff_role: opts.monitored.role, kind: order.kind, total_halalas: order.total_halalas, method: decision.method },
        }, null));
        if (audit.error) return unavailable();
      }
    }
    if (fresh && !opts.monitored) {
      const exception = opts.enforceEligibility && verdict && needsOverride(verdict) ? verdict : null;
      const reason = cleanOverrideReason(opts.reason);
      if (!reason) {
        return exception
          ? { status: 409, body: { error: OVERRIDE_REQUIRED_AR, eligibility: exception, reasonRequired: true } }
          : { status: 400, body: { error: REFUND_REASON_REQUIRED_AR, eligibility: verdict, reasonRequired: true } };
      }
      const audit = await deps.admin.from("admin_audit_events").insert(buildAdminAuditRow(exception
        ? {
            actorId, action: "payment_refund_eligibility_override", targetType: "payment_order", targetId: order.id,
            before: { verdict: exception.state, reasons: exception.reasons },
            metadata: { reason, kind: order.kind, days_since_payment: exception.daysSincePayment, evidence: exception.lines },
          }
        : {
            actorId, action: "payment_refund_requested", targetType: "payment_order", targetId: order.id,
            before: { status: order.status },
            metadata: { reason, kind: order.kind, total_halalas: order.total_halalas, method: decision.method },
          }, null));
      if (audit.error) return unavailable();
    }
    const gateway = await deps.gateway();
    if (!gateway || (gateway.mode === "live") !== order.live) return unavailable();
    let job = order.metadata?.refund_job as RefundJob | undefined;
    if (job?.state === "retryable") job = undefined;
    const fetched = await gateway.fetchPayment(order.moyasar_payment_id);
    if (!fetched.ok) return unavailable();
    const payment = fetched.data;
    if (payment.id !== order.moyasar_payment_id || payment.metadata.order_id !== order.id || payment.amount !== order.total_halalas || payment.currency !== "SAR" || (typeof payment.live === "boolean" && payment.live !== order.live)) return fail(409, "تفاصيل الدفع لا تطابق العملية؛ يلزم مراجعة إدارية");
    const alreadyReversed = !!job && (job.method === "void" ? payment.status === "voided" : payment.status === "refunded" && payment.refunded === order.total_halalas);
    if (job && !alreadyReversed) return fail(409, "الاسترداد قيد المعالجة أو نتيجته غير مؤكدة؛ راجعه لدى مزوّد الدفع قبل أي محاولة جديدة");
    if (!job) {
      if (payment.status !== "paid") return fail(409, "حالة الدفع لدى المزوّد تتطلب مراجعة قبل الاسترداد");
      const claim = await deps.admin.rpc("claim_payment_refund", { p_order: order.id, p_actor: actorId, p_method: decision.method });
      if (claim.error) return unavailable();
      if (!claim.data) return fail(409, "بدأت معالجة هذه العملية بالفعل، حدّث الصفحة");
      job = claim.data as RefundJob;
      const reversed = job.method === "void" ? await gateway.void(order.moyasar_payment_id) : await gateway.refund(order.moyasar_payment_id, order.total_halalas);
      if (!reversed.ok) {
        // Only a definite provider validation rejection releases this claim.
        // Timeouts, network failures and 5xx can follow a successful mutation.
        if (reversed.status === 400 && ["invalid_request", "validation_error"].includes(reversed.type)) {
          await deps.admin.rpc("release_payment_refund", { p_order: order.id, p_token: job.token });
        }
        return fail(502, "لم يؤكد مزوّد الدفع الاسترداد؛ لم تتغير الصلاحيات. راجع العملية قبل المحاولة مجدداً");
      }
      const p = reversed.data;
      if (p.id !== payment.id || p.amount !== order.total_halalas || p.currency !== "SAR"
          || p.metadata.order_id !== order.id || (typeof p.live === "boolean" && p.live !== order.live)
          || !(job.method === "void" ? p.status === "voided" : p.status === "refunded" && p.refunded === order.total_halalas)) return fail(502, "نتيجة الاسترداد غير مؤكدة؛ يلزم مراجعة لدى مزوّد الدفع");
    }
    // P3: the founder seat goes BEFORE the atomic finish. finish flips the order
    // to refunded and a retry is then refused at the status check, so a revoke
    // after it could never be retried. An error here leaves the order paid with
    // the claim in place: the retry skips the gateway (already reversed),
    // revokes ('none' the second time) and finishes.
    if (isMembership || isFounderPlanCampaignId(order.item_id)) {
      const revoked = await deps.admin.rpc("founder_revoke", { p_order: order.id, p_reason: "refund" });
      if (revoked.error) return unavailable();
    }
    const finished = await deps.admin.rpc("finish_payment_refund", { p_order: order.id, p_token: job.token, p_method: job.method });
    if (finished.error || !finished.data?.done) return unavailable();
    // l7: the VAT credit note for this reversal (void or refund), idempotent —
    // a duplicate finish fills a gap. Missing (SQL 20261127_30 not run) or
    // failed: the refund stands; the orders page offers «إصدار الإشعار الدائن».
    let creditNote: string | null = null;
    try {
      const note = await deps.admin.rpc("issue_payment_credit_note", { p_order: order.id });
      if (note.error) console.error("[refund] credit note not issued:", order.id, note.error.code);
      else creditNote = typeof (note.data as { number?: unknown } | null)?.number === "string" ? (note.data as { number: string }).number : null;
    } catch { console.error("[refund] credit note not issued:", order.id, "exception"); }
    // P7 review (finding 5): a void inside the 90-minute window gives the
    // coupon back (its coupon_usage row goes; the voided order leaves the
    // counted set). A later refund keeps it used. Never fails the refund;
    // runs on a duplicate finish too (idempotent).
    if (job.method === "void" && order.metadata?.coupon) await releaseCouponUsage(deps.admin, order.id);
    if (order.user_id && order.kind === "plan") {
      try { await deps.syncTier(order.user_id, finished.data.tier ?? "free"); }
      catch { console.error("[refund] tier metadata sync failed:", order.id); }
      // release 30: a refunded renewal takes the founder status back to the year still paid
      await syncFounderContinuity(deps.admin, order.user_id);
    }
    if (order.user_id && !finished.data.duplicate) {
      try { await deps.notify(order.user_id); }
      catch { console.error("[refund] notification failed:", order.id); }
    }
    return { status: 200, body: { refunded: true, creditNote } };
  } catch { return unavailable(); }
}
