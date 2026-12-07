import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * POST /api/v1/admin/outreach/campaigns/<id>/cancel — a ready, sending or
 * paused campaign → cancelled (finished now); every row still queued →
 * skipped with error 'cancelled'. Sent rows and their history stay. A row
 * already handed to Zernio ('sending') finishes as it would. → { campaign,
 * skipped }; 409 from done / cancelled.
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
      .update({ status: "cancelled", finished_at: new Date().toISOString() })
      .eq("id", id)
      .in("status", ["ready", "sending", "paused"])
      .select("*")
      .maybeSingle();
    if (error) {
      logOutreachDbError("admin/outreach/campaigns/[id]/cancel", error);
      return NextResponse.json({ error: "تعذّر إلغاء الحملة." }, { status: 500 });
    }
    if (!campaign) return NextResponse.json({ error: "لا يمكن إلغاء الحملة في حالتها الحالية" }, { status: 409 });

    const { data: skippedRows, error: skipError } = await admin
      .from("outreach_messages")
      .update({ status: "skipped", error: "cancelled" })
      .eq("campaign_id", id)
      .eq("status", "queued")
      .select("id");
    if (skipError) {
      // The campaign is cancelled, so outreach_claim_next claims nothing more from it.
      logOutreachDbError("admin/outreach/campaigns/[id]/cancel queue", skipError);
    }
    const skipped = Array.isArray(skippedRows) ? skippedRows.length : 0;

    await logAdminAction({
      actorId: gate.userId,
      action: "outreach_campaign_cancelled",
      targetType: "outreach_campaign",
      targetId: id,
      after: { status: "cancelled", skipped },
    });
    return NextResponse.json({ campaign, skipped });
  } catch (err) {
    console.error("[admin/outreach/campaigns/[id]/cancel] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر إلغاء الحملة." }, { status: 500 });
  }
}
