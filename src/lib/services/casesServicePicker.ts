/**
 * casesServicePicker.ts — A-56 (profile audit 2026-12-10, Wave 4): the case
 * pickers of the finance screens (time / expenses / trust / fee statement,
 * and the issue form on /dashboard/lawyer/finance).
 *
 * The cases are the lawyer's own `service_requests` rows that his case list
 * shows (receiver "lawyer", `isLawyerCaseRow`) — the ids the ledger stores in
 * `case_request_id`. The list is bounded (CASE_PICKER_LIMIT); when the server
 * holds more rows than it sent (`cut`), the picker offers a search box that
 * asks the server again with `q` (title / client name / court,
 * caseSearchFilter.ts), so any case stays reachable without loading them all.
 *
 * Pure (relative imports only), so `node --test` loads it; casesService.ts
 * does the fetch.
 */

import { listFromApi, type ApiListResponse } from "./listRead.ts";
import { normalizeCaseSearch } from "./caseSearchFilter.ts";
import { isLawyerCaseRow } from "../../app/dashboard/lawyer/cases/_caseListRules.ts";

/** Rows asked for per read — the first page, and each search. */
export const CASE_PICKER_LIMIT = 200;

export interface CaseOption {
  id: string;
  title: string;
}

/**
 * `cut`: the server holds more of his rows than this read returned, so the
 * list is not all his cases — the picker then offers the search.
 */
export type CaseOptionsRead = { ok: true; options: CaseOption[]; cut: boolean } | { ok: false };

type ListRow = { id?: unknown; title?: unknown; type?: unknown; metadata?: unknown };

/** GET /api/v1/service-requests body → the case options (a failed or degraded read is `ok: false`). */
export function caseOptionsFromList(body: ApiListResponse<ListRow> | null | undefined): CaseOptionsRead {
  const read = listFromApi(body);
  if (!read.ok) return { ok: false };
  const options: CaseOption[] = [];
  for (const r of read.items) {
    if (!r || typeof r.id !== "string" || r.id === "") continue;
    const row = {
      type: typeof r.type === "string" ? r.type : "",
      metadata: r.metadata && typeof r.metadata === "object" ? (r.metadata as Record<string, unknown>) : {},
    };
    if (!isLawyerCaseRow(row as Parameters<typeof isLawyerCaseRow>[0])) continue;
    const title = typeof r.title === "string" ? r.title.trim() : "";
    options.push({ id: r.id, title: title || "قضية بلا عنوان" });
  }
  return { ok: true, options, cut: read.truncated };
}

/** The term sent as `q` — the case list's own normalisation; "" = no search. */
export function caseSearchTerm(raw: unknown): string {
  return normalizeCaseSearch(raw);
}

/**
 * The options to draw: a picked case that a later search did not return stays
 * listed under the name it was picked by, so the select never drops its value.
 */
export function withSelectedCase<T extends { id: string }>(
  options: readonly T[],
  selectedId: string,
  selected: T | null | undefined,
): T[] {
  if (!selectedId || options.some((o) => o.id === selectedId) || !selected || selected.id !== selectedId) return [...options];
  return [selected, ...options];
}

/**
 * The line under a case picker that offers the search: what the list is, or
 * what the search found. null = nothing to say (no search offered, or the
 * results are still coming / fit on screen).
 */
export function caseSearchNote(input: {
  offered: boolean;
  query: string;
  searching: boolean;
  resultCount: number;
  resultCut: boolean;
}): string | null {
  if (!input.offered) return null;
  if (!caseSearchTerm(input.query)) {
    return "تعرض القائمة أحدث قضاياك فقط — اكتب جزءاً من عنوان القضية أو اسم الموكل للوصول إلى غيرها.";
  }
  if (input.searching) return null;
  if (input.resultCount === 0) return "لا توجد قضايا مطابقة.";
  if (input.resultCut) return "النتائج أكثر مما يُعرض — زد كلمات البحث.";
  return null;
}
