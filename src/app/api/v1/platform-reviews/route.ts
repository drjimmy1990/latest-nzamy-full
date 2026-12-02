import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import {
  PLATFORM_REVIEWS_MAX_CARDS,
  autoPublishedOutcome,
  parsePlatformReviewInput,
  publishedReviewsFromRows,
  resubmitWait,
  submitOutcome,
  VERIFIED_REVIEW_BADGE_AR,
} from "@/lib/reviews/platformReviews";
import { dispatchVerifiedReviewAlert } from "@/lib/reviews/reviewAlert";
import { autoModerateSubmittedReview, notifyAdminsOfReview } from "@/lib/reviews/reviewAutoModerationServer";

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
 *   displayName? } → 201 { ok, status: "pending" | "approved", message } |
 *   403 not_verified_lawyer | 400 | 429 (a pending or published review sent
 *   in the last ten minutes — l23: an automatically published review is not
 *   re-sent in a loop either) | 500. A second review replaces the first and
 *   goes back to moderation.
 *   l23 (owner س٢٦م): right after the submit, the automatic check
 *   (reviewAutoModerationServer.ts): a clean, clear review is published at
 *   once; anything else — or the switch reviews_auto_moderation off, no
 *   GEMINI_API_KEY, an AI error or timeout — stays pending for the
 *   moderators. Then the admins' bell (a link that opens the review, where
 *   «إخفاء» is one press) and the n8n alert (`nzamy-ops/verified-review-
 *   alert`, file 02 §2; inert without N8N_WEBHOOK_BASE_URL; an automatic
 *   publication adds status / auto_published / admin_url). Neither alert
 *   ever fails the request.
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
    const wait = resubmitWait(existing, Date.now(), RESUBMIT_WAIT_MS);
    if (wait) {
      return NextResponse.json({ error: wait, code: "too_soon" }, { status: 429, headers: NO_STORE });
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
    let outcome = submitOutcome(data);
    if (outcome.status === 201) {
      const submitted = data as { id?: unknown; updated_at?: unknown };
      const reviewId = submitted?.id;
      if (typeof reviewId === "string") {
        // l23 (س٢٦م): the automatic check — never throws, pending on any doubt
        const result = await autoModerateSubmittedReview(admin, { reviewId, submittedAt: submitted.updated_at });
        if (result.status === "approved") outcome = autoPublishedOutcome();
        await notifyAdminsOfReview(admin, { reviewId, body: input.body, result });
        await dispatchVerifiedReviewAlert({
          reviewId,
          userId,
          rating: input.rating,
          roleBadge: VERIFIED_REVIEW_BADGE_AR,
          body: input.body,
          autoPublished: result.status === "approved",
        });
      }
    }
    return NextResponse.json(outcome.body, { status: outcome.status, headers: NO_STORE });
  } catch (err) {
    console.error("[platform-reviews POST] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "تعذّر حفظ رأيك الآن، حاول مرة أخرى." }, { status: 500, headers: NO_STORE });
  }
}
