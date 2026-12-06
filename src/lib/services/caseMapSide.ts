/**
 * caseMapSide.ts — l27 (owner 6 Dec 2026, section ٦): which store «خريطة
 * القضية» saves to for the caller.
 *
 * A company case is ONE service_requests row: the company filed it and a
 * lawyer (or a firm) works it, and both open the same id. The lawyer's map and
 * quick board (case_graphs / case_free_boards) hold one row per case, so a
 * company account gets its own pair beside them (business_case_graphs /
 * business_case_free_boards, 20261228_10) — neither side reads the other's.
 *
 * The routes (/api/v1/lawyer/case-graph/[caseId], /api/v1/lawyer/case-board/
 * [caseId]) pick the store from the caller's account type, never from the
 * request; RLS decides every row either way.
 */

export type CaseMapSide = "office" | "company";

export const CASE_MAP_STORES = {
  office: { graph: "case_graphs", board: "case_free_boards", open: "case_board_open" },
  company: { graph: "business_case_graphs", board: "business_case_free_boards", open: "business_case_map_open" },
} as const satisfies Record<CaseMapSide, { graph: string; board: string; open: string }>;

/** "corporate" is the only account type that reaches /dashboard/business (routeAccess.ts). */
export function caseMapSideFor(userType: string | null | undefined): CaseMapSide {
  return userType === "corporate" ? "company" : "office";
}
