/**
 * platformReviews.ts — «التقييمات الهادئة الموثّقة» (owner package v4.5,
 * file 04 §2, TC-21; batch l21): a verified, licensed lawyer's review of the
 * platform, published only after the administration approves it.
 *
 * Storage: public.platform_reviews (20261220_41) — not public.reviews, which
 * holds clients' reviews OF a lawyer (reviewee_id NOT NULL) and feeds the
 * lawyer profile pages.
 *
 * Pure: no imports, so `node --test` loads it.
 */

export const PLATFORM_REVIEWS_ENDPOINT = "/api/v1/platform-reviews";
export const PLATFORM_REVIEWS_MINE_ENDPOINT = "/api/v1/platform-reviews/mine";
/** Owner file 04 §2: at most three cards. */
export const PLATFORM_REVIEWS_MAX_CARDS = 3;
export const PLATFORM_REVIEW_BODY_MIN = 20;
export const PLATFORM_REVIEW_BODY_MAX = 600;
export const PLATFORM_REVIEW_NAME_MAX = 60;
/** The badge every published card carries (owner file 04 §2). */
export const VERIFIED_REVIEW_BADGE_AR = "رأي موثّق لمحامٍ مرخّص";
/** The name shown when the lawyer left the name field empty. */
export const ANONYMOUS_REVIEWER_AR = "محامٍ مرخّص";

export type PlatformReviewStatus = "pending" | "approved" | "rejected";

export interface PlatformReviewCard {
  id: string;
  rating: number;
  body: string;
  name: string;
  publishedAt: string | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export interface PlatformReviewInput {
  rating: number;
  body: string;
  displayName: string | null;
}

/** The submit body checked before the database sees it; `{ error }` in Arabic when it is not usable. */
export function parsePlatformReviewInput(body: unknown): PlatformReviewInput | { error: string } {
  if (!isRecord(body)) return { error: "بيانات غير صالحة." };
  const rating = body.rating;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { error: "اختر تقييماً من ١ إلى ٥ نجوم." };
  }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (text.length < PLATFORM_REVIEW_BODY_MIN || text.length > PLATFORM_REVIEW_BODY_MAX) {
    return { error: "اكتب رأيك في ٢٠ إلى ٦٠٠ حرف." };
  }
  const rawName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  if (rawName.length === 1 || rawName.length > PLATFORM_REVIEW_NAME_MAX) {
    return { error: "الاسم الظاهر من حرفين إلى ٦٠ حرفاً، أو اتركه فارغاً." };
  }
  return { rating, body: text, displayName: rawName.length ? rawName : null };
}

/** One row of public.platform_reviews_published() → a card, or null when it is not one. */
export function platformReviewCardFrom(row: unknown): PlatformReviewCard | null {
  if (!isRecord(row)) return null;
  const { id, rating, body } = row;
  if (typeof id !== "string" || typeof body !== "string" || body.trim().length === 0) return null;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  const name = typeof row.display_name === "string" && row.display_name.trim() ? row.display_name.trim() : ANONYMOUS_REVIEWER_AR;
  const publishedAt = typeof row.published_at === "string" ? row.published_at : null;
  return { id, rating, body: body.trim(), name, publishedAt };
}

/** The public answer `{ reviews, total }` read defensively; at most three cards. */
export function parsePublishedReviews(body: unknown): { reviews: PlatformReviewCard[]; total: number } {
  if (!isRecord(body) || !Array.isArray(body.reviews)) return { reviews: [], total: 0 };
  const reviews = body.reviews
    .map(platformReviewCardFrom)
    .filter((c): c is PlatformReviewCard => c !== null)
    .slice(0, PLATFORM_REVIEWS_MAX_CARDS);
  const total = typeof body.total === "number" && Number.isInteger(body.total) && body.total >= reviews.length ? body.total : reviews.length;
  return { reviews, total };
}

/** The rows of platform_reviews_published() → the route's `{ reviews, total }`. */
export function publishedReviewsFromRows(rows: unknown): { reviews: PlatformReviewCard[]; total: number } {
  if (!Array.isArray(rows) || rows.length === 0) return { reviews: [], total: 0 };
  const reviews = rows
    .map(platformReviewCardFrom)
    .filter((c): c is PlatformReviewCard => c !== null)
    .slice(0, PLATFORM_REVIEWS_MAX_CARDS);
  const first = rows[0] as Record<string, unknown> | null;
  const rawTotal = first && typeof first === "object" ? Number(first.total) : NaN;
  const total = Number.isInteger(rawTotal) && rawTotal >= reviews.length ? rawTotal : reviews.length;
  return { reviews, total };
}

/** The alert's excerpt (file 02 contract: `excerpt`): one line, at most 140 characters. */
export function reviewExcerpt(body: string, max = 140): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

export const PLATFORM_REVIEW_STATUS_AR: Readonly<Record<PlatformReviewStatus, string>> = Object.freeze({
  pending: "قيد المراجعة",
  approved: "منشور",
  rejected: "لم يُنشر",
});

/** The submit RPC's jsonb → the route's answer. */
export function submitOutcome(data: unknown): { status: 201 | 403 | 400 | 500; body: Record<string, unknown> } {
  const s = isRecord(data) ? data.status : null;
  if (s === "submitted") {
    return { status: 201, body: { ok: true, status: "pending", message: "شكراً لك، وصل رأيك وسيظهر بعد مراجعة الإدارة." } };
  }
  if (s === "not_verified_lawyer") {
    return { status: 403, body: { error: "التقييم الموثّق متاح للمحامي المرخّص بعد اعتماد رخصته.", code: "not_verified_lawyer" } };
  }
  if (s === "invalid") return { status: 400, body: { error: "بيانات غير صالحة.", code: "invalid" } };
  return { status: 500, body: { error: "تعذّر حفظ رأيك الآن، حاول مرة أخرى." } };
}

/** l23 (owner س٢٦م): the answer when the automatic check published the review at once. */
export function autoPublishedOutcome(): { status: 201; body: Record<string, unknown> } {
  return { status: 201, body: { ok: true, status: "approved", message: "شكراً لك، نُشر رأيك في المنصة." } };
}

/**
 * The resubmission throttle: a review sent less than `waitMs` ago that is
 * still pending, or (l23) was just published — an automatic publication
 * must not turn into a loop of AI checks and admin alerts — answers the
 * Arabic reason; anything else null.
 */
export function resubmitWait(
  existing: { status?: unknown; updated_at?: unknown } | null | undefined,
  nowMs: number,
  waitMs: number,
): string | null {
  if (!existing || typeof existing.updated_at !== "string") return null;
  const at = Date.parse(existing.updated_at);
  if (!Number.isFinite(at) || nowMs - at >= waitMs) return null;
  if (existing.status === "pending") return "وصل رأيك قبل قليل وهو قيد المراجعة؛ يمكنك تعديله بعد دقائق.";
  if (existing.status === "approved") return "نُشر رأيك قبل قليل؛ يمكنك تعديله بعد دقائق.";
  return null;
}
