import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import {
  PLATFORM_REVIEWS_MAX_CARDS,
  parsePlatformReviewInput,
  publishedReviewsFromRows,
  submitOutcome,
  VERIFIED_REVIEW_BADGE_AR,
} from "@/lib/reviews/platformReviews";
import { dispatchVerifiedReviewAlert } from "@/lib/reviews/reviewAlert";

/**
 * /api/v1/platform-reviews — «التقييمات الهادئة الموثّقة» (owner package v4.5,
 * file 04 §2, TC-21; batch l21). Table public.platform_reviews (20261220_41).
 *
 * GET (public) → `{ reviews: [{ id, rating, body, name, publishedAt }] (≤ 3),
 *   total }` from platform_reviews_published() (approved only; test, banned
 *   and deleted accounts never). `{ reviews: [], total: 0 }` on any failure or
 *   before the migration runs — <VerifiedReviewsSection /> then hides itself
 *   (owner: zero approved → no section at all). Public cache 120 s.
 *
 * POST (a signed-in, verified lawyer) { rating 1..5, body 20..600,
 *   displayName? } → 201 { ok, status: "pending", message } | 403
 *   not_verified_lawyer | 400 | 429 (a pending review sent in the last ten
 *   minutes) | 500. A second review replaces the first and goes back to
 *   moderation. On success the owner and the partner are alerted through
 *   n8n (`nzamy-ops/verified-review-alert`, file 02 §2; inert without
 *   N8N_WEBHOOK_BASE_URL, never fails the request).
 */
export const dynamic = "force-dynamic";

const PUBLIC_HEADERS = { "Cache-Control": "public, max-age=120, s-maxage=120" };
const NO_STORE = { "Cache-Control": "private, no-store" };
const RESUBMIT_WAIT_MS = 10 * 60 * 1000;

export async function GET() {
  try {
    const admin = await createServiceClient();
    const { data, error } = await admin.rpc("platform_reviews_published", { p_limit: PLATFORM_REVIEWS_MAX_CARDS });
    if (error) {
      console.error("[platform-reviews GET] failed:", error.code, error.message);
      return NextResponse.json({ reviews: [], total: 0 }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json(publishedReviewsFromRows(data), { headers: PUBLIC_HEADERS });
  } catch (err) {
    console.error("[platform-reviews GET] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ reviews: [], total: 0 }, { headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const auth = await requireApiUser(supabase, { error: "سجّل الدخول لإرسال رأيك." });
  if (auth instanceof NextResponse) return auth;
  const userId = auth.user.id;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "بيانات غير صالحة." }, { status: 400, headers: NO_STORE });
  }
  const input = parsePlatformReviewInput(raw);
  if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400, headers: NO_STORE });

  try {
    const admin = await createServiceClient();
    const { data: existing, error: readError } = await admin
      .from("platform_reviews")
      .select("status, updated_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (readError) {
      console.error("[platform-reviews POST] read failed:", readError.code, readError.message);
      return NextResponse.json({ error: "تعذّر حفظ رأيك الآن، حاول مرة أخرى." }, { status: 500, headers: NO_STORE });
    }
    if (
      existing?.status === "pending" &&
      typeof existing.updated_at === "string" &&
      Date.now() - Date.parse(existing.updated_at) < RESUBMIT_WAIT_MS
    ) {
      return NextResponse.json(
        { error: "وصل رأيك قبل قليل وهو قيد المراجعة؛ يمكنك تعديله بعد دقائق.", code: "too_soon" },
        { status: 429, headers: NO_STORE },
      );
    }

    const { data, error } = await admin.rpc("platform_review_submit", {
      p_user: userId,
      p_rating: input.rating,
      p_body: input.body,
      p_display_name: input.displayName,
    });
    if (error) {
      console.error("[platform-reviews POST] submit failed:", error.code, error.message);
      return NextResponse.json({ error: "تعذّر حفظ رأيك الآن، حاول مرة أخرى." }, { status: 500, headers: NO_STORE });
    }
    const outcome = submitOutcome(data);
    if (outcome.status === 201) {
      const reviewId = (data as { id?: unknown })?.id;
      if (typeof reviewId === "string") {
        await dispatchVerifiedReviewAlert({
          reviewId,
          userId,
          rating: input.rating,
          roleBadge: VERIFIED_REVIEW_BADGE_AR,
          body: input.body,
        });
      }
    }
    return NextResponse.json(outcome.body, { status: outcome.status, headers: NO_STORE });
  } catch (err) {
    console.error("[platform-reviews POST] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "تعذّر حفظ رأيك الآن، حاول مرة أخرى." }, { status: 500, headers: NO_STORE });
  }
}
