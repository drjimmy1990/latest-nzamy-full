import { NextRequest, NextResponse } from "next/server";
import { dbErrorJson } from "@/lib/api/dbError";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { platformStaffStandingOf, staffMayActAsPlatformStaff } from "@/lib/access-control";
import { recordEvent, RequestEvent } from "@/lib/events";
import { dispatchToN8n } from "@/lib/n8n/dispatch";
import { buildWebhookPayload } from "@/lib/n8n/payload";
import { recordNotification } from "@/lib/notify";
import { stripInternalNotes } from "@/lib/services/internalNotes";
import { carriesAiContext, stripAiContextFor, withoutForeignAiContext } from "@/lib/services/requestAiContext";
import { openLogRpcOutcome, shouldLogRestrictedOpen } from "@/lib/firm/restrictedCaseOpenLog";
import { canRequesterCancel } from "@/lib/services/orderTransitions";
import { FREE_MEMO_CANCEL_BY_TEAM_AR, isFreeMemoRequest } from "@/lib/membership/freeMemo";
import { isAuthUnavailable, authUnavailableResponse, frozenAccountResponse } from "@/lib/auth/apiAuth";
import { staffMfaGate } from "@/lib/auth/staffMfaServer";
import {
  evaluateOrderEditability,
  validateEditedDescription,
} from "@/lib/services/orderEditGate";

/* ── سياسة التعديلات: ٤٨ ساعة / تعديلان ──────────────────────────────────────
 *
 * Owner ruling, 25 August: after the team delivers, the client may ask for a
 * revision TWICE, free, within 48 hours of delivery.
 *
 * This module is the ENFORCEMENT, not the display. Both numbers below are
 * re-derived here on every request from data that is already persisted on the
 * row — nothing the client sends is trusted, and nothing about how long the
 * client's tab has been open matters:
 *
 *   - the count comes from `metadata.revisions.length`, so a reload, a second
 *     tab, or a hand-rolled fetch all see the same two-request budget;
 *   - the deadline comes from `metadata.deliverable.deliveredAt`, written by
 *     the admin deliver branch (src/app/api/v1/admin/service-orders/[id]/
 *     route.ts — `deliveredAt: nowIso` inside the `deliverable` object). There
 *     is no `delivered_at` column, and `updated_at` is NOT a substitute: an
 *     admin claim bumps it too, so it would start the client's 48 hours at a
 *     moment nothing was delivered.
 *
 * `revisions` lives TOP-LEVEL under `metadata`, deliberately NOT nested inside
 * `metadata.deliverable`. The deliver branch rewrites `deliverable` wholesale
 * on every (re-)delivery, so a nested history would be erased by the very
 * re-delivery a revision asks for — the client's second request would then be
 * counted as their first, forever.
 *
 * The admin queue reads this same array; the shape is the contract:
 *   metadata.revisions: { requestedAt: ISO string, notes: string, index: 1-based }[]
 */
const REVISION_LIMIT = 2;
const REVISION_WINDOW_HOURS = 48;
const REVISION_WINDOW_MS = REVISION_WINDOW_HOURS * 60 * 60 * 1000;

/** One entry of `metadata.revisions`. */
interface OrderRevision {
  requestedAt: string;
  notes: string;
  index: number;
}

/**
 * `metadata.revisions`, defensively. `service_requests.metadata` is a JSONB
 * column stored verbatim from the client's POST body with no shape validation
 * (see the note in the admin route), so this must never assume it holds what
 * we last wrote — a non-array, or an array of nulls, has to count as "no
 * revisions used" without throwing, and it can only ever *lower* the count for
 * an order nobody has tampered with.
 */
function readRevisions(metadata: Record<string, unknown> | null | undefined): OrderRevision[] {
  const raw = metadata?.revisions;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is OrderRevision => entry != null && typeof entry === "object",
  );
}

/**
 * When the order was delivered, in epoch ms — or null when it has not been
 * delivered by the team at all.
 *
 * Fails closed on every unusable value (absent, empty, unparseable). Null is
 * not "assume now": defaulting to `Date.now()` — as the earlier draft of this
 * feature on `owner-edits` did — would hand a fresh 48-hour window to an order
 * with no delivery behind it. /ai/contract-drafter creates `ai_workspace` rows
 * already at status `completed` with no `metadata.deliverable` at all, so that
 * is a live case, not a hypothetical.
 */
function deliveredAtMs(metadata: Record<string, unknown> | null | undefined): number | null {
  const deliverable = metadata?.deliverable as Record<string, unknown> | undefined;
  const at = deliverable?.deliveredAt;
  if (typeof at !== "string" || at.trim() === "") return null;
  const ms = new Date(at).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Whether this order has ever been delivered by the team.
 *
 * Used by the cancel gate below, and it is load-bearing there: a revision
 * moves a delivered order back to `in_review`, which IS in
 * REQUESTER_CANCELLABLE, so without this check «طلب تعديل ثم إلغاء» would be a
 * two-step route around owner decision س٢ (a client must not cancel an order
 * that was already delivered) — with the real deliverable still attached.
 */
function hasBeenDelivered(metadata: Record<string, unknown> | null | undefined): boolean {
  return deliveredAtMs(metadata) !== null;
}

/**
 * The audit-log name for a revision request.
 *
 * `src/lib/events.ts` has no constant for this yet and is owned by another
 * agent this wave, so the literal lives here — matching the namespaced
 * vocabulary the rest of RequestEvent uses, and matching how the admin route
 * already writes its own `notification.whatsapp_*` names outside the enum.
 * `request_events.event` is a plain `text` column with no CHECK constraint
 * (20260518_client_workflow_backend_ready.sql:24), so this records correctly
 * today; when `RequestEvent.SERVICE_REQUEST_REVISION_REQUESTED` is added with
 * this exact value, swap the reference and no data migrates.
 */
const REVISION_REQUESTED_EVENT = RequestEvent.SERVICE_REQUEST_REVISION_REQUESTED;

/**
 * Map a raw service_requests row (snake_case) to the WorkflowRequest shape
 * (camelCase). `events` are attached separately by the GET [id] route and are
 * left untouched here.
 */
function toWorkflowRequest(row: Record<string, unknown>): Record<string, unknown> {
  return {
    ...row,
    createdAt: row.created_at ?? null,
    sourcePath: row.source_path ?? "",
    assignedTo: row.assigned_to ?? null,
    auditTrail: [],
  };
}

/**
 * PostgREST's code for «the filter matched zero rows» on `.single()`.
 * This repo already distinguishes it at src/app/api/v1/admin/library/route.ts:178
 * and src/app/api/v1/lawyer/finance/route.ts:151; same shape here.
 */
const PGRST_NO_ROWS = "PGRST116";

/**
 * A row read that FAILED, told apart from a row that is ABSENT.
 *
 * supabase-js does not throw when the database is unreachable, times out or
 * refuses — it RESOLVES with `{ data: null, error }`. Every `if (error || !row)
 * → 404` this file used to carry therefore answered «الطلب غير موجود» for a
 * statement timeout (57014), a gateway 503 and a dropped connection alike.
 *
 * The client half of this contract is explicit that it must not:
 * `getServiceRequestDetail` (src/lib/services/casesService.ts:177-181) maps 404
 * — and only 404 — to `null`, and throws on everything else, precisely so
 * /dashboard/lawyer/cases/[id] can keep "does not exist" and "could not be
 * read" apart in its four-state machine. Collapsing both onto 404 here made
 * that page print «القضية غير موجودة — قد يكون الرابط غير صحيح أو أن القضية
 * محذوفة» over a database that was merely busy: a lawyer told a live matter had
 * been deleted, with the «تعذّرت قراءة بيانات القضية» screen that exists for
 * exactly this case unreachable for the whole class of failure it was built for.
 *
 * `.single()` raises PGRST116 when the filter matched zero rows — that, and
 * only that, is the genuine absence, so it still falls through to each caller's
 * own 404. An RLS-denied SELECT arrives the same way and deliberately keeps
 * that 404: a SELECT policy FILTERS rows rather than raising, so a row the
 * caller may not see is zero rows too. Answering 500 for «it exists, but not
 * yours» would turn this endpoint into an existence oracle for any id a
 * stranger guessed.
 *
 * Returns the 500 to send, or null to carry on to the caller's own "not found"
 * branch. `code` is logged next to `message` because the code is the half that
 * says which failure it was.
 */
function readFailure(
  where: string,
  error: { code?: string; message?: string } | null,
): NextResponse | null {
  if (!error || error.code === PGRST_NO_ROWS) return null;
  console.error(
    `[service-requests ${where}] service_requests read failed:`,
    error.message,
    error.code,
  );
  return NextResponse.json(
    { error: "تعذّرت قراءة بيانات الطلب. حاول مرة أخرى.", reason: "read_failed" },
    { status: 500 },
  );
}

/**
 * GET /api/v1/service-requests/[id] — Get request detail with events
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  const { data: serviceRequest, error } = await supabase
    .from("service_requests")
    .select("*")
    .eq("id", id)
    .single();

  // Split, not collapsed — see readFailure() above. This is the read the
  // lawyer case-detail screen's whole error state depends on.
  const detailReadFailed = readFailure("GET", error);
  if (detailReadFailed) return detailReadFailed;

  if (!serviceRequest) {
    // The literal is load-bearing and stays byte-identical: OrderActions.tsx:69
    // and RevisionPanel.tsx:114 both document this exact 404 body, and
    // clientWorkflowRepository.ts:44 lists it among the strings it deliberately
    // never echoes.
    return NextResponse.json(
      { error: "Service request not found" },
      { status: 404 },
    );
  }

  // N16 (batch l12, 20261202_80): opening a RESTRICTED firm case is recorded
  // when the caller sees it only by office (firm owner, managing partner,
  // platform admin); the database function decides who that is and skips the
  // case's own lawyer and team. Fail-open: a failed write is logged here and
  // the case still opens (src/lib/firm/restrictedCaseOpenLog.ts).
  if (shouldLogRestrictedOpen(serviceRequest as { firm_id?: unknown; is_restricted?: unknown })) {
    const { error: openLogError } = await supabase.rpc("log_restricted_case_open", { p_request: id });
    if (openLogRpcOutcome(openLogError) === "failed") {
      console.error("[service-requests GET] restricted-case open log failed:", openLogError?.code);
    }
  }

  // Fetch events for this request.
  //
  // `error` is read and LOGGED rather than dropped, same reasoning as the
  // duplicate-ticket check in POST below: a failed read here resolves with
  // `{ data: null, error }`, `events ?? []` turns it into an empty timeline,
  // and the case page renders «لا يوجد سجل» over a case with ten entries — with
  // nothing anywhere saying why. Falling through with an empty list is still
  // the right behaviour and is NOT being changed: `request_events` has its own
  // RLS policies, so a caller who can read the request but not its timeline
  // must keep the working page rather than have the whole screen 500. Saying so
  // on the wire needs an envelope field this response has no room for — see the
  // DEFERRED note reported with this change.
  const { data: events, error: eventsError } = await supabase
    .from("request_events")
    .select("*")
    .eq("request_id", id)
    .order("created_at", { ascending: true });

  if (eventsError) {
    console.error(
      "[service-requests GET] events read failed:",
      eventsError.message,
      eventsError.code,
    );
  }

  // Phase 1 (2026-09-03): a hearing or task linked to this case
  // (activity_events.case_request_id = id) no longer writes a request_events
  // row — hearings and tasks stopped being service_requests rows in this same
  // wave, so recordActivity() (src/lib/events.ts) is what records them now.
  // Merged into the SAME `events` array below rather than returned as a
  // separate field: both the lawyer and client case-file pages read
  // `caseData.events` as one timeline, and giving them a second array to
  // remember to merge themselves is how a screen quietly stops showing half
  // of it. Mapped onto the same shape request_events rows have (`event`, not
  // `kind`) so the client's existing EVENT_LABELS lookup needs no branching
  // on which table a row came from.
  const { data: activityRows, error: activityError } = await supabase
    .from("activity_events")
    .select("id, kind, actor_user_id, actor_name, created_at")
    .eq("case_request_id", id)
    .order("created_at", { ascending: true });

  if (activityError) {
    console.error(
      "[service-requests GET] activity_events read failed:",
      activityError.message,
      activityError.code,
    );
  }

  const mergedEvents = [
    ...(events ?? []),
    ...(activityRows ?? []).map((row) => ({
      id: `activity-${row.id}`,
      request_id: id,
      event: row.kind,
      actor_user_id: row.actor_user_id,
      actor_name: row.actor_name,
      created_at: row.created_at,
    })),
  ].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  // F7 — fetch attachments for this request.
  // attachments schema: id, request_id, owner_user_id, file_name, storage_path,
  // mime_type, size_bytes, created_at. Map to the camelCase contract the
  // dashboard detail page expects.
  //
  // `error` read and logged for the same reason as `events` above, and left
  // non-fatal for the same reason: a failed attachments read currently renders
  // «لا توجد مستندات» on a case that has them, and the honest fix is a field on
  // this envelope, not a 500 that takes the whole page down with it.
  // .is("deleted_at", null): Phase 6 soft delete — a document in the bin
  // must not still appear on the request's document list.
  const { data: attachmentsRows, error: attachmentsError } = await supabase
    .from("attachments")
    .select("*")
    .eq("request_id", id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (attachmentsError) {
    console.error(
      "[service-requests GET] attachments read failed:",
      attachmentsError.message,
      attachmentsError.code,
    );
  }

  // Findings 183 (case header: «مُسندة إلى محامٍ» names no one) and 190
  // (document row: no uploader). Both are the same gap — `assigned_to` and
  // `attachments.owner_user_id` are UUIDs the RLS-scoped `supabase` client
  // cannot always resolve to a name: `profiles` SELECT only allows "read own
  // row" or "admin reads all", so a firm colleague reading a case assigned to
  // someone else, or a lawyer viewing a document the client uploaded, would
  // get null. Service-role lookup, same pattern as this route's PATCH
  // handler (`requesterProfile`, below) — best-effort, batched, never fails
  // the parent read.
  const assignedToId = (serviceRequest as Record<string, unknown>).assigned_to as string | null;
  const uploaderIds = Array.from(
    new Set(
      (attachmentsRows ?? [])
        .map((row) => (row as Record<string, unknown>).owner_user_id)
        .filter((v): v is string => typeof v === "string"),
    ),
  );
  const nameLookupIds = Array.from(
    new Set([...(assignedToId ? [assignedToId] : []), ...uploaderIds]),
  );
  const namesById: Record<string, string> = {};
  if (nameLookupIds.length > 0) {
    try {
      const svc = await createServiceClient();
      const { data: nameRows } = await svc
        .from("profiles")
        .select("id, display_name")
        .in("id", nameLookupIds);
      for (const row of nameRows ?? []) {
        const r = row as Record<string, unknown>;
        if (typeof r.id === "string" && typeof r.display_name === "string" && r.display_name.trim()) {
          namesById[r.id] = r.display_name;
        }
      }
    } catch (e) {
      console.error("[service-requests GET] name lookup failed:", (e as Error).message);
    }
  }

  const attachments = (attachmentsRows ?? []).map((row) => {
    const a = row as Record<string, unknown>;
    const ownerId = typeof a.owner_user_id === "string" ? a.owner_user_id : null;
    return {
      id: a.id,
      name: a.file_name ?? "",
      file_size: a.size_bytes ?? null,
      storage_path: a.storage_path ?? "",
      ...(a.mime_type != null ? { mime_type: a.mime_type } : {}),
      created_at: a.created_at ?? null,
      ...(ownerId && namesById[ownerId] ? { uploaderName: namesById[ownerId] } : {}),
      // attachments.source (upload / generated / imported / contract_version):
      // the lawyer case file shows it as «مصدر المستند» (owner item 59).
      ...(typeof a.source === "string" ? { source: a.source } : {}),
    };
  });

  // Task 3 — metadata.internalNotes is a private note admins write for the
  // team (see the admin PATCH route's deliver/cancel branches) and must
  // never reach a non-admin caller. This route serves it wholesale via
  // `select("*")`, and RLS alone does not answer "who is asking": once an
  // admin claims an ai_workspace order they become `assigned_to`, so an
  // admin viewing their own claimed order is a legitimate case, not just the
  // requester. Resolve admin-ness from profiles.user_type directly (same
  // pattern as this route's own PATCH handler below) and let the shared
  // stripInternalNotes() helper (also used by the list route and by
  // buildWebhookPayload) do the actual scrub — a single implementation
  // instead of a `delete` copied at every boundary this field crosses.
  const rawMetadata = (serviceRequest as Record<string, unknown>).metadata as
    | Record<string, unknown>
    | null;
  // G1 (fix pass): the AI summary an individual attached (metadata.ai_context)
  // goes to him, his assigned lawyer and platform staff only — not to a company
  // member RLS lets read the row. Staff is the same resolution as above.
  const row = serviceRequest as Record<string, unknown>;
  const ownRow = row.requester_user_id === user.id || row.assigned_to === user.id;
  let isAdmin = false;
  if (rawMetadata && typeof rawMetadata === "object" && (("internalNotes" in rawMetadata) || (carriesAiContext(rawMetadata) && !ownRow))) {
    const { data: callerProfile } = await supabase
      .from("profiles")
      .select("user_type")
      .eq("id", user.id)
      .maybeSingle();
    // Owner item 18 (l7): admin sight only on a session that passes the two-step rule;
    // marketing role unlock: and only for platform staff.
    isAdmin = (callerProfile?.user_type as string | undefined) === "admin" && (await staffMfaGate(supabase, user)).ok && (await staffMayActAsPlatformStaff(user.id, "admin"));
  }
  const sanitizedRequest = {
    ...(serviceRequest as Record<string, unknown>),
    metadata: stripAiContextFor(stripInternalNotes(rawMetadata, isAdmin), {
      viewerId: user.id,
      requesterId: row.requester_user_id,
      assignedTo: row.assigned_to,
      isStaff: isAdmin,
    }),
  };

  // A-17 (profile review 2026-12-10): a timeline or document list that could
  // not be read is named, so the case page says so (unreadablePartsOf) instead
  // of showing an empty section.
  const unreadable = [
    ...(eventsError || activityError ? ["events"] : []),
    ...(attachmentsError ? ["attachments"] : []),
  ];

  return NextResponse.json({
    data: {
      ...toWorkflowRequest(sanitizedRequest),
      events: mergedEvents,
      attachments,
      ...(unreadable.length > 0 ? { unreadable } : {}),
      ...(assignedToId && namesById[assignedToId] ? { assignedToName: namesById[assignedToId] } : {}),
    },
  });
}

/**
 * PATCH /api/v1/service-requests/[id] — Update request status/fields
 * Auto-creates an audit event for the status change.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // D6 (owner ٢٩٨): a frozen account (a pending deletion) changes nothing.
  const frozen = frozenAccountResponse(user);
  if (frozen) return frozen;

  const { id } = await context.params;
  const body = await request.json();

  // ── «طلب تعديل» — the revisions policy ────────────────────────────────────
  //
  // Handled BEFORE `rawPatch` below, and it has to be: this action carries no
  // `status`, so falling through would hit ALLOWED_PATCH_FIELDS, drop every
  // key, and answer 400 «لا توجد حقول صالحة للتحديث» — a refusal that says
  // nothing about the policy. It also must not be expressible as an ordinary
  // patch: `metadata` is off the allowlist precisely so a client can never
  // write that column directly, and this handler composes the new metadata
  // itself rather than accepting one.
  if (body.action === "request_revision") {
    // `metadata` is needed for BOTH the deadline and the count; `title` for
    // the team's notification body. The RLS-scoped client is deliberate — the
    // requester's own SELECT/UPDATE policies cover their own row, so there is
    // no reason to reach for the service client and lose that second check.
    const { data: existing, error: existingError } = await supabase
      .from("service_requests")
      .select("requester_user_id, assigned_to, receiver, status, metadata, title")
      .eq("id", id)
      .single();

    const revisionReadFailed = readFailure("PATCH request_revision", existingError);
    if (revisionReadFailed) return revisionReadFailed;

    if (!existing) {
      return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
    }

    // Ownership. Only the person who ordered the work may ask for it to be
    // changed — not the assignee, not an admin (the admin route is where the
    // team acts), and not a stranger who guessed the id.
    if ((existing.requester_user_id as string | null) !== user.id) {
      console.error(
        `[service-requests PATCH] revision refused (not requester): order=${id} caller=${user.id}`,
      );
      return NextResponse.json(
        { error: "غير مسموح بطلب تعديل على هذا الطلب.", reason: "not_owner" },
        { status: 403 },
      );
    }

    // The policy is the owner's ruling for the four AI-fulfilled services.
    // A `lawyer`/`firm` row reaching here would be a different agreement
    // entirely, so it is refused rather than quietly governed by these numbers.
    if ((existing.receiver as string | null) !== "ai_workspace") {
      return NextResponse.json(
        { error: "سياسة التعديلات لا تنطبق على هذا الطلب.", reason: "not_applicable" },
        { status: 409 },
      );
    }

    const metadata = (existing.metadata ?? {}) as Record<string, unknown>;
    const deliveredMs = deliveredAtMs(metadata);

    // Two conditions, one message: there is nothing to revise unless the team
    // has actually delivered. `status === "completed"` alone is not enough —
    // /ai/contract-drafter writes `completed` rows with no deliverable — and a
    // `deliveredAt` alone is not enough either, since an already-cancelled
    // order can carry one.
    if (existing.status !== "completed" || deliveredMs === null) {
      return NextResponse.json(
        {
          error: "لا يمكن طلب تعديل قبل تسليم المستند من فريق نظامي.",
          reason: "not_delivered",
        },
        { status: 409 },
      );
    }

    // Exact milliseconds, not the floored whole hours the earlier draft used:
    // flooring made the 49th hour read as "48" and pass the check, handing out
    // an extra hour of window at the boundary.
    const deadlineMs = deliveredMs + REVISION_WINDOW_MS;
    if (Date.now() > deadlineMs) {
      return NextResponse.json(
        {
          error: `انتهت مهلة التعديلات المجانية (${REVISION_WINDOW_HOURS} ساعة من التسليم). يمكنك فتح تذكرة دعم.`,
          reason: "window_expired",
        },
        { status: 409 },
      );
    }

    const revisions = readRevisions(metadata);
    if (revisions.length >= REVISION_LIMIT) {
      return NextResponse.json(
        {
          error: `استُهلك الحد الأقصى للتعديلات المجانية (${REVISION_LIMIT}). يمكنك فتح تذكرة دعم.`,
          reason: "quota_exhausted",
        },
        { status: 409 },
      );
    }

    // A revision with no notes is a re-delivery request the team cannot act
    // on. The cap is here so a single field cannot bloat the JSONB column the
    // whole order lives in.
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (notes === "") {
      return NextResponse.json(
        { error: "اكتب ملاحظات التعديل المطلوب.", reason: "empty_notes" },
        { status: 400 },
      );
    }
    if (notes.length > 2000) {
      return NextResponse.json(
        { error: "ملاحظات التعديل طويلة جداً (الحد ٢٠٠٠ حرف).", reason: "notes_too_long" },
        { status: 400 },
      );
    }

    // The revision object below is LOCAL, display-only data for the
    // notification text further down — it is not what actually gets
    // written. The write itself, and every check above it (ownership,
    // receiver, delivered/window/quota), is re-run from a fresh read INSIDE
    // `request_service_order_revision()`
    // (supabase/migrations/20260917_service_request_client_actions_rpc.sql)
    // — that migration's own header explains why: this route's checks were
    // the ONLY enforcement of the 48h/2-revision policy, and
    // `service_requests`' RLS UPDATE policy has no awareness of either, so
    // a direct PostgREST call (from native, or a hand-rolled fetch) could
    // always skip this file entirely. The RPC is now the only thing that
    // can write `metadata` on this table at all (see the migration's
    // column-level REVOKE) and re-implements the SAME compare-and-swap on
    // `status = 'completed'` this route used to do directly, so two
    // concurrent requests still cannot spend the same budget slot.
    const revision: OrderRevision = {
      requestedAt: new Date().toISOString(),
      notes,
      index: revisions.length + 1,
    };

    const { data: updated, error: updateError } = await supabase.rpc(
      "request_service_order_revision",
      { p_request_id: id, p_notes: notes },
    );

    if (updateError) {
      const reason = updateError.message;

      // `not_owner` is 403 (an authorization failure); every other reason
      // token the RPC can raise is a 409/400 state conflict the client can
      // see explained on the page — same split the removed inline checks
      // used, same Arabic copy.
      if (reason === "not_owner") {
        console.error(
          `[service-requests PATCH] revision refused (not requester): order=${id} caller=${user.id}`,
        );
        return NextResponse.json(
          { error: "غير مسموح بطلب تعديل على هذا الطلب.", reason: "not_owner" },
          { status: 403 },
        );
      }
      const known: Record<string, { error: string; status: number }> = {
        not_found: { error: "الطلب غير موجود", status: 404 },
        not_applicable: { error: "سياسة التعديلات لا تنطبق على هذا الطلب.", status: 409 },
        not_delivered: { error: "لا يمكن طلب تعديل قبل تسليم المستند من فريق نظامي.", status: 409 },
        window_expired: {
          error: `انتهت مهلة التعديلات المجانية (${REVISION_WINDOW_HOURS} ساعة من التسليم). يمكنك فتح تذكرة دعم.`,
          status: 409,
        },
        quota_exhausted: {
          error: `استُهلك الحد الأقصى للتعديلات المجانية (${REVISION_LIMIT}). يمكنك فتح تذكرة دعم.`,
          status: 409,
        },
        empty_notes: { error: "اكتب ملاحظات التعديل المطلوب.", status: 400 },
        notes_too_long: { error: "ملاحظات التعديل طويلة جداً (الحد ٢٠٠٠ حرف).", status: 400 },
        conflict: { error: "تغيّرت حالة الطلب. حدّث الصفحة ثم حاول مرة أخرى.", status: 409 },
      };
      const mapped = known[reason];
      if (mapped) {
        return NextResponse.json({ error: mapped.error, reason }, { status: mapped.status });
      }
      console.error("[service-requests PATCH] revision update failed:", reason);
      return NextResponse.json(
        { error: "تعذّر تسجيل طلب التعديل. حاول مرة أخرى.", reason: "write_failed" },
        { status: 500 },
      );
    }
    if (!updated) {
      return NextResponse.json(
        { error: "تغيّرت حالة الطلب. حدّث الصفحة ثم حاول مرة أخرى.", reason: "conflict" },
        { status: 409 },
      );
    }

    // ── side-channels: best-effort, never break the write ────────────────────
    // Same shape as the admin route's deliver/cancel branches: one
    // `request_events` row for the audit log, one in-app notification for the
    // other side. No n8n dispatch — resolvePath() has no path for this event,
    // so a call would be inert, and the outbound WhatsApp workflows are about
    // telling the CLIENT something, which is the wrong direction here.
    try {
      await recordEvent({
        supabase,
        requestId: id,
        event: REVISION_REQUESTED_EVENT,
        actorUserId: user.id,
        actorName: "العميل",
      });
    } catch (e) {
      console.error("[service-requests PATCH] revision recordEvent failed:", e);
    }

    // Whoever the order is assigned to; falling back to the admin who
    // delivered it, since `assigned_to` can be null on an order delivered
    // without a claim.
    //
    // Treat both candidates as untrusted. Today the POST keeps `assigned_to`
    // only when it is the caller, CREATE_STATUS_ALLOWLIST
    // (src/lib/services/ownCaseStatus.ts) has no `completed`, and only the
    // staff deliver action (admin/service-orders/[id]) writes `deliveredBy`.
    // Earlier versions let a requester forge a delivered order with any
    // `deliveredBy`, which made this action a notification cannon (arbitrary
    // recipient, requester-written title); the check below stays so that a
    // regression there cannot reopen it.
    //
    // So the recipient is confirmed to be platform staff (the shared check:
    // an admin by type that is not marketing) before anything is sent.
    // The service-role client is required for this lookup, not a shortcut:
    // `profiles` only has "read own profile" and "admins read all profiles"
    // SELECT policies, so the RLS-scoped client would return null for every
    // other user and the check would refuse every legitimate notification too
    // — the same trap the n8n block further down documents. Read-only, one
    // column, inside a best-effort block that never touches the write above.
    const deliverable = metadata.deliverable as Record<string, unknown> | undefined;
    const teamUserId =
      (existing.assigned_to as string | null) ??
      (typeof deliverable?.deliveredBy === "string" ? deliverable.deliveredBy : null);
    if (teamUserId) {
      try {
        const svc = await createServiceClient();
        const { data: teamProfile } = await svc
          .from("profiles")
          .select("user_type")
          .eq("id", teamUserId)
          .maybeSingle();
        // platform staff only: an assignee later given the «تسويق» role (an
        // admin by type) cannot open service orders, so it gets no notice
        if ((await platformStaffStandingOf(teamUserId, (teamProfile?.user_type as string | undefined) ?? null)) === "staff") {
          await recordNotification({
            userId: teamUserId,
            title: "طلب تعديل من العميل",
            body: `${(existing.title as string | null) ?? "طلب خدمة"} — التعديل ${revision.index} من ${REVISION_LIMIT}`,
            href: "/dashboard/admin/service-orders",
          });
        } else {
          // Not an error state worth failing on: a genuinely unclaimed order
          // has no admin to notify, and the revision is recorded either way —
          // the admin queue surfaces it from `metadata.revisions`, which is
          // the durable signal. Logged because the other reason to land here
          // is the forgery above.
          console.error(
            `[service-requests PATCH] revision notification skipped, recipient is not an admin: order=${id} recipient=${teamUserId}`,
          );
        }
      } catch (e) {
        console.error("[service-requests PATCH] revision notification failed:", e);
      }
    }

    // Never return `updated` wholesale: `select()` brings back the raw row,
    // `metadata.internalNotes` included, and the caller here is by definition
    // the client. Same strip the GET above applies, with `isAdmin: false` —
    // this branch already proved the caller is the requester, and a requester
    // reading their own order is exactly the case the note must not cross.
    return NextResponse.json({
      data: toWorkflowRequest({
        ...(updated as Record<string, unknown>),
        metadata: stripInternalNotes(
          (updated as Record<string, unknown>).metadata as Record<string, unknown> | null,
          false,
        ),
      }),
    });
  }

  // ── «تعديل الطلب» — owner item ٥ ──────────────────────────────────────────
  //
  // Handled here, before `rawPatch`, for exactly the reason `request_revision`
  // above is: this action carries no `status`, so falling through would hit
  // ALLOWED_PATCH_FIELDS, drop every key and answer «لا توجد حقول صالحة
  // للتحديث» — a refusal that tells the client nothing about why. And it must
  // not be expressible as an ordinary patch: `description` is off the
  // allowlist on purpose (RLS lets any participant write ANY column on their
  // own row), so this handler is the only path that can change it, and it
  // enforces the window before it does.
  if (body.action === "edit_details") {
    const { data: existing, error: existingError } = await supabase
      .from("service_requests")
      .select("requester_user_id, assigned_to, status, metadata, description, title")
      .eq("id", id)
      .single();

    const editReadFailed = readFailure("PATCH edit_details", existingError);
    if (editReadFailed) return editReadFailed;

    if (!existing) {
      return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
    }

    const gate = evaluateOrderEditability({
      requesterUserId: existing.requester_user_id as string | null,
      callerUserId: user.id,
      status: existing.status as string | null,
      assignedTo: existing.assigned_to as string | null,
      metadata: existing.metadata as Record<string, unknown> | null,
    });
    if (!gate.editable) {
      // 403 for "not yours", 409 for "the work moved on" — the second is a
      // state conflict the client can see explained on the page, not an
      // authorisation failure.
      return NextResponse.json(
        { error: gate.message, reason: gate.reason },
        { status: gate.reason === "not_owner" ? 403 : 409 },
      );
    }

    const validated = validateEditedDescription(body.description);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const previous = typeof existing.description === "string" ? existing.description : "";
    if (validated.value === previous) {
      // Not an error, and deliberately not a write either: an unchanged save
      // would append a history entry recording that nothing changed and put a
      // «عُدِّل» pill on the admin card for no reason.
      return NextResponse.json({ success: true, unchanged: true });
    }

    // `evaluateOrderEditability`/`validateEditedDescription` above still run
    // first for the fast, friendly path — but the actual write, and every
    // one of these same checks, is re-run from a fresh read INSIDE
    // `edit_service_request_description()`
    // (supabase/migrations/20260917_service_request_client_actions_rpc.sql).
    // That migration's own header explains why: `description`/`metadata`
    // are off `ALLOWED_PATCH_FIELDS` precisely because RLS lets any
    // participant write them directly, and this route's own gate was the
    // ONLY thing that ever stopped that — a fact its own comment already
    // stated. The RPC is now the only path that CAN write either column
    // (see the migration's column-level REVOKE), so a direct PostgREST call
    // bypassing this route entirely hits the same wall this route does.
    const { data: updated, error: updateError } = await supabase.rpc(
      "edit_service_request_description",
      { p_request_id: id, p_new_description: validated.value },
    );

    if (updateError) {
      const reason = updateError.message;
      if (reason === "not_owner" || reason === "not_pending" || reason === "already_assigned" || reason === "already_delivered") {
        // Same messages `evaluateOrderEditability` already produced — the
        // RPC re-derives the identical gate from a fresh read, so a caller
        // who raced past the pre-check above (the order moved on between
        // the two reads) still gets the exact same Arabic explanation.
        const messages: Record<string, string> = {
          not_owner: "لا يمكن تعديل طلب لم تقدّمه بنفسك.",
          not_pending: "بدأ العمل على هذا الطلب — لم يعد التعديل متاحاً. تواصل مع الفريق لأي إضافة.",
          already_assigned: "استلم الفريق هذا الطلب — لم يعد التعديل متاحاً. تواصل مع الفريق لأي إضافة.",
          already_delivered: "تم تسليم هذا الطلب. استخدم «طلب تعديل» على المستند المسلَّم.",
        };
        return NextResponse.json(
          { error: messages[reason], reason },
          { status: reason === "not_owner" ? 403 : 409 },
        );
      }
      if (reason === "not_found") {
        return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
      }
      if (reason === "invalid_description") {
        // Should not happen — `validateEditedDescription` above already
        // confirmed `validated.ok`, so this is the RPC's own defense-in-depth
        // re-validation refusing something the pre-check missed.
        return NextResponse.json({ error: "تفاصيل الطلب مطلوبة." }, { status: 400 });
      }
      // Was `{ error: updateError.message }` — a raw PostgREST string, in
      // English, on a branch whose only caller ECHOES the body onto the screen:
      // OrderEditPanel.tsx:64 renders `body.error` and falls back to Arabic
      // only when it is absent. Its comment there reasons that «this handler
      // answers in Arabic on every refusal it owns», which was true of the gate
      // and of the validator and never of this line. Arabic on screen, the
      // machine cause in the log — same shape as the revision branch's
      // write_failed above.
      console.error("[service-requests PATCH] edit_details update failed:", reason);
      return NextResponse.json(
        { error: "تعذّر حفظ التعديل. حاول مرة أخرى.", reason: "write_failed" },
        { status: 500 },
      );
    }

    // Best-effort, exactly like every other side-channel in this file: the
    // edit is already saved and a failed audit row must not undo it.
    try {
      await recordEvent({
        supabase,
        requestId: id,
        event: RequestEvent.SERVICE_REQUEST_UPDATED,
        actorUserId: user.id,
        actorName: "العميل",
      });
    } catch (e) {
      console.error("[service-requests PATCH] edit_details recordEvent failed:", e);
    }

    return NextResponse.json({ success: true, data: updated });
  }

  const rawPatch = body.patch ?? body;
  const keyMap: Record<string, string> = {
    sourcePath: 'source_path',
    assignedTo: 'assigned_to',
    auditEvent: '__skip__',
  };
  // Column allowlist — a participant (requester or assignee) may only move a
  // request's status through this endpoint. `metadata`, `assigned_to`,
  // `payment`, `type`, and `receiver` are deliberately excluded: RLS lets any
  // participant write ANY column on their own row, and this was half of a
  // cross-tenant document leak (a client could point metadata.deliverable at
  // another tenant's attachment). No real caller sends anything beyond
  // `status` today (verified against every call site behind
  // workflowService.ts and clientWorkflowRepository.ts). Keys not on this
  // list are silently dropped (not 400'd), matching the existing
  // `auditEvent` skip below.
  const ALLOWED_PATCH_FIELDS = new Set<string>(['status']);
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawPatch)) {
    if (keyMap[k] === '__skip__') continue;
    const mapped = keyMap[k] ?? k;
    if (!ALLOWED_PATCH_FIELDS.has(mapped)) continue;
    patch[mapped] = v;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      { error: "لا توجد حقول صالحة للتحديث" },
      { status: 400 },
    );
  }

  // Task 6d — gate status transitions by role. RLS's UPDATE policy is
  // `requester_user_id = auth.uid() or assigned_to = auth.uid()`, which lets a
  // requester PATCH their own order's status to ANYTHING, including
  // `completed` — sending themselves a false completion notification/n8n
  // dispatch and pulling their own order out of the admin queue. The base
  // rule guards on the *target* status: a requester may only cancel their own
  // order; every other target requires the assignee or an admin. Task 1 then
  // adds a *current*-status guard on top, for `ai_workspace` orders only —
  // see canRequesterCancel below.
  if ("status" in patch) {
    // Gate on presence, not on being a string: a non-string status (e.g.
    // `{status: 0}`) still passes the Task 6b allowlist and must not slip
    // past this check unexamined — it can never equal "cancelled" below, so
    // a bare requester correctly gets refused rather than silently writing
    // an unrecognized status that would vanish from the status-filtered
    // admin queue.
    const targetStatus = patch.status;

    const { data: existing, error: existingError } = await supabase
      .from("service_requests")
      // `status` is here for Task 1's cancellation lock below. Without it
      // `existing.status` is `undefined`, `canRequesterCancel(String(...))`
      // sees `""` and refuses EVERY client cancel — the guard would fail
      // closed so hard it would break the working case.
      //
      // `metadata` joined it for the revisions policy: the lock has to survive
      // an order that was delivered and then sent back to `in_review` by a
      // revision request. See hasBeenDelivered() at the top of this file.
      .select("requester_user_id, assigned_to, receiver, status, metadata")
      .eq("id", id)
      .single();

    // The same collapse the GET carried, and the same lie: a PATCH that reports
    // «لم يعد هذا الطلب موجوداً» over a statement timeout tells a client their
    // order is gone. OrderActions.tsx keys its Arabic copy off the STATUS CODE
    // (cancelErrorAr, :93-98), so this split is what moves a cancel-during-an-
    // outage from «لم يعد هذا الطلب موجوداً» to «تعذّر إلغاء الطلب. حاول مرة
    // أخرى.» — a retry instead of a false bereavement.
    const statusGateReadFailed = readFailure("PATCH status", existingError);
    if (statusGateReadFailed) return statusGateReadFailed;

    if (!existing) {
      return NextResponse.json(
        { error: "Service request not found" },
        { status: 404 },
      );
    }

    const requesterId = (existing.requester_user_id as string | null) ?? null;
    const assigneeId = (existing.assigned_to as string | null) ?? null;
    const receiver = (existing.receiver as string | null) ?? null;
    const isRequester = requesterId === user.id;
    const isAssignee = assigneeId != null && assigneeId === user.id;

    let permitted: boolean;

    if (receiver === "ai_workspace") {
      // Follow-up to the original Task 6d fix: `assigned_to` is client-
      // supplied at POST with no server-side check (only `requester_user_id`
      // is RLS-constrained on insert), so a requester could self-assign at
      // creation and satisfy `isAssignee` below on their own order — the
      // exact "self-assign then self-complete" bypass a security review
      // caught. Rather than weaken `isAssignee` in a way that also 403s the
      // lawyer dashboard's legitimate self-tracking of its own
      // contracts/cases (same person is intentionally both requester and
      // assignee there — see the `else` branch), the four AI-fulfillment
      // services (`receiver='ai_workspace'`) get their own, stricter rule:
      // through this RLS-scoped handler, the ONLY allowed move is the
      // requester cancelling their own order. Every other transition for
      // these orders belongs to Task 8's admin route, which uses
      // `createServiceClient()` and never reaches this handler — so there is
      // no legitimate `isAssignee`/`isAdmin` case to preserve here.
      //
      // This holds even though `receiver` is itself client-supplied at POST:
      // Task 8's admin queue filters on `receiver='ai_workspace'`, the same
      // field this gate keys on. A requester who lies about `receiver` to
      // dodge this branch has simultaneously pulled their order out of the
      // only queue an admin will ever look at — self-completing an order no
      // admin was ever going to fulfil, with no real deliverable behind it.
      // Dodging the gate means dodging the prize, so `receiver` does not
      // need to be locked down at POST for this to hold.
      //
      // Task 1 (owner decision س٢, 20 August): «قفل إمكانية الإلغاء على
      // مستوى الـ Backend Server فور تحول الطلب إلى completed، ولا يُعتمد
      // على إخفاء الزر فقط.» Until now this branch checked only the CALLER
      // and the TARGET status, never the CURRENT one, so a direct PATCH
      // cancelled an order the admin had already delivered — the real
      // deliverable still attached to it. `canRequesterCancel` adds the
      // missing source-status check and fails closed on anything it does
      // not model. `String(existing.status ?? "")` rather than a cast: a
      // null/absent status must land on `""` (refused), not on the string
      // "null", and never throw here.
      //
      // The `!hasBeenDelivered` conjunct is the revisions policy's half of
      // that same lock, and it exists because the policy opened a way around
      // the status check rather than through it: «طلب تعديل» moves a delivered
      // order from `completed` back to `in_review`, and `in_review` IS in
      // REQUESTER_CANCELLABLE. Without this, a client could request a
      // revision and then cancel the order — the delivered file still
      // attached, the team's work already done. Deriving it from
      // `metadata.deliverable.deliveredAt` rather than from the status makes
      // the lock a property of "was this ever delivered", which no later
      // status change can undo.
      //
      // It only ever NARROWS what was permitted before: an order that has
      // never been delivered has no `metadata.deliverable`, so the conjunct is
      // true and the outcome is identical for every ordinary cancel. The one
      // status where a deliverable normally exists — `completed` — was already
      // refused by canRequesterCancel. /ai/contract-drafter's `completed` rows
      // carry no `deliverable` at all (page.tsx:103-113) and are likewise
      // unaffected, being refused by the status check as before.
      //
      // l21 fixer (review H1): a LAWYER30 free memo's status belongs to the
      // team — the database refuses every session status write on it
      // (trg_01_service_requests_free_memo_lock), so the lawyer cannot cancel
      // it, get the credit back and ask again. Say so here, before the write.
      if (isFreeMemoRequest(existing.metadata)) {
        return NextResponse.json(
          { error: FREE_MEMO_CANCEL_BY_TEAM_AR, reason: "free_memo" },
          { status: 409 },
        );
      }
      permitted =
        isRequester &&
        targetStatus === "cancelled" &&
        canRequesterCancel(String(existing.status ?? "")) &&
        !hasBeenDelivered(existing.metadata as Record<string, unknown> | null);
    } else {
      // Unchanged from the original Task 6d rule. Covers lawyer/firm
      // self-tracking (contracts, cases, hearings) where the same person is
      // legitimately both requester and assignee of their own record —
      // `assigned_to` is null until an admin claims an order (Task 8), so an
      // admin acting on an unclaimed order is NOT the assignee; resolve
      // admin-ness from `profiles.user_type` directly rather than assuming
      // either implies the other.
      let isAdmin = false;
      if (!isAssignee) {
        const { data: callerProfile } = await supabase
          .from("profiles")
          .select("user_type")
          .eq("id", user.id)
          .single();
        // Owner item 18 (l7): admin power only on a session that passes the two-step rule;
        // marketing role unlock: and only for platform staff.
        isAdmin = (callerProfile?.user_type as string | undefined) === "admin" && (await staffMfaGate(supabase, user)).ok && (await staffMayActAsPlatformStaff(user.id, "admin"));
      }
      permitted =
        isAssignee || isAdmin || (isRequester && targetStatus === "cancelled");
    }

    if (!permitted) {
      console.error(
        `[service-requests PATCH] refused status transition: order=${id} caller=${user.id} target=${targetStatus}`,
      );
      return NextResponse.json(
        { error: "غير مسموح بتنفيذ هذا الإجراء" },
        { status: 403 },
      );
    }
  }

  // This plain `.update(patch)` is unchanged for the isAssignee/isAdmin
  // transitions above — those legitimately write `status` to values other
  // than 'cancelled' and must keep working exactly as before. The
  // `isRequester && targetStatus === "cancelled"` case above is now ALSO
  // backed by `enforce_requester_cancel_lock()`
  // (supabase/migrations/20260917_service_request_client_actions_rpc.sql),
  // a trigger that fires on every `status` write regardless of code path —
  // so even if the `permitted` check above ever had a bug that let an
  // illegitimate requester-cancel through, the database itself refuses it.
  // That migration's own header explains why a trigger, not a column
  // REVOKE, is what `status` specifically needed (unlike `description`/
  // `metadata` further up this file, which the RPCs there made the ONLY
  // writable path for).
  const { data, error } = await supabase
    .from("service_requests")
    .update(patch)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    // The trigger's own refusal surfaces here as an ordinary Postgres error
    // with this exact message — translate it to the same 409 the removed
    // pre-check would have produced, rather than a raw 500. This should
    // never actually fire for a caller the `permitted` check above already
    // approved; it exists for the case where it disagrees with the trigger.
    // l21 fixer (H1): the free-memo lock's own refusal (a race past the check above)
    if (error.message === "free_memo_status_locked") {
      return NextResponse.json(
        { error: FREE_MEMO_CANCEL_BY_TEAM_AR, reason: "free_memo" },
        { status: 409 },
      );
    }
    if (error.message === "conflict") {
      return NextResponse.json(
        { error: "لا يمكن إلغاء هذا الطلب في وضعه الحالي.", reason: "conflict" },
        { status: 409 },
      );
    }
    return dbErrorJson("service-requests/[id] PATCH", error);
  }

  // Auto-create audit event (namespaced vocabulary via recordEvent).
  const eventName = patch.status
    ? RequestEvent.SERVICE_REQUEST_STATUS_CHANGED
    : RequestEvent.SERVICE_REQUEST_UPDATED;
  await recordEvent({
    supabase,
    requestId: id,
    event: eventName,
    actorUserId: user.id,
  });

  // Best-effort push to n8n (inert unless N8N_WEBHOOK_BASE_URL is set): dispatch.ts
  // routes to /request-assigned or /request-completed by the new status. Never breaks the update.
  try {
    const { data: actorProfile } = await supabase
      .from("profiles")
      .select("id, display_name, user_type")
      .eq("id", user.id)
      .single();

    // Task 3 added `requesterProfile` to buildWebhookPayload so completion
    // events carry the requester's phone for outbound channels (WhatsApp).
    // This route is generic: the caller completing/cancelling the order is
    // often the ASSIGNEE (lawyer/firm/admin), not the requester, so the
    // requester's profile must be looked up separately. The RLS-scoped
    // `supabase` client cannot be used for this lookup — `profiles` only has
    // "read own profile" and "admins read all profiles" SELECT policies, so
    // a non-admin assignee reading a different user's row would silently get
    // null, defeating the fix on exactly the path it exists for. Use the
    // service-role client for this one read; it's still inside this
    // best-effort try and never blocks or fails the parent update.
    const svc = await createServiceClient();
    const { data: requesterProfile } = await svc
      .from("profiles")
      .select("id, display_name, phone, email, user_type")
      .eq("id", data.requester_user_id as string)
      .maybeSingle();

    await dispatchToN8n(
      eventName,
      buildWebhookPayload({
        event: eventName,
        timestamp: new Date().toISOString(),
        request: data as unknown as Record<string, unknown>,
        actor: actorProfile as unknown as Record<string, unknown> | null,
        requesterProfile: requesterProfile as unknown as Record<string, unknown> | null,
      }),
    );
  } catch (e) {
    console.error("[service-requests PATCH] n8n dispatch failed:", (e as Error).message);
  }

  // In-app notifications on meaningful status transitions (best-effort).
  const newStatus = typeof patch.status === "string" ? patch.status : null;
  if (newStatus) {
    const row = data as Record<string, unknown>;
    const requesterId = (row.requester_user_id as string | null) ?? null;
    const assignee = (row.assigned_to as string | null) ?? null;
    if (newStatus === "assigned" || newStatus === "in_progress") {
      if (requesterId) {
        await recordNotification({
          userId: requesterId,
          title: "تم تعيين مختص لطلبك",
          body: "بدأ العمل على طلبك.",
          href: "/dashboard",
        });
      }
      if (assignee && assignee !== requesterId) {
        await recordNotification({
          userId: assignee,
          title: "طلب جديد بانتظارك",
          body: "تم تعيين طلب خدمة جديد لك.",
          href: "/dashboard",
        });
      }
    } else if (newStatus === "completed") {
      if (requesterId) {
        await recordNotification({
          userId: requesterId,
          title: "تم إكمال طلبك",
          body: "اكتمل تنفيذ طلبك بنجاح.",
          href: "/dashboard",
        });
      }
    }
  }

  // G1 (fix pass): the updated row goes back to whoever moved it; the AI summary
  // only to its requester or assignee.
  return NextResponse.json({ data: toWorkflowRequest(withoutForeignAiContext(data as unknown as Record<string, unknown>, user.id)) });
}

/**
 * POST /api/v1/service-requests/[id] — «فتح تذكرة دعم / شكوى»
 * Body: { action: "support_ticket", notes: string }
 *
 * The escalation path once the 48-hour revisions window has closed or both
 * free revisions are spent. It opens a real row in `support_tickets` — the
 * same table /dashboard/admin/tickets already lists — pre-filled with the
 * order reference, so the team opens the ticket already knowing which order
 * it is about.
 *
 * Why it lives on this route rather than a client-facing /api/v1/tickets:
 * there is no such endpoint, and the only tickets route that exists
 * (/api/v1/admin/tickets) is behind requireAdmin() and inserts with the
 * service client, so a client cannot use it. A ticket about an order is a
 * sub-resource of that order, and this route already establishes who the
 * caller is and whether the order is theirs — so the ticket is opened here
 * instead of shipping a button with nothing behind it.
 *
 * The insert deliberately uses the RLS-scoped client and sets `user_id` to the
 * caller: `support_tickets` has a `tickets_insert_own` policy
 * (`with check (user_id = auth.uid())`, 20260706_content_and_ops.sql:85), so
 * the database itself guarantees a client can only ever file a ticket in their
 * own name — no service-role escalation is needed or wanted here.
 *
 * NOT gated on the revisions window on purpose. The UI offers it only in the
 * escalated state, but a support channel that refuses to hear from someone is
 * the failure mode support exists to prevent — and a client with a live
 * revision left may still have a complaint that is not a revision.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // D6 (owner ٢٩٨): a frozen account (a pending deletion) changes nothing.
  const frozen = frozenAccountResponse(user);
  if (frozen) return frozen;

  const { id } = await context.params;

  let body: { action?: string; notes?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
  }

  if (body.action !== "support_ticket") {
    return NextResponse.json(
      { error: "إجراء غير معروف", reason: "unknown_action" },
      { status: 400 },
    );
  }

  const { data: existing, error: existingError } = await supabase
    .from("service_requests")
    .select("requester_user_id, title, metadata")
    .eq("id", id)
    .single();

  const ticketReadFailed = readFailure("POST support_ticket", existingError);
  if (ticketReadFailed) return ticketReadFailed;

  if (!existing) {
    return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
  }

  // Same ownership rule as the revision branch: a ticket ABOUT an order may
  // only be opened by the person whose order it is. Without this the endpoint
  // would let any signed-in user attach a complaint to an order id they
  // guessed, and the title we pre-fill would tell them that order's subject.
  if ((existing.requester_user_id as string | null) !== user.id) {
    console.error(
      `[service-requests POST] ticket refused (not requester): order=${id} caller=${user.id}`,
    );
    return NextResponse.json(
      { error: "غير مسموح بفتح تذكرة على هذا الطلب.", reason: "not_owner" },
      { status: 403 },
    );
  }

  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  if (notes === "") {
    return NextResponse.json(
      { error: "اكتب تفاصيل الشكوى أو الاستفسار.", reason: "empty_notes" },
      { status: 400 },
    );
  }
  if (notes.length > 4000) {
    return NextResponse.json(
      { error: "النص طويل جداً (الحد ٤٠٠٠ حرف).", reason: "notes_too_long" },
      { status: 400 },
    );
  }

  const metadata = (existing.metadata ?? {}) as Record<string, unknown>;
  const serviceTitleAr =
    typeof metadata.serviceTitleAr === "string" ? metadata.serviceTitleAr : "";
  const orderTitle = (existing.title as string | null) ?? "طلب خدمة";

  // One open ticket per order. Best-effort in both directions: the admin
  // tickets route notes that `support_tickets` may not be applied on the
  // remote DB yet, so a failing SELECT here must not become a 500 and must not
  // block the insert — it just means the duplicate check could not run, and a
  // duplicate ticket is a far smaller problem than a support channel that
  // errors out. `tickets_select_own` scopes this to the caller's own rows.
  // `error` is destructured and logged rather than left to the catch:
  // supabase-js RESOLVES with `{ data: null, error }` instead of throwing, so
  // a missing table would otherwise fall through to the insert with no trace
  // anywhere of why the check did not run. Falling through is still the right
  // behaviour — it is only the silence that is wrong.
  try {
    const { data: openTicket, error: dupError } = await supabase
      .from("support_tickets")
      .select("id")
      .eq("user_id", user.id)
      .eq("metadata->>orderId", id)
      .in("status", ["open", "pending"])
      .limit(1)
      .maybeSingle();
    if (dupError) {
      console.error(
        "[service-requests POST] duplicate-ticket check failed:",
        dupError.message,
        dupError.code,
      );
    }
    if (openTicket) {
      return NextResponse.json(
        {
          error: "لديك تذكرة مفتوحة بالفعل لهذا الطلب، وفريق الدعم يراجعها.",
          reason: "duplicate_open",
        },
        { status: 409 },
      );
    }
  } catch (e) {
    console.error("[service-requests POST] duplicate-ticket check failed:", e);
  }

  const { data: ticket, error: insertError } = await supabase
    .from("support_tickets")
    .insert({
      user_id: user.id,
      // `subject` is `not null`; the order reference goes in it so the admin
      // list is useful without opening each row.
      subject: `شكوى/استفسار بخصوص الطلب #${id}${serviceTitleAr ? ` — ${serviceTitleAr}` : ""}`,
      body: notes,
      category: "order",
      priority: "normal",
      status: "open",
      // `orderId` is the key the duplicate check above reads, and the link the
      // admin console needs to jump from the ticket back to the order.
      metadata: { orderId: id, orderTitle, serviceTitleAr },
    })
    .select("id")
    .single();

  if (insertError || !ticket) {
    // The client falls back to the WhatsApp support contact on this response —
    // see RevisionPanel.tsx. That fallback is the reason this returns a
    // distinguishable code rather than a bare 500: an unapplied
    // `support_tickets` table must not leave the client with no way to reach
    // anyone.
    console.error(
      "[service-requests POST] ticket insert failed:",
      insertError?.message ?? "(no row returned)",
    );
    return NextResponse.json(
      {
        error: "تعذّر فتح التذكرة حالياً. تواصل مع الدعم عبر واتساب.",
        reason: "tickets_unavailable",
      },
      { status: 503 },
    );
  }

  return NextResponse.json({ data: { id: ticket.id } }, { status: 201 });
}
