import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { isMigrationMissing } from "@/lib/library/securityLockAdmin";
import { FOUNDER_PLAN_CAMPAIGN_IDS } from "@/lib/membership/founderCampaigns";
import {
  FOUNDER_NOTES_ADMIN_PATH, FOUNDER_NOTES_MISSING_AR, FOUNDER_NOTES_SHOWN, founderNoteAddAnswer, founderNoteDto, parseFounderNote,
  type FounderNoteRow, type FounderNotesReply,
} from "@/lib/membership/founderNotes";
import { founderPlanStatusOf } from "@/lib/membership/founderPlanStatus";

/**
 * /api/v1/membership/founder/notes — «قناة ملاحظات المؤسسين» (owner v10,
 * 19 Dec 2026, A 2.16 + 2.27; tables 20270122_31).
 *
 * GET  — the caller's own notes with the team's replies, newest first, read
 *   with HIS session under RLS, and whether he may write now.
 * POST { body } — writes one note. founder_note_add asks the seat and the daily
 *   number itself; the account is the session's, never the body's.
 *
 * Before the tables exist: GET says `ready: false`, POST answers 503.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store" };
const NOT_READ = { error: "تعذّر تحميل ملاحظاتك الآن. حاول بعد قليل." };
const LOGIN = { error: "سجّل الدخول لفتح قناة الملاحظات." };

export async function GET() {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, LOGIN);
    if (auth instanceof NextResponse) return auth;
    const { user } = auth;

    const [seats, notes] = await Promise.all([
      supabase
        .from("founder_seats")
        .select("campaign_id, status, ends_at")
        .eq("user_id", user.id)
        .in("campaign_id", [...FOUNDER_PLAN_CAMPAIGN_IDS])
        .eq("status", "active")
        .limit(5),
      supabase
        .from("founder_notes")
        .select("id, campaign_id, body, created_at, founder_note_replies(id, body, created_at)", { count: "exact" })
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(FOUNDER_NOTES_SHOWN),
    ]);
    if (notes.error && isMigrationMissing(notes.error.code)) {
      return NextResponse.json({ ready: false, canWrite: false, notes: [], total: 0 } satisfies FounderNotesReply, { headers: NO_STORE });
    }
    const error = notes.error ?? seats.error;
    if (error) {
      console.error("[membership/founder/notes] read failed:", error.code);
      return NextResponse.json(NOT_READ, { status: 503, headers: NO_STORE });
    }
    const rows = (notes.data ?? []) as FounderNoteRow[];
    return NextResponse.json(
      {
        ready: true,
        canWrite: founderPlanStatusOf(seats.data, new Date()) !== null,
        notes: rows.map(founderNoteDto),
        total: notes.count ?? rows.length,
      } satisfies FounderNotesReply,
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[membership/founder/notes] GET failed:", err instanceof Error ? err.name : "error");
    return NextResponse.json(NOT_READ, { status: 503, headers: NO_STORE });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase, LOGIN);
    if (auth instanceof NextResponse) return auth;
    const { user } = auth;

    const input = parseFounderNote(await request.json().catch(() => null));
    if (!input.ok) return NextResponse.json({ error: input.error }, { status: 400, headers: NO_STORE });

    const service = await createServiceClient();
    const { data, error } = await service.rpc("founder_note_add", { p_user: user.id, p_body: input.body });
    if (error) {
      if (isMigrationMissing(error.code)) return NextResponse.json({ error: FOUNDER_NOTES_MISSING_AR }, { status: 503, headers: NO_STORE });
      console.error("[membership/founder/notes] add failed:", error.code);
    }
    const answer = founderNoteAddAnswer(error ? null : data);
    if (answer.error) return NextResponse.json({ error: answer.error }, { status: answer.status, headers: NO_STORE });

    // The admins' bell: that a note came, not its words. Best-effort.
    const bell = await service.rpc("library_monitor_notify_admins", {
      p_title: "ملاحظة جديدة من مؤسس",
      p_body: "كتب مؤسس ملاحظة في قناة ملاحظات المؤسسين، وهي بانتظار الرد.",
      p_href: FOUNDER_NOTES_ADMIN_PATH,
    });
    if (bell.error) console.error("[membership/founder/notes] admin notice failed:", bell.error.code);
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE });
  } catch (err) {
    console.error("[membership/founder/notes] POST failed:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر حفظ الملاحظة. حدّث الصفحة لتتأكد قبل إعادة الإرسال." }, { status: 500, headers: NO_STORE });
  }
}
