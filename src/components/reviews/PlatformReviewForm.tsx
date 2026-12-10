"use client";

/**
 * <PlatformReviewForm /> — where a verified lawyer writes his opinion of the
 * platform (owner file 04 §2; batch l21). Mounted at the bottom of
 * /dashboard/lawyer/reviews. POST /api/v1/platform-reviews; his current
 * review and its state come from GET /api/v1/platform-reviews/mine.
 * Nothing is published before the administration approves it, and the form
 * says so. A lawyer whose licence is not approved yet gets the route's 403
 * sentence.
 */

import { useCallback, useEffect, useState } from "react";
import { SpinnerGap, Star } from "@phosphor-icons/react";
import {
  PLATFORM_REVIEW_BODY_MAX,
  PLATFORM_REVIEW_STATUS_AR,
  PLATFORM_REVIEWS_ENDPOINT,
  PLATFORM_REVIEWS_MINE_ENDPOINT,
  type PlatformReviewStatus,
} from "@/lib/reviews/platformReviews";
import { toArabicDigits } from "@/lib/services/arabicCount";

interface Mine {
  rating: number;
  body: string;
  displayName: string | null;
  status: PlatformReviewStatus;
}

export default function PlatformReviewForm({ isDark }: { isDark: boolean }) {
  const [mine, setMine] = useState<Mine | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  // A-59: a failed read of his current review is not "no review yet" — only
  // an ok `{ review: null }` is. Showing the empty form would invite him to
  // overwrite a review he may already have.
  const [readFailed, setReadFailed] = useState(false);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  // A failed read stays said until a read succeeds, so a retry never flashes
  // the empty form while it waits.
  const loadMine = useCallback(async (isAlive: () => boolean = () => true) => {
    try {
      const res = await fetch(PLATFORM_REVIEWS_MINE_ENDPOINT, { cache: "no-store" });
      if (!res.ok) throw new Error(`mine ${res.status}`);
      const j = (await res.json()) as { review?: Mine | null; unavailable?: boolean };
      if (!isAlive()) return;
      setReadFailed(false);
      setUnavailable(j.unavailable === true);
      const r = j.review ?? null;
      setMine(r);
      if (r) {
        setRating(r.rating);
        setBody(r.body);
        setName(r.displayName ?? "");
      }
    } catch {
      if (isAlive()) setReadFailed(true);
    } finally {
      if (isAlive()) setLoaded(true);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void loadMine(() => alive);
    return () => {
      alive = false;
    };
  }, [loadMine]);

  async function submit() {
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch(PLATFORM_REVIEWS_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, body, displayName: name }),
      });
      const j = (await res.json().catch(() => null)) as { message?: string; error?: string; status?: string } | null;
      if (res.ok) {
        // l23 (owner س٢٦م): a clean review is published at once by the automatic check
        setMine({ rating, body: body.trim(), displayName: name.trim() || null, status: j?.status === "approved" ? "approved" : "pending" });
        setStatus({ ok: true, text: j?.message ?? "وصل رأيك وسيظهر بعد المراجعة." });
      } else {
        setStatus({ ok: false, text: j?.error ?? "تعذّر الإرسال، حاول مرة أخرى." });
      }
    } catch {
      setStatus({ ok: false, text: "تعذّر الإرسال، حاول مرة أخرى." });
    }
    setSaving(false);
  }

  if (!loaded || unavailable) return null;

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  if (readFailed) {
    return (
      <section
        dir="rtl"
        role="alert"
        className={`rounded-2xl border p-6 ${isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-100 bg-white shadow-sm"}`}
      >
        <h2 className={`text-lg font-bold ${isDark ? "text-white" : "text-slate-800"}`}>رأيك في منصة نظامي</h2>
        <p className={`mt-2 text-xs leading-relaxed ${muted}`}>
          تعذّر قراءة رأيك الحالي، فلا نعرض النموذج حتى لا يُكتب فوق رأي سابق.
        </p>
        <button
          type="button"
          onClick={() => void loadMine()}
          className="mt-3 rounded-xl bg-[#0B3D2E] px-4 py-2 text-xs font-bold text-[#C8A762]"
        >
          إعادة المحاولة
        </button>
      </section>
    );
  }
  const field = `w-full rounded-xl border px-3 py-2 text-sm outline-none ${isDark ? "border-white/10 bg-[#0d1117] text-white" : "border-slate-200 bg-white text-slate-900"}`;
  return (
    <section
      dir="rtl"
      aria-labelledby="platform-review-h"
      className={`rounded-2xl border p-6 ${isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-100 bg-white shadow-sm"}`}
    >
      <h2 id="platform-review-h" className={`text-lg font-bold ${isDark ? "text-white" : "text-slate-800"}`}>
        رأيك في منصة نظامي
      </h2>
      <p className={`mt-1 text-xs leading-relaxed ${muted}`}>
        يُنشر رأيك بعد مراجعته بعلامة «رأي موثّق لمحامٍ مرخّص»، ولا يُنشر رأي فيه أرقام تواصل أو روابط أو ألفاظ مسيئة. اكتب الاسم الذي تقبل ظهوره، أو اتركه فارغاً ليظهر «محامٍ مرخّص» فقط.
      </p>
      {mine && (
        <p className={`mt-3 text-xs font-bold ${isDark ? "text-[#E6CD8E]" : "text-[#0B3D2E]"}`}>
          حالة رأيك الحالي: {PLATFORM_REVIEW_STATUS_AR[mine.status] ?? ""}
          {mine.status !== "pending" && " — التعديل يعيده إلى المراجعة."}
        </p>
      )}
      <div className="mt-4 flex items-center gap-1" role="radiogroup" aria-label="التقييم">
        {[1, 2, 3, 4, 5].map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={rating === i}
            aria-label={`${toArabicDigits(i)} من ٥`}
            onClick={() => setRating(i)}
            className="rounded p-0.5"
          >
            <Star size={22} weight={i <= rating ? "fill" : "regular"} className="text-[#C8A762]" />
          </button>
        ))}
      </div>
      <textarea
        className={`${field} mt-3 min-h-[110px]`}
        maxLength={PLATFORM_REVIEW_BODY_MAX}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="ما الذي أفادك في نظامي؟ (٢٠ حرفاً على الأقل)"
        aria-label="نص الرأي"
      />
      <input
        className={`${field} mt-3`}
        value={name}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
        placeholder="الاسم الظاهر (اختياري)، مثل: أ. محمد"
        aria-label="الاسم الظاهر"
      />
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={saving || rating < 1 || body.trim().length < 20}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2 text-xs font-bold text-[#C8A762] disabled:opacity-60"
        >
          {saving && <SpinnerGap size={14} className="animate-spin" />}
          {mine ? "تحديث رأيي" : "إرسال رأيي"}
        </button>
        {status && (
          <p className={`text-xs font-bold ${status.ok ? (isDark ? "text-emerald-400" : "text-emerald-700") : isDark ? "text-rose-400" : "text-rose-700"}`}>
            {status.text}
          </p>
        )}
      </div>
    </section>
  );
}
