/**
 * _shared.ts — the scope resolution the dashboard-notes routes share (N3.4).
 *
 * A note's `firm_id` is never taken from the request: it is derived here from
 * the scope and the linked case, with the same rules as a case-file note
 * (cases/[id]/notes/_resolveFirmVisibility.ts), and RLS re-checks it
 * (`case_note_scope_ok` in the WITH CHECK of 20261025_31).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveCaseTeamFirmId, resolveFirmVisibilityFirmId, type FirmRefusal } from "@/app/api/v1/cases/[id]/notes/_resolveFirmVisibility";
import { firmForCaselessNote, type NoteVisibility } from "@/lib/dashboardNotes/notesInput";

export async function resolveNoteFirmId(
  supabase: SupabaseClient,
  userId: string,
  visibility: NoteVisibility,
  caseRequestId: string | null,
): Promise<{ firmId: string | null } | FirmRefusal> {
  if (visibility === "private") return { firmId: null };
  if (visibility === "case_team") {
    if (!caseRequestId) return { error: "ملاحظة فريق القضية تحتاج قضية مرتبطة." };
    return resolveCaseTeamFirmId(supabase, userId, caseRequestId);
  }
  if (caseRequestId) return resolveFirmVisibilityFirmId(supabase, userId, caseRequestId);

  const { data, error } = await supabase
    .from("firm_members")
    .select("firm_id")
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(5);
  if (error) {
    console.error("[dashboard-notes] firm_members lookup failed:", error.message, error.code);
    // A-33: a failed read is a failure (500), never a refusal of the note.
    return { error: "تعذّر التحقق من عضويتك في المكتب.", status: 500 };
  }
  return firmForCaselessNote(((data ?? []) as Array<{ firm_id: string }>).map((r) => r.firm_id));
}
