/**
 * deadlineScope.ts — owner v9 (16 Dec 2026), rule ح٣: «رادار المهل: يرى
 * المسند إليه مهله وما يخصه، والمدير وفق صلاحياته، مع تسجيل من علّم المهلة
 * بالإتمام».
 *
 * The database is the authority (20270119_23: policy «firm deadline: no-case
 * rows», my_deadlines(), trigger firm_deadline_status_guard). This is the same
 * rule for the routes, so they answer in words instead of a bare refusal, and
 * so it holds before that file is run.
 *
 *   manager — the firm account, or an ACTIVE managing partner, partner or
 *             senior lawyer (the roles that assign the firm's cases).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** = public.firm_deadline_manager (20270119_23). */
export const DEADLINE_MANAGER_ROLES = ["managing_partner", "partner", "senior_lawyer"] as const;

export const DEADLINE_CHANGE_REFUSED_AR = "يغيّر حالة المهلة صاحبها أو من أُسندت إليه قضيتها أو مدير المكتب.";
export const DEADLINE_FIRM_REFUSED_AR = "مهل المكتب كلها تظهر لمديري المكتب. تظهر لك مهلك ومهل القضايا المسندة إليك.";

/** The firms whose deadlines this caller manages. A failed read manages none. */
export async function managedFirmIds(supabase: SupabaseClient, uid: string): Promise<{ ok: boolean; firmIds: string[] }> {
  const [owned, member] = await Promise.all([
    supabase.from("firm_profiles").select("id").eq("owner_user_id", uid),
    supabase.from("firm_members").select("firm_id, role").eq("user_id", uid).eq("status", "active"),
  ]);
  if (owned.error || member.error) {
    console.error("[deadline scope] firm read failed, no firm is managed:", (owned.error ?? member.error)?.message, (owned.error ?? member.error)?.code);
    return { ok: false, firmIds: [] };
  }
  const ids = [
    ...((owned.data ?? []) as { id: string }[]).map((r) => r.id),
    ...((member.data ?? []) as { firm_id: string | null; role: string | null }[])
      .filter((r) => (DEADLINE_MANAGER_ROLES as readonly string[]).includes(r.role ?? ""))
      .map((r) => r.firm_id),
  ];
  return { ok: true, firmIds: [...new Set(ids.filter((v): v is string => !!v))] };
}

export interface DeadlineParties {
  owner_user_id: string | null;
  firm_id: string | null;
  case_request_id: string | null;
  kind?: string | null;
}

/** May this caller, who already reads the row, change it? */
export async function mayChangeDeadline(supabase: SupabaseClient, uid: string, row: DeadlineParties): Promise<"yes" | "no" | "unreadable"> {
  if (!row.firm_id || row.owner_user_id === uid || row.kind === "contract") return "yes";
  const managed = await managedFirmIds(supabase, uid);
  if (managed.firmIds.includes(row.firm_id)) return "yes";
  if (row.case_request_id) {
    const { data, error } = await supabase.rpc("firm_case_assigned", { p_request: row.case_request_id });
    if (error) {
      console.error("[deadline scope] case assignment read failed:", error.message, error.code);
      return "unreadable";
    }
    if (data === true) return "yes";
  }
  return managed.ok ? "no" : "unreadable";
}

/** The user who marked it done / cancelled, or null (open, or closed before this was recorded). */
export function deadlineClosedBy(status: string, metadata: Record<string, unknown> | null | undefined): string | null {
  if (status !== "done" && status !== "cancelled") return null;
  if (typeof metadata?.status_by === "string") return metadata.status_by;
  const history = Array.isArray(metadata?.status_history) ? (metadata.status_history as { to?: unknown; by?: unknown }[]) : [];
  const last = history.filter((h) => h?.to === status).at(-1);
  return typeof last?.by === "string" ? last.by : null;
}
