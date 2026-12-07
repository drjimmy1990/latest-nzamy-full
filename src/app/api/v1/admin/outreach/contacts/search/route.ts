import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";
import { parseSearch, splitTotal } from "../contactsInput";

/**
 * POST /api/v1/admin/outreach/contacts/search — { filters, limit, offset }
 * → { rows: ContactRow[], total } — ContactRow is every outreach_contacts
 * column plus `registered` (the phone belongs to a platform account). The
 * ONE filter is public.outreach_search (migration 20261230_10); filters.ts
 * only cleans what the page sends. Opted-out contacts are listed only with
 * includeOptedOut. limit 1..200 (default 50), offset ≥ 0.
 *
 * A POST, not a GET (review M2, 2026-12-07): the filters carry the search
 * text — a name or a phone number — and a query string lands in the
 * Cloudflare and nginx access logs. Filters over the cap are a 400 (M13).
 *
 * outreach.manage. Reads only: no audit row (like contacts/pick).
 */

export const dynamic = "force-dynamic";

const FAILED_AR = "تعذّر تحميل جهات الاتصال.";

export async function POST(request: NextRequest) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const input = parseSearch(body);
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });

    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("outreach_search", {
      p: input.filters,
      p_limit: input.limit,
      p_offset: input.offset,
      p_random: false,
    });
    if (error) {
      logOutreachDbError("admin/outreach/contacts/search POST", error);
      return NextResponse.json({ error: FAILED_AR }, { status: 500 });
    }
    const page = splitTotal(data as { total?: unknown }[] | null);
    let total = page.total;
    if (total === null && input.offset > 0) {
      // a page past the end has no row to carry the total: count from the start
      const { data: first, error: countError } = await admin
        .rpc("outreach_search", { p: input.filters, p_limit: 1, p_offset: 0, p_random: false })
        .select("total");
      if (countError) {
        logOutreachDbError("admin/outreach/contacts/search POST total", countError);
        return NextResponse.json({ error: FAILED_AR }, { status: 500 });
      }
      total = splitTotal(first as { total?: unknown }[] | null).total;
    }
    return NextResponse.json({ rows: page.rows, total: total ?? 0 });
  } catch (err) {
    console.error("[admin/outreach/contacts/search POST] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: FAILED_AR }, { status: 500 });
  }
}
