/**
 * firmCourtWrites.ts — which firm roles add hearings, litigation stages and
 * statutory deadlines (B-05, profile audit 2026-12-10).
 *
 * The rule is the one «جلسات المكتب» already enforces on its page:
 * getFirmRouteDecision("/dashboard/firm/hearings", role). A member whose role
 * does not open that page does not add the same rows from a case page or
 * through POST /api/v1/lawyer/{hearings, case-stages/[caseId], deadlines}.
 * Reading stays as RLS decides.
 *
 * Owner v9 (16 Dec 2026), rule ح٢٣: «صلاحيات المكتب على قضايا المكتب فقط؛
 * والعمل الخاص يتبع استحقاقه الشخصي». The role counts on the cases of the firm
 * that gave it (rolesForWork); a case in no firm is the member's own work, and
 * his licence, his practice kind and his own plan rule it.
 *
 * Pure (type-only and relative imports), so `node --test` loads it directly.
 */

import { getFirmRouteDecision } from "../../constants/entityRouteAccess.ts";
import type { AffiliationRole } from "@/hooks/useUser";

const FIRM_COURT_ROUTE = "/dashboard/firm/hearings";

export const FIRM_COURT_WRITE_REFUSED_AR =
  "دورك في المكتب لا يتيح إضافة الجلسات ودرجات التقاضي والمهل؛ يضيفها فريق الترافع.";

/** null / undefined = no firm role (not a firm member): the firm rule does not apply. */
export function firmRoleMayWriteCourtRows(role: string | null | undefined): boolean {
  if (role === null || role === undefined) return true;
  return getFirmRouteDecision(FIRM_COURT_ROUTE, role as AffiliationRole).allowed;
}

/**
 * The roles that apply to one piece of work. `workFirmId`: the firm of the case
 * (null = a case in no firm), or undefined for a row on no case, which is
 * stamped with the caller's firm and so answers to every role he holds.
 * null memberships = the read failed, and stays null.
 */
export function rolesForWork(
  memberships: readonly { role: string; firmId: string | null }[] | null,
  workFirmId: string | null | undefined,
): string[] | null {
  if (memberships === null) return null;
  return memberships.filter((m) => workFirmId === undefined || m.firmId === workFirmId).map((m) => m.role);
}

/**
 * `memberRoles`: the roles of every ACTIVE firm membership of the caller, or
 * null when that read failed. Any refused role refuses; a failed read never
 * allows.
 */
export function firmCourtWriteDecision(input: {
  isAdmin: boolean;
  memberRoles: readonly string[] | null;
}): "allow" | "refuse" | "unavailable" {
  if (input.isAdmin) return "allow";
  if (input.memberRoles === null) return "unavailable";
  return input.memberRoles.every((r) => firmRoleMayWriteCourtRows(r)) ? "allow" : "refuse";
}
