/**
 * _spaceCases.ts — ENH-15: the cases a viewer may see on a thinking space.
 *
 * ALWAYS called with the VIEWER's own RLS client: service_requests answers
 * only the cases he can open (every arm and restrictive layer of its
 * policies — a restricted case reaches its team only). What comes back is
 * both the readable set redactSpace needs and the titles the board shows.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ThinkingSpacePayload } from "@/lib/services/thinkingSpace";

/** Case ids per `.in(...)` (PostgREST puts them in the query string) — as the office graph. */
const ID_CHUNK = 150;

export function spaceCaseIds(p: ThinkingSpacePayload): string[] {
  return [...new Set(p.cards.flatMap((c) => (c.kind === "case" ? [c.case_id] : [])))];
}

/** id → title of the cases the viewer can open; null when the database could not answer. */
export async function readCaseTitles(supabase: SupabaseClient, caseIds: string[]): Promise<Map<string, string> | null> {
  const titles = new Map<string, string>();
  for (let i = 0; i < caseIds.length; i += ID_CHUNK) {
    const { data, error } = await supabase.from("service_requests").select("id, title").in("id", caseIds.slice(i, i + ID_CHUNK));
    if (error) {
      console.error("[thinking-space] case read failed:", error.message, error.code);
      return null;
    }
    for (const r of (data ?? []) as Array<{ id: string; title: string | null }>) titles.set(r.id, r.title ?? "");
  }
  return titles;
}
