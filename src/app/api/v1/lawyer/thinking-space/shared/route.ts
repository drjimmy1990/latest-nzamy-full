import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { canReadSharedSpaces } from "@/lib/services/thinkingSpace";
import { FirmLookupError, ownersStillInFirm, resolveOwnFirm } from "../_firm";

/**
 * GET /api/v1/lawyer/thinking-space/shared — the «مساحة التفكير الحر» spaces
 * colleagues have shared with the caller's firm (ENH-15).
 *
 * → { data: { ownerId, ownerName, updatedAt }[] } — names and dates only,
 *   never a card. Empty for a caller with no firm, or whose role does not
 *   open the firm's cases (canReadSharedSpaces: the «قضايا المكتب» roles and
 *   the firm's owner). Never the caller's own space; never a space whose
 *   owner has left the firm.
 *
 * The table's RLS is owner-only, so the list is read with the service client,
 * scoped here to shared_with_firm = true AND firm_id = the caller's firm.
 * Reading one space goes through ./[ownerId], which redacts it per viewer.
 */
export async function GET() {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { supabase, user } = auth;

    const firm = await resolveOwnFirm(supabase, user.id);
    if (!firm || !canReadSharedSpaces(firm.role, firm.isOwner)) return NextResponse.json({ data: [] });

    const service = await createServiceClient();
    const { data, error } = await service
      .from("thinking_spaces")
      .select("owner_user_id, updated_at")
      .eq("shared_with_firm", true)
      .eq("firm_id", firm.firmId)
      .neq("owner_user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) {
      console.error("[thinking-space/shared GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    const rows = (data ?? []) as Array<{ owner_user_id: string; updated_at: string }>;
    const still = await ownersStillInFirm(service, firm.firmId, rows.map((r) => r.owner_user_id));
    if (still === null) return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    const shown = rows.filter((r) => still.has(r.owner_user_id));
    if (shown.length === 0) return NextResponse.json({ data: [] });

    const { data: people, error: peopleError } = await service
      .from("profiles")
      .select("id, display_name")
      .in("id", shown.map((r) => r.owner_user_id));
    if (peopleError) {
      console.error("[thinking-space/shared GET] names failed:", peopleError.message, peopleError.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    const names = new Map(((people ?? []) as Array<{ id: string; display_name: string | null }>).map((p) => [p.id, p.display_name ?? ""]));
    return NextResponse.json({
      data: shown.map((r) => ({ ownerId: r.owner_user_id, ownerName: names.get(r.owner_user_id) || "زميل", updatedAt: r.updated_at })),
    });
  } catch (err) {
    if (err instanceof FirmLookupError) {
      console.error("[thinking-space/shared GET] firm lookup failed:", err.message);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    console.error("[thinking-space/shared GET] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
