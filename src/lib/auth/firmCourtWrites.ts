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
