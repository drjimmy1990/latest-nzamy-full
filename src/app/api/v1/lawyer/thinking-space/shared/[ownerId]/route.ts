import { NextResponse, NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { canReadSharedSpaces, checkThinkingSpace, redactSpace } from "@/lib/services/thinkingSpace";
import { FirmLookupError, ownersStillInFirm, resolveOwnFirm } from "../../_firm";
import { readCaseTitles, spaceCaseIds } from "../../_spaceCases";

/**
 * GET /api/v1/lawyer/thinking-space/shared/[ownerId] — a colleague's shared
 * «مساحة التفكير الحر», READ-ONLY (ENH-15).
 *
 * Who: the same as ../ — a caller whose firm the space is shared with, in a
 * role that opens the firm's cases (or the firm's owner), while the space's
 * owner is still in that firm. Anyone else gets the same 404 as a space that
 * does not exist.
 *
 * What: the service client reads the raw row (RLS is owner-only), and the raw
 * row NEVER leaves this function. Which of its cases the caller may see is
 * asked of HIS OWN RLS client (readCaseTitles(supabase, …)); then
 * redactSpace(…, "member") removes every case card he cannot open, every free
 * card connected to one directly or through other free cards, and every link
 * touching them. Only that is returned, with the titles of the cases he can
 * open and the owner's name.
 */
const NOT_SHARED = { error: "المساحة غير موجودة أو لم تُشارك معك." };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, context: { params: Promise<{ ownerId: string }> }) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { supabase, user } = auth;
    const { ownerId } = await context.params;
    if (!UUID_RE.test(ownerId) || ownerId === user.id) return NextResponse.json(NOT_SHARED, { status: 404 });

    const firm = await resolveOwnFirm(supabase, user.id);
    if (!firm || !canReadSharedSpaces(firm.role, firm.isOwner)) return NextResponse.json(NOT_SHARED, { status: 404 });

    const service = await createServiceClient();
    const { data: raw, error } = await service
      .from("thinking_spaces")
      .select("cards, links, updated_at")
      .eq("owner_user_id", ownerId)
      .eq("shared_with_firm", true)
      .eq("firm_id", firm.firmId)
      .maybeSingle();
    if (error) {
      console.error("[thinking-space/shared/[ownerId] GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    if (!raw) return NextResponse.json(NOT_SHARED, { status: 404 });
    const still = await ownersStillInFirm(service, firm.firmId, [ownerId]);
    if (still === null) return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    if (!still.has(ownerId)) return NextResponse.json(NOT_SHARED, { status: 404 });

    const stored = raw as { cards: unknown; links: unknown; updated_at: string };
    const checked = checkThinkingSpace({ cards: stored.cards, links: stored.links });
    if (!checked.ok) {
      console.error("[thinking-space/shared/[ownerId] GET] a stored space fails its own check:", checked.error);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }

    // The caller's OWN client: only the cases HE can open come back.
    const titles = await readCaseTitles(supabase, spaceCaseIds(checked.value));
    if (titles === null) return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    const view = redactSpace(checked.value, new Set(titles.keys()), "member");

    const { data: person } = await service.from("profiles").select("display_name").eq("id", ownerId).maybeSingle();
    const ownerName = (person as { display_name?: string | null } | null)?.display_name || "زميل";

    return NextResponse.json({
      data: {
        cards: view.cards,
        links: view.links,
        updatedAt: stored.updated_at,
        ownerName,
        caseTitles: Object.fromEntries(titles),
      },
    });
  } catch (err) {
    if (err instanceof FirmLookupError) {
      console.error("[thinking-space/shared/[ownerId] GET] firm lookup failed:", err.message);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    console.error("[thinking-space/shared/[ownerId] GET] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
