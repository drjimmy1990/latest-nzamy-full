import { NextResponse, NextRequest } from "next/server";
import { officePlanRefusal, officeRefusalUnlessMarketCase, officeScopeRefusal } from "@/lib/auth/assertOfficePlan";
import { dbWriteErrorJson, DB_ERROR_AR } from "@/lib/api/dbError";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { assertCourtPractice } from "@/lib/auth/assertCourtPractice";
import { firmCourtWriteRefusal } from "@/lib/auth/assertFirmCourtWrites";
import { firmForRecord } from "@/lib/auth/firmRecordScope";
import { resolveCaseRowFirmId } from "@/app/api/v1/cases/[id]/notes/_resolveFirmVisibility";
import { recordActivity, RequestEvent } from "@/lib/events";
import {
  type UiHearingType, type UiUrgency,
  VALID_UI_TYPES, VALID_UI_URGENCIES,
  typeToKind, urgencyToDb,
} from "@/lib/services/hearingVocabulary";
import { recordNotification } from "@/lib/notify";
import {
  HEARINGS_SELECT, hearingCaseInfosFor, hearingNamesFor, parseHearingAssignee, resolveOwnCase, toDto, type HearingRow,
} from "./_shared";
import { validateHearingDuration } from "@/lib/services/item59Labels";
import { DEADLINE_HEARING_KIND, hearingDurationMinutes, hearingStartMs } from "@/lib/services/scheduleClash";
import { hearingOverlapRefusal } from "@/app/api/v1/lawyer/consultations/_scheduleGuard";
import { refuseConsultationWrite } from "@/lib/firm/consultationGuard";

/**
 * /api/v1/lawyer/hearings — Phase 1 (خطة_البناء_الكاملة §5).
 *
 * Backed by `public.hearings` (migration 20260903_phase1_case_tables.sql),
 * NOT `service_requests`. Hearings used to be service_requests rows with
 * `metadata.hearing = true`, told apart from tasks/clients/cases only by a
 * jsonb flag; that table is what /dashboard/lawyer/hearings, the dashboard
 * summary and the case-file hearings tab each read a DIFFERENT slice of, by
 * hand, with three different classification bugs fixed in three different
 * places this wave. This route is the one place that shape gets read and
 * written now.
 *
 * ── WIRE VOCABULARY vs DB VOCABULARY ────────────────────────────────────────
 * The request/response bodies here use the vocabulary AddHearingModal has
 * always used — `type` (hearing/deadline/gov_review/client_meet/internal) and
 * `urgency` (critical/high/normal) — NOT the DB's `kind` and `urgency` CHECK
 * constraints, which are wider (`kind` also allows a generic "appointment";
 * `urgency` says "urgent" where the UI says "critical", and also allows "low",
 * which nothing here produces). The translation lives ONLY in this file —
 * `src/lib/services/hearingVocabulary.ts` — so a
 * caller never needs to know the DB enum exists, the same way tasks/route.ts
 * keeps DB_TO_TASK_STATUS local to itself.
 *
 * ── OWNERSHIP, NOT "WHATEVER RLS LETS THROUGH" ──────────────────────────────
 * RLS on `hearings` (can_access_case_row) also admits an ACTIVE firm colleague
 * of the row's owner — by design, so a firm's shared calendar is possible
 * later. This route is a lawyer's OWN diary, not that shared view, so GET
 * filters explicitly to `owner_user_id = uid` on top of RLS rather than
 * relying on the wider grant. A firm-wide calendar is a different query
 * (`?scope=firm`), not a relaxation of this one.
 *
 * N01-18 («جلساتي»): the diary is the caller's own hearings AND the ones a
 * colleague assigned to him (`assignee_user_id`, 20261124_50) — owner OR
 * assignee, the same rule «مهامي» follows. RLS only returns an assigned row
 * while the caller is an ACTIVE member of its firm.
 */

const VALID_TYPES = new Set<string>(VALID_UI_TYPES);
const VALID_URGENCIES = new Set<string>(VALID_UI_URGENCIES);

/**
 * GET /api/v1/lawyer/hearings
 * Query params:
 *   - caseId → only hearings linked to that case (case_request_id).
 *   - limit  → default 200. Production holds well under that across every
 *     account combined (verified 2026-09-03), so this is headroom, not a
 *     guess — same reasoning HEARINGS_FETCH_LIMIT documents client-side.
 *
 * Response: `{ data, total }` — NOT a bare array. tasks/route.ts shipped as a
 * bare array and paid for it later (a `.limit(50)` with no `total` to report
 * it against, and three call sites to change in lockstep to fix it). This is
 * a brand-new route with no existing caller to break, so it is done right the
 * first time.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get("caseId");
    const limitParam = Number(searchParams.get("limit"));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 500) : 200;

    // The diary (no caseId) lists the caller's own and assigned hearings
    // (N01-18). A case page (A-09) lists every hearing RLS lets him read on
    // that case, each with its owner's name; PATCH still limits who may act.
    // `user.id` is the session's own uuid, never request input, so it is safe
    // inside the PostgREST `or` string.
    let query = supabase
      .from("hearings")
      .select(HEARINGS_SELECT, { count: "exact" });

    if (caseId) query = query.eq("case_request_id", caseId);
    else query = query.or(`owner_user_id.eq.${user.id},assignee_user_id.eq.${user.id}`);

    const { data, error, count } = await query
      .order("hearing_date", { ascending: true })
      .order("hearing_time", { ascending: true, nullsFirst: false })
      .limit(limit);

    if (error) {
      console.error("[lawyer/hearings GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }

    const rows = (data ?? []) as HearingRow[];
    const [names, caseInfos] = await Promise.all([hearingNamesFor(supabase, user.id, rows), hearingCaseInfosFor(supabase, rows)]);
    return NextResponse.json({ data: rows.map((row) => toDto(row, user.id, names, caseInfos)), total: count ?? rows.length });
  } catch (err) {
    console.error("[lawyer/hearings GET] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * POST /api/v1/lawyer/hearings
 * Body: { type, date, time?, caseName?, caseRequestId?, urgency?, location?, notes?, title, durationMinutes?, confirmOverlap?, assigneeUserId? }
 *
 * `assigneeUserId` (N01-18, «المحامي المُكلَّف بالجلسة»): null / absent / the
 * caller = the caller attends. Anyone else must be an ACTIVE member of the
 * hearing's firm in a pleading role (parseHearingAssignee) — 400 otherwise,
 * and a solo lawyer can name nobody else. The database checks the same
 * (trg_hearings_assignee_member). The assignee gets a notification.
 *
 * Owner q357: a hearing with an hour is checked against the lawyer's
 * scheduled consultations and other timed hearings — 409 `hearing_overlap`
 * with the conflicts until the same body is sent with `confirmOverlap: true`.
 *
 * `durationMinutes` («مدة الجلسة», owner item 59): a whole number of minutes
 * from 5 to 1440, or null/absent for "not set" — see `validateHearingDuration`.
 *
 * `title` is composed by the CALLER (AddHearingModal already builds
 * `${typeLabel} — ${caseName}` client-side, the same as AddCaseModal does for
 * its own title) and stored verbatim — this route does not re-derive it, so
 * the Arabic labels stay defined in exactly one place, the modal's own
 * TYPE_OPTIONS.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    // Art. 18: a legal consultant does not manage hearings.
    const refused = await assertCourtPractice(supabase, user.id);
    if (refused) return refused;
    // Owner س٢١٢: hearings are «إدارة المكتب» — refused on the free side.
    const planLocked = await officePlanRefusal(supabase, "hearings", auth.userType);

    const body = await request.json();
    const {
      type, date, time, caseName, caseRequestId, urgency, location, notes, title, durationMinutes, confirmOverlap,
      assigneeUserId, entityScope,
    } = body as {
      type?: string; date?: string; time?: string; caseName?: string;
      caseRequestId?: string; urgency?: string; location?: string; notes?: string; title?: string;
      durationMinutes?: unknown; confirmOverlap?: unknown; assigneeUserId?: unknown; entityScope?: unknown;
    };
    // L20-06 (owner ٢٤٩): on the free side, only a hearing of a market case
    // assigned to him, kept to himself (no colleague: the team is paid). A
    // hearing linked to no case stays «إدارة المكتب».
    if (planLocked) {
      const toHimself = assigneeUserId === undefined || assigneeUserId === null || assigneeUserId === "" || assigneeUserId === user.id;
      const locked = toHimself
        ? await officeRefusalUnlessMarketCase(planLocked, supabase, user.id, [typeof caseRequestId === "string" ? caseRequestId.trim() : null])
        : planLocked;
      if (locked) return locked;
    }

    if (!type || !(VALID_TYPES as Set<string>).has(type)) {
      return NextResponse.json({ error: `type must be one of: ${[...VALID_TYPES].join(", ")}` }, { status: 400 });
    }
    // Wall-clock date, matching AddHearingModal's `<input type="date">` and
    // the column comment on hearings.hearing_date — never parsed through
    // `new Date()` here, only shape-checked and passed straight through.
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "date is required (YYYY-MM-DD)" }, { status: 400 });
    }
    if (!title || !title.trim()) {
      return NextResponse.json({ error: "title required" }, { status: 400 });
    }
    const uiUrgency: UiUrgency = urgency && (VALID_URGENCIES as Set<string>).has(urgency) ? (urgency as UiUrgency) : "normal";
    const parsedDuration = validateHearingDuration(durationMinutes);
    if (!parsedDuration.ok) {
      return NextResponse.json({ error: parsedDuration.error }, { status: 400 });
    }

    // q357: warn-then-confirm on a clash with the lawyer's own diary. A hearing
    // with no hour holds a day, not a slot, and a «موعد طعن / نهائي» marks a
    // day to act by — neither is checked.
    const startMs = typeToKind(type as UiHearingType) === DEADLINE_HEARING_KIND ? null : hearingStartMs(date, time);
    if (startMs !== null) {
      const refusal = await hearingOverlapRefusal(supabase, {
        lawyerUserId: user.id,
        startMs,
        durationMinutes: hearingDurationMinutes(parsedDuration.value),
        confirmOverlap: confirmOverlap === true,
      });
      if (refusal) return refusal;
    }

    // CODE-F17 / LIVE-F28: the link is the case ID, checked against the
    // caller's own cases — never the free text. An id that does not resolve is
    // refused (400), not saved as a silently unlinked hearing. A linked row's
    // display name is the case's own title, so the two cannot disagree; an
    // unlinked row keeps the typed label, which the diary marks «غير مرتبط بقضية».
    const metadata: Record<string, unknown> = {};
    let linkedCaseId: string | null = null;
    // A-39: a hearing on a case carries the CASE's firm, and only while the
    // caller is an active member of it (resolveCaseRowFirmId — the rule case
    // stages and deadlines follow); otherwise it is the owner's own row (null).
    // A hearing with no case is filed in the space the screen names, and one
    // that names none is the lawyer's own (owner v10, 19 Dec 2026, R30 Q17). On
    // a case, a failed membership read refuses the write (500); no firm is guessed.
    let firmId: string | null;
    let workFirmId: string | null;
    if (typeof caseRequestId === "string" && caseRequestId.trim()) {
      const linked = await resolveOwnCase(supabase, user.id, caseRequestId.trim());
      if (!linked.ok) return NextResponse.json({ error: linked.error }, { status: linked.status });
      linkedCaseId = linked.id;
      const readOnly = await refuseConsultationWrite(supabase, user.id, linkedCaseId);
      if (readOnly) return readOnly;
      workFirmId = linked.firmId;
      metadata.caseName = linked.title;
      const rowFirm = await resolveCaseRowFirmId(supabase, user.id, linked.firmId);
      if ("error" in rowFirm) return NextResponse.json({ error: rowFirm.error }, { status: rowFirm.status });
      firmId = rowFirm.firmId;
    } else {
      if (caseName && caseName.trim()) metadata.caseName = caseName.trim();
      const scope = await firmForRecord(supabase, user.id, { requestedScope: entityScope, userType: auth.userType });
      if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
      firmId = scope.firmId;
      workFirmId = firmId;
    }
    const closed = await officeScopeRefusal(supabase, { id: user.id, userType: auth.userType }, "hearings", firmId, linkedCaseId);
    if (closed) return closed;
    // B-05 + rule ح٢٣: a role that does not open «جلسات المكتب» adds none of these rows
    // to a case of his firm, nor one of the firm's on no case.
    const firmRoleRefusal = await firmCourtWriteRefusal(supabase, user.id, auth.userType, workFirmId);
    if (firmRoleRefusal) return firmRoleRefusal;

    // N01-18: the assignee, bounded by THIS hearing's firm.
    const parsedAssignee = await parseHearingAssignee(supabase, { assigneeId: assigneeUserId, ownerId: user.id, firmId });
    if (!parsedAssignee.ok) return NextResponse.json({ error: parsedAssignee.error }, { status: 400 });

    const { data, error } = await supabase
      .from("hearings")
      .insert({
        case_request_id: linkedCaseId,
        firm_id: firmId,
        owner_user_id: user.id,
        kind: typeToKind(type as UiHearingType),
        title: title.trim(),
        hearing_date: date,
        hearing_time: time || null,
        location: location?.trim() || "",
        urgency: urgencyToDb(uiUrgency),
        notes: notes?.trim() || "",
        // Sent only when set, so an unset duration leaves the column to its default.
        ...(parsedDuration.value !== null ? { duration_minutes: parsedDuration.value } : {}),
        // Sent only when set, like the duration.
        ...(parsedAssignee.value !== null ? { assignee_user_id: parsedAssignee.value } : {}),
        metadata,
      })
      .select(HEARINGS_SELECT)
      .single();

    if (error || !data) {
      return dbWriteErrorJson("lawyer/hearings POST", error);
    }

    // Never blocks the response and never fails the create — see recordActivity's own contract.
    await recordActivity({
      supabase,
      kind: RequestEvent.HEARING_CREATED,
      ownerUserId: user.id,
      firmId,
      actorUserId: user.id,
      caseRequestId: linkedCaseId,
      subjectTable: "hearings",
      subjectId: data.id,
      payload: { title: title.trim() },
    });

    const created = data as HearingRow;
    if (parsedAssignee.value) {
      await recordNotification({
        userId: parsedAssignee.value,
        title: "أُسندت إليك جلسة",
        body: `${title.trim()} — ${date}${time ? ` ${time}` : ""}`,
        href: "/dashboard/lawyer/hearings",
      });
    }
    const names = await hearingNamesFor(supabase, user.id, [created]);
    return NextResponse.json({ data: toDto(created, user.id, names) });
  } catch (err) {
    console.error("[lawyer/hearings POST] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
