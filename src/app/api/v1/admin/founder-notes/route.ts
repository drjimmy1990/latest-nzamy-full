import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { isMigrationMissing } from "@/lib/library/securityLockAdmin";
import { peopleFor } from "@/lib/library/monitorAdminServer";
import { adminFounderNoteDto, FOUNDER_NOTES_MISSING_AR, type FounderNoteRow } from "@/lib/membership/founderNotes";

/**
 * GET /api/v1/admin/founder-notes?show=waiting|all&page=1 — the founders'
 * notes with the replies, newest first, 30 a page (owner v10, 19 Dec 2026,
 * A 2.16 + 2.27; 20270122_31). `waiting` = no reply yet. The staff who answer
 * the support queue (view: tickets.manage); read with the server's key after
 * that check, as no session but the founder's own reads these rows.
 */

export const dynamic = "force-dynamic";
const PAGE = 30;
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  const gate = await requireStaff("read", { view: "tickets.manage" });
  if (!gate.ok) return gate.response;
  try {
    const params = new URL(request.url).searchParams;
    const waiting = params.get("show") !== "all";
    const asked = Number(params.get("page"));
    const page = Number.isInteger(asked) && asked >= 1 && asked <= 10_000 ? asked : 1;

    const service = await createServiceClient();
    let query = service
      .from("founder_notes")
      .select("id, user_id, campaign_id, body, created_at, founder_note_replies(id, body, created_at)", { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range((page - 1) * PAGE, page * PAGE - 1);
    if (waiting) query = query.is("replied_at", null);
    const { data, error, count } = await query;
    if (error) {
      if (isMigrationMissing(error.code)) {
        return NextResponse.json({ notes: [], total: 0, page: 1, pages: 1, migrationMissing: true, message: FOUNDER_NOTES_MISSING_AR }, { headers: NO_STORE });
      }
      // a page past the end: the list got shorter while he read it; the screen goes back to the first page
      if (error.code === "PGRST103") return NextResponse.json({ notes: [], total: 0, page, pages: 1, migrationMissing: false }, { headers: NO_STORE });
      console.error("[admin/founder-notes GET] failed:", error.code);
      return NextResponse.json({ error: "تعذّر تحميل ملاحظات المؤسسين." }, { status: 500, headers: NO_STORE });
    }
    const rows = (data ?? []) as Array<FounderNoteRow & { user_id: string }>;
    const people = await peopleFor(rows.map((r) => r.user_id));
    const total = count ?? rows.length;
    return NextResponse.json(
      { notes: rows.map((r) => adminFounderNoteDto(r, people.get(r.user_id))), total, page, pages: Math.max(1, Math.ceil(total / PAGE)), migrationMissing: false },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[admin/founder-notes GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500, headers: NO_STORE });
  }
}
