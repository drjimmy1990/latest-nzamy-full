/**
 * profileVerifiedStamp.ts — owner reply of 8 Dec 2026, note 1 (item 2): a
 * lawyer approved by the team (lawyer_profiles.verification_status =
 * 'verified') kept profiles.verified_at empty, so the admin users list showed
 * him «pending» while his tools were open.
 *
 * THE RULING: one source decides — AI eligibility (and every licence gate)
 * reads lawyer_profiles.verification_status only (src/lib/auth/
 * verifiedProviderRead.ts, pinned by libraryAiAccessCopy.test.ts). The other
 * field is kept in step: approving a lawyer also stamps profiles.verified_at,
 * only when it is empty (an earlier stamp — e.g. the admin's own «verified»
 * switch — is kept). A rejection clears nothing: profiles.verified_at may
 * carry the admin's separate decision. 20270102_20 fills the lawyers already
 * approved.
 *
 * Never throws: the approval itself has already been written; a failed stamp
 * is logged and changes no answer the lawyer gets.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export async function stampProfileVerifiedAt(svc: SupabaseClient, userId: string, now: Date = new Date()): Promise<void> {
  try {
    const { error } = await svc
      .from("profiles")
      .update({ verified_at: now.toISOString() })
      .eq("id", userId)
      .is("verified_at", null);
    if (error) console.error("[verification] profiles.verified_at stamp failed:", error.code ?? "no-code");
  } catch (err) {
    console.error("[verification] profiles.verified_at stamp threw:", err instanceof Error ? err.name : "error");
  }
}
