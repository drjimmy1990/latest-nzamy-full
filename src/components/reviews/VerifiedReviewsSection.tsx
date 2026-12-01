"use client";

/**
 * <VerifiedReviewsSection /> — «التقييمات الهادئة الموثّقة» (owner package
 * v4.5, file 04 §2, TC-21; batch l21).
 *
 *   * zero approved reviews → NOTHING renders (no empty box, no placeholder,
 *     never an invented review) — also while loading and on any failure;
 *   * otherwise at most three quiet cards, each marked «رأي موثّق لمحامٍ مرخّص»;
 *   * no pop-up, nothing that interrupts reading (mount it at a page's bottom).
 *
 * Reviews come from GET /api/v1/platform-reviews (approved by the
 * administration first). The owner's «عرض المزيد» link is left out until a
 * page that lists every review exists — a link to nothing would be a broken
 * promise.
 *
 * Mounted on /laws (non-subscribers, with the counter) here; integration
 * mounts it on /laws-offer and /founder. No `text-gray-100/200` (dark mode).
 */

import { useEffect, useState, type ReactNode } from "react";
import { SealCheck, Star } from "@phosphor-icons/react";
import {
  PLATFORM_REVIEWS_ENDPOINT,
  VERIFIED_REVIEW_BADGE_AR,
  parsePublishedReviews,
  type PlatformReviewCard,
} from "@/lib/reviews/platformReviews";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { useLibraryFullAccess } from "@/lib/library/useLibraryFullAccess";

interface Props {
  className?: string;
  /** /laws: shown to visitors and non-subscribers only (hidden while unknown). */
  hideForSubscribers?: boolean;
}

function NonSubscribersOnly({ children }: { children: ReactNode }) {
  const access = useLibraryFullAccess();
  if (access.loading || access.hasFullAccess) return null;
  return <>{children}</>;
}

export default function VerifiedReviewsSection({ className, hideForSubscribers = false }: Props) {
  if (hideForSubscribers) {
    return (
      <NonSubscribersOnly>
        <ReviewsCards className={className} />
      </NonSubscribersOnly>
    );
  }
  return <ReviewsCards className={className} />;
}

function ReviewsCards({ className }: { className?: string }) {
  const [reviews, setReviews] = useState<PlatformReviewCard[]>([]);
  useEffect(() => {
    let alive = true;
    fetch(PLATFORM_REVIEWS_ENDPOINT, { headers: { Accept: "application/json" } })
      .then(async (res) => (res.ok ? parsePublishedReviews(await res.json().catch(() => null)) : null))
      .catch(() => null)
      .then((r) => {
        if (alive && r) setReviews(r.reviews);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (reviews.length === 0) return null;

  return (
    <section dir="rtl" aria-labelledby="verified-reviews-h" data-verified-reviews="" className={className}>
      <h2 id="verified-reviews-h" className="mb-4 text-lg font-bold text-[#0B3D2E] dark:text-[#E6CD8E]">
        آراء محامين مرخّصين
      </h2>
      <div className="grid gap-4 md:grid-cols-3">
        {reviews.map((r) => (
          <figure
            key={r.id}
            className="flex flex-col rounded-2xl border border-[#0B3D2E]/10 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-zinc-900/60"
          >
            <div className="mb-2 flex items-center gap-0.5" role="img" aria-label={`${toArabicDigits(r.rating)} من ٥`}>
              {[1, 2, 3, 4, 5].map((i) => (
                <Star key={i} size={15} weight={i <= r.rating ? "fill" : "regular"} className="text-[#C8A762]" aria-hidden />
              ))}
            </div>
            <blockquote className="flex-1 text-sm leading-7 text-slate-700 dark:text-zinc-300">«{r.body}»</blockquote>
            <figcaption className="mt-3 text-xs text-slate-500 dark:text-zinc-400">
              <span className="font-semibold text-slate-700 dark:text-zinc-300">{r.name}</span>
              <span className="mt-1 flex items-center gap-1 text-[#0B3D2E] dark:text-[#C8A762]">
                <SealCheck size={14} weight="fill" aria-hidden />
                {VERIFIED_REVIEW_BADGE_AR}
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
