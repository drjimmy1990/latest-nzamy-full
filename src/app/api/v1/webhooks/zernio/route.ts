import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { sendMedia, sendText } from "@/lib/outreach/zernioOutreach";
import { capWebhookTimeout, handleZernioWebhook, supabaseWebhookStore, WEBHOOK_MAX_BYTES } from "@/lib/outreach/zernioWebhook";

/**
 * POST /api/v1/webhooks/zernio — Zernio's event deliveries for the WhatsApp
 * number (lawyer outreach, 2026-12-07). Register it in Zernio with the
 * secret ZERNIO_WEBHOOK_SECRET and the events message.received,
 * message.sent, message.delivered, message.read, message.failed.
 *
 * NOT staff-gated: the HMAC signature (X-Zernio-Signature over the RAW body)
 * is the gate, so the body is read as text and checked before it is parsed.
 * Everything after that — dedupe by event id, statuses, replies, opt-out,
 * the auto-reply — is handleZernioWebhook (src/lib/outreach/zernioWebhook.ts,
 * documented and tested there). Each reply it sends is capped at 3 s; the
 * auto-reply's video and PDF (owner's package 2026-12-07 §3 item 2) go
 * through sendMedia, each send with its Idempotency-Key.
 *
 * Outside the general per-IP write bucket (src/lib/rateLimitRoutes.ts) and
 * open to the WhatsApp sign-up gate (src/lib/phoneOtp/phoneOtpRules.ts),
 * like /api/v1/payments/webhook. Never 500: 401 forged, 503 retry, else 200.
 */

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const declared = (request.headers.get("content-length") ?? "").trim();
  if (/^\d+$/.test(declared) && Number(declared) > WEBHOOK_MAX_BYTES) {
    return NextResponse.json({ received: false, error: "too_large" }, { status: 413 });
  }
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ received: false, retry: true }, { status: 503 });
  }
  if (rawBody.length > WEBHOOK_MAX_BYTES) {
    return NextResponse.json({ received: false, error: "too_large" }, { status: 413 });
  }

  const result = await handleZernioWebhook(
    {
      secret: process.env.ZERNIO_WEBHOOK_SECRET,
      store: async () => supabaseWebhookStore(await createServiceClient()),
      sendText: async (conversationId, text, opts) => {
        const sent = await sendText({
          env: process.env,
          fetchImpl: fetch,
          conversationId,
          text,
          idempotencyKey: opts?.idempotencyKey,
          timeoutMs: capWebhookTimeout(opts?.timeoutMs),
        });
        return sent.ok ? { ok: true as const } : { ok: false as const, error: sent.error };
      },
      sendMedia: async (conversationId, media, opts) => {
        const sent = await sendMedia({
          env: process.env,
          fetchImpl: fetch,
          conversationId,
          kind: media.kind,
          url: media.url,
          name: media.name,
          idempotencyKey: opts?.idempotencyKey,
          timeoutMs: capWebhookTimeout(opts?.timeoutMs),
        });
        return sent.ok ? { ok: true as const } : { ok: false as const, error: sent.error };
      },
    },
    {
      rawBody,
      signature: request.headers.get("x-zernio-signature"),
      eventIdHeader: request.headers.get("x-zernio-event-id"),
    },
  ).catch(() => {
    console.error("[webhooks/zernio] the handler threw");
    return { status: 503 as const, body: { received: false, retry: true } };
  });
  return NextResponse.json(result.body, { status: result.status });
}
