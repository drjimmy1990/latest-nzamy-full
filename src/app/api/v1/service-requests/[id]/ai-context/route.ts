import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { withdrawAiContextReply } from "@/lib/services/requestAiContext";

/**
 * «سحب الملخص من الطلب» (owner v3, 09 item 3 — release 7 left «لا يستطيع الفرد
 * سحب موافقته بعد إرسال الطلب»).
 *
 * DELETE removes the AI summary the requester attached to his own request
 * (metadata.ai_context), at any status, and nothing else in metadata. It is
 * public.withdraw_service_request_ai_context (20270111_10): SECURITY DEFINER,
 * it checks auth.uid() is the requester itself and drops the one key in a
 * single UPDATE — so it is called with the SESSION, never the service role,
 * and the server never reads and rewrites metadata (that would race its other
 * writers: revisions, deliverables, admin notes).
 *
 * Before 20270111_10 runs: 503 «غير متاح الآن».
 */

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول أولاً" });
    if (auth instanceof NextResponse) return auth;
    const { data, error } = await supabase.rpc("withdraw_service_request_ai_context", { p_request_id: id });
    if (error) console.error("[service-requests ai-context DELETE] rpc refused:", (error as { code?: string }).code ?? "error");
    const { status, body } = withdrawAiContextReply({ data, error });
    return NextResponse.json(body, { status, headers: NO_STORE });
  } catch (err) {
    console.error("[service-requests ai-context DELETE] threw:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر سحب الملخص الآن. حاول مجدداً." }, { status: 500, headers: NO_STORE });
  }
}
