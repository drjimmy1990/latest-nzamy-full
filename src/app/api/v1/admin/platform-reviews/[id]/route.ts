import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { createServiceClient } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * PATCH /api/v1/admin/platform-reviews/[id] { decision: "approve" | "reject",
 * reason?, seenAt } — publish or refuse one platform review (owner file 04
 * §2: «لا ينشر أي تقييم إلا بعد … partner_ops (reviews.moderate) أو المالك»;
 * batch l21).
 *
 * Gate: requireStaff("reviews.moderate") — super_admin and partner_ops only
 * (l21 fixer, review money L4; operations and auditor no longer moderate).
 * seenAt is the row's updatedAt exactly as the list gave it (never re-parsed
 * through Date — microseconds): the decision binds to the text the moderator
 * saw; a text resubmitted since answers 409 and nothing is written (money
 * L3). One audit row per decision. The write is
 * public.platform_review_moderate (20261220_41, service role).
 *
 * l23 (owner س٢٦م): «إخفاء» of a published review — one press on the admin
 * page, also for a review the automatic check published — is a reject on an
 * approved row (the function has no status predicate); it is audited as
 * platform_review_hidden with the source of the publication it undid.
 */
const SEEN_AT_RE = /^\d{4}-\d{2}-\d{2}[T ][\d:.]+(?:Z|[+-]\d{2}(?::?\d{2})?)$/;
const REVIEW_CHANGED_AR = "تغيّر نص هذا التقييم بعد أن عرضته؛ راجِع النص الجديد ثم قرّر.";
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "معرّف التقييم غير صالح." }, { status: 400 });
  }

  const gate = await requireStaff("reviews.moderate");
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
  const seenAt = (body as { seenAt?: unknown }).seenAt;
  if (typeof seenAt !== "string" || seenAt.length > 40 || !SEEN_AT_RE.test(seenAt)) {
    return NextResponse.json({ error: "أعد تحميل الصفحة ثم قرّر." }, { status: 400 });
  }

  try {
    const admin = await createServiceClient();
    // "*": moderation_source exists only after 20261223_40
    const { data: before } = await admin.from("platform_reviews").select("*").eq("id", id).maybeSingle();
    const beforeRow = (before ?? null) as { status?: string; moderation_source?: string | null } | null;
    const { data, error } = await admin.rpc("platform_review_moderate", {
      p_id: id,
      p_actor: gate.userId,
      p_decision: decision,
      p_reason: reason,
      p_seen_at: seenAt,
    });
    if (error) {
      console.error("[admin/platform-reviews PATCH] failed:", error.code, error.message);
      return NextResponse.json({ error: "تعذّر حفظ القرار." }, { status: 500 });
    }
    if (data === "not_found") {
      return NextResponse.json({ error: "التقييم غير موجود." }, { status: 404 });
    }
    if (data === "changed") {
      return NextResponse.json({ error: REVIEW_CHANGED_AR, code: "review_changed" }, { status: 409 });
    }
    const hidden = decision === "reject" && beforeRow?.status === "approved";
    await logAdminAction({
      actorId: gate.userId,
      action: decision === "approve" ? "platform_review_approved" : hidden ? "platform_review_hidden" : "platform_review_rejected",
      targetType: "platform_review",
      targetId: id,
      before: { status: beforeRow?.status ?? null, moderation_source: beforeRow?.moderation_source ?? null },
      after: { status: data, moderation_source: "manual" },
      metadata: reason ? { reason } : {},
    });
    return NextResponse.json({ ok: true, status: data });
  } catch (err) {
    console.error("[admin/platform-reviews PATCH] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "تعذّر حفظ القرار." }, { status: 500 });
  }
}
