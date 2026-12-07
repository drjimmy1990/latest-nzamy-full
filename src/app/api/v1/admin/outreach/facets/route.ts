import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * GET /api/v1/admin/outreach/facets → { total, optedOut, regions: {code,count}[],
 * cities: {city,count}[] (top 300), memberships: {value,count}[],
 * verifications: {value,count}[], sources: {value,count}[], templates:
 * {name,count}[] } — the filter panel's choices and counts, from
 * public.outreach_facets() (migration 20261230_10, one round trip).
 *
 * outreach.manage.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("outreach_facets");
    if (error || !data || typeof data !== "object") {
      logOutreachDbError("admin/outreach/facets GET", error);
      return NextResponse.json({ error: "تعذّر تحميل أرقام الفلاتر." }, { status: 500 });
    }
    return NextResponse.json(data);
  } catch (err) {
    console.error("[admin/outreach/facets GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحميل أرقام الفلاتر." }, { status: 500 });
  }
}
