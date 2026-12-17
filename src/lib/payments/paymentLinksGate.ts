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
 * the access it answered, so the screen stays closed to everyone else even if
 * that matrix row is ever widened. v9 OWN16-02: a member the super admin gave
 * «روابط السداد» by name passes too (`extra`), and one it was taken from does
 * not. The list carries customers' phones, so GET is behind the same pair.
 * Pure, so `node --test` loads it.
 */
import { STAFF_ONLY_AR } from "../auth/staffDecision.ts";
import { staffCan, staffRoleOf, type StaffWho } from "../auth/staffRoles.ts";

/** The only roles that may use payment links by role. */
export const PAYMENT_LINK_ROLES: readonly string[] = Object.freeze(["super_admin", "partner_ops"]);

export function paymentLinksRoleRefusal(who: StaffWho): { status: 403; body: { error: string; code: string } } | null {
  // staffRoleOf first: anything without a known role is refused before it is read further.
  const role = staffRoleOf(who);
  const byRoleOrByName =
    role !== null &&
    (PAYMENT_LINK_ROLES.includes(role) ||
      (typeof who === "object" && who !== null && who.extra.includes("payment_links.write")));
  return byRoleOrByName && staffCan(who, "payment_links.write")
    ? null
    : { status: 403, body: { error: STAFF_ONLY_AR, code: "forbidden_for_role" } };
}
