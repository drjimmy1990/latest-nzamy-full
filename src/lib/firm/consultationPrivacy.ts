/**
 * consultationPrivacy.ts — who reads a consultation booked inside a firm, and
 * who changes it.
 *
 * CHANGES it (owner v9, 16 Dec 2026, rule ح٦: «استشاراته فقط ما لم توجد مشاركة
 * صريحة أو إسناد واضح»): the person who filed it, its lawyer, a colleague they
 * added to its team (case_team_members) and a colleague one of them handed a
 * task on it.
 *
 * READS it: those people, and since owner v10 (19 Dec 2026, R30 Q14) the firm
 * account and the firm's managing partners — «يريان كل استشارات المكتب
 * للإشراف (وتبقى محجوبة بين المحامين الزملاء إلا بإسناد أو إضافة)». They read
 * only: a write route answers them 403 (consultationWriteRefusal).
 *
 * A consultation with no firm_id (a member's personal space, or the market's)
 * is never opened through a firm.
 *
 * The database says the same thing for every reader (public.case_visible and
 * public.consultation_write_ok, 20270121_31); this is the routes' half, so the
 * answer does not depend on which of the two arrived first. A share or a
 * membership that cannot be read opens nothing.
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

/** One of the consultation's own people (see the header): he changes it. */
export function consultationOpenTo(row: ConsultationParties, uid: string, sharedRequestIds: readonly string[]): boolean {
  if (!uid) return false;
  if (row.lawyer_user_id === uid || row.requester_user_id === uid) return true;
  return row.firm_id !== null && row.request_id !== null && sharedRequestIds.includes(row.request_id);
}

/**
 * The PostgREST `or=` filter of a consultations list: his own, then the shared
 * ones. `asLawyer` leaves out the ones he only booked as a client (the office
 * map). `managedFirmIds` (managedConsultationFirmIds) adds every consultation
 * of the firms he owns or manages, to read.
 */
export function consultationsOrFilter(
  uid: string,
  sharedRequestIds: readonly string[],
  asLawyer = false,
  managedFirmIds: readonly string[] = [],
): string {
  if (!UUID_RE.test(uid)) throw new Error("consultationsOrFilter: uid is not a uuid");
  const own = [`lawyer_user_id.eq.${uid}`];
  if (!asLawyer) own.push(`requester_user_id.eq.${uid}`);
  const shared = [...new Set(sharedRequestIds.filter((id) => REQUEST_ID_RE.test(id)))];
  if (shared.length > 0) own.push(`request_id.in.(${shared.join(",")})`);
  const firms = [...new Set(managedFirmIds.filter((id) => UUID_RE.test(id)))];
  if (firms.length > 0) own.push(`firm_id.in.(${firms.join(",")})`);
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

/**
 * The firms whose consultations he reads for supervision: the ones he owns and
 * the ones he is an ACTIVE managing partner of. The same two arms as
 * public.case_visible (20270121_31).
 */
export async function managedConsultationFirmIds(supabase: SupabaseClient, uid: string): Promise<string[]> {
  const [owned, managed] = await Promise.all([
    supabase.from("firm_profiles").select("id").eq("owner_user_id", uid).limit(SHARE_CAP),
    supabase.from("firm_members").select("firm_id").eq("user_id", uid).eq("status", "active").eq("role", "managing_partner").limit(SHARE_CAP),
  ]);
  for (const [what, res] of [["owned firms", owned], ["memberships", managed]] as const) {
    if (res.error) console.error(`[consultation privacy] ${what} read failed, no firm counts as managed:`, res.error.message, res.error.code);
  }
  const ids = [
    ...((owned.data ?? []) as Array<{ id: string | null }>).map((r) => r.id),
    ...((managed.data ?? []) as Array<{ firm_id: string | null }>).map((r) => r.firm_id),
  ];
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && UUID_RE.test(id)))];
}

/** "edit" = one of its people; "read" = the firm account or a managing partner of its firm; "none" = it does not exist for him. */
export type ConsultationAccess = "edit" | "read" | "none";

/** One consultation, for a route that already read its row: what may this caller do with it? */
export async function consultationAccess(supabase: SupabaseClient, uid: string, row: ConsultationParties): Promise<ConsultationAccess> {
  if (consultationOpenTo(row, uid, [])) return "edit";
  if (!uid || row.firm_id === null) return "none";
  if (consultationOpenTo(row, uid, await sharedConsultationRequestIds(supabase, uid))) return "edit";
  return (await managedConsultationFirmIds(supabase, uid)).includes(row.firm_id) ? "read" : "none";
}

export const CONSULTATION_NOT_FOUND_AR = "الاستشارة غير موجودة";
/** What the office's management is told when it tries to change a consultation it only supervises. */
export const CONSULTATION_READ_ONLY_AR =
  "تطّلع على هذه الاستشارة بصفتك من إدارة المكتب. تعديلها والكتابة عليها لمحاميها ومن شوركت معه.";

/** The refusal of a write route, or null for the consultation's own people. */
export function consultationWriteRefusal(access: ConsultationAccess): { status: 403 | 404; error: string } | null {
  if (access === "edit") return null;
  return access === "read"
    ? { status: 403, error: CONSULTATION_READ_ONLY_AR }
    : { status: 404, error: CONSULTATION_NOT_FOUND_AR };
}

/**
 * The same refusal for a row that hangs on a request (a task, a contract, a
 * time entry …): null when the request is no firm consultation, or one this
 * caller does not read — the route's own rules decide then. A request that
 * cannot be read now is refused.
 */
export async function consultationRequestRefusal(
  supabase: SupabaseClient,
  uid: string,
  requestId: string | null | undefined,
): Promise<{ status: 403 | 404 | 503; error: string } | null> {
  if (!requestId) return null;
  const { data, error } = await supabase
    .from("service_requests")
    .select("id, firm_id, assigned_to, requester_user_id")
    .eq("id", requestId)
    .eq("type", "consultation")
    .maybeSingle();
  if (error) {
    console.error("[consultation privacy] request read failed, the write is refused:", error.message, error.code);
    return { status: 503, error: "تعذّر التحقق من صلاحيتك الآن، ولم يُحفظ شيء. أعد المحاولة." };
  }
  const row = data as { id: string; firm_id: string | null; assigned_to: string | null; requester_user_id: string | null } | null;
  if (!row || row.firm_id === null) return null;
  return consultationWriteRefusal(await consultationAccess(supabase, uid, {
    request_id: row.id, firm_id: row.firm_id, lawyer_user_id: row.assigned_to, requester_user_id: row.requester_user_id,
  }));
}
