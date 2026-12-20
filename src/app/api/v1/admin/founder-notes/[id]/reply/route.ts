import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isMigrationMissing } from "@/lib/library/securityLockAdmin";
import { FOUNDER_NOTES_MISSING_AR, FOUNDER_NOTES_PATH, founderNoteReplyAnswer, parseFounderNoteReply } from "@/lib/membership/founderNotes";
import { recordNotification } from "@/lib/notify";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * POST /api/v1/admin/founder-notes/[id]/reply { body } — the team answers a
 * founder's note (owner v10, 19 Dec 2026, A 2.16 + 2.27; founder_note_reply,
 * 20270122_31). Staff role: tickets.manage; every reply is audited by its
 * length, never its words. The founder gets an in-app notification that opens
 * his own page, where the reply is shown without the name of who wrote it.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("tickets.manage");
  if (!gate.ok) return gate.response;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "معرّف الملاحظة غير صالح." }, { status: 400 });
  const input = parseFounderNoteReply(await request.json().catch(() => null));
  if (!input.ok) return NextResponse.json({ error: input.error }, { status: 400 });

  try {
    const service = await createServiceClient();
    const { data, error } = await service.rpc("founder_note_reply", { p_note: id, p_body: input.body });
    if (error) {
      if (isMigrationMissing(error.code)) return NextResponse.json({ error: FOUNDER_NOTES_MISSING_AR }, { status: 503 });
      console.error("[admin/founder-notes/reply] failed:", error.code);
    }
    const answer = founderNoteReplyAnswer(error ? null : data);
    if (answer.error) return NextResponse.json({ error: answer.error }, { status: answer.status });

    await logAdminAction({
      actorId: gate.userId,
      action: "founder_note_replied",
      targetType: "founder_note",
      targetId: id,
      after: { reply_length: input.body.length },
    });
    const userId = (data as { user_id?: unknown }).user_id;
    if (typeof userId === "string") {
      await recordNotification({ userId, title: "ردّ فريق نظامي على ملاحظتك", body: "افتح قناة ملاحظات المؤسسين لقراءة الرد.", href: FOUNDER_NOTES_PATH });
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    console.error("[admin/founder-notes/reply] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر حفظ الرد. حدّث الصفحة لتتأكد قبل إعادة الإرسال." }, { status: 500 });
  }
}
