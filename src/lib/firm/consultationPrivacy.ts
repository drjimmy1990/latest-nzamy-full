/**
 * consultationPrivacy.ts — owner v9 (16 Dec 2026), rule ح٦: «استشاراته فقط ما
 * لم توجد مشاركة صريحة أو إسناد واضح».
 *
 * A consultation booked inside a firm is read and changed by the person who
 * filed it, its lawyer, a colleague they added to its team
 * (case_team_members) and a colleague one of them handed a task on it. The
 * rule names no manager: the firm account and the managing partner see it once
 * it is shared with them.
 *
 * The database says the same thing for every reader (public.case_visible,
 * 20270119_20); this is the routes' half, so the answer does not depend on
 * which of the two arrived first. A share that cannot be read is no share.
 *
 * No `@/` import, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export interface ConsultationParties {
  request_id: string | null;
  firm_id: string | null;
  lawyer_user_id: string | null;
  requester_user_id: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** service_requests ids are uuids or plain tokens; anything else never reaches a filter. */
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const SHARE_CAP = 500;

export function consultationOpenTo(row: ConsultationParties, uid: string, sharedRequestIds: readonly string[]): boolean {
  if (!uid) return false;
  if (row.lawyer_user_id === uid || row.requester_user_id === uid) return true;
  return row.firm_id !== null && row.request_id !== null && sharedRequestIds.includes(row.request_id);
}

/**
 * The PostgREST `or=` filter of a consultations list: his own, then the shared
 * ones. `asLawyer` leaves out the ones he only booked as a client (the office map).
 */
export function consultationsOrFilter(uid: string, sharedRequestIds: readonly string[], asLawyer = false): string {
  if (!UUID_RE.test(uid)) throw new Error("consultationsOrFilter: uid is not a uuid");
  const own = [`lawyer_user_id.eq.${uid}`];
  if (!asLawyer) own.push(`requester_user_id.eq.${uid}`);
  const shared = [...new Set(sharedRequestIds.filter((id) => REQUEST_ID_RE.test(id)))];
  if (shared.length > 0) own.push(`request_id.in.(${shared.join(",")})`);
  return own.join(",");
}

/**
 * The requests somebody opened for him: the teams he was added to, and the
 * tasks another person handed him. Whether that person may share THIS
 * consultation is decided by the database.
 */
export async function sharedConsultationRequestIds(supabase: SupabaseClient, uid: string): Promise<string[]> {
  const [team, tasks] = await Promise.all([
    supabase.from("case_team_members").select("request_id").eq("user_id", uid).limit(SHARE_CAP),
    supabase.from("tasks").select("case_request_id, owner_user_id").eq("assignee_user_id", uid).not("case_request_id", "is", null).limit(SHARE_CAP),
  ]);
  for (const [what, res] of [["team", team], ["tasks", tasks]] as const) {
    if (res.error) console.error(`[consultation privacy] ${what} read failed, nothing counts as shared:`, res.error.message, res.error.code);
  }
  const ids = [
    ...((team.data ?? []) as Array<{ request_id: string | null }>).map((r) => r.request_id),
    ...((tasks.data ?? []) as Array<{ case_request_id: string | null; owner_user_id: string | null }>)
      .filter((r) => r.owner_user_id !== uid)
      .map((r) => r.case_request_id),
  ];
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id !== ""))];
}

/** One consultation, for a route that already read its row: may this caller open it? */
export async function mayOpenConsultation(supabase: SupabaseClient, uid: string, row: ConsultationParties): Promise<boolean> {
  if (consultationOpenTo(row, uid, [])) return true;
  return consultationOpenTo(row, uid, await sharedConsultationRequestIds(supabase, uid));
}
