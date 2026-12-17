import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { listAccountBansWith } from "@/lib/accountDeletion/accountBanServer";
import { STAFF_ONLY_AR } from "@/lib/auth/staffDecision";

/**
 * GET /api/v1/admin/account-bans — the open permanent bans («حذف نهائي + حظر
 * دائم», owner v9, decision 5; release 29, E5). super_admin only: the rows hold
 * the mobile, e-mail and licence number of deleted accounts. Never cached.
 * A ban is made by DELETE /api/v1/admin/users/[id]?mode=purge_ban and lifted by
 * POST /api/v1/admin/account-bans/[id]/lift.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET() {
  const gate = await requireStaff("users.delete");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return NextResponse.json({ error: STAFF_ONLY_AR }, { status: 403 });

  const list = await listAccountBansWith(await createServiceClient());
  if (!list.ok) return NextResponse.json({ error: list.error }, { status: list.status, headers: NO_STORE });
  return NextResponse.json({ data: list.bans, total: list.total }, { headers: NO_STORE });
}
