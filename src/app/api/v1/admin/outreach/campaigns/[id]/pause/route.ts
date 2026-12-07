import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * POST /api/v1/admin/outreach/campaigns/<id>/pause — a ready or sending
 * campaign → paused. outreach_claim_next answers {stopped: "paused"} from
 * the next send-next on, so every open tab stops. A message already handed
 * to Zernio finishes as it would. → { campaign }; 409 from any other status.
 *
 * outreach.manage; audited.
 */

export const dynamic = "force-dynamic";

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });

    const admin = await createServiceClient();
    const { data: campaign, error } = await admin
      .from("outreach_campaigns")
      .update({ status: "paused" })
      .eq("id", id)
      .in("status", ["ready", "sending"])
      .select("*")
      .maybeSingle();
    if (error) {
      logOutreachDbError("admin/outreach/campaigns/[id]/pause", error);
      return NextResponse.json({ error: "تعذّر إيقاف الحملة مؤقتاً." }, { status: 500 });
    }
    if (!campaign) return NextResponse.json({ error: "لا يمكن إيقاف الحملة في حالتها الحالية" }, { status: 409 });

    await logAdminAction({
      actorId: gate.userId,
      action: "outreach_campaign_paused",
      targetType: "outreach_campaign",
      targetId: id,
      after: { status: "paused" },
    });
    return NextResponse.json({ campaign });
  } catch (err) {
    console.error("[admin/outreach/campaigns/[id]/pause] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر إيقاف الحملة مؤقتاً." }, { status: 500 });
  }
}
