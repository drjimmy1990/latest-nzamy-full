/**
 * reviewAlert.ts — «تنبيه التقييم الموثّق» (owner package v4.5, file 02 §2
 * contract `nzamy-ops/verified-review-alert`; batch l21).
 *
 * When a verified lawyer's platform review ARRIVES (pending moderation), the
 * platform tells n8n, which alerts the owner and the partner to review it
 * before it can appear in <VerifiedReviewsSection />. Payload (file 02):
 * `review_id`, `user_id`, `rating`, `role_badge`, `excerpt`.
 *
 * Same contract as src/lib/n8n/dispatch.ts: inert (no network call) while
 * N8N_WEBHOOK_BASE_URL is unset, the shared X-Webhook-Secret header when set,
 * a 5-second timeout, and it never throws — a failed alert never fails the
 * submission. The n8n side must expose `{base}/nzamy-ops/verified-review-alert`
 * (operator step; nothing is written to n8n from here).
 *
 * l23 (owner س٢٦م): when the automatic check PUBLISHED the review at once,
 * the payload adds `status: "approved"`, `auto_published: true` and
 * `admin_url` (the admin page opened on that review, where «إخفاء» is one
 * press), so the owner's message can say it is already public. A review held
 * for the moderators sends exactly the five file 02 keys, as before.
 *
 * Pure apart from fetch / process.env (both injectable), so `node --test` loads it.
 */

import { reviewExcerpt } from "./platformReviews.ts";
import { reviewAdminHref } from "./reviewAutoModeration.ts";

/** The site origin of the admin link in the alert. */
export const REVIEW_ALERT_SITE = "https://nezamy.sa";

export const VERIFIED_REVIEW_ALERT_PATH = "nzamy-ops/verified-review-alert";

export interface VerifiedReviewAlert {
  reviewId: string;
  userId: string;
  rating: number;
  roleBadge: string;
  body: string;
  /** l23: the automatic check published it already */
  autoPublished?: boolean;
}

export function verifiedReviewAlertPayload(a: VerifiedReviewAlert) {
  const base = {
    review_id: a.reviewId,
    user_id: a.userId,
    rating: a.rating,
    role_badge: a.roleBadge,
    excerpt: reviewExcerpt(a.body),
  };
  if (!a.autoPublished) return base;
  return {
    ...base,
    status: "approved" as const,
    auto_published: true as const,
    admin_url: `${REVIEW_ALERT_SITE}${reviewAdminHref(a.reviewId)}`,
  };
}

export async function dispatchVerifiedReviewAlert(
  a: VerifiedReviewAlert,
  deps: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch } = {},
): Promise<{ delivered: boolean }> {
  const env = deps.env ?? process.env;
  const base = env.N8N_WEBHOOK_BASE_URL;
  if (!base) return { delivered: false };
  const doFetch = deps.fetchImpl ?? fetch;
  try {
    const res = await doFetch(`${base.replace(/\/$/, "")}/${VERIFIED_REVIEW_ALERT_PATH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.N8N_WEBHOOK_SECRET ? { "X-Webhook-Secret": env.N8N_WEBHOOK_SECRET } : {}),
      },
      body: JSON.stringify(verifiedReviewAlertPayload(a)),
      signal: AbortSignal.timeout(5000),
    });
    return { delivered: res.ok };
  } catch (err) {
    console.error("[verified-review-alert] failed:", (err as Error).message);
    return { delivered: false };
  }
}
