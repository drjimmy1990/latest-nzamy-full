import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * PATCH /api/v1/admin/outreach/replies/<id> — { handled: boolean, note? }:
 * mark a lawyer's reply handled (who and when) or open it again; `note`
 * (≤ 1000 characters, "" clears it) is the follow-up note. → { reply }.
 *
 * outreach.manage; audited (whether a note was written, never its text).
 */

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });

    let body: { handled?: unknown; note?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    if (typeof body?.handled !== "boolean") return NextResponse.json({ error: "حدّد هل عولج الرد" }, { status: 400 });
    if (body.note !== undefined && body.note !== null && typeof body.note !== "string") {
      return NextResponse.json({ error: "الملاحظة غير صالحة" }, { status: 400 });
    }

    const handled = body.handled;
    const patch: Record<string, unknown> = {
      handled_at: handled ? new Date().toISOString() : null,
      handled_by: handled ? gate.userId : null,
    };
    const noteGiven = typeof body.note === "string";
    if (noteGiven) patch.note = (body.note as string).trim().slice(0, 1000) || null;

    const admin = await createServiceClient();
    const { data: reply, error } = await admin
      .from("outreach_replies")
      .update(patch)
      .eq("id", id)
      .select("id, contact_id, message_id, kind, text, interactive_id, received_at, auto_reply_status, auto_reply_error, handled_at, handled_by, note")
      .maybeSingle();
    if (error) {
      logOutreachDbError("admin/outreach/replies/[id] PATCH", error);
      return NextResponse.json({ error: "تعذّر حفظ المتابعة." }, { status: 500 });
    }
    if (!reply) return NextResponse.json({ error: "الرد غير موجود" }, { status: 404 });

    await logAdminAction({
      actorId: gate.userId,
      action: handled ? "outreach_reply_handled" : "outreach_reply_reopened",
      targetType: "outreach_reply",
      targetId: id,
      after: { handled, note_written: noteGiven },
    });
    return NextResponse.json({ reply });
  } catch (err) {
    console.error("[admin/outreach/replies/[id] PATCH] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر حفظ المتابعة." }, { status: 500 });
  }
}
