import { NextRequest } from "next/server";
import { logAdminAction } from "@/lib/auth/adminAudit";
import {
  AGENT_LIMITS,
  agentMediaFileName,
  agentMediaSitePath,
  parseAgentBase,
  parseAgentMonth,
  sniffJournalImage,
} from "@/lib/journal/journalAgent";
import { agentGate, agentJson, readBodyCapped, storeAgentMedia } from "@/lib/journal/journalAgentServer";

/**
 * POST /api/v1/integrations/journal/media?month=YYYY-MM&name=<base> — the
 * owner's agent uploads ONE picture of the month's journal (batch l22).
 *
 * Body: the raw image bytes (not multipart), ≤ 2 MB. The type is read from
 * the bytes (webp / png / jpg), never from Content-Type or the name. Stored
 * in the private bucket journal-media at <month>/<name>_<8 hex>.<ext> (the
 * hash of the bytes), answered as {path:"/journal/<month>/<file>"} — the
 * path an entry's image_path or the issue's cover / banner / card takes.
 * Same bytes again → the same path (200, created:false).
 *
 * Auth: Authorization: Bearer <JOURNAL_AGENT_KEY> + the switch
 * journal_agent_ingest (agentGate). Never a session.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const refused = await agentGate(request.headers.get("authorization"));
  if (refused) return refused;

  const month = parseAgentMonth(request.nextUrl.searchParams.get("month"));
  if (!month) return agentJson({ error: "الشهر مطلوب بالصيغة YYYY-MM", code: "bad_month" }, 400);
  const base = parseAgentBase(request.nextUrl.searchParams.get("name"));
  if (!base) {
    return agentJson({ error: `الاسم من حروف إنجليزية صغيرة وأرقام و _ (${AGENT_LIMITS.baseMax} حرفاً على الأكثر)`, code: "bad_name" }, 400);
  }

  const body = await readBodyCapped(request, AGENT_LIMITS.imageMaxBytes);
  if (!body.ok) {
    return body.status === 413
      ? agentJson({ error: "حجم الصورة يتجاوز ٢ ميجابايت", code: "too_large" }, 413)
      : agentJson({ error: "طلب غير صالح", code: "bad_request" }, 400);
  }
  if (body.bytes.byteLength === 0) return agentJson({ error: "لم تُرسل صورة", code: "empty" }, 400);
  const kind = sniffJournalImage(body.bytes);
  if (!kind) return agentJson({ error: "الصورة يجب أن تكون webp أو png أو jpg", code: "unsupported_type" }, 415);

  const file = agentMediaFileName(base, body.bytes, kind.ext);
  const stored = await storeAgentMedia(`${month}/${file}`, body.bytes, kind.mime);
  if (!stored.ok) {
    return stored.reason === "bucket_missing"
      ? agentJson({ error: "مخزن صور المجلة غير مهيّأ بعد على الخادم", code: "not_configured" }, 503)
      : agentJson({ error: "تعذّر حفظ الصورة الآن — أعد المحاولة", code: "storage_error" }, 502);
  }
  const path = agentMediaSitePath(month, file);
  if (stored.created) {
    await logAdminAction({
      actorId: null,
      actorType: "system",
      action: "journal_agent_media_upload",
      targetType: "journal_media",
      targetId: path,
      metadata: { via: "journal_agent", bytes: body.bytes.byteLength, type: kind.ext },
    });
  }
  return agentJson({ path, created: stored.created, bytes: body.bytes.byteLength, type: kind.ext }, stored.created ? 201 : 200);
}
