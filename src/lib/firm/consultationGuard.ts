/**
 * consultationGuard.ts — one line for a route that writes on a request or on a
 * row of it: whoever only supervises the firm's consultations is answered 403
 * before anything is written or read from storage (owner v10, 19 Dec 2026,
 * R30 Q14). The rule itself is consultationPrivacy.ts; the database holds the
 * same one (public.consultation_write_ok, 20270121_31).
 */
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { consultationRequestRefusal } from "./consultationPrivacy";

export async function refuseConsultationWrite(supabase: SupabaseClient, uid: string, requestId: string | null | undefined): Promise<NextResponse | null> {
  const refused = await consultationRequestRefusal(supabase, uid, requestId);
  return refused && NextResponse.json({ error: refused.error }, { status: refused.status });
}

/** The request behind a row the caller reads, then the rule. A row he does not read is the route's own 404. */
async function refuseRowWrite(
  supabase: SupabaseClient, uid: string, table: string, column: "request_id" | "case_request_id", id: string,
): Promise<NextResponse | null> {
  const { data, error } = await supabase.from(table).select(column).eq("id", id).maybeSingle();
  if (error) {
    console.error(`[consultation guard] ${table} read failed, the write is refused:`, error.message, error.code);
    return NextResponse.json({ error: "تعذّر التحقق من صلاحيتك الآن، ولم يُحفظ شيء. أعد المحاولة." }, { status: 503 });
  }
  return refuseConsultationWrite(supabase, uid, (data as Record<string, string | null> | null)?.[column]);
}

/** A contract's parties, obligations, payments, versions and its other party's identity number. */
export const refuseContractWrite = (supabase: SupabaseClient, uid: string, contractId: string) =>
  refuseRowWrite(supabase, uid, "contracts", "request_id", contractId);

/** An entry already recorded: cancelled or edited by the consultation's own people. */
export const refuseEntryWrite = (supabase: SupabaseClient, uid: string, table: "time_entries" | "lawyer_expenses" | "client_trust_ledger", id: string) =>
  refuseRowWrite(supabase, uid, table, "case_request_id", id);
