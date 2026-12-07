import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * POST /api/v1/admin/outreach/campaigns/<id>/resume — a paused campaign
 * back to `sending` (or `ready` if it never sent: outreach_claim_next starts
 * it). Nothing is sent here; the page's send-next loop does. → { campaign };
 * 409 unless paused.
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
    const { data: current, error: readError } = await admin
      .from("outreach_campaigns")
      .select("status, started_at")
      .eq("id", id)
      .maybeSingle();
    if (readError) {
      logOutreachDbError("admin/outreach/campaigns/[id]/resume read", readError);
      return NextResponse.json({ error: "تعذّر استئناف الحملة." }, { status: 500 });
    }
    if (!current) return NextResponse.json({ error: "الحملة غير موجودة" }, { status: 404 });
    const next = (current as { started_at?: string | null }).started_at ? "sending" : "ready";

    const { data: campaign, error } = await admin
      .from("outreach_campaigns")
      .update({ status: next })
      .eq("id", id)
      .eq("status", "paused")
      .select("*")
      .maybeSingle();
    if (error) {
      logOutreachDbError("admin/outreach/campaigns/[id]/resume", error);
      return NextResponse.json({ error: "تعذّر استئناف الحملة." }, { status: 500 });
    }
    if (!campaign) return NextResponse.json({ error: "الحملة ليست موقوفة مؤقتاً" }, { status: 409 });

    await logAdminAction({
      actorId: gate.userId,
      action: "outreach_campaign_resumed",
      targetType: "outreach_campaign",
      targetId: id,
      after: { status: next },
    });
    return NextResponse.json({ campaign });
  } catch (err) {
    console.error("[admin/outreach/campaigns/[id]/resume] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر استئناف الحملة." }, { status: 500 });
  }
}
