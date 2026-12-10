import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { firmCourtWriteDecision, FIRM_COURT_WRITE_REFUSED_AR } from "@/lib/auth/firmCourtWrites";

/**
 * B-05 (profile audit 2026-12-10): the firm-role half of who may add a
 * hearing, a litigation stage or a statutory deadline. Reads the caller's
 * active firm memberships (own rows, RLS-scoped client) and refuses with 403
 * when any of their roles does not open «جلسات المكتب»; 503 when the read
 * fails. Returns null when the write may go on. Runs after assertCaseWorker.
 */
export async function firmCourtWriteRefusal(
  supabase: SupabaseClient,
  userId: string,
  userType: string | null | undefined,
): Promise<NextResponse | null> {
  if (userType === "admin") return null;
  const { data, error } = await supabase
    .from("firm_members")
    .select("role")
    .eq("user_id", userId)
    .eq("status", "active");
  if (error) console.error("[firmCourtWriteRefusal] firm_members read failed:", error.message, error.code);
  const memberRoles = error
    ? null
    : (data ?? []).map((r) => (typeof r.role === "string" ? r.role : "")); // an unreadable role refuses
  const decision = firmCourtWriteDecision({ isAdmin: false, memberRoles });
  if (decision === "allow") return null;
  if (decision === "unavailable") {
    return NextResponse.json({ error: "تعذّر التحقق من دورك في المكتب الآن. حاول مرة أخرى بعد قليل." }, { status: 503 });
  }
  return NextResponse.json({ error: FIRM_COURT_WRITE_REFUSED_AR, reason: "firm_role" }, { status: 403 });
}
