/**
 * A-40 (profile audit 2026-12-10): which of a task page's cases are closed.
 * The board keeps a closed or cancelled case's tasks out of the active list
 * (taskFilters.visibleTasks); the statuses come from the case rows the tasks
 * route reads. Pure, so `node --test` loads it directly.
 */

/** service_requests statuses the case list files under «الأرشيف». */
export const CLOSED_CASE_STATUSES: ReadonlySet<string> = new Set(["completed", "cancelled"]);

export function closedCaseIdsOf(rows: ReadonlyArray<{ id?: unknown; status?: unknown }> | null | undefined): string[] {
  const out: string[] = [];
  for (const r of rows ?? []) {
    if (typeof r.id === "string" && r.id && typeof r.status === "string" && CLOSED_CASE_STATUSES.has(r.status)) out.push(r.id);
  }
  return out;
}
