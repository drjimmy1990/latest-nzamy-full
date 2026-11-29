/**
 * paymentLinksGate.ts — «روابط السداد» are for the super admin only (owner
 * package of 28 Nov §8ج: «محمية بصلاحية super_admin — fail-closed»).
 *
 * The routes call requireStaff("payments.refund") — an action only
 * super_admin holds in STAFF_MATRIX — and then this check on the role it
 * answered, so the screen stays closed to everyone else even if that matrix
 * row is ever widened. Pure, so `node --test` loads it.
 */
import { STAFF_ONLY_AR } from "../auth/staffDecision.ts";

export function superAdminOnlyRefusal(role: unknown): { status: 403; body: { error: string } } | null {
  return role === "super_admin" ? null : { status: 403, body: { error: STAFF_ONLY_AR } };
}
