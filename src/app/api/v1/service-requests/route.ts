import { after, NextRequest, NextResponse } from "next/server";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { limitRefusal, limitRefusalBody } from "@/lib/api/dbErrorCore";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getPaymentGatewayStatus, platformStaffStandingOf, staffMayActAsPlatformStaff } from "@/lib/access-control";
import { staffAwareUserType } from "@/lib/auth/platformStaff";
import { MOYASAR_DISABLED_MESSAGE_AR } from "@/lib/payments/moyasarConfig";
import { isPaidServiceRequest, paidServiceRequestAllowed } from "@/lib/payments/serviceRequestPaymentGate";
import { recordEvent, RequestEvent } from "@/lib/events";
import { dispatchToN8n } from "@/lib/n8n/dispatch";
import { buildWebhookPayload } from "@/lib/n8n/payload";
import { recordNotification } from "@/lib/notify";
import { stripInternalNotes } from "@/lib/services/internalNotes";
import { aiContextAllowedForScope, carriesAiContext, stripAiContextFor } from "@/lib/services/requestAiContext";
import { isKnownReceiver, ownRequestsOrFilter } from "@/lib/services/ownRequestsFilter";
import { withCaseSearch } from "@/lib/services/caseSearchFilter";
import { checkOrderIntake, intakeErrorMessageAr, persistedRequestMetadata } from "@/lib/services/intakeGuard";
import { isPleadingDraftIntake } from "@/lib/services/orderIntake";
import { assertCourtPractice } from "@/lib/auth/assertCourtPractice";
import {
  BRIEF_REVIEW_ACCOUNT_UNREAD_AR,
  BRIEF_REVIEW_ROLE_REFUSAL_AR,
  BRIEF_REVIEW_SERVICE,
  briefReviewOrderAllowed,
  briefReviewOrderRefusal,
} from "@/lib/services/briefReviewOrder";
import { validateServiceRequestCreate } from "@/lib/services/serviceRequestIntake";
import { consultationBookingRefusal } from "@/app/api/v1/lawyer/consultations/_scheduleGuard";
import {
  assignProfileBooking,
  notifyAdminsOfProfileBooking,
  profileBookingAdminNotice,
  profileBookingLawyer,
  profileBookingRefusal,
} from "@/lib/services/profileBooking";
import { notifyLawyerOfProfileBooking } from "@/lib/services/profileBookingLawyerNotice";
import { loadEmailRecipients } from "@/lib/email/reminderDelivery";
import { emailConfigured, sendEmail } from "@/lib/email/sendEmail";
import { resolveServiceRequestEntityScope } from "@/lib/auth/serviceRequestEntityScope";
import { cardSpaceRefusal } from "@/lib/auth/firmRecordScope";
import {
  SERVICE_REQUEST_LIMIT_CODE,
  isServiceRequestLimitDbError,
  serviceRequestLimitFallback,
  serviceRequestLimitRefusal,
  type ServiceRequestLimitRefusal,
} from "@/lib/services/serviceRequestRateLimit";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAuthUnavailable, authUnavailableResponse, frozenAccountResponse } from "@/lib/auth/apiAuth";
import { createStatusFor } from "@/lib/services/ownCaseStatus";
import { requestPricingAudience } from "@/lib/pricing/clientPricingAudience";
import { loadClientPricingCatalog } from "@/lib/pricing/clientPricingServer";
import { carriesServiceEstimate, stampServiceEstimate } from "@/lib/pricing/serviceEstimate";
import { fallbackPublicSummary, type SummarySource } from "@/lib/services/requestPublicSummary";
import { modelPublicSummary, requestSummaryModelEnabled } from "@/lib/services/requestPublicSummaryModel";
import { callN8n } from "@/lib/ai/n8nClient";
import { readAiModel } from "@/lib/ai/runCore";
import { staffMfaGate } from "@/lib/auth/staffMfaServer";
import { BUSINESS_REQUEST_ROLES } from "@/constants/entityRouteAccess";
import { officeScopeRefusal } from "@/lib/auth/assertOfficePlan";

async function resolveActiveEntityIds(supabase: SupabaseClient, userId: string) {
  const [firmResult, businessResult, ownedFirmResult, ownedBusinessResult] = await Promise.all([
    supabase
      .from("firm_members")
      .select("firm_id")
      .eq("user_id", userId)
      .eq("status", "active")
      .limit(1)
      .maybeSingle(),
    // l16 D-10: only a role that may raise a request in the company's name
    // (BUSINESS_REQUEST_ROLES — not `seconded`, not `compliance_officer`)
    // makes the request a company one; any other member files it as himself.
    supabase
      .from("business_members")
      .select("business_id")
      .eq("user_id", userId)
      .eq("status", "active")
      .in("role", [...BUSINESS_REQUEST_ROLES])
      .limit(1)
      .maybeSingle(),
    supabase
      .from("firm_profiles")
      .select("id")
      .eq("owner_user_id", userId)
      .limit(1)
      .maybeSingle(),
    supabase
      .from("business_profiles")
      .select("id")
      .eq("owner_user_id", userId)
      .limit(1)
      .maybeSingle(),
  ]);

  if (firmResult.error) {
    console.error(
      "[service-requests] firm membership lookup failed:",
      firmResult.error.message,
      firmResult.error.code,
    );
  }
  if (businessResult.error) {
    console.error(
      "[service-requests] business membership lookup failed:",
      businessResult.error.message,
      businessResult.error.code,
    );
  }
  if (ownedFirmResult.error) {
    console.error(
      "[service-requests] owned firm lookup failed:",
      ownedFirmResult.error.message,
      ownedFirmResult.error.code,
    );
  }
  if (ownedBusinessResult.error) {
    console.error(
      "[service-requests] owned business lookup failed:",
      ownedBusinessResult.error.message,
      ownedBusinessResult.error.code,
    );
  }

  const memberFirmId = !firmResult.error
    ? (firmResult.data?.firm_id as string | undefined) ?? null
    : null;
  const memberBusinessId = !businessResult.error
    ? (businessResult.data?.business_id as string | undefined) ?? null
    : null;

  return {
    firmId:
      memberFirmId ??
      (!ownedFirmResult.error
        ? (ownedFirmResult.data?.id as string | undefined) ?? null
        : null),
    businessId:
      memberBusinessId ??
      (!ownedBusinessResult.error
        ? (ownedBusinessResult.data?.id as string | undefined) ?? null
        : null),
  };
}

/**
 * Every firm and business whose rows the list may show: ALL active
 * memberships plus the entities the caller owns (resolveActiveEntityIds keeps
 * the first of each, which is what POST needs, not a list). A failed lookup is
 * logged and leaves that arm out — the list then shows his personal rows,
 * the same degrade the route always had.
 */
async function resolveListScopeIds(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ firmIds: string[]; businessIds: string[] }> {
  const [firmM, firmO, bizM, bizO] = await Promise.all([
    supabase.from("firm_members").select("firm_id").eq("user_id", userId).eq("status", "active"),
    supabase.from("firm_profiles").select("id").eq("owner_user_id", userId),
    supabase.from("business_members").select("business_id").eq("user_id", userId).eq("status", "active"),
    supabase.from("business_profiles").select("id").eq("owner_user_id", userId),
  ]);
  const pick = (res: { data: unknown; error: { message: string; code?: string } | null }, key: string, label: string): string[] => {
    if (res.error) {
      console.error(`[service-requests GET] ${label} lookup failed:`, res.error.message, res.error.code);
      return [];
    }
    return ((res.data ?? []) as Array<Record<string, unknown>>)
      .map((r) => r[key])
      .filter((v): v is string => typeof v === "string");
  };
  return {
    firmIds: [...pick(firmM, "firm_id", "firm membership"), ...pick(firmO, "id", "owned firm")],
    businessIds: [...pick(bizM, "business_id", "business membership"), ...pick(bizO, "id", "owned business")],
  };
}

/**
 * Map a raw service_requests row (snake_case) to the WorkflowRequest shape
 * (camelCase) expected by the frontend. Keeps `events` separate (only set by
 * the [id] GET route).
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
 * GET /api/v1/service-requests — List service requests
 * Query params:
 *   - receiver (filter by receiver)
 *   - requester_user_id (filter by requester)
 *   - status (filter by status)
 *   - limit (default: 20)
 *   - offset (default: 0)
 *   - q (T10-F5, batch l11: search title / client name / court on the server, caseSearchFilter.ts)
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get("limit") ?? "20", 10);
    const offset = parseInt(searchParams.get("offset") ?? "0", 10);
    const receiver = searchParams.get("receiver");
    const requesterUserId = searchParams.get("requester_user_id");
    const status = searchParams.get("status");
    // Phase 2 (20260903_phase2_clients_and_firm_membership.sql) — «قضايا هذا
    // الموكّل» on the client file: every case linked to one lawyer_clients card.
    const lawyerClientId = searchParams.get("lawyer_client_id");

    let query = supabase
      .from("service_requests")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    // When filtering by receiver, also include rows the current user created
    // themselves (requester_user_id = auth.uid()), so a lawyer who adds their
    // own cases via AddCaseModal can see them in /dashboard/lawyer/cases.
    // Without this OR, cases with receiver = "lawyer" that were inserted by
    // the lawyer's own uid were invisible: the RLS allowed them but the
    // query's WHERE receiver = ? alone matched, yet the page got back 0 rows
    // because RLS then added AND (requester_user_id = uid OR assigned_to = uid)
    // correctly — the real root was the INSERT writing requester_user_id from
    // auth (correct), but GetByReceiver never scoped to the user's own uid.
    //
    // The caller's OWN work only (ownRequestsFilter.ts): RLS also admits the
    // open marketplace — every unassigned pending request — to a verified
    // lawyer, and both this branch's `receiver` arm and the entity-member
    // branch (which used to add no filter at all) passed those rows straight
    // into «القضايا», CasePicker, the consultations page and the firm cases
    // list. The filter keeps colleagues' rows through explicit firm /
    // business arms, so nothing RLS admits for a real reason is dropped.
    if (receiver && !isKnownReceiver(receiver)) {
      return NextResponse.json({ error: "قيمة receiver غير معروفة" }, { status: 400 });
    }
    const scope = await resolveListScopeIds(supabase, user.id);
    // T10-F5 (batch l11): `?q=` (the case lists' search box) joins the ownership
    // filter in ONE logic tree — and(or(own…),or(search…)) — so the search can
    // only narrow what he may see (caseSearchFilter.ts).
    query = query.or(withCaseSearch(ownRequestsOrFilter({ uid: user.id, receiver, ...scope }), searchParams.get("q")));

    if (requesterUserId) {
      query = query.eq("requester_user_id", requesterUserId);
    }

    if (status) {
      query = query.eq("status", status);
    }

    if (lawyerClientId) {
      query = query.eq("lawyer_client_id", lawyerClientId);
    }

    const { data, count, error } = await query;

    if (error) {
      console.error("[service-requests GET] Supabase error:", error.message, error.details, error.hint, error.code);
      // Keep the 200 and the empty data — existing callers rely on this
      // graceful fallback and only ever read `data`/`total`. `degraded: true`
      // is purely additive: it says plainly that this empty list is a
      // failure, not a genuine absence, for any caller that opts in to
      // checking it (see listMyServiceOrders in
      // src/lib/services/serviceOrders.ts). Named `degraded`, not `error`,
      // so it can never collide with an `.error` key a caller might already
      // destructure off a *failed* (non-200) response elsewhere.
      return NextResponse.json({ data: [], total: 0, degraded: true });
    }

    // Critical fix (review round 2) — this list is exactly what
    // listMyServiceOrders() / طلباتي (src/app/ai/orders/page.tsx) reads for a
    // client's own orders, and `toWorkflowRequest` used to spread `row`
    // wholesale, metadata.internalNotes included. Closing that leak only in
    // the [id] detail route left it wide open here. Same admin-vs-not
    // resolution as that route (profiles.user_type, not RLS/participation,
    // since an admin who claimed an ai_workspace order legitimately sees
    // their own note), but resolved ONCE for the whole page instead of once
    // per row — a per-row profile lookup would turn one list fetch into
    // N+1 queries. Only pays for that one lookup when at least one row on
    // this page actually carries the field.
    const rows = (data ?? []) as Record<string, unknown>[];
    const anyInternalNotes = rows.some((row) => {
      const m = row.metadata;
      return !!m && typeof m === "object" && "internalNotes" in (m as Record<string, unknown>);
    });
    // G1 (fix pass): the AI summary an individual attached (metadata.ai_context)
    // is for him, his assigned lawyer and platform staff only — never his
    // company's readers. Staff is the same resolution, still once per page.
    const anyForeignAiContext = rows.some((row) =>
      carriesAiContext(row.metadata) && row.requester_user_id !== user.id && row.assigned_to !== user.id,
    );
    let isAdmin = false;
    if (anyInternalNotes || anyForeignAiContext) {
      const { data: callerProfile } = await supabase
        .from("profiles")
        .select("user_type")
        .eq("id", user.id)
        .maybeSingle();
      // Owner item 18 (l7): admin sight only on a session that passes the two-step rule;
      // marketing role unlock: and only for platform staff.
      isAdmin = (callerProfile?.user_type as string | undefined) === "admin" && (await staffMfaGate(supabase, user)).ok && (await staffMayActAsPlatformStaff(user.id, "admin"));
    }
    const mapped = rows.map((row) =>
      toWorkflowRequest({
        ...row,
        metadata: stripAiContextFor(
          stripInternalNotes(row.metadata as Record<string, unknown> | null | undefined, isAdmin),
          { viewerId: user.id, requesterId: row.requester_user_id, assignedTo: row.assigned_to, isStaff: isAdmin },
        ),
      }),
    );
    return NextResponse.json({ data: mapped, total: count ?? 0 });
  } catch (err) {
    console.error("[service-requests GET] Unexpected error:", err);
    // Same failure shape as the Supabase-error branch above (an empty list
    // standing in for a real error, kept at 200 for the same existing-caller
    // reasons) — so it gets the same `degraded: true` marker. Leaving this
    // branch unflagged while the other one was flagged would read as "this
    // path is known-benign," which it isn't: it's the identical defect on a
    // rarer trigger (anything that throws outside the Supabase query itself).
    return NextResponse.json({ data: [], total: 0, degraded: true });
  }
}

/**
 * Writes service_requests.public_summary with the service role (the column is
 * server-only, 20261124_30): the deterministic line at once, then — after the
 * response, only when the model switch is on — the model's line if it passes
 * the post-check. Never throws.
 */
async function writeRequestPublicSummary(requestId: string, src: SummarySource): Promise<void> {
  let admin: Awaited<ReturnType<typeof createServiceClient>>;
  try {
    admin = await createServiceClient();
  } catch (err) {
    console.error("[service-requests POST] summary: no service client:", (err as Error)?.message);
    return;
  }
  const write = async (summary: string, source: string) => {
    const { error } = await admin
      .from("service_requests")
      .update({ public_summary: summary })
      .eq("id", requestId)
      .is("assigned_to", null);
    if (error) {
      console.error(`[service-requests POST] summary (${source}) write failed:`, error.message, error.code);
    }
  };

  try {
    const fallback = fallbackPublicSummary(src);
    if (fallback) await write(fallback, "fallback");
  } catch (err) {
    console.error("[service-requests POST] summary fallback failed:", (err as Error)?.message);
  }

  if (!requestSummaryModelEnabled({ REQUEST_SUMMARY_AI: process.env.REQUEST_SUMMARY_AI, N8N_AI_BASE_URL: process.env.N8N_AI_BASE_URL, NZAMY_AI_KEY: process.env.NZAMY_AI_KEY })) return;
  after(async () => {
    try {
      // 10 Dec 2026: the model chosen in the AI settings, as every tool sends it.
      const model = await readAiModel(admin);
      const r = await modelPublicSummary(
        src,
        (call) => callN8n({ ...call, baseUrl: process.env.N8N_AI_BASE_URL, key: process.env.NZAMY_AI_KEY }),
        model,
      );
      if (r.source !== "fallback" && r.summary) await write(r.summary, r.source);
      else if (r.detail) console.error(`[service-requests POST] summary model skipped: ${r.detail}`);
    } catch (err) {
      console.error("[service-requests POST] summary model failed:", (err as Error)?.message);
    }
  });
}

/**
 * POST /api/v1/service-requests — Create a service request
 * Creates the request, adds the initial event, and creates a payment record.
 */
export async function POST(request: NextRequest) {
  try {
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

    const body = await request.json();

    // Support both wrapped { request: {...} } and flat payloads
    const requestData = body.request ?? body;

    // UAT-LIVE-CASE-001 — shape contract for the row's OWN columns, before
    // anything is read, charged or written. Distinct from checkOrderIntake
    // below, which validates `metadata.intake` for the four AI services only
    // and passes every other caller through: this route took `title` verbatim
    // into a `text not null` column with no emptiness or length check, so an
    // untitled case persisted and the one form that could produce it invented
    // a title instead of refusing. Placed here rather than immediately before
    // the insert so a malformed body cannot first trip the payment-gateway
    // gate, the entity-scope resolution or the lawyer_clients lookup and come
    // back with an unrelated reason. See src/lib/services/serviceRequestIntake.ts.
    const shape = validateServiceRequestCreate(requestData);
    if (!shape.ok) {
      return NextResponse.json({ error: shape.error }, { status: shape.status });
    }

    // Owner package v3 (memo review): the memo review is the AI review only — a NEW team
    // order for it is refused here (410), before anything is read, charged or written.
    const briefReviewRefused = briefReviewOrderRefusal(requestData.metadata);
    if (briefReviewRefused) return NextResponse.json(briefReviewRefused.body, { status: briefReviewRefused.status });

    // l26 task 14 (owner 2026-12-04): a booking made from a lawyer's own shared
    // profile link names him as `lawyer`. No other caller sends that key, and
    // without it nothing below changes. The server decides (profileBooking.ts):
    // a consultation, for a lawyer who is verified + listed + accepting clients,
    // read here with the service role — never a flag from the browser — or one
    // refusal before anything is read, charged or written.
    const profileLawyer = profileBookingLawyer(requestData);
    let bookingAdmin: Awaited<ReturnType<typeof createServiceClient>> | null = null;
    if (profileLawyer.requested) {
      bookingAdmin = await createServiceClient();
      const refusal = await profileBookingRefusal(bookingAdmin, {
        lawyer: profileLawyer.lawyer,
        requestType: shape.value.type,
      });
      if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status });
    }

    // B12 — payment-gateway gate: if a paid request is being created, ensure the
    // payments gateway is enabled. Free requests (amount === 0 / not_required)
    // are unaffected.
    //
    // Read off `requestData`, NOT `body`: the row's own `payment` column is
    // written from `requestData.payment` below, and the payments-table insert
    // reads this same object — so the gate has to look at exactly the object
    // that gets persisted. Reading `body.payment` here while the insert read
    // `requestData.payment` meant a wrapped `{ request: { payment: {...} } }`
    // payload skipped the gate and still wrote a paid row. Latent — every
    // current caller posts flat — but the two must stay in sync by
    // construction, not by coincidence.
    const payment = requestData.payment;
    const isPaidRequest = isPaidServiceRequest(payment);

    let persistedPayment = {
      amount: 0,
      currency: "SAR",
      status: "not_required",
      provider: null as string | null,
    };

    if (isPaidRequest) {
      // Until B3 (office payments) a paid service request passes only through
      // the enabled staging stub: with Moyasar on, B1 sells plans only, and a
      // paid request here would be left pending with nothing to pay it.
      const gateway = await getPaymentGatewayStatus();
      if (!paidServiceRequestAllowed(gateway)) {
        return NextResponse.json(
          { error: MOYASAR_DISABLED_MESSAGE_AR },
          { status: 402 },
        );
      }

      // Never trust provider/status/currency supplied by the browser. The only
      // currently supported paid mode is the explicitly enabled staging stub,
      // and even there every positive amount remains pending until a future
      // signed provider webhook implements confirmation.
      persistedPayment = {
        amount: Number(payment.amount),
        currency: "SAR",
        status: "pending",
        provider: gateway.provider,
      };
    }

    // Server-side intake contract. The four AI wizards each validate before
    // submitting, but that check lived only in the browser: `metadata` was
    // stored verbatim below, so a direct POST could persist a contracts draft
    // with unnamed parties, a review with no contract file, or a wargaming
    // critique with no memo — an order the admin has no way to fulfil.
    // checkOrderIntake re-runs the very same validators the wizard ran (see
    // src/lib/services/intakeGuard.ts). Anything that is not one of the four AI
    // services — consultation bookings, case requests, contract requests, every
    // other createWorkflowRequest caller — carries no `metadata.intake` and
    // passes through untouched.
    const intakeCheck = checkOrderIntake(requestData.metadata);
    if (intakeCheck.kind === "invalid") {
      console.error(
        `[service-requests POST] intake rejected: service=${intakeCheck.service} errors=${intakeCheck.errors.join(" | ")}`,
      );
      return NextResponse.json(
        { error: intakeErrorMessageAr(intakeCheck.errors) },
        { status: 400 },
      );
    }
    // Art. 18: a legal consultant does not plead, so he may not order a
    // pleading from الصائغ القانوني either (the page hides it; this is the
    // server's half). The specialist documents stay open to him.
    if (intakeCheck.kind === "ok" && intakeCheck.service === "draft" && isPleadingDraftIntake((requestData.metadata as { intake?: unknown }).intake)) {
      const refused = await assertCourtPractice(supabase, user.id);
      if (refused) return refused;
    }
    // Consultation slot (owner findings LIVE-F34 / CODE-F31 / LIVE-F35): a
    // real Riyadh date AND time strictly after now, or neither; and, for a
    // booking the lawyer files to themselves, no unconfirmed overlap with
    // their own scheduled consultations. See lawyer/consultations/_scheduleGuard.ts.
    if (shape.value.type === "consultation") {
      const slotRefusal = await consultationBookingRefusal(supabase, {
        userId: user.id,
        metadata: requestData.metadata,
        assignedToSelf: (requestData.assignedTo ?? requestData.assigned_to ?? null) === user.id,
        confirmOverlap: requestData.confirmOverlap === true,
        nowMs: Date.now(),
      });
      if (slotRefusal) return slotRefusal;
    }

    // Task 6d follow-up — clamp the creation-time status. Without this, a
    // client could POST a row already `status: "completed"` and it would
    // never touch the PATCH gate at all: invisible to the status-filtered
    // admin queue from birth. (This is a queue-visibility bug only — the
    // "تم إكمال طلبك" notification and the /request-completed n8n dispatch
    // live exclusively in PATCH's status-transition branch, so a
    // pre-completed row does not also send a false completion notice.)
    // Every real caller was enumerated (workflowService.ts/
    // clientWorkflowRepository.ts create wrappers, called from
    // AddHearingModal.tsx, AddCaseModal.tsx, lawyer/contracts/page.tsx,
    // lawyer/consultations/page.tsx, client/requests/new/page.tsx,
    // client/find-lawyer/page.tsx, client/consultation/new/page.tsx) and
    // none of them ever sends `completed` or `cancelled` at creation.
    // `assigned` is accepted for one caller only — a lawyer or firm filing
    // its OWN case to itself (LIVE-F14 / LAW-DETAIL-006); see ownCaseStatus.ts.
    // It is decided below, once the caller's account type has been read.
    //
    // A client can never confirm its own payment. All paid requests remain
    // pending until a future signed, idempotent provider webhook exists —
    // createStatusFor returns `pending_payment` for every paid request.

    // Entity ownership is resolved from active member/owner rows only. The
    // client may request a *kind* of entity context but can never supply an id.
    // resolveServiceRequestEntityScope then selects at most one side, so a
    // seconded lawyer who belongs to both a firm and a company never exposes a
    // single request to both teams.
    const [entityIds, actorProfileResult] = await Promise.all([
      resolveActiveEntityIds(supabase, user.id),
      supabase
        .from("profiles")
        .select("id, display_name, user_type")
        .eq("id", user.id)
        .maybeSingle(),
    ]);
    if (actorProfileResult.error) {
      console.error(
        "[service-requests POST] actor profile lookup failed:",
        actorProfileResult.error.message,
        actorProfileResult.error.code,
      );
    }
    const actorProfile = actorProfileResult.error ? null : actorProfileResult.data;
    // l28 item F (owner ٩): «مراجعة وتدقيق مذكرة» moved from /ai/brief-check
    // (lawyer and firm only at the edge, owner ٤١٧ / ٤٤٣) into a tab of
    // /ai/draft, which every account opens. Its rule is held here: the account
    // is a lawyer, a firm or the admin (profiles.user_type, as the edge read
    // it; an unread profile is refused, never assumed), and never a
    // consultant (Art. 18 — the tab's ConsultantGate is the screen's half).
    // Owner package v3 (memo review): a new one is refused above (briefReviewOrderRefusal);
    // this rule stays as the second fence.
    if (intakeCheck.kind === "ok" && intakeCheck.service === BRIEF_REVIEW_SERVICE) {
      // Marketing role (2026-12-07): an admin passes as one only while it acts
      // as platform staff; a marketing account has no type here, as a
      // non-staff account with none. An unread role is unread, never assumed.
      const rawActorType = actorProfile && typeof actorProfile.user_type === "string" ? actorProfile.user_type : null;
      const standing = rawActorType === "admin" ? await platformStaffStandingOf(user.id, rawActorType) : null;
      const briefReviewType = rawActorType !== null && standing !== null ? staffAwareUserType(rawActorType, standing) : rawActorType;
      const unread = Boolean(actorProfileResult.error) || standing === "unavailable";
      if (!briefReviewOrderAllowed(briefReviewType)) {
        return NextResponse.json(
          { error: unread ? BRIEF_REVIEW_ACCOUNT_UNREAD_AR : BRIEF_REVIEW_ROLE_REFUSAL_AR },
          { status: unread ? 503 : 403 },
        );
      }
      const consultantRefused = await assertCourtPractice(supabase, user.id);
      if (consultantRefused) return consultantRefused;
    }
    const entityScope = resolveServiceRequestEntityScope({
      ...entityIds,
      requestedScope: requestData.entityScope ?? requestData.entity_scope,
      sourcePath: requestData.sourcePath ?? requestData.source_path,
      userType:
        actorProfile && typeof actorProfile.user_type === "string"
          ? actorProfile.user_type
          : null,
    });
    if (entityScope.error) {
      return NextResponse.json(
        {
          error:
            entityScope.error === "invalid_scope"
              ? "سياق الجهة غير صالح."
              : "لا تملك عضوية نشطة في الجهة المطلوبة.",
        },
        { status: entityScope.error === "invalid_scope" ? 400 : 403 },
      );
    }
    const { firmId, businessId } = entityScope;

    // S6-T5 (q327): the stored estimate is the server's, priced for the
    // requester's REAL audience — a company account, or a request filed in a
    // company's name (businessId, resolved above from active membership) gets
    // the business price. The catalogue is fetched only when the metadata
    // carries an estimate (today: /dashboard/client/requests/new), so no
    // other intake path makes an extra request; without one the stamp only
    // strips body-sent server marks (priceAudience, quoteSource "server").
    // A failed profile read with no business scope leaves the audience
    // unknown (null): no stamp, no «أفراد» label (fix round 1, M1).
    // payment / status are untouched: the request is still free.
    const estimateAudience = requestPricingAudience({
      userType: actorProfile && typeof actorProfile.user_type === "string" ? actorProfile.user_type : null,
      profileReadFailed: Boolean(actorProfileResult.error),
      hasBusinessScope: businessId != null,
    });
    const estimateCatalog = estimateAudience !== null && carriesServiceEstimate(requestData.metadata)
      ? (await loadClientPricingCatalog()).catalog
      : [];

    const status = createStatusFor({
      requested: requestData.status,
      isPaid: isPaidRequest,
      selfAssigned: (requestData.assignedTo ?? requestData.assigned_to ?? null) === user.id,
      receiver: shape.value.receiver,
      actorUserType: actorProfile && typeof actorProfile.user_type === "string" ? actorProfile.user_type : null,
    });

    // Optional link to a lawyer_clients card (رقم الموكّل). Only ever written
    // when the RLS client can itself read that row — this is the ownership
    // check, not a courtesy: `lawyer_clients` SELECT is
    // owner-or-active-firm-member, so a read that fails here means the caller
    // has no right to attach a case to that card, whether it exists at all or
    // belongs to someone else.
    let lawyerClientId: string | null = null;
    // Already shape-checked (present ⇒ a uuid) by validateServiceRequestCreate
    // above; what is left here is the ownership check, which needs the database.
    const requestedLawyerClientId = shape.value.lawyerClientId;
    if (requestedLawyerClientId) {
      const { data: clientRow, error: clientLookupError } = await supabase
        .from("lawyer_clients")
        .select("id, firm_id")
        .eq("id", requestedLawyerClientId)
        .maybeSingle();
      if (clientLookupError) {
        console.error(
          "[service-requests POST] lawyer_clients lookup failed:",
          clientLookupError.message,
          clientLookupError.code,
        );
      }
      if (!clientRow) {
        return NextResponse.json(
          { error: "الموكّل المحدَّد غير موجود أو لا تملك صلاحيته." },
          { status: 400 },
        );
      }
      // Owner v10 (19 Dec 2026), R30 Q17: the card and the record are in one space.
      const otherSpace = cardSpaceRefusal(clientRow.firm_id, firmId, actorProfile?.user_type);
      if (otherSpace) return NextResponse.json({ error: otherSpace.error }, { status: otherSpace.status });
      lawyerClientId = clientRow.id as string;
    }

    // l27 (owner q٦٦): 3 requests per 15 minutes and 10 per Riyadh day per
    // account, counted from the account's own rows (serviceRequestRateLimit.ts
    // — survives restarts and several processes). Not a lawyer's own record
    // filed to himself (a case, a hearing, a consultation — the insert's own
    // rule below) and not an admin. An idempotent retry of a create already
    // stored (the same client-made id) is answered with that row, never
    // refused and never counted twice. A failed count refuses nothing here;
    // the database holds the same limit on the insert (20261228_30).
    const selfFiled = (requestData.assignedTo ?? requestData.assigned_to ?? null) === user.id;
    const actorType = actorProfile && typeof actorProfile.user_type === "string" ? actorProfile.user_type : null;
    // Only a lawyer's / a firm's own record passes: any requester may send his
    // own id as assignedTo (the N16 guard allows it), so that alone is no pass.
    // A firm member or a firm's owner is the lawyer side whatever his account
    // type (entityIds: active membership or an owned firm — not the scope he
    // asked for); the database's limit (20261228_30) uses the same test.
    const lawyerSide = actorType === "lawyer" || actorType === "firm" || entityIds.firmId != null;
    const ownRecord = selfFiled && lawyerSide;
    // Marketing role unlock (2026-12-07): only platform staff is exempt (20261231_10 makes
    // the database's limit agree); a marketing account is limited like any requester.
    const limited = ownRecord || (actorType === "admin" && (await staffMayActAsPlatformStaff(user.id, "admin")))
      ? null
      : await serviceRequestLimitRefusal(await createServiceClient(), user.id, Date.now(), lawyerSide);
    // Over the limit: an idempotent retry of a create already stored is
    // answered with that row; anything else gets the 429. Also the answer when
    // the database's own count refuses the insert below.
    const refuseOverLimit = async (refusal: ServiceRequestLimitRefusal) => {
      if (typeof requestData.id === "string") {
        const { data: stored } = await supabase
          .from("service_requests")
          .select()
          .eq("id", requestData.id)
          .eq("requester_user_id", user.id)
          .maybeSingle();
        if (stored) {
          return NextResponse.json(
            { data: toWorkflowRequest(stored as unknown as Record<string, unknown>), replayed: true },
            { status: 200 },
          );
        }
      }
      return NextResponse.json(
        { error: refusal.error, code: SERVICE_REQUEST_LIMIT_CODE, retryAfterSec: refusal.retryAfterSec },
        { status: 429, headers: { "Retry-After": String(refusal.retryAfterSec) } },
      );
    };
    if (limited) return refuseOverLimit(limited);

    // Create the service request
    // Only include columns that exist in the service_requests table:
    // id, requester_user_id, type, title, description, requester, receiver,
    // assigned_to, status, payment, source_path, metadata, created_at,
    // updated_at, firm_id / business_id (resolved from active membership,
    // never from the body), lawyer_client_id (optional, only after the
    // read-permission check above)
    // B1 — service_requests.id is text PK with NO default; always supply one.
    const { data: serviceRequest, error: reqError } = await supabase
      .from("service_requests")
      .insert({
        id: requestData.id ?? crypto.randomUUID(),
        title: shape.value.title,
        description: shape.value.description,
        type: shape.value.type,
        status,
        requester_user_id: user.id,
        source_path: requestData.sourcePath ?? requestData.source_path ?? '',
        // N16 (20261018_04): a request is assigned by the office (claim /
        // admin), never by its requester. The caller may only file a request
        // to themselves (a lawyer adding their own case or hearing); any other
        // id is dropped, not 500'd (the database guard would refuse it).
        assigned_to: (requestData.assignedTo ?? requestData.assigned_to ?? null) === user.id ? user.id : null,
        receiver: shape.value.receiver,
        requester: shape.value.requester,
        payment: persistedPayment,
        // The validated intake and an allow-listed courtClass, not the raw
        // body (intakeGuard.persistedRequestMetadata). The S6 estimate stamp
        // WRAPS the guard's output, so tightening the guard cannot strip it.
        // G1 (fix pass): his AI summary is kept only on a request filed as
        // himself — a company or office request is read by its members.
        metadata: stampServiceEstimate(persistedRequestMetadata(requestData.metadata, { allowAiContext: aiContextAllowedForScope({ firmId, businessId }) }), estimateAudience, estimateCatalog),
        // Phase 2 columns, sent ONLY when they carry a value. Both exist on
        // production only after migration 20260903_phase2 has been run; a solo
        // lawyer or a request with no picked client inserts exactly the column
        // set it inserted before, so deploying this code ahead of that
        // migration cannot break the eleven intake paths that end here. A
        // firm member (firmId set) or a picked card (lawyerClientId set) can
        // only exist once the migration is in, so the extra columns are only
        // ever sent to a database that has them.
        ...(firmId ? { firm_id: firmId } : {}),
        ...(businessId ? { business_id: businessId } : {}),
        ...(lawyerClientId ? { lawyer_client_id: lawyerClientId } : {}),
        // Owner ١٩: the client's city pick (a slug, validated above). Sent
        // only when picked, so a form without the picker inserts exactly the
        // column set it did before 20261124_30. `public_summary` is never
        // sent from here: the database drops it from a session write
        // (trg_01 guard); it is written below with the service role.
        ...(shape.value.city ? { city: shape.value.city } : {}),
      })
      .select()
      .single();

    // LAW-DETAIL-005: a retry of a create whose answer was lost sends the same
    // client-made id. The primary key refuses it (23505); if that row is this
    // caller's own, answer with it instead of a 500 — the case exists once,
    // and the side effects below already ran on the first call.
    if (reqError?.code === "23505" && typeof requestData.id === "string") {
      const { data: existing } = await supabase
        .from("service_requests")
        .select()
        .eq("id", requestData.id)
        .eq("requester_user_id", user.id)
        .maybeSingle();
      if (existing) {
        return NextResponse.json(
          { data: toWorkflowRequest(existing as unknown as Record<string, unknown>), replayed: true },
          { status: 200 },
        );
      }
    }

    // l27: the database's own count (20261228_30) refused — requests sent at
    // the same instant, which the read above could not see. The same answer
    // as the route's own refusal; the database's text is never shown.
    if (isServiceRequestLimitDbError(reqError)) {
      return refuseOverLimit(
        (await serviceRequestLimitRefusal(await createServiceClient(), user.id, Date.now(), lawyerSide)) ?? serviceRequestLimitFallback(),
      );
    }

    if (reqError) {
      console.error("[service-requests POST] Supabase error:", reqError.message, reqError.details, reqError.hint, reqError.code);
      // S9 (20261126_50): a free solo lawyer's 6th active case — its own
      // sentence, a 403 and the upgrade link.
      const limit = limitRefusal(reqError);
      if (limit) return (await officeScopeRefusal(supabase, { id: user.id, userType: actorProfile?.user_type as string | null | undefined }, "cases", firmId))
        ?? NextResponse.json(limitRefusalBody(limit), { status: limit.status });
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }

    // l26 task 14: the profile booking goes to its lawyer. The session insert
    // above stays unassigned (the N16 guard refuses a session insert assigned to
    // anyone else), so the service role assigns it now — after the check
    // above, on this requester's still-unassigned row, status untouched. The
    // assigned row is merged into `serviceRequest`, so the event, the n8n push
    // and the reply carry the lawyer, and no open-market summary is written for
    // it. A failed assignment leaves it in the office queue; the admins are
    // told either way.
    if (profileLawyer.requested && bookingAdmin) {
      const assigned = await assignProfileBooking(bookingAdmin, {
        requestId: serviceRequest.id as string,
        lawyerId: profileLawyer.lawyer as string,
        requesterId: user.id,
        nowIso: new Date().toISOString(),
      });
      if (assigned) {
        Object.assign(serviceRequest, assigned);
        // l27 (owner q٦٩): the lawyer is told at once — bell + e-mail — after
        // the reply, so it never fails or slows this request. Him only; the
        // order reference and a link, no client details (profileBookingLawyerNotice.ts).
        const admin = bookingAdmin;
        const requestId = serviceRequest.id as string;
        after(() =>
          notifyLawyerOfProfileBooking(
            {
              notify: recordNotification,
              recipients: (ids, cats) => loadEmailRecipients(admin, ids, cats),
              send: (message) => sendEmail(message),
              env: process.env,
              emailReady: emailConfigured(),
            },
            { requestId, lawyerId: profileLawyer.lawyer as string, requesterId: user.id },
          ),
        );
      }
      await notifyAdminsOfProfileBooking(bookingAdmin, profileBookingAdminNotice(serviceRequest.id as string, assigned !== null));
    }

    // Task 9b — bind intake attachments (uploaded via uploadDocumentFile(file)
    // with no requestId — see useDraftState.ts attachFile) to the order that
    // was just created, so the admin fulfillment routes (which check
    // attachment.request_id === order.id, deliberately, to close a
    // cross-tenant leak) can actually see them.
    //
    // Read the ids off the persisted row (serviceRequest.metadata), not the
    // raw request body, so this can never drift from what the order actually
    // stores. `attachments` has SELECT and INSERT RLS policies only (no
    // UPDATE policy exists anywhere in supabase/migrations/*.sql) — the
    // RLS-scoped `supabase` client cannot write this column at all, so the
    // service-role client is required, exactly as the payments insert below
    // already does for the same reason.
    //
    // Because the service-role client bypasses RLS entirely, ownership must
    // be enforced here in the query itself:
    //   - owner_user_id = auth.uid() — never trust the documentId's implied
    //     ownership; an attacker who guesses/enumerates someone else's
    //     attachment id must not get it bound to their own order.
    //   - request_id IS NULL — never let an already-bound attachment be
    //     re-bound. Without this, resubmitting a documentId that belongs to
    //     a PRIOR order (e.g. that order's now-delivered deliverable) would
    //     silently move it here, 404-ing the original client's download
    //     forever (deliverable/route.ts requires request_id === order.id)
    //     with no way back once that order is completed/cancelled.
    // Best-effort: a binding failure must not fail the order creation — the
    // client would otherwise lose their whole submission over an attachment.
    // `documentId` is typed as `string` throughout (OrderAttachment,
    // Document.id) but that's a TS-level promise, not a runtime one:
    // attachments.id is a Postgres bigserial, and PostgREST serialises int8
    // as a JSON *number*. POST /api/v1/documents returns `data` straight
    // from Supabase with no cast, so `doc.id` (and therefore this
    // `documentId`) may arrive here as a number despite its declared type.
    // Accept both and coerce, rather than type-guarding on `string` alone —
    // deliverable/route.ts's `/^\d+$/.test(...)` already tolerates this
    // silently via JS's implicit ToString() coercion; do the same explicitly
    // here so a numeric documentId doesn't get silently dropped before the
    // regex ever runs.
    const orderMetadata = (serviceRequest.metadata ?? {}) as Record<string, unknown>;
    const metaAttachments = Array.isArray(orderMetadata.attachments) ? orderMetadata.attachments : [];
    const documentIds = metaAttachments
      .map((a) => (a && typeof a === "object" ? (a as Record<string, unknown>).documentId : undefined))
      .filter((v) => typeof v === "string" || typeof v === "number")
      .map((v) => String(v))
      .filter((v) => /^\d+$/.test(v));

    if (documentIds.length > 0) {
      try {
        const adminClient = await createServiceClient();
        const { data: bound, error: bindError } = await adminClient
          .from("attachments")
          .update({ request_id: serviceRequest.id })
          .in("id", documentIds)
          .eq("owner_user_id", user.id)
          .is("request_id", null)
          .select("id");

        if (bindError) {
          console.error(
            "[service-requests POST] attachment binding failed:",
            bindError.message, bindError.details, bindError.hint, bindError.code,
          );
        } else if ((bound?.length ?? 0) !== documentIds.length) {
          // Not necessarily a bug: a documentId the caller doesn't own, or
          // one already bound to another order, is silently excluded by the
          // filters above rather than erroring — this just makes that
          // otherwise-invisible drop visible in logs.
          console.error(
            `[service-requests POST] attachment binding partial: order=${serviceRequest.id} requested=${documentIds.length} bound=${bound?.length ?? 0}`,
          );
        }
      } catch (bindErr) {
        console.error("[service-requests POST] attachment binding error:", bindErr);
      }
    }

    // Create the initial event (namespaced vocabulary via recordEvent).
    const requestEvent = body.request_event ?? body.auditEvent;
    const actorName =
      typeof requestData.requester?.name === "string"
        ? requestData.requester.name
        : undefined;
    if (requestEvent) {
      // Map legacy free-text values to the namespaced vocabulary.
      const rawEvent =
        typeof requestEvent.event === "string" ? requestEvent.event : "created";
      const eventName =
        rawEvent === "created" || rawEvent === "service_request.created"
          ? RequestEvent.SERVICE_REQUEST_CREATED
          : rawEvent;
      await recordEvent({
        supabase,
        requestId: serviceRequest.id,
        event: eventName,
        actorUserId: user.id,
        ...(actorName ? { actorName } : {}),
      });
    } else {
      // Always record a created event for traceability.
      await recordEvent({
        supabase,
        requestId: serviceRequest.id,
        event: RequestEvent.SERVICE_REQUEST_CREATED,
        actorUserId: user.id,
        ...(actorName ? { actorName } : {}),
      });
    }

    // Best-effort push to n8n (inert unless N8N_WEBHOOK_BASE_URL is set) so the
    // "new request" notification workflow (/new-request) fires. Never breaks the create.
    try {
      await dispatchToN8n(
        RequestEvent.SERVICE_REQUEST_CREATED,
        buildWebhookPayload({
          event: RequestEvent.SERVICE_REQUEST_CREATED,
          timestamp: new Date().toISOString(),
          request: serviceRequest as unknown as Record<string, unknown>,
          actor: actorProfile as unknown as Record<string, unknown> | null,
        }),
      );
    } catch (e) {
      console.error("[service-requests POST] n8n dispatch failed:", (e as Error).message);
    }

    // In-app confirmation notification to the requester (best-effort).
    const notifTitle = status === "pending_payment" ? "طلبك بانتظار إتمام السداد" : "تم استلام طلبك";
    const notifBody = status === "pending_payment"
      ? `طلبك «${serviceRequest.title ?? ""}» تم إنشاؤه وبانتظار استكمال عملية الدفع.`
      : `طلبك «${serviceRequest.title ?? ""}» قيد المعالجة وسنعلمك بأي تحديث.`;

    await recordNotification({
      userId: user.id,
      title: notifTitle,
      body: notifBody,
      href: "/dashboard",
    });

    // B2/D7 — Create the payment record if this is a paid request. The payments
    // table has NO INSERT RLS policy, so we use the service-role client. The
    // table has columns: id, request_id, provider, amount, currency, status,
    // metadata, created_at (NO payer_user_id column). We store the payer in
    // metadata for now. Wrap in try/catch: log on failure but do NOT fail the
    // whole request — the service_request is the primary record.
    if (isPaidRequest) {
      try {
        const adminClient = await createServiceClient();
        const { error: payError } = await adminClient.from("payments").insert({
          id: crypto.randomUUID(),
          request_id: serviceRequest.id,
          provider: persistedPayment.provider,
          amount: persistedPayment.amount,
          currency: persistedPayment.currency,
          status: "pending",
          metadata: {
            payer_user_id: user.id,
          },
        });
        if (payError) {
          console.error(
            "[service-requests POST] payment insert failed:",
            payError.message,
            payError.details,
            payError.hint,
            payError.code,
          );
        }
      } catch (payErr) {
        console.error("[service-requests POST] payment insert error:", payErr);
      }
    }

    // Owner ١٠/١٩ — the one summary line a verified lawyer sees for an open
    // request (marketplace_open_requests): never the client's text or name.
    // Only for a row nobody is assigned to (a lawyer's own case or hearing is
    // never listed). The deterministic line is written now; the model's line,
    // when REQUEST_SUMMARY_AI=on, replaces it after the response. Best-effort
    // throughout: a failure here is logged and never fails the creation.
    if (serviceRequest.assigned_to == null) {
      await writeRequestPublicSummary(serviceRequest.id as string, {
        type: shape.value.type,
        description: shape.value.description,
        title: shape.value.title,
        names: [
          typeof requestData.requester?.name === "string" ? requestData.requester.name : null,
          actorProfile && typeof actorProfile.display_name === "string" ? actorProfile.display_name : null,
        ],
      });
    }

    return NextResponse.json(
      { data: toWorkflowRequest(serviceRequest as unknown as Record<string, unknown>) },
      { status: 201 },
    );
  } catch (err) {
    console.error("[service-requests POST] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
