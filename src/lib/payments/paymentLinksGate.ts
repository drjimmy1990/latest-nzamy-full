/**
 * paymentLinksGate.ts — who may use «روابط السداد».
 *
 * l20 (owner package of 28 Nov §8ج): the super admin only, fail-closed.
 * l21 (owner package v4.5, file 01 §2): also the executive partner
 * (partner_ops), monitored — each link he creates or cancels writes an audit
 * row and notifies the super admins (src/lib/auth/partnerOpsNotice.ts).
 *
 * The routes call requireStaff("payment_links.write") — an action only
 * super_admin and partner_ops hold in STAFF_MATRIX — and then this check on
 * the role it answered, so the screen stays closed to everyone else even if
 * that matrix row is ever widened. The list carries customers' phones, so
 * GET is behind the same pair. Pure, so `node --test` loads it.
 */
import { STAFF_ONLY_AR } from "../auth/staffDecision.ts";

/** The only roles that may use payment links. */
export const PAYMENT_LINK_ROLES: readonly string[] = Object.freeze(["super_admin", "partner_ops"]);

export function paymentLinksRoleRefusal(role: unknown): { status: 403; body: { error: string; code: string } } | null {
  return typeof role === "string" && PAYMENT_LINK_ROLES.includes(role)
    ? null
    : { status: 403, body: { error: STAFF_ONLY_AR, code: "forbidden_for_role" } };
}
