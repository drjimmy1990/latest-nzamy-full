import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { marketCaseExemption } from "@/lib/auth/officePages";
import { privateRow, storedPrivateRow, type StoredRowTable } from "@/lib/auth/firmRecordScope";
import {
  OFFICE_PLAN_UNAVAILABLE_AR,
  officeGateDecision,
  officeAudienceFor,
  officePlanRefusalBody,
  officeScopeRefusalBody,
  type OfficeFeature,
} from "@/lib/auth/officePlan";

/**
 * officePlanRefusal — owner س٢١٢ on the server: a paid «إدارة المكتب» write
 * (team & seats, cases & clients, shared documents, tasks / hearings,
 * invoices & reports) is refused to an account on the free side.
 *
 * Call it in a WRITE handler after the auth check, before the body is parsed
 * or anything is written:
 *
 *   const locked = await officePlanRefusal(supabase, "tasks", auth.userType);
 *   if (locked) return locked;
 *
 * Asks the database about the caller only (public.my_office_features_locked,
 * 20261206_70 — the session client, never the service role). A client, a
 * company, a paid lawyer, a founder and a paid firm's member pass; reads are
 * never gated, so what an account already holds stays readable.
 *
 *   403 { error: «… متاحة في باقة «إدارة المكتب».», code: "office_plan_required", linkHref, linkLabel }
 *   503 when the check itself failed (fail closed)
 *   null to go on — also before 20261206_70 is applied (logged once)
 */

let loggedNotInstalled = false;

export async function officePlanRefusal(
  supabase: SupabaseClient,
  feature: OfficeFeature,
  userType?: string | null,
): Promise<NextResponse | null> {
  let read: { data?: unknown; error?: { code?: string | null; message?: string } | null };
  try {
    read = await supabase.rpc("my_office_features_locked");
  } catch (err) {
    console.error("[officePlan] check threw:", err instanceof Error ? err.name : "error");
    read = { error: { code: "threw" } };
  }
  const decision = officeGateDecision(read);
  if (decision === "allow") return null;
  if (decision === "not_installed") {
    if (!loggedNotInstalled) {
      loggedNotInstalled = true;
      console.warn("[officePlan] my_office_features_locked() is missing (run 20261206_70); the office gate lets every write through");
    }
    return null;
  }
  if (decision === "locked") {
    // a lawyer is pointed at «إدارة المكتب», a firm / its member at the firm plans
    return NextResponse.json(officePlanRefusalBody(feature, officeAudienceFor(userType)), {
      status: 403,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  console.error("[officePlan] check failed:", read.error?.code ?? "no-data");
  return NextResponse.json({ error: OFFICE_PLAN_UNAVAILABLE_AR }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
}

/**
 * officeScopeRefusal — owner v10 (19 Dec 2026), R30 Q17: what a firm's member
 * files in his personal space «تتبع باقته الشخصية». officePlanRefusal asks one
 * question of the person (his plan OR his firm's); this one is asked of the row,
 * once its firm is known (`firmId`, null = his own), and before it is written —
 * the same public.office_scope_capped() the case and client limits ask.
 *
 *   const closed = await officeScopeRefusal(supabase, user, "contracts", firmId, caseId);
 *   if (closed) return closed;
 *
 * A row on a platform client's case assigned to him is let through, as before
 * (`caseId`, officeRefusalUnlessMarketCase). 403 names the ways out; 503 when the
 * question failed; null to go on — also before 20270121_30 is applied, when
 * officePlanRefusal alone decides, as it did.
 */
export async function officeScopeRefusal(
  supabase: SupabaseClient,
  user: { id: string; userType?: string | null },
  feature: OfficeFeature,
  firmId: string | null,
  caseId?: string | null,
): Promise<NextResponse | null> {
  const decision = officeGateDecision(await supabase.rpc("my_office_scope_locked", { p_firm: firmId }));
  if (decision === "allow" || decision === "not_installed") return null;
  const headers = { "Cache-Control": "private, no-store" };
  if (decision === "unavailable") {
    console.error("[officePlan] scope check failed");
    return NextResponse.json({ error: OFFICE_PLAN_UNAVAILABLE_AR }, { status: 503, headers });
  }
  // No plan reaches him at all: the sentence of officePlanRefusal.
  const person = officeGateDecision(await supabase.rpc("my_office_features_locked"));
  const body = person === "locked"
    ? officePlanRefusalBody(feature, officeAudienceFor(user.userType))
    : officeScopeRefusalBody(feature, firmId ? "firm" : "personal", user.userType);
  const locked = NextResponse.json(body, { status: 403, headers });
  return caseId ? officeRefusalUnlessMarketCase(locked, supabase, user.id, [caseId]) : locked;
}

/**
 * privateRowRefusal / storedRowRefusal — the same rule for a row that exists
 * (owner v10, 19 Dec 2026, R30 Q17; release 33): changing what he keeps in his
 * personal space follows his own plan, as adding to it does. Call it after
 * officePlanRefusal, before anything is written. The office's rows and a platform
 * client's case stay where officePlanRefusal left them, and reading is never asked.
 *
 *   const closed = await storedRowRefusal(supabase, user, "finance", "time_entries", id);
 *   if (closed) return closed;
 *
 * 403 with the ways out, 503 when a read failed, null to go on.
 */
type RowUser = { id: string; userType?: string | null };
async function refusePrivate(
  supabase: SupabaseClient,
  user: RowUser,
  feature: OfficeFeature,
  answer: "yes" | "no" | "unread",
): Promise<NextResponse | null> {
  if (answer === "no") return null;
  if (answer === "unread") return NextResponse.json({ error: OFFICE_PLAN_UNAVAILABLE_AR }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  return officeScopeRefusal(supabase, user, feature, null);
}

export async function privateRowRefusal(
  supabase: SupabaseClient,
  user: RowUser,
  feature: OfficeFeature,
  row: { firmId: string | null | undefined; caseId?: string | null },
): Promise<NextResponse | null> {
  return refusePrivate(supabase, user, feature, await privateRow(supabase, user.id, row));
}

export async function storedRowRefusal(
  supabase: SupabaseClient,
  user: RowUser,
  feature: OfficeFeature,
  table: StoredRowTable,
  id: string,
): Promise<NextResponse | null> {
  return refusePrivate(supabase, user, feature, await storedPrivateRow(supabase, user.id, table, id));
}

/**
 * L20-06 (owner ٢٤٩): the market-case exemption on top of officePlanRefusal.
 *
 *   const locked = await officeRefusalUnlessMarketCase(
 *     await officePlanRefusal(supabase, "cases", auth.userType), supabase, user.id, [caseId]);
 *   if (locked) return locked;
 *
 * Not locked → null (nothing read). A 503 (the check failed) stays a 503. A
 * 403 refusal is lifted only when every case id is a market case assigned to
 * this user (marketCasesExempt), read with the SESSION client (RLS: he sees
 * the case because it is his) — an unreadable or missing case, an empty id, or
 * no id keeps the refusal; a failed read answers 503 (fail closed).
 */
export async function officeRefusalUnlessMarketCase(
  locked: NextResponse | null,
  supabase: SupabaseClient,
  userId: string,
  caseIds: ReadonlyArray<string | null | undefined>,
): Promise<NextResponse | null> {
  if (!locked) return null;
  const decision = await marketCaseExemption(locked.status, caseIds, userId, async (ids) => {
    const { data, error } = await supabase
      .from("service_requests")
      .select("id, assigned_to, requester_user_id")
      .in("id", ids);
    if (error) console.error("[officePlan] market case read failed:", error.code ?? "no-code");
    return { rows: (data ?? null) as Array<Record<string, unknown>> | null, failed: !!error };
  });
  if (decision === "go") return null;
  if (decision === "keep") return locked;
  return NextResponse.json({ error: OFFICE_PLAN_UNAVAILABLE_AR }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
}
