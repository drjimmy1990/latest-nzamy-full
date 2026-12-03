import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { recordEvent, RequestEvent } from "@/lib/events";
import {
  FREE_MEMO_SELF_CANCEL_NOT_FOUND_AR,
  FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR,
  freeMemoSelfCancelCheckFromAnswer,
  freeMemoSelfCancelReplyFromAnswer,
  isRequestUuid,
} from "@/lib/membership/freeMemo";

/**
 * /api/v1/ai/free-memo/cancel — the lawyer cancels his LAWYER30 free-memo
 * request HIMSELF (owner replies of 1 Dec 2026, §٥ س٨; batch l23 «memo»; the
 * rule: SQL public.free_memo_self_cancel, 20261223_30, and
 * src/lib/membership/freeMemo.ts):
 *
 *   GET  ?requestId=<uuid>  may he cancel it now? → 200 { allowed, code,
 *        reason, endsAt, limit } (check-only: nothing written). The order
 *        page's «إلغاء الطلب» shows only on allowed = true.
 *   POST { requestId }      cancel it → 200 { data: { id, replayed, endsAt } }
 *        — only while it is pending_manual_fulfillment, unassigned and
 *        undelivered, and only once per credit; the credit comes back once
 *        (the SQL's trg_90). 409 free_memo_cancel_started (the team took it) /
 *        free_memo_cancel_once (he already cancelled once) /
 *        free_memo_cancel_cancelled; 404 not his free memo; 503 otherwise.
 *        A replay (double click) answers 200 again, replayed: true, without a
 *        second restore — so a retry is always safe.
 *
 * Both run the function with the service role, keyed on the session's own id
 * (p_user = the signed-in user): the session itself can neither run it nor
 * change a free memo's status (trg_01). POST is in the proxy's general
 * per-address bucket like every POST; one call is one short transaction.
 * A frozen or suspended account is refused by requireApiUser.
 */

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };
const MISSING = new Set(["42P01", "PGRST205", "42883", "PGRST202", "42703"]);

function notFound() {
  return NextResponse.json(
    { error: FREE_MEMO_SELF_CANCEL_NOT_FOUND_AR, code: "free_memo_cancel_not_found" },
    { status: 404, headers: NO_STORE },
  );
}

function unavailable() {
  return NextResponse.json(
    { error: FREE_MEMO_SELF_CANCEL_UNAVAILABLE_AR, code: "free_memo_cancel_unavailable" },
    { status: 503, headers: NO_STORE },
  );
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const auth = await requireApiUser(supabase, { error: "سجّل الدخول أولاً" });
  if (auth instanceof NextResponse) {
    auth.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
    return auth;
  }
  const requestId = request.nextUrl.searchParams.get("requestId");
  if (!isRequestUuid(requestId)) return notFound();
  try {
    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("free_memo_self_cancel", {
      p_user: auth.user.id,
      p_request_id: requestId,
      p_check_only: true,
    });
    if (error) {
      if (!MISSING.has(error.code ?? "")) console.error("[ai/free-memo/cancel] check failed:", error.code);
      return unavailable();
    }
    const reply = freeMemoSelfCancelCheckFromAnswer(data);
    return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
  } catch {
    return unavailable();
  }
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const auth = await requireApiUser(supabase, { error: "سجّل الدخول أولاً" });
  if (auth instanceof NextResponse) return auth;
  const { user } = auth;

  let requestId: unknown;
  try {
    const body: unknown = await request.json();
    requestId = body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).requestId
      : undefined;
  } catch {
    requestId = undefined;
  }
  if (!isRequestUuid(requestId)) return notFound();

  let admin: Awaited<ReturnType<typeof createServiceClient>>;
  let reply: ReturnType<typeof freeMemoSelfCancelReplyFromAnswer>;
  try {
    admin = await createServiceClient();
    const { data, error } = await admin.rpc("free_memo_self_cancel", {
      p_user: user.id,
      p_request_id: requestId,
      p_check_only: false,
    });
    if (error) {
      // free_memo_self_cancel_restore_failed: the credit did not come back, so
      // the SQL rolled the whole cancel back — nothing changed; say «try later»
      if (!MISSING.has(error.code ?? "")) console.error("[ai/free-memo/cancel] cancel failed:", error.code);
      return unavailable();
    }
    reply = freeMemoSelfCancelReplyFromAnswer(data);
  } catch {
    return unavailable();
  }

  if (reply.status === 200 && !reply.body.data.replayed) {
    // best effort (recordEvent never throws): the order's timeline and the
    // team's queue show that the lawyer himself cancelled it
    await recordEvent({
      supabase: admin,
      requestId,
      event: RequestEvent.SERVICE_REQUEST_CANCELLED,
      actorUserId: user.id,
    });
  }
  return NextResponse.json(reply.body, { status: reply.status, headers: NO_STORE });
}
