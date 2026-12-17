import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/admin/viewAsCore";
import { liftAccountBanWith } from "@/lib/accountDeletion/accountBanServer";
import { bannedIdentifiersAr, isBanIdentifier, parseBanReason } from "@/lib/auth/accountBan";
import { STAFF_ONLY_AR } from "@/lib/auth/staffDecision";

/**
 * POST /api/v1/admin/account-bans/[id]/lift — lifts a permanent ban (owner v9,
 * decision 5; release 29, E5). Body { reason, identifier? }: no identifier
 * lifts the whole ban; "phone" | "email" | "licence" releases that one only.
 * super_admin only. The database function checks the role again, erases what it
 * releases and writes the audit row (`account_ban_lifted`) in one transaction.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("users.delete");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return NextResponse.json({ error: STAFF_ONLY_AR }, { status: 403 });

  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { reason?: unknown; identifier?: unknown } | null;
  const identifier = body?.identifier ?? null;
  if (!isUuid(id) || (identifier !== null && !isBanIdentifier(identifier))) {
    return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 });
  }
  const reason = parseBanReason(body?.reason);
  if (!reason.ok) return NextResponse.json({ error: reason.error }, { status: 400 });

  const lifted = await liftAccountBanWith(await createServiceClient(), {
    actorId: gate.userId,
    banId: id,
    reason: reason.reason,
    identifier,
  });
  if (!lifted.ok) return NextResponse.json({ error: lifted.error }, { status: lifted.status });
  const what = bannedIdentifiersAr(lifted.released);
  return NextResponse.json({
    success: true,
    message: lifted.left.length > 0 ? `رُفع الحظر عن: ${what}. وبقي محظوراً: ${bannedIdentifiersAr(lifted.left)}.` : "رُفع الحظر كله.",
    data: { released: lifted.released, left: lifted.left },
  });
}
