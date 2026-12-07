import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { maskPhone } from "@/lib/outreach/contactImport";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";
import { parseListQuery, parseManualAdd, splitTotal } from "./contactsInput";

/**
 * GET  /api/v1/admin/outreach/contacts?filters=<url-encoded JSON>&limit=50&offset=0
 *      → { rows: ContactRow[], total } — ContactRow is every outreach_contacts
 *      column plus `registered` (the phone belongs to a platform account).
 *      The ONE filter is public.outreach_search (migration 20261230_10);
 *      filters.ts only cleans what the page sends. Opted-out contacts are
 *      listed only with includeOptedOut.
 * POST /api/v1/admin/outreach/contacts — { phone, name, city? } → { contact,
 *      created } — a manual contact (source `manual`), e.g. the owner's own
 *      test number. Merged by phone like an import: an existing contact gains
 *      `manual` and fills its blanks; its opt-out and history never change.
 *
 * outreach.manage; the POST is audited (masked phone only).
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    const { filters, limit, offset } = parseListQuery(request.nextUrl.searchParams);
    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("outreach_search", {
      p: filters,
      p_limit: limit,
      p_offset: offset,
      p_random: false,
    });
    if (error) {
      logOutreachDbError("admin/outreach/contacts GET", error);
      return NextResponse.json({ error: "تعذّر تحميل جهات الاتصال." }, { status: 500 });
    }
    const page = splitTotal(data as { total?: unknown }[] | null);
    let total = page.total;
    if (total === null && offset > 0) {
      // a page past the end has no row to carry the total: count from the start
      const { data: first, error: countError } = await admin
        .rpc("outreach_search", { p: filters, p_limit: 1, p_offset: 0, p_random: false })
        .select("total");
      if (countError) {
        logOutreachDbError("admin/outreach/contacts GET total", countError);
        return NextResponse.json({ error: "تعذّر تحميل جهات الاتصال." }, { status: 500 });
      }
      total = splitTotal(first as { total?: unknown }[] | null).total;
    }
    return NextResponse.json({ rows: page.rows, total: total ?? 0 });
  } catch (err) {
    console.error("[admin/outreach/contacts GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحميل جهات الاتصال." }, { status: 500 });
  }
}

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
    const row = parseManualAdd(body);
    if ("error" in row) return NextResponse.json({ error: row.error }, { status: 400 });

    const admin = await createServiceClient();
    const { data: merged, error } = await admin.rpc("outreach_merge_contacts", {
      p_rows: [row],
      p_import: null,
      p_rejected: 0,
    });
    if (error) {
      logOutreachDbError("admin/outreach/contacts POST", error);
      return NextResponse.json({ error: "تعذّر إضافة الرقم." }, { status: 500 });
    }
    const { data: contact, error: readError } = await admin
      .from("outreach_contacts")
      .select("*")
      .eq("phone_e164", row.phone_e164)
      .maybeSingle();
    if (readError || !contact) {
      logOutreachDbError("admin/outreach/contacts POST read", readError);
      return NextResponse.json({ error: "أُضيف الرقم لكن تعذّر عرضه. حدّث القائمة." }, { status: 500 });
    }
    const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("phone", row.phone_e164);
    const created = (merged as { inserted?: unknown } | null)?.inserted === 1;

    await logAdminAction({
      actorId: gate.userId,
      action: created ? "outreach_contact_added" : "outreach_contact_merged",
      targetType: "outreach_contact",
      targetId: contact.id,
      after: { phone: maskPhone(row.phone_e164), source: "manual", city: row.city, region: row.region },
    });
    return NextResponse.json({ contact: { ...contact, registered: (count ?? 0) > 0 }, created });
  } catch (err) {
    console.error("[admin/outreach/contacts POST] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر إضافة الرقم." }, { status: 500 });
  }
}
