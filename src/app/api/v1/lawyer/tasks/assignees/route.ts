import { NextResponse, type NextRequest } from "next/server";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { readActiveFirmMemberIds, readCallerFirmId, resolveDisplayNames } from "../_assignees";

/**
 * GET /api/v1/lawyer/tasks/assignees — the «المحامي المُكلَّف» picker's
 * options (owner item 59).
 *
 * Response: `{ data: [{ userId, name, isSelf }] }`, the caller first.
 *   - A solo lawyer (no active firm membership) gets only themself; the forms
 *     still show the picker («—» or themself), so a solo lawyer's tasks can
 *     carry an assignee rather than reading «—» for ever.
 *   - A firm member gets every ACTIVE member of their firm; with
 *     `?entityScope=personal` (a task on no case in his own space) only
 *     himself (owner v10, 19 Dec 2026, R30 Q17).
 *
 * This list is for display only. POST/PATCH /api/v1/lawyer/tasks re-read the
 * same roster through the same helpers (./_assignees) and refuse anyone else
 * with 400 «المحامي المُكلَّف غير صالح», whatever a client sends. `name` is
 * null when a member has no display name; the form labels them itself rather
 * than printing an id.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;

    const personal = request.nextUrl.searchParams.get("entityScope") === "personal" && auth.userType !== "firm";
    const firmId = personal ? null : await readCallerFirmId(supabase, user.id);
    const memberIds = await readActiveFirmMemberIds(supabase, firmId);
    const ids = [user.id, ...memberIds.filter((id) => id !== user.id)];
    const names = await resolveDisplayNames(ids);

    const data = ids.map((id) => ({ userId: id, name: names[id] ?? null, isSelf: id === user.id }));
    return NextResponse.json({ data });
  } catch (err) {
    console.error("[lawyer/tasks/assignees GET] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
