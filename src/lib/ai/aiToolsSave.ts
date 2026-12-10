/**
 * R7-1 (review of the 2026-12-10 fixes; same problem as F-14): the tools
 * «حفظ» on /dashboard/admin/ai-usage writes the WHOLE `ai_tools` setting from
 * the table on screen. If that table was never read — the read failed, or is
 * still running — the save wrote `{}` (or every tool's default) over the
 * stored setting, which switches most paid tools off for the whole platform.
 * It is held until the stored setting was read, and never sends an empty table.
 */
export function aiToolsSaveBlocked(state: {
  toolsLoaded: boolean;
  saving: boolean;
  loading: boolean;
  rows: number;
}): boolean {
  return state.saving || state.loading || !state.toolsLoaded || state.rows === 0;
}
