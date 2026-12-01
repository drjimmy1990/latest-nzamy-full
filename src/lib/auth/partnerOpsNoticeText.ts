/**
 * partnerOpsNoticeText.ts — the in-app notice the super admins get when the
 * executive partner (partner_ops) moves money (owner package v4.5, file 01
 * §2–§3, TC-18): «تسجيل فوري في audit_log + إرسال تنبيه للمالك عند كل
 * استرداد أو رابط دفع».
 *
 * Only partner_ops actions notify: a super admin's own action is not
 * reported back to him. The text is staff-facing (never a customer's), and
 * names the role in Arabic only.
 *
 * Pure (one relative import), so `node --test` loads it.
 */
import { halalasAr } from "../payments/paymentLinks.ts";

export type PartnerMoneyAction =
  | { kind: "payment_link_created"; referenceCode: string | null; customerName: string | null; totalHalalas: number | null; testMode: boolean }
  | { kind: "payment_link_canceled"; referenceCode: string | null; totalHalalas: number | null }
  | { kind: "refund"; orderId: string; totalHalalas: number | null; reason: string };

export const PARTNER_ROLE_AR = "الشريك التنفيذي";

/** Does this role's money action notify the super admins? partner_ops only. */
export function notifiesSuperAdmins(role: unknown): boolean {
  return role === "partner_ops";
}

/** The reason recorded automatically when a licence decision refunds an order. */
export const LICENCE_REJECT_REFUND_REASON_AR = "رفض توثيق الرخصة";
export const LICENCE_APPROVE_REFUND_REASON_AR = "اعتماد توثيق الرخصة مع باقة محجوزة لا تُفعَّل";

/**
 * l21 fixer (review M1): a licence decision by partner_ops that refunds a
 * paid order (a founder seat or a held plan on rejection; a lower held plan
 * on approval) goes through the monitored refund path — the reason recorded
 * automatically and audited before money moves (refundCore `monitored`), and
 * the super admins notified after. null for every other role (unchanged).
 */
export function licenceDecisionRefundMonitor(
  role: unknown,
  decision: "approve" | "reject",
  typedReason: unknown,
): { role: string; reason: string } | null {
  if (!notifiesSuperAdmins(role)) return null;
  const base = decision === "reject" ? LICENCE_REJECT_REFUND_REASON_AR : LICENCE_APPROVE_REFUND_REASON_AR;
  const typed = typeof typedReason === "string" ? typedReason.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  return { role: "partner_ops", reason: typed ? `${base}: ${typed}` : base };
}

function amount(h: number | null): string {
  return typeof h === "number" && Number.isSafeInteger(h) && h >= 0 ? halalasAr(h) : "—";
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function partnerMoneyNotice(action: PartnerMoneyAction): { title: string; body: string; href: string } {
  switch (action.kind) {
    case "payment_link_created":
      return {
        title: `${PARTNER_ROLE_AR} أنشأ رابط دفع ${action.referenceCode ?? ""}`.trim() + (action.testMode ? " (عملية تجريبية)" : ""),
        body: `${clip(action.customerName ?? "—", 80)} — ${amount(action.totalHalalas)}`,
        href: "/dashboard/admin/payment-links",
      };
    case "payment_link_canceled":
      return {
        title: `${PARTNER_ROLE_AR} ألغى رابط الدفع ${action.referenceCode ?? ""}`.trim(),
        body: `المبلغ: ${amount(action.totalHalalas)}`,
        href: "/dashboard/admin/payment-links",
      };
    case "refund":
      return {
        title: `${PARTNER_ROLE_AR} نفّذ استرداد دفعة`,
        body: [
          `العملية ${action.orderId.slice(0, 8)}`,
          action.totalHalalas === null ? null : amount(action.totalHalalas),
          `السبب: ${clip(action.reason, 200) || "—"}`,
        ].filter((x): x is string => x !== null).join(" — "),
        href: "/dashboard/admin/subscriptions/orders",
      };
  }
}
