import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { readZernioConfig } from "@/lib/phoneOtp/zernioWhatsApp";
import { maskPhone, sendTemplate } from "@/lib/outreach/zernioOutreach";
import { claimMeaning, isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * POST /api/v1/admin/outreach/campaigns/<id>/send-next — sends ONE message
 * of the campaign. The page loops on it while it is open; nothing sends
 * without the page (no cron, no background job).
 *
 *   1. outreach_claim_next (one advisory lock for every campaign): the send
 *      interval, the daily limit (distinct numbers in 24 h), opted-out rows
 *      skipped, paused / cancelled campaigns, and the claim of the oldest
 *      queued row. Two tabs on the same campaign never claim the same row.
 *   2. Zernio, with `Idempotency-Key: <message id>` (ruling R3).
 *   3. The outcome (R3):
 *        sent                → outreach_mark_sent(ok)
 *        failed (final)      → outreach_mark_sent(not ok, error) — a 4xx, a
 *                              timeout (`timeout_unknown`), an unknown 5xx or
 *                              socket end: never sent again automatically
 *        retry (429/502/503/504, connect error) → outreach_requeue
 *                              (queued again while attempts < 3, else failed)
 *
 * Answers (camelCase):
 *   { sent: { id, status: "sent" | "failed", error? }, remaining, waitMs }
 *   { waitMs }                       — too soon, or a retry was queued
 *   { dailyLimit: true, sent24h, limit }
 *   { done: true }  |  { stopped: "paused" | "cancelled" }
 * `waitMs` after a send is the settings' interval.
 *
 * outreach.manage. Not audited row by row: every message row carries
 * sent_by and its times; the campaign's creation and its pause / resume /
 * cancel are audited. Logs carry masked numbers only, never names.
 */

export const dynamic = "force-dynamic";

const DEFAULT_INTERVAL_MS = 2500;
const LOG = "[admin/outreach/send-next]";

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });

    // Before any claim: a claim with nothing to send it would cost an attempt.
    if (!readZernioConfig(process.env).ready) {
      return NextResponse.json({ error: "لم يُضبط حساب واتساب (Zernio) على الخادم بعد." }, { status: 503 });
    }

    const admin = await createServiceClient();
    const { data: claimData, error: claimError } = await admin.rpc("outreach_claim_next", {
      p_campaign: id,
      p_actor: gate.userId,
    });
    if (claimError) {
      // outreach_claim_next raises P0002 'outreach_campaign_not_found' (20261230_10).
      if (claimError.code === "P0002") return NextResponse.json({ error: "الحملة غير موجودة" }, { status: 404 });
      logOutreachDbError(`${LOG} claim`, claimError);
      return NextResponse.json({ error: "تعذّر حجز الرسالة التالية. أوقف الإرسال وأعد المحاولة." }, { status: 500 });
    }
    const claim = claimMeaning(claimData);
    if (claim.kind === "bad") {
      console.error(`${LOG} outreach_claim_next answered an unexpected shape`);
      return NextResponse.json({ error: "تعذّر حجز الرسالة التالية." }, { status: 500 });
    }
    if (claim.kind === "reply") return NextResponse.json(claim.body);

    const message = claim.message;
    const outcome = await sendTemplate({
      env: process.env,
      fetchImpl: fetch,
      idempotencyKey: message.id,
      e164: message.phone_e164,
      templateName: message.template_name,
      templateLanguage: claim.templateLanguage,
      params: message.params,
      headerMediaUrl: claim.headerMediaUrl,
    });

    if (outcome.kind === "retry" || outcome.kind === "unavailable") {
      const reason = outcome.kind === "retry" ? outcome.error : "zernio_unconfigured";
      const { error: requeueError } = await admin.rpc("outreach_requeue", { p_message: message.id, p_error: reason });
      if (requeueError) {
        logOutreachDbError(`${LOG} requeue`, requeueError);
        return NextResponse.json({ error: "تعذّر إعادة الرسالة إلى الطابور. أوقف الإرسال." }, { status: 500 });
      }
      console.warn(LOG, "retry later", message.id, maskPhone(message.phone_e164), reason);
      if (outcome.kind === "unavailable") {
        return NextResponse.json({ error: "لم يُضبط حساب واتساب (Zernio) على الخادم بعد." }, { status: 503 });
      }
      // The third try is final: outreach_requeue turned the row to failed.
      const { data: after } = await admin.from("outreach_messages").select("status").eq("id", message.id).maybeSingle();
      if ((after as { status?: string } | null)?.status === "failed") {
        return NextResponse.json({
          sent: { id: message.id, status: "failed", error: reason },
          remaining: await queuedCount(admin, id),
          waitMs: await sendIntervalMs(admin),
        });
      }
      return NextResponse.json({ waitMs: outcome.waitMs, retrying: { id: message.id, error: reason } });
    }

    const ok = outcome.kind === "sent";
    const failure = outcome.kind === "failed" ? outcome.error : null;
    const { error: markError } = await admin.rpc("outreach_mark_sent", {
      p_message: message.id,
      p_ok: ok,
      p_wamid: outcome.kind === "sent" ? outcome.messageId : null,
      p_conversation: outcome.kind === "sent" ? outcome.conversationId : null,
      p_error: failure,
    });
    if (markError) {
      // The row stays 'sending'; outreach_claim_next turns it to failed /
      // interrupted after 2 minutes — never sent again.
      logOutreachDbError(`${LOG} mark ${ok ? "sent" : "failed"}`, markError);
      return NextResponse.json(
        { error: ok ? "أُرسلت الرسالة لكن تعذّر تسجيلها. أوقف الإرسال وراجع السجل." : "تعذّر تسجيل نتيجة الإرسال. أوقف الإرسال." },
        { status: 500 },
      );
    }
    if (!ok) console.warn(LOG, "failed", message.id, maskPhone(message.phone_e164), failure);

    return NextResponse.json({
      sent: ok ? { id: message.id, status: "sent" } : { id: message.id, status: "failed", error: failure },
      remaining: await queuedCount(admin, id),
      waitMs: await sendIntervalMs(admin),
    });
  } catch (err) {
    console.error(`${LOG} unexpected:`, err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر إرسال الرسالة التالية." }, { status: 500 });
  }
}

type Admin = Awaited<ReturnType<typeof createServiceClient>>;

/** The rows of the campaign still waiting (queued). */
async function queuedCount(admin: Admin, campaignId: string): Promise<number> {
  const { count } = await admin
    .from("outreach_messages")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
    .eq("status", "queued");
  return count ?? 0;
}

/** settings.send_interval_ms (the default when it cannot be read). */
async function sendIntervalMs(admin: Admin): Promise<number> {
  const { data } = await admin.from("outreach_settings").select("send_interval_ms").eq("id", 1).maybeSingle();
  const ms = Number((data as { send_interval_ms?: unknown } | null)?.send_interval_ms);
  return Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_INTERVAL_MS;
}
