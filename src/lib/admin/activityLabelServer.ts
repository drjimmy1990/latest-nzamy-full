import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { activitySignalsFromRow, judgeActivity, type ActivityLabel } from "./activityLabel";

/** account_activity_signals takes at most this many accounts. */
const MAX_ACCOUNTS = 200;

/**
 * The activity label of every asked account (owner v9 OWN15-02; the rule is
 * ./activityLabel.ts) — ONE call for the whole list. A failed read, or the
 * function not there yet (before 20270119_31), gives «غير متاح الآن» for each:
 * never «طبيعي» on a guess, and never an error to the screen that asked.
 */
export async function readActivityLabels(db: SupabaseClient, userIds: readonly string[], now: Date): Promise<Map<string, ActivityLabel>> {
  const ids = [...new Set(userIds)].slice(0, MAX_ACCOUNTS);
  const rows = new Map<string, unknown>();
  if (ids.length > 0) {
    const { data, error } = await db.rpc("account_activity_signals", { p_users: ids });
    if (error) console.error("[activity label] account_activity_signals failed:", error.code);
    for (const row of (error ? [] : data ?? []) as Array<{ user_id: string }>) rows.set(row.user_id, row);
  }
  return new Map(userIds.map((id) => [id, judgeActivity(activitySignalsFromRow(rows.get(id)), now.getTime())]));
}
