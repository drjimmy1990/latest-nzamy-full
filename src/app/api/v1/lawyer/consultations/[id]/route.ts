import { NextResponse, NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { cardSpaceRefusal } from "@/lib/auth/firmRecordScope";
import { CONSULTATION_NOT_FOUND_AR, consultationAccess, consultationWriteRefusal } from "@/lib/firm/consultationPrivacy";
import { recordEvent, RequestEvent } from "@/lib/events";
import { recordNotification } from "@/lib/notify";
import {
  isConsultationStatus, isConsultationMode, isConsultationOutcome, consultationTransitionIssue,
  type ConsultationStatus,
} from "@/lib/services/consultationVocabulary";
import {
  CONSULTATION_SELECT, CONSULTATION_FORBIDDEN, hydrateConsultations, toConsultationDto,
  consultationDbErrorResponse, type ConsultationRow,
} from "../_shared";
import { withWalkInClients } from "../_walkInClient";
import { overlapRefusal } from "../_scheduleGuard";
import { DEFAULT_CONSULTATION_MINUTES, checkInstantSlot, pastSlotMessageAr } from "@/lib/services/consultationSchedule";

/**
 * /api/v1/lawyer/consultations/[id] — Phase 3, lawyer/firm side.
 *
 * GET is participant-scoped by RLS ("consultations select" — owner or active
 * firm member, narrowed by case_visible) and says in `canEdit` whether the
 * caller may change it: the firm account and the managing partner read every
 * consultation of their firm and change none (owner v10, 19 Dec 2026, R30 Q14). PATCH is lawyer/firm-only by RLS ("consultations update" —
 * `can_access_case_row(lawyer_user_id, firm_id)`, no requester branch): a
 * client account can read a row here but never write it, which is why the
 * update below distinguishes "not found" (404, before the write) from
 * "found but the write matched 0 rows" (403 — RLS silently refused it).
 */

function loadRow(supabase: SupabaseClient, id: string) {
  return supabase.from("consultations").select(CONSULTATION_SELECT).eq("id", id).maybeSingle();
}

/** GET /api/v1/lawyer/consultations/[id] — { data } or 404. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const { id } = await context.params;

    const { data, error } = await loadRow(supabase, id);
    if (error) {
      console.error("[lawyer/consultations/[id] GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: "تعذّر تحميل الاستشارة." }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: "الاستشارة غير موجودة" }, { status: 404 });

    const row = data as unknown as ConsultationRow;
    // Rule ح٦: a colleague's consultation, unless it was shared or he manages the firm.
    const access = await consultationAccess(supabase, user.id, row);
    if (access === "none") {
      return NextResponse.json({ error: CONSULTATION_NOT_FOUND_AR }, { status: 404 });
    }
    const extras = await withWalkInClients(supabase, [row], await hydrateConsultations(supabase, [row]));
    return NextResponse.json({ data: { ...toConsultationDto(row, extras.get(row.id)), canEdit: access === "edit" } });
  } catch (err) {
    console.error("[lawyer/consultations/[id] GET] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}

interface PatchBody {
  status?: string;
  scheduledAt?: string | null;
  durationMinutes?: number | null;
  mode?: string;
  specialty?: string | null;
  outcome?: string | null;
  feeSar?: number | null;
  feePaid?: boolean;
  cancelledReason?: string | null;
  lawyerClientId?: string | null;
  /** The lawyer saw the 409 overlap warning and saves anyway (LIVE-F35). */
  confirmOverlap?: boolean;
}

const NOTIFY_TITLE: Partial<Record<ConsultationStatus, string>> = {
  scheduled: "تمت جدولة استشارتك",
  completed: "اكتملت استشارتك",
  cancelled: "أُلغيت استشارتك",
  no_show: "لم تُعقد استشارتك",
};

/**
 * PATCH /api/v1/lawyer/consultations/[id]
 * Body: UpdateConsultationInput. Validates every field against the vocabulary
 * before writing; on an actual status change, best-effort keeps
 * `service_requests.status` in step, records a `request_events` row and
 * notifies the client — none of which can fail the response (Response is
 * always the freshly re-mapped consultation).
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const { id } = await context.params;

    const { data: existing, error: readError } = await loadRow(supabase, id);
    if (readError) {
      console.error("[lawyer/consultations/[id] PATCH] read failed:", readError.message, readError.code);
      return NextResponse.json({ error: "تعذّر تحميل الاستشارة." }, { status: 500 });
    }
    if (!existing) return NextResponse.json({ error: "الاستشارة غير موجودة" }, { status: 404 });
    const row = existing as unknown as ConsultationRow;
    // Rule ح٦: its own people change it; the firm's management reads it only.
    const refused = consultationWriteRefusal(await consultationAccess(supabase, user.id, row));
    if (refused) return NextResponse.json({ error: refused.error }, { status: refused.status });

    const body = (await request.json()) as PatchBody;
    const patch: Record<string, unknown> = {};

    if (body.status !== undefined) {
      if (!isConsultationStatus(body.status)) {
        return NextResponse.json({ error: "قيمة status غير صالحة." }, { status: 400 });
      }
      const issue = consultationTransitionIssue(row.status as ConsultationStatus, body.status, {
        scheduledAt: body.scheduledAt !== undefined ? body.scheduledAt : row.scheduled_at,
      });
      if (issue) return NextResponse.json({ error: issue }, { status: 400 });
      patch.status = body.status;
    }

    if (body.mode === "ai" || ((body.status === "scheduled" || body.scheduledAt != null) && (body.mode ?? row.mode) === "ai")) {
      return NextResponse.json({ error: "اختر طريقة تواصل مع المحامي لجدولة الاستشارة. لا يمكن حجز موعد مع الذكاء الاصطناعي." }, { status: 400 });
    }
    if (body.mode !== undefined) {
      if (!isConsultationMode(body.mode)) {
        return NextResponse.json({ error: "قيمة mode غير صالحة." }, { status: 400 });
      }
      patch.mode = body.mode;
    }

    if (body.outcome !== undefined) {
      if (body.outcome !== null && !isConsultationOutcome(body.outcome)) {
        return NextResponse.json({ error: "قيمة outcome غير صالحة." }, { status: 400 });
      }
      patch.outcome = body.outcome;
    }

    if (body.durationMinutes !== undefined) {
      if (body.durationMinutes !== null && (!Number.isInteger(body.durationMinutes) || body.durationMinutes < 5 || body.durationMinutes > 480)) {
        return NextResponse.json({ error: "مدة الاستشارة يجب أن تكون بين ٥ و٤٨٠ دقيقة." }, { status: 400 });
      }
      patch.duration_minutes = body.durationMinutes;
    }

    if (body.feeSar !== undefined) {
      if (body.feeSar !== null && (typeof body.feeSar !== "number" || !Number.isFinite(body.feeSar) || body.feeSar < 0)) {
        return NextResponse.json({ error: "قيمة الأتعاب يجب أن تكون رقماً موجباً." }, { status: 400 });
      }
      patch.fee_sar = body.feeSar;
    }

    if (body.feePaid !== undefined) {
      if (typeof body.feePaid !== "boolean") {
        return NextResponse.json({ error: "قيمة feePaid غير صالحة." }, { status: 400 });
      }
      patch.fee_paid = body.feePaid;
    }

    if (body.specialty !== undefined) {
      if (body.specialty !== null && typeof body.specialty !== "string") {
        return NextResponse.json({ error: "قيمة specialty غير صالحة." }, { status: 400 });
      }
      patch.specialty = body.specialty;
    }

    if (body.cancelledReason !== undefined) {
      if (body.cancelledReason !== null && typeof body.cancelledReason !== "string") {
        return NextResponse.json({ error: "قيمة cancelledReason غير صالحة." }, { status: 400 });
      }
      patch.cancelled_reason = body.cancelledReason;
    }

    // The slot must carry its zone (LIVE-F37: a zone-less string is read in
    // whatever zone the reader runs in). Whether it may be in the past is
    // decided below, once the resulting status is known.
    const nowMs = Date.now();
    let newSlotMs: number | null = null;
    if (body.scheduledAt !== undefined) {
      if (body.scheduledAt === null) {
        patch.scheduled_at = null;
      } else {
        const slot = checkInstantSlot(body.scheduledAt, nowMs, false);
        if (slot.kind !== "slot") {
          return NextResponse.json({ error: slot.kind === "invalid" ? slot.error : "موعد الاستشارة غير صالح." }, { status: 400 });
        }
        patch.scheduled_at = slot.startIso;
        newSlotMs = slot.startMs;
      }
    }

    // LIVE-F34 / LIVE-F35 — when the row ends up `scheduled`, its slot must be
    // ahead of now (Riyadh = the server clock, read per request) if it is a
    // NEW choice, and must not overlap the lawyer's other scheduled
    // consultations unless the lawyer confirms. A row that keeps the slot it
    // already had (e.g. only the mode changes) is not re-judged against now.
    {
      const resultStatus = (patch.status ?? row.status) as string;
      const storedMs = row.scheduled_at ? Date.parse(row.scheduled_at) : null;
      const effectiveMs = body.scheduledAt !== undefined ? newSlotMs : storedMs;
      const slotChanged = body.scheduledAt !== undefined && newSlotMs !== storedMs;
      const becomesScheduled = patch.status === "scheduled" && row.status !== "scheduled";
      const durationChanged = body.durationMinutes !== undefined && body.durationMinutes !== row.duration_minutes;
      if (resultStatus === "scheduled" && effectiveMs !== null && Number.isFinite(effectiveMs)) {
        if ((slotChanged || becomesScheduled) && effectiveMs <= nowMs) {
          return NextResponse.json({ error: pastSlotMessageAr(nowMs) }, { status: 400 });
        }
        if (slotChanged || becomesScheduled || durationChanged) {
          const duration = body.durationMinutes !== undefined && body.durationMinutes !== null
            ? body.durationMinutes
            : row.duration_minutes ?? DEFAULT_CONSULTATION_MINUTES;
          const refusal = await overlapRefusal(supabase, {
            lawyerUserId: row.lawyer_user_id ?? user.id,
            startMs: effectiveMs,
            durationMinutes: duration,
            excludeId: row.id,
            confirmOverlap: body.confirmOverlap === true,
          });
          if (refusal) return refusal;
        }
      }
    }

    if (body.lawyerClientId !== undefined) {
      if (body.lawyerClientId === null) {
        patch.lawyer_client_id = null;
      } else if (typeof body.lawyerClientId === "string" && body.lawyerClientId.trim()) {
        const { data: clientRow, error: clientError } = await supabase
          .from("lawyer_clients")
          .select("id, firm_id")
          .eq("id", body.lawyerClientId.trim())
          .maybeSingle();
        if (clientError) {
          console.error("[lawyer/consultations/[id] PATCH] lawyer_clients lookup failed:", clientError.message, clientError.code);
        }
        if (!clientRow) {
          return NextResponse.json({ error: "بطاقة الموكّل غير موجودة" }, { status: 400 });
        }
        // Owner v10 (19 Dec 2026), R30 Q17: a card of the consultation's own space. The one it already has stays.
        const otherSpace = clientRow.id === row.lawyer_client_id ? null : cardSpaceRefusal(clientRow.firm_id, row.firm_id, auth.userType);
        if (otherSpace) return NextResponse.json({ error: otherSpace.error }, { status: otherSpace.status });
        patch.lawyer_client_id = clientRow.id;
      } else {
        return NextResponse.json({ error: "قيمة lawyerClientId غير صالحة." }, { status: 400 });
      }
    }

    if (patch.status === "completed" && !row.ended_at) {
      patch.ended_at = new Date().toISOString();
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "لا يوجد تعديل مطلوب." }, { status: 400 });
    }

    const { data: updated, error: updateError } = await supabase
      .from("consultations")
      .update(patch)
      .eq("id", id)
      .select(CONSULTATION_SELECT)
      .maybeSingle();

    if (updateError) {
      console.error("[lawyer/consultations/[id] PATCH] update failed:", updateError.message, updateError.code);
      const { status, message } = consultationDbErrorResponse(updateError);
      return NextResponse.json({ error: message }, { status });
    }
    if (!updated) {
      return NextResponse.json(CONSULTATION_FORBIDDEN, { status: 403 });
    }
    const updatedRow = updated as unknown as ConsultationRow;

    const extras = await withWalkInClients(supabase, [updatedRow], await hydrateConsultations(supabase, [updatedRow]));
    const extraInfo = extras.get(updatedRow.id);

    const statusChanged = body.status !== undefined && body.status !== row.status;
    if (statusChanged) {
      // (a) keep the request in step — best-effort, never fails the response.
      // `{ count: "exact" }` matters here: the service_requests UPDATE policy
      // is `requester_user_id = auth.uid() or assigned_to = auth.uid()`, so a
      // firm colleague acting on a colleague's consultation (RLS lets them —
      // Phase 1 "consultations update" is can_access_case_row) but who is not
      // literally `assigned_to` matches 0 rows with `error === null`; without
      // the count check that silent miss would never be logged.
      try {
        if (updatedRow.status === "completed") {
          const { error, count } = await supabase
            .from("service_requests")
            .update({ status: "completed" }, { count: "exact" })
            .eq("id", updatedRow.request_id);
          if (error || !count) {
            console.error("[lawyer/consultations/[id] PATCH] request sync (completed) failed:", error?.message ?? "0 rows matched", error?.code);
          }
        } else if (updatedRow.status === "cancelled") {
          const { error, count } = await supabase
            .from("service_requests")
            .update({ status: "cancelled" }, { count: "exact" })
            .eq("id", updatedRow.request_id);
          if (error || !count) {
            console.error("[lawyer/consultations/[id] PATCH] request sync (cancelled) failed:", error?.message ?? "0 rows matched", error?.code);
          }
        } else if (updatedRow.status === "scheduled") {
          const { error, count } = await supabase
            .from("service_requests")
            .update({ status: "assigned" }, { count: "exact" })
            .eq("id", updatedRow.request_id)
            .eq("status", "pending_assignment");
          if (error) {
            console.error("[lawyer/consultations/[id] PATCH] request sync (scheduled) failed:", error.message, error.code);
          }
          // count === 0 here is also the ordinary case where the request was
          // not `pending_assignment` (already `assigned`/`in_review`) — not
          // logged as a failure, unlike the two branches above.
        }
      } catch (err) {
        console.error("[lawyer/consultations/[id] PATCH] request sync threw:", err);
      }

      // (b) audit event — best-effort.
      try {
        await recordEvent({
          supabase,
          requestId: updatedRow.request_id,
          event: RequestEvent.CONSULTATION_STATUS_CHANGED,
          actorUserId: user.id,
          metadata: { status: updatedRow.status },
        });
      } catch (err) {
        console.error("[lawyer/consultations/[id] PATCH] recordEvent threw:", err);
      }

      // (c) notify the client — best-effort.
      const notifyTitle = NOTIFY_TITLE[updatedRow.status as ConsultationStatus];
      if (notifyTitle && updatedRow.requester_user_id && updatedRow.requester_user_id !== user.id) {
        try {
          await recordNotification({
            userId: updatedRow.requester_user_id,
            title: notifyTitle,
            body: extraInfo?.title ?? "استشارة",
            href: `/dashboard/client/consultation/${updatedRow.request_id}`,
          });
        } catch (err) {
          console.error("[lawyer/consultations/[id] PATCH] recordNotification threw:", err);
        }
      }
    }

    return NextResponse.json({ data: toConsultationDto(updatedRow, extraInfo) });
  } catch (err) {
    console.error("[lawyer/consultations/[id] PATCH] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}
