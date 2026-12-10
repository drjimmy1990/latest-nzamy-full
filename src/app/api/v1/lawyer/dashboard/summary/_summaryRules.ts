/**
 * _summaryRules.ts — the decisions behind GET /api/v1/lawyer/dashboard/summary
 * (profile audit 2026-12-10). Pure, relative imports, so `node --test` runs it.
 *
 *   summaryCaseRows     A-27: which workspace rows are cases — the same rule
 *                       /dashboard/lawyer/cases applies (isLawyerCaseRow), so
 *                       «القضايا النشطة» and the case list count the same rows.
 *   marketCaseIdsOf     A-12: the cases that reached him from the market (he is
 *                       the assignee, someone else filed them) — the ones the
 *                       free side opens; null when the workspace is not known.
 *   marketCaseFlag      A-12: one row's answer — true / false, or null (unknown).
 *   CRITICAL_DEADLINE_DAYS  A-58: «مواعيد حرجة» = overdue or due within 3 days.
 */

import { isLawyerCaseRow } from "../../../../../dashboard/lawyer/cases/_caseListRules.ts";
import { isMarketClaimedCase } from "../../../../../../lib/auth/officePages.ts";

export const CRITICAL_DEADLINE_DAYS = 3;

export function summaryCaseRows<T extends { type: string | null; metadata: Record<string, unknown> | null }>(rows: readonly T[]): T[] {
  return rows.filter((r) => isLawyerCaseRow({ type: r.type ?? "", metadata: r.metadata ?? {} } as Parameters<typeof isLawyerCaseRow>[0]));
}

export function marketCaseIdsOf(
  rows: ReadonlyArray<{ id: string; assigned_to?: string | null; requester_user_id?: string | null }> | null,
  userId: string,
): Set<string> | null {
  if (rows === null) return null;
  return new Set(rows.filter((r) => isMarketClaimedCase(r, userId)).map((r) => r.id));
}

export function marketCaseFlag(caseId: string | null | undefined, marketIds: ReadonlySet<string> | null): boolean | null {
  if (typeof caseId !== "string" || caseId === "" || marketIds === null) return null;
  return marketIds.has(caseId);
}
