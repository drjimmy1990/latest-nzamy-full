import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { createServiceClient } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * PATCH /api/v1/admin/platform-reviews/[id] { decision: "approve" | "reject",
 * reason? } — publish or refuse one platform review (owner file 04 §2: only
 * after the owner's or the partner's approval; batch l21).
 *
 * Gate: requireStaff("community.moderate") — base main has no
 * `reviews.moderate` action; community.moderate is the existing moderation
 * permission (super_admin and operations today; the partner role the l21
 * partner builder adds holds it too). One audit row per decision.
 * The write is public.platform_review_moderate (20261220_41, service role).
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "معرّف التقييم غير صالح." }, { status: 400 });
  }

  const gate = await requireStaff("community.moderate");
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات غير صالحة." }, { status: 400 });
  }
  const decision = (body as { decision?: unknown } | null)?.decision;
  if (decision !== "approve" && decision !== "reject") {
    return NextResponse.json({ error: "القرار يجب أن يكون نشراً أو رفضاً." }, { status: 400 });
  }
  const rawReason = (body as { reason?: unknown }).reason;
  const reason = typeof rawReason === "string" ? rawReason.trim().slice(0, 300) : null;

  try {
    const admin = await createServiceClient();
    const { data: before } = await admin.from("platform_reviews").select("status").eq("id", id).maybeSingle();
    const { data, error } = await admin.rpc("platform_review_moderate", {
      p_id: id,
      p_actor: gate.userId,
      p_decision: decision,
      p_reason: reason,
    });
    if (error) {
      console.error("[admin/platform-reviews PATCH] failed:", error.code, error.message);
      return NextResponse.json({ error: "تعذّر حفظ القرار." }, { status: 500 });
    }
    if (data === "not_found") {
      return NextResponse.json({ error: "التقييم غير موجود." }, { status: 404 });
    }
    await logAdminAction({
      actorId: gate.userId,
      action: decision === "approve" ? "platform_review_approved" : "platform_review_rejected",
      targetType: "platform_review",
      targetId: id,
      before: { status: before?.status ?? null },
      after: { status: data },
      metadata: reason ? { reason } : {},
    });
    return NextResponse.json({ ok: true, status: data });
  } catch (err) {
    console.error("[admin/platform-reviews PATCH] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "تعذّر حفظ القرار." }, { status: 500 });
  }
}
