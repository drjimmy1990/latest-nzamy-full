import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isUuid, logOutreachDbError } from "@/lib/outreach/campaignCore";
import { optOutPatch, parseOptOut } from "../contactsInput";

/**
 * PATCH /api/v1/admin/outreach/contacts/<id> — { optedOut: boolean, note? }
 * → { contact }: a manual opt-out, or bringing a contact back in. A contact
 * already out keeps his own time and source; one who opted out himself
 * (button / reply) comes back only with a written reason (optOutPatch).
 * Opting out never touches his queued messages here: outreach_claim_next
 * skips them when their turn comes.
 *
 * outreach.manage; audited (before / after of the three opt-out columns).
 */

export const dynamic = "force-dynamic";

const FAILED_AR = "تعذّر حفظ حالة الإيقاف.";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const input = parseOptOut(body);
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });

    const admin = await createServiceClient();
    const { data: current, error: readError } = await admin
      .from("outreach_contacts")
      .select("id, phone_e164, opted_out_at, opt_out_source, opt_out_note")
      .eq("id", id)
      .maybeSingle();
    if (readError) {
      logOutreachDbError("admin/outreach/contacts/[id] PATCH read", readError);
      return NextResponse.json({ error: FAILED_AR }, { status: 500 });
    }
    if (!current) return NextResponse.json({ error: "جهة الاتصال غير موجودة" }, { status: 404 });

    const patch = optOutPatch(current, input, new Date().toISOString());
    if ("error" in patch) return NextResponse.json({ error: patch.error }, { status: 400 });

    const { data: contact, error } = await admin
      .from("outreach_contacts")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select("*")
      .maybeSingle();
    if (error) {
      logOutreachDbError("admin/outreach/contacts/[id] PATCH", error);
      return NextResponse.json({ error: FAILED_AR }, { status: 500 });
    }
    if (!contact) return NextResponse.json({ error: "جهة الاتصال غير موجودة" }, { status: 404 });
    const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("phone", current.phone_e164);

    await logAdminAction({
      actorId: gate.userId,
      action: input.optedOut ? "outreach_contact_opted_out" : "outreach_contact_opted_in",
      targetType: "outreach_contact",
      targetId: id,
      before: { opted_out_at: current.opted_out_at, opt_out_source: current.opt_out_source, opt_out_note: current.opt_out_note },
      after: patch,
    });
    return NextResponse.json({ contact: { ...contact, registered: (count ?? 0) > 0 } });
  } catch (err) {
    console.error("[admin/outreach/contacts/[id] PATCH] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: FAILED_AR }, { status: 500 });
  }
}
