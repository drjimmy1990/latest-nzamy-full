import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { FREE_MEMO_SOURCE } from "@/lib/membership/freeMemo";

/**
 * POST /api/v1/ai/free-memo/nudge — the day-3 popup's two buttons (owner v4.5
 * file 03 §4): { action: "later" } hides it for 48 hours, { action: "never" }
 * («لا تذكرني») for good. Stored per credit in public.free_memo_nudges
 * (20261220_20, server only) — the viewer's own credit, found by the session's
 * id; nothing else is written. 204 on success; 404 when he has no free memo.
 */

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const auth = await requireApiUser(supabase, { error: "سجّل الدخول أولاً" }, { allowFrozen: true });
  if (auth instanceof NextResponse) return auth;
  const { user } = auth;

  let action: unknown;
  try {
    action = ((await request.json()) as { action?: unknown } | null)?.action;
  } catch {
    action = null;
  }
  if (action !== "later" && action !== "never") {
    return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400, headers: NO_STORE });
  }
  try {
    const admin = await createServiceClient();
    const credit = await admin
      .from("membership_credits")
      .select("id")
      .eq("user_id", user.id)
      .eq("source", FREE_MEMO_SOURCE)
      .maybeSingle();
    if (credit.error) {
      console.error("[ai/free-memo/nudge] credit read failed:", credit.error.code);
      return NextResponse.json({ error: "تعذّر حفظ اختيارك الآن" }, { status: 503, headers: NO_STORE });
    }
    const creditId = (credit.data as { id?: string } | null)?.id;
    if (!creditId) return NextResponse.json({ error: "لا توجد مذكرة مجانية" }, { status: 404, headers: NO_STORE });
    const now = new Date().toISOString();
    const { error } = await admin
      .from("free_memo_nudges")
      .upsert(
        {
          credit_id: creditId,
          user_id: user.id,
          ...(action === "never" ? { popup_never_at: now } : { popup_dismissed_at: now }),
          updated_at: now,
        },
        { onConflict: "credit_id" },
      );
    if (error) {
      console.error("[ai/free-memo/nudge] write failed:", error.code);
      return NextResponse.json({ error: "تعذّر حفظ اختيارك الآن" }, { status: 503, headers: NO_STORE });
    }
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: "تعذّر حفظ اختيارك الآن" }, { status: 503, headers: NO_STORE });
  }
}
