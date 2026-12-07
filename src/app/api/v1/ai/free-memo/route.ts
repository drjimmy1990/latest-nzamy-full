import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { recordEvent, RequestEvent } from "@/lib/events";
import { recordNotification } from "@/lib/notify";
import { dispatchToN8n } from "@/lib/n8n/dispatch";
import { buildWebhookPayload } from "@/lib/n8n/payload";
import { checkOrderIntake, intakeErrorMessageAr, persistedRequestMetadata } from "@/lib/services/intakeGuard";
import { draftKindFromMemo } from "@/lib/ai/draftKinds";
import {
  FREE_MEMO_ARTICLE18_AR,
  FREE_MEMO_KIND_AR,
  FREE_MEMO_SENT_AR,
  FREE_MEMO_SOURCE,
  FREE_MEMO_TITLE_AR,
  FREE_MEMO_UNAVAILABLE_AR,
  freeMemoReplyFromAnswer,
  freeMemoTitle,
  freeMemoView,
  isFreeMemoKind,
  isRequestUuid,
  type FreeMemoCreditRow,
  type FreeMemoNudgeRow,
  type FreeMemoUseRow,
} from "@/lib/membership/freeMemo";

/**
 * /api/v1/ai/free-memo — the LAWYER30 v4 free memo (owner v4.5 file 03 §2,
 * batch l21 «memo»; the rule: src/lib/membership/freeMemo.ts).
 *
 *   GET   the viewer's free memo: { state, mode, endsAt, requestHref, popupDue }
 *         (state none | available | requested | used | expired). Per viewer,
 *         never cached; a non-lawyer → state none.
 *   POST  { requestId?, intake, attachments, requester } — the drafter
 *         wizard's own intake (validateDraftIntake through checkOrderIntake).
 *         The kind comes from intake.memoType / memoSubType; the title is the
 *         server's. ONE SQL call reserves the credit and opens the team
 *         request (free_memo_request_create, status pending_manual_fulfillment,
 *         campaign_code LAWYER30). Then, best effort: the intake files are
 *         bound to the request (owner only, unbound only), the created event,
 *         the in-app notice and the n8n «new request» dispatch — the same side
 *         effects as POST /api/v1/service-requests.
 *         201 { data: { id, kind, href } } · 200 on a replay of requestId.
 *         409 free_memo_auto_mode only in a build that has the automatic
 *         path (FREE_MEMO_AUTO_PATH_BUILT) AND the SQL's stage D credit run;
 *         this build never has it, so the free memo is always the team's
 *         request (l21 fixer, review M3). A frozen account is refused by
 *         requireApiUser (its default refuses it); a licence no longer verified →
 *         403 free_memo_licence (SQL, review L5).
 *
 * Reads and writes with the service role, keyed on the session's own id.
 */

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };
const MISSING = new Set(["42P01", "PGRST205", "42883", "PGRST202", "42703"]);

export async function GET() {
  const supabase = await createClient();
  const auth = await requireApiUser(supabase, { error: "سجّل الدخول أولاً" });
  if (auth instanceof NextResponse) {
    auth.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
    return auth;
  }
  const { user } = auth;
  const now = new Date();
  try {
    const admin = await createServiceClient();
    const credit = await admin
      .from("membership_credits")
      .select("id, total, remaining, ends_at, created_at")
      .eq("user_id", user.id)
      .eq("source", FREE_MEMO_SOURCE)
      .eq("kind", "drafting_work")
      .maybeSingle();
    if (credit.error) {
      if (MISSING.has(credit.error.code ?? "")) {
        return NextResponse.json(freeMemoView({ credit: null, uses: [], nudge: null, autoMode: false, now }), { headers: NO_STORE });
      }
      console.error("[ai/free-memo] credit read failed:", credit.error.code);
      return NextResponse.json({ error: FREE_MEMO_UNAVAILABLE_AR }, { status: 503, headers: NO_STORE });
    }
    const row = credit.data as FreeMemoCreditRow | null;
    if (!row) {
      return NextResponse.json(freeMemoView({ credit: null, uses: [], nudge: null, autoMode: false, now }), { headers: NO_STORE });
    }
    const [uses, nudge, setting, stopped] = await Promise.all([
      admin.from("free_memo_uses").select("request_id, kind, used_at, restored_at").eq("credit_id", row.id),
      admin.from("free_memo_nudges").select("popup_dismissed_at, popup_never_at").eq("credit_id", row.id).maybeSingle(),
      admin.from("platform_settings").select("value").eq("key", "sayegh_v2_enabled").maybeSingle(),
      // l21 fixer (review L7 opt-out): «إيقاف العروض» on his LAWYER30 redemption stops the popup;
      // l28 (fix round 1, review M4): no redemption at all = a payer's credit (paid /laws-offer) — no popup
      admin.from("library_trial_coupon_redemptions").select("id, followups_stopped_at").eq("user_id", user.id),
    ]);
    if (uses.error || nudge.error) {
      console.error("[ai/free-memo] uses / nudge read failed:", uses.error?.code ?? nudge.error?.code);
      return NextResponse.json({ error: FREE_MEMO_UNAVAILABLE_AR }, { status: 503, headers: NO_STORE });
    }
    // an unreadable redemption list fails closed: no popup on a guess
    const redemptions = (Array.isArray(stopped.data) ? stopped.data : []) as Array<{ id: string; followups_stopped_at: string | null }>;
    const offersStopped = stopped.error ? true : redemptions.some((r) => r.followups_stopped_at !== null);
    const payer = stopped.error ? true : redemptions.length === 0;
    const autoMode = !setting.error && (setting.data as { value?: unknown } | null)?.value === true;
    const view = freeMemoView({
      credit: row,
      uses: (uses.data ?? []) as FreeMemoUseRow[],
      nudge: nudge.data as FreeMemoNudgeRow | null,
      autoMode,
      now,
      offersStopped,
      payer,
    });
    return NextResponse.json(view, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: FREE_MEMO_UNAVAILABLE_AR }, { status: 503, headers: NO_STORE });
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const auth = await requireApiUser(supabase, { error: "سجّل الدخول أولاً" });
  if (auth instanceof NextResponse) return auth;
  const { user } = auth;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isRecord(parsed)) throw new Error("not an object");
    body = parsed;
  } catch {
    return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400, headers: NO_STORE });
  }

  // the wizard's intake, checked exactly as POST /api/v1/service-requests checks it
  const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 20) : [];
  const metadata: Record<string, unknown> = {
    service: "draft",
    serviceTitleAr: FREE_MEMO_TITLE_AR,
    schemaVersion: 1,
    intake: body.intake,
    attachments,
  };
  const check = checkOrderIntake(metadata);
  if (check.kind !== "ok" || check.service !== "draft") {
    const errors = check.kind === "invalid" ? check.errors : [FREE_MEMO_KIND_AR];
    return NextResponse.json({ error: intakeErrorMessageAr(errors), code: "free_memo_intake" }, { status: 400, headers: NO_STORE });
  }
  const intake = body.intake as Record<string, unknown>;
  const kind = draftKindFromMemo(String(intake.memoType ?? ""), String(intake.memoSubType ?? ""));
  if (!kind || !isFreeMemoKind(kind)) {
    return NextResponse.json({ error: FREE_MEMO_KIND_AR, code: "free_memo_kind" }, { status: 400, headers: NO_STORE });
  }
  const persisted = persistedRequestMetadata(metadata) as Record<string, unknown>;
  const requestId = isRequestUuid(body.requestId) ? body.requestId : crypto.randomUUID();
  const caseText = typeof intake.caseText === "string" ? intake.caseText : "";
  const requester = isRecord(body.requester)
    ? Object.fromEntries(
        (["name", "phone", "email"] as const)
          .filter((k) => typeof (body.requester as Record<string, unknown>)[k] === "string")
          .map((k) => [k, String((body.requester as Record<string, unknown>)[k]).slice(0, 200)]),
      )
    : {};

  let admin: Awaited<ReturnType<typeof createServiceClient>>;
  let reply: ReturnType<typeof freeMemoReplyFromAnswer>;
  try {
    admin = await createServiceClient();
    const { data, error } = await admin.rpc("free_memo_request_create", {
      p_user: user.id,
      p_request_id: requestId,
      p_kind: kind,
      p_title: freeMemoTitle(kind, intake.legalBranch),
      p_description: caseText.slice(0, 200),
      p_requester: requester,
      p_metadata: persisted,
    });
    if (error) {
      if (!MISSING.has(error.code ?? "")) console.error("[ai/free-memo] create failed:", error.code);
      return NextResponse.json({ error: FREE_MEMO_UNAVAILABLE_AR, code: "free_memo_unavailable" }, { status: 503, headers: NO_STORE });
    }
    reply = freeMemoReplyFromAnswer(data);
  } catch {
    return NextResponse.json({ error: FREE_MEMO_UNAVAILABLE_AR, code: "free_memo_unavailable" }, { status: 503, headers: NO_STORE });
  }
  if (reply.status !== 201) {
    // 200 = a replay: the side effects already ran on the first call
    if (reply.status === 200) return NextResponse.json(reply.body, { status: 200, headers: NO_STORE });
    const code = (reply.body as { code: string }).code;
    const error = code === "free_memo_article18" ? FREE_MEMO_ARTICLE18_AR : (reply.body as { error: string }).error;
    return NextResponse.json({ error, code }, { status: reply.status, headers: NO_STORE });
  }

  // ── best effort, never fails the request (the row and the credit are written) ──
  const documentIds = attachments
    .map((a) => (isRecord(a) ? a.documentId : undefined))
    .filter((v) => typeof v === "string" || typeof v === "number")
    .map((v) => String(v))
    .filter((v) => /^\d+$/.test(v));
  if (documentIds.length > 0) {
    try {
      const { error: bindError } = await admin
        .from("attachments")
        .update({ request_id: requestId })
        .in("id", documentIds)
        .eq("owner_user_id", user.id)
        .is("request_id", null);
      if (bindError) console.error("[ai/free-memo] attachment binding failed:", bindError.code);
    } catch (e) {
      console.error("[ai/free-memo] attachment binding error:", (e as Error).message);
    }
  }
  await recordEvent({ supabase: admin, requestId, event: RequestEvent.SERVICE_REQUEST_CREATED, actorUserId: user.id });
  await recordNotification({ userId: user.id, title: FREE_MEMO_TITLE_AR, body: FREE_MEMO_SENT_AR, href: `/ai/orders/${requestId}` });
  try {
    const { data: row } = await admin.from("service_requests").select("*").eq("id", requestId).maybeSingle();
    if (row) {
      await dispatchToN8n(
        RequestEvent.SERVICE_REQUEST_CREATED,
        buildWebhookPayload({
          event: RequestEvent.SERVICE_REQUEST_CREATED,
          timestamp: new Date().toISOString(),
          request: row as Record<string, unknown>,
          actor: null,
        }),
      );
    }
  } catch (e) {
    console.error("[ai/free-memo] n8n dispatch failed:", (e as Error).message);
  }

  return NextResponse.json(reply.body, { status: 201, headers: NO_STORE });
}
