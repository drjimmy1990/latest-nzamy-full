import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { isCampaignTemplate, listTemplates, parseTemplate } from "@/lib/outreach/zernioOutreach";
import type { OutreachTemplate } from "@/lib/outreach/zernioOutreach";

/**
 * GET /api/v1/admin/outreach/templates[?all=1] — the WhatsApp templates of
 * the Zernio account (the same number as the sign-up codes), live, parsed
 * into OutreachTemplate (header, body with {{n}}, footer, buttons, the
 * variable slots in Zernio's order).
 *
 * Default: the templates a campaign may use — APPROVED and not
 * AUTHENTICATION (the code templates share the account). `all=1`: every
 * template this page can read. `unsupported`: how many Zernio listed that
 * cannot be sent from here (NAMED variables, a LOCATION header …).
 *
 * outreach.manage (super admin, marketing). Reads only.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    const all = request.nextUrl.searchParams.get("all") === "1";
    const listed = await listTemplates({ env: process.env, fetchImpl: fetch });
    if (!listed.ok) {
      if (listed.unavailable) {
        return NextResponse.json({ error: "لم يُضبط حساب واتساب (Zernio) على الخادم بعد." }, { status: 503 });
      }
      console.error("[admin/outreach/templates GET] Zernio:", listed.error);
      return NextResponse.json({ error: "تعذّر جلب القوالب من Zernio. أعد المحاولة بعد قليل." }, { status: 502 });
    }

    const parsed = listed.templates.map(parseTemplate);
    const readable = parsed.filter((t): t is OutreachTemplate => t !== null);
    const templates = readable.filter((t) => all || isCampaignTemplate(t));
    return NextResponse.json(
      { templates, unsupported: parsed.length - readable.length },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("[admin/outreach/templates GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر جلب القوالب." }, { status: 500 });
  }
}
