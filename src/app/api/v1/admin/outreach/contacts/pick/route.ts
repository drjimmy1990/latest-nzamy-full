import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";
import { parsePick, splitTotal } from "../contactsInput";

/**
 * POST /api/v1/admin/outreach/contacts/pick — { filters, limit (1..500),
 * random } → { ids, total, sample } — the batch a campaign is made for: the
 * first `limit` contacts of the filtered list (its order), or `limit` of them
 * at random. Opted-out contacts are ALWAYS excluded (includeOptedOut is
 * dropped). `total` is how many match; `sample` the first three picked rows
 * for the page's message preview.
 *
 * outreach.manage. Reads only (a POST because the filters are a body): no
 * audit row — the campaign made from the pick is audited (builder B).
 */

export const dynamic = "force-dynamic";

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
    const input = parsePick(body);
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });

    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("outreach_search", {
      p: input.filters,
      p_limit: input.limit,
      p_offset: 0,
      p_random: input.random,
    });
    if (error) {
      logOutreachDbError("admin/outreach/contacts/pick POST", error);
      return NextResponse.json({ error: "تعذّر اختيار الدفعة." }, { status: 500 });
    }
    const { rows, total } = splitTotal(data as ({ id: string; total?: unknown } & Record<string, unknown>)[] | null);
    return NextResponse.json({ ids: rows.map((r) => r.id), total: total ?? 0, sample: rows.slice(0, 3) });
  } catch (err) {
    console.error("[admin/outreach/contacts/pick POST] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر اختيار الدفعة." }, { status: 500 });
  }
}
