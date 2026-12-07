import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { maskPhone } from "@/lib/outreach/contactImport";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";
import { parseManualAdd } from "./contactsInput";

/**
 * The contact list itself is POST contacts/search (review M2: its filters
 * carry the search text — a name or a phone — so they never ride in a URL).
 *
 * POST /api/v1/admin/outreach/contacts — { phone, name, city? } → { contact,
 *      created } — a manual contact (source `manual`), e.g. the owner's own
 *      test number. Merged by phone exactly like an import row
 *      (outreach_merge_contacts): on an existing contact a non-blank value
 *      overwrites — the name, and a given city with its city_raw and region —
 *      and a blank never does; `manual` joins its sources; import_count + 1
 *      and last_imported_at = now. Its opt-out, send and reply history never
 *      change. (Review M7: the doc now says what the merge does.)
 *
 * outreach.manage; the POST is audited (masked phone only).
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
