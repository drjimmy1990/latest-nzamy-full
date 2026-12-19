import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { firmCourtWriteDecision, rolesForWork, FIRM_COURT_WRITE_REFUSED_AR } from "@/lib/auth/firmCourtWrites";

/**
 * B-05 (profile audit 2026-12-10): the firm-role half of who may add a
 * hearing, a litigation stage or a statutory deadline. Reads the caller's
 * active firm memberships (own rows, RLS-scoped client) and refuses with 403
 * when any of their roles does not open «جلسات المكتب»; 503 when the read
 * fails. Returns null when the write may go on. Runs after assertCaseWorker.
 *
 * Owner v9 (16 Dec 2026), rule ح٢٣: `workFirmId` is the firm of the case (or
 * row) being written — null when it belongs to no firm, as a row on no case in
 * his personal space does (owner v10, 19 Dec 2026, R30 Q17). Undefined: every
 * firm role he holds counts.
 */
export async function firmCourtWriteRefusal(
  supabase: SupabaseClient,
  userId: string,
  userType: string | null | undefined,
  workFirmId?: string | null,
): Promise<NextResponse | null> {
  if (userType === "admin") return null;
  const { data, error } = await supabase
    .from("firm_members")
    .select("role, firm_id")
    .eq("user_id", userId)
    .eq("status", "active");
  if (error) console.error("[firmCourtWriteRefusal] firm_members read failed:", error.message, error.code);
  const memberRoles = rolesForWork(
    error ? null : (data ?? []).map((r) => ({ role: typeof r.role === "string" ? r.role : "", firmId: (r.firm_id as string | null) ?? null })), // an unreadable role refuses
    workFirmId,
  );
  const decision = firmCourtWriteDecision({ isAdmin: false, memberRoles });
  if (decision === "allow") return null;
  if (decision === "unavailable") {
    return NextResponse.json({ error: "تعذّر التحقق من دورك في المكتب الآن. حاول مرة أخرى بعد قليل." }, { status: 503 });
  }
  return NextResponse.json({ error: FIRM_COURT_WRITE_REFUSED_AR, reason: "firm_role" }, { status: 403 });
}
