import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { REPLY_KINDS } from "@/lib/outreach/replyClassify";
import type { ReplyKind } from "@/lib/outreach/replyClassify";
import { logOutreachDbError } from "@/lib/outreach/campaignCore";

/**
 * GET /api/v1/admin/outreach/replies?open=1&kind=<stop|video_brochure|call_request|text>
 * → { replies: (reply & { full_name, phone_e164, city })[] }, newest first,
 * at most 500. open=1: not handled yet. The stored raw event is not sent
 * (the follow-up list does not need it).
 *
 * outreach.manage. Reads only.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    const sp = request.nextUrl.searchParams;
    const open = sp.get("open") === "1";
    const kind = (sp.get("kind") ?? "").trim();
    if (kind && !(REPLY_KINDS as readonly string[]).includes(kind)) {
      return NextResponse.json({ error: "نوع الرد غير معروف" }, { status: 400 });
    }

    const admin = await createServiceClient();
    let query = admin
      .from("outreach_replies")
      .select(
        "id, contact_id, message_id, kind, text, interactive_id, received_at, event_id, auto_reply_status, auto_reply_error, handled_at, handled_by, note, media_type:raw->message->attachments->0->>type, media_voice:raw->message->attachments->0->payload->>voice, outreach_contacts(full_name, phone_e164, city)",
      )
      .order("received_at", { ascending: false })
      .limit(500);
    if (open) query = query.is("handled_at", null);
    if (kind) query = query.eq("kind", kind as ReplyKind);
    const { data, error } = await query;
    if (error) {
      logOutreachDbError("admin/outreach/replies GET", error);
      return NextResponse.json({ error: "تعذّر تحميل الردود." }, { status: 500 });
    }

    type ContactBits = { full_name: string | null; phone_e164: string | null; city: string | null };
    const replies = ((data ?? []) as unknown as (Record<string, unknown> & { outreach_contacts: ContactBits | ContactBits[] | null })[]).map(
      ({ outreach_contacts, ...reply }) => {
        const c = Array.isArray(outreach_contacts) ? outreach_contacts[0] ?? null : outreach_contacts;
        return { ...reply, full_name: c?.full_name ?? null, phone_e164: c?.phone_e164 ?? null, city: c?.city ?? null };
      },
    );
    return NextResponse.json({ replies }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("[admin/outreach/replies GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحميل الردود." }, { status: 500 });
  }
}
