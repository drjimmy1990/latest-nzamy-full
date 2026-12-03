/**
 * reviewAutoModerationServer.ts — the server wiring of the automatic review
 * check (owner replies of 1 Dec 2026 §٧ «س٢٦م»; batch l23 «reviews»). See
 * reviewAutoModeration.ts for the rules and reviewAiCheck.ts for the AI call.
 *
 * After platform_review_submit, POST /api/v1/platform-reviews calls
 * autoModerateSubmittedReview(). It reads the STORED text with its
 * updated_at in one select (the text checked and the token are one pair),
 * decides, and stores the decision through
 * public.platform_review_auto_approve / _auto_hold (20261223_40), which
 * apply only to that exact pending text. Then it tells the admins (bell).
 *
 * Never throws: any failure leaves the review pending, as before l23.
 * Server .env: a Gemini backend (src/lib/ai/geminiChecks.ts — GEMINI_API_KEY,
 * or since l24 GEMINI_CHECKS_BACKEND=vertex + VERTEX_SERVICE_ACCOUNT_JSON_B64;
 * without one every review stays pending with the reason «ai_unavailable»),
 * GEMINI_REVIEW_MODEL (optional, default gemini-3.5-flash-lite).
 */

import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/featureFlags/featureFlagsServer";
import { reviewExcerpt } from "./platformReviews";
import {
  decideReviewModeration,
  reviewAdminHref,
  reviewBellNotice,
} from "./reviewAutoModeration";
import { DEFAULT_GEMINI_REVIEW_MODEL, classifyReviewWithGemini } from "./reviewAiCheck";
import { resolveGeminiChecksBackend } from "@/lib/ai/geminiChecks";

type Svc = Awaited<ReturnType<typeof createServiceClient>>;

export interface AutoModerationResult {
  /** what the review is now */
  status: "approved" | "pending";
  /** the stored reason codes, or null when no check ran (migration missing, a read failed) */
  reason: string | null;
}

const PENDING: AutoModerationResult = { status: "pending", reason: null };

/** The submit RPC's updated_at token and the select's updated_at are the same instant (ms precision). */
function sameInstant(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = Date.parse(a);
  return Number.isFinite(x) && x === Date.parse(b);
}

export async function autoModerateSubmittedReview(
  admin: Svc,
  input: { reviewId: string; submittedAt: unknown },
): Promise<AutoModerationResult> {
  try {
    // Before 20261223_40 the submit answer has no updated_at: no check, pending as before.
    if (typeof input.submittedAt !== "string") return PENDING;
    const { data: row, error } = await admin
      .from("platform_reviews")
      .select("body, display_name, status, updated_at")
      .eq("id", input.reviewId)
      .maybeSingle();
    if (error || !row || row.status !== "pending") return PENDING;
    // A newer resubmission is checked by its own request.
    if (!sameInstant(row.updated_at, input.submittedAt)) return PENDING;
    const token = row.updated_at as string;
    const body = String(row.body ?? "");
    const displayName = typeof row.display_name === "string" && row.display_name.trim() ? row.display_name : null;

    const backend = resolveGeminiChecksBackend(process.env);
    const model = (process.env.GEMINI_REVIEW_MODEL ?? "").trim() || DEFAULT_GEMINI_REVIEW_MODEL;
    const decision = await decideReviewModeration({
      body,
      displayName,
      autoOn: await isFeatureOn("reviews_auto_moderation"),
      aiConfigured: backend !== null,
      classify: () => classifyReviewWithGemini({ backend, model, body, displayName }),
    });

    if (decision.decision === "approve") {
      const { data, error: rpcError } = await admin.rpc("platform_review_auto_approve", {
        p_review: input.reviewId,
        p_seen_at: token,
        p_reason: decision.reason,
      });
      if (!rpcError && data === "approved") return { status: "approved", reason: decision.reason };
      if (rpcError) console.error("[review-auto] approve failed:", rpcError.code, rpcError.message);
      // switched off in the meantime (the switch is read again in SQL) → record it as held
      const reason = data === "switched_off" ? "switch_off" : null;
      if (reason) await hold(admin, input.reviewId, token, reason);
      return { status: "pending", reason };
    }
    await hold(admin, input.reviewId, token, decision.reason);
    return { status: "pending", reason: decision.reason };
  } catch (err) {
    console.error("[review-auto] failed:", err instanceof Error ? err.message : err);
    return PENDING;
  }
}

async function hold(admin: Svc, reviewId: string, token: string, reason: string): Promise<void> {
  const { error } = await admin.rpc("platform_review_auto_hold", { p_review: reviewId, p_seen_at: token, p_reason: reason });
  if (error) console.error("[review-auto] hold failed:", error.code, error.message);
}

/** The admins' in-app bell (public.library_monitor_notify_admins, the platform's admin-notice path). Never throws. */
export async function notifyAdminsOfReview(
  admin: Svc,
  input: { reviewId: string; body: string; result: AutoModerationResult },
): Promise<void> {
  try {
    const notice = reviewBellNotice(input.result.status, reviewExcerpt(input.body, 100), input.result.reason);
    const { error } = await admin.rpc("library_monitor_notify_admins", {
      p_title: notice.title,
      p_body: notice.body,
      p_href: reviewAdminHref(input.reviewId),
    });
    if (error) console.error("[review-auto] admin notice failed:", error.code, error.message);
  } catch (err) {
    console.error("[review-auto] admin notice failed:", err instanceof Error ? err.message : err);
  }
}
