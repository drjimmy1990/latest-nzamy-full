import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { countByStatus, isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * GET /api/v1/admin/outreach/campaigns/<id> — one campaign, its counts per
 * status, and its message log: { id, contact_id, full_name, phone_e164,
 * city, status, error, sent_at, delivered_at, read_at, failed_at }[] in
 * queue order (≤ 500 per campaign). The page masks the numbers by default.
 *
 * outreach.manage. Reads only.
 */

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });

    const admin = await createServiceClient();
    const { data: campaign, error } = await admin.from("outreach_campaigns").select("*").eq("id", id).maybeSingle();
    if (error) {
      logOutreachDbError("admin/outreach/campaigns/[id] GET", error);
      return NextResponse.json({ error: "تعذّر تحميل الحملة." }, { status: 500 });
    }
    if (!campaign) return NextResponse.json({ error: "الحملة غير موجودة" }, { status: 404 });

    const { data: rows, error: rowsError } = await admin
      .from("outreach_messages")
      .select("id, contact_id, phone_e164, status, error, sent_at, delivered_at, read_at, failed_at, outreach_contacts(full_name, city)")
      .eq("campaign_id", id)
      .order("queued_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(1000);
    if (rowsError) {
      logOutreachDbError("admin/outreach/campaigns/[id] GET messages", rowsError);
      return NextResponse.json({ error: "تعذّر تحميل سجل الرسائل." }, { status: 500 });
    }

    type Row = {
      id: string;
      contact_id: string;
      phone_e164: string;
      status: string;
      error: string | null;
      sent_at: string | null;
      delivered_at: string | null;
      read_at: string | null;
      failed_at: string | null;
      outreach_contacts: { full_name: string | null; city: string | null } | { full_name: string | null; city: string | null }[] | null;
    };
    const messages = ((rows ?? []) as unknown as Row[]).map((r) => {
      const c = Array.isArray(r.outreach_contacts) ? r.outreach_contacts[0] ?? null : r.outreach_contacts;
      return {
        id: r.id,
        contact_id: r.contact_id,
        full_name: c?.full_name ?? null,
        phone_e164: r.phone_e164,
        city: c?.city ?? null,
        status: r.status,
        error: r.error,
        sent_at: r.sent_at,
        delivered_at: r.delivered_at,
        read_at: r.read_at,
        failed_at: r.failed_at,
      };
    });

    return NextResponse.json(
      { campaign, counts: countByStatus(messages), messages },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("[admin/outreach/campaigns/[id] GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحميل الحملة." }, { status: 500 });
  }
}
