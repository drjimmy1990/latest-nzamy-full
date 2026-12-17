/**
 * partnerOpsNoticeText.ts — the in-app notice the super admins get when another
 * member of the team moves money (owner package v4.5, file 01 §2–§3, TC-18:
 * «تسجيل فوري في audit_log + إرسال تنبيه للمالك عند كل استرداد أو رابط دفع»).
 *
 * It was the executive partner's alone while only his role could do it. Owner v9
 * (16 Dec 2026, OWN16-02) lets the super admin give «روابط السداد» to any member
 * by name, so every role but the super admin's own notifies. The text is
 * staff-facing (never a customer's), and names the role in Arabic only.
 *
 * Pure (relative imports), so `node --test` loads it.
 */
import { halalasAr } from "../payments/paymentLinks.ts";
import { STAFF_ROLE_LABELS_AR } from "./staffManagement.ts";
import { toStaffRole } from "./staffRoles.ts";

export type PartnerMoneyAction =
  | { kind: "payment_link_created"; referenceCode: string | null; customerName: string | null; totalHalalas: number | null; testMode: boolean }
  | { kind: "payment_link_canceled"; referenceCode: string | null; totalHalalas: number | null }
  | { kind: "refund"; orderId: string; totalHalalas: number | null; reason: string };

export const PARTNER_ROLE_AR = "الشريك التنفيذي";

/** Does this role's money action notify the super admins? Every known role but their own. */
export function notifiesSuperAdmins(role: unknown): boolean {
  const known = toStaffRole(role);
  return known !== null && known !== "super_admin";
}

/** Who did it, as the notice's title begins. */
function actorAr(role: unknown): string {
  const known = toStaffRole(role);
  return known === null || known === "partner_ops" ? PARTNER_ROLE_AR : `عضو الفريق (${STAFF_ROLE_LABELS_AR[known]})`;
}

function amount(h: number | null): string {
  return typeof h === "number" && Number.isSafeInteger(h) && h >= 0 ? halalasAr(h) : "—";
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function partnerMoneyNotice(action: PartnerMoneyAction, role: unknown = "partner_ops"): { title: string; body: string; href: string } {
  const who = actorAr(role);
  switch (action.kind) {
    case "payment_link_created":
      return {
        title: `${who} أنشأ رابط دفع ${action.referenceCode ?? ""}`.trim() + (action.testMode ? " (عملية تجريبية)" : ""),
        body: `${clip(action.customerName ?? "—", 80)} — ${amount(action.totalHalalas)}`,
        href: "/dashboard/admin/payment-links",
      };
    case "payment_link_canceled":
      return {
        title: `${who} ألغى رابط الدفع ${action.referenceCode ?? ""}`.trim(),
        body: `المبلغ: ${amount(action.totalHalalas)}`,
        href: "/dashboard/admin/payment-links",
      };
    case "refund":
      return {
        title: `${who} نفّذ استرداد دفعة`,
        body: [
          `العملية ${action.orderId.slice(0, 8)}`,
          action.totalHalalas === null ? null : amount(action.totalHalalas),
          `السبب: ${clip(action.reason, 200) || "—"}`,
        ].filter((x): x is string => x !== null).join(" — "),
        href: "/dashboard/admin/subscriptions/orders",
      };
  }
}
