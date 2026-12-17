import { NextResponse, NextRequest } from "next/server";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { consultationsOrFilter, sharedConsultationRequestIds } from "@/lib/firm/consultationPrivacy";
import { CONSULTATION_STATUSES, isConsultationStatus } from "@/lib/services/consultationVocabulary";
import { CONSULTATION_SELECT, hydrateConsultations, toConsultationDto, type ConsultationRow } from "./_shared";
import { withWalkInClients } from "./_walkInClient";

/**
 * /api/v1/lawyer/consultations — Phase 3 (الاستشارات), lawyer/firm side.
 *
 * Backed by `public.consultations` (20260905_phase3_consultations_and_contracts.sql),
 * born automatically with its `service_requests` row (a trigger — see the
 * migration DECISION 2).
 *
 * Owner v9 (16 Dec 2026), rule ح٦: a firm member lists HIS consultations, and
 * a colleague's only when it was shared with him or a task on it was handed to
 * him (src/lib/firm/consultationPrivacy.ts; RLS 20270119_20 says the same).
 */

/**
 * GET /api/v1/lawyer/consultations?status=<ConsultationStatus>|all&limit
 * Response: { data: LawyerConsultation[], total } — RLS-scoped, newest first;
 * the screen does its own sorting by scheduled date.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status") || "all";
    const limitParam = Number(searchParams.get("limit"));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 200;

    if (statusParam !== "all" && !isConsultationStatus(statusParam)) {
      return NextResponse.json(
        { error: `status يجب أن يكون أحد: ${[...CONSULTATION_STATUSES, "all"].join(", ")}` },
        { status: 400 },
      );
    }

    let query = supabase.from("consultations").select(CONSULTATION_SELECT, { count: "exact" })
      .or(consultationsOrFilter(user.id, await sharedConsultationRequestIds(supabase, user.id)));
    if (statusParam !== "all") query = query.eq("status", statusParam);

    const { data, error, count } = await query.order("created_at", { ascending: false }).limit(limit);

    if (error) {
      console.error("[lawyer/consultations GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: "تعذّر تحميل الاستشارات." }, { status: 500 });
    }

    const rows = (data ?? []) as unknown as ConsultationRow[];
    const extras = await withWalkInClients(supabase, rows, await hydrateConsultations(supabase, rows));
    const dtos = rows.map((r) => toConsultationDto(r, extras.get(r.id)));

    return NextResponse.json({ data: dtos, total: count ?? dtos.length });
  } catch (err) {
    console.error("[lawyer/consultations GET] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}
