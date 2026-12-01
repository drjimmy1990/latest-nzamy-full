"use client";

// «التقييمات الموثّقة» — owner package v4.5, file 04 §2 (batch l21).
//
// Before l21 this page said «قيد التفعيل» (l16 C01): it had shown invented
// reviews with buttons that did nothing. It now moderates the REAL platform
// reviews that verified lawyers write (public.platform_reviews, 20261220_41):
// GET /api/v1/admin/platform-reviews lists them, PATCH
// /api/v1/admin/platform-reviews/[id] publishes or refuses one (staff action
// reviews.moderate — super_admin and partner_ops, owner file 01 / 04; bound to
// the text shown: a resubmission since answers 409; one audit row each). Only an approved review reaches
// <VerifiedReviewsSection />; a test account's review is never published.

import { useCallback, useEffect, useState } from "react";
import { CheckCircle, SpinnerGap, Star, XCircle } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { PLATFORM_REVIEW_STATUS_AR, type PlatformReviewStatus } from "@/lib/reviews/platformReviews";
import { toArabicDigits } from "@/lib/services/arabicCount";

interface Row {
  id: string;
  rating: number;
  body: string;
  displayName: string | null;
  status: PlatformReviewStatus;
  rejectReason: string | null;
  createdAt: string;
  updatedAt: string;
  accountName: string;
  testAccount: boolean;
}

type Filter = "pending" | "approved" | "rejected" | "all";
const FILTERS: Array<[Filter, string]> = [
  ["pending", "بانتظار المراجعة"],
  ["approved", "منشورة"],
  ["rejected", "مرفوضة"],
  ["all", "الكل"],
];

export default function AdminReviewsPage() {
  const { isDark } = useTheme();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/platform-reviews", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as { reviews?: Row[]; error?: string } | null;
      if (!res.ok) {
        setError(j?.error ?? "تعذّر تحميل التقييمات.");
        setRows([]);
        return;
      }
      setRows(j?.reviews ?? []);
    } catch {
      setError("تعذّر تحميل التقييمات.");
      setRows([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: string, decision: "approve" | "reject", seenAt: string) {
    let reason: string | null = null;
    if (decision === "reject") {
      reason = window.prompt("سبب الرفض (اختياري، لا يظهر للعموم):") ?? null;
    }
    setBusy(id);
    try {
      const res = await fetch(`/api/v1/admin/platform-reviews/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // the text's updatedAt as the list gave it: a resubmission since → 409 (l21 fixer)
        body: JSON.stringify({ decision, reason, seenAt }),
      });
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) setError(j?.error ?? "تعذّر حفظ القرار.");
      await load();
    } finally {
      setBusy(null);
    }
  }

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const shown = (rows ?? []).filter((r) => filter === "all" || r.status === filter);

  return (
    <div className="mx-auto max-w-5xl space-y-5" dir="rtl">
      <div>
        <h1 className={`text-2xl font-black ${isDark ? "text-white" : "text-slate-800"}`}>التقييمات الموثّقة</h1>
        <p className={`mt-1 text-sm ${muted}`}>
          آراء المحامين المرخّصين في المنصة. لا يظهر أي رأي للعموم قبل نشره من هنا، وتُعرض في الصفحات ثلاثة آراء منشورة على الأكثر، ولا يظهر القسم إطلاقاً ما دام لا يوجد رأي منشور.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([f, label]) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
              filter === f ? "bg-[#0B3D2E] text-[#C8A762]" : isDark ? "bg-white/5 text-zinc-300" : "bg-slate-100 text-slate-600"
            }`}
          >
            {label}
            {rows && ` (${toArabicDigits((rows ?? []).filter((r) => f === "all" || r.status === f).length)})`}
          </button>
        ))}
      </div>

      {error && <p className={`text-sm font-bold ${isDark ? "text-rose-400" : "text-rose-700"}`}>{error}</p>}
      {rows === null && <SpinnerGap size={22} className="animate-spin text-[#C8A762]" />}
      {rows !== null && shown.length === 0 && !error && <p className={`text-sm ${muted}`}>لا توجد تقييمات في هذا التصنيف.</p>}

      <div className="space-y-3">
        {shown.map((r) => (
          <div
            key={r.id}
            className={`rounded-2xl border p-5 ${isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-100 bg-white shadow-sm"}`}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="flex items-center gap-0.5" aria-label={`${toArabicDigits(r.rating)} من ٥`}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <Star key={i} size={14} weight={i <= r.rating ? "fill" : "regular"} className="text-[#C8A762]" />
                ))}
              </span>
              <span className={`font-bold ${isDark ? "text-white" : "text-slate-800"}`}>{r.accountName || "—"}</span>
              <span className={muted}>الاسم الظاهر: {r.displayName || "محامٍ مرخّص"}</span>
              <span className={`rounded-lg px-2 py-0.5 font-bold ${isDark ? "bg-white/5 text-zinc-300" : "bg-slate-100 text-slate-600"}`}>
                {PLATFORM_REVIEW_STATUS_AR[r.status]}
              </span>
              {r.testAccount && (
                <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 font-bold text-amber-700 dark:text-amber-400">
                  حساب تجريبي — لا يُنشر للعموم
                </span>
              )}
              <span className={muted}>{new Date(r.updatedAt).toLocaleDateString("ar-SA-u-ca-gregory")}</span>
            </div>
            <p className={`mt-3 whitespace-pre-line text-sm leading-7 ${isDark ? "text-zinc-300" : "text-slate-700"}`}>{r.body}</p>
            {r.status === "rejected" && r.rejectReason && <p className={`mt-2 text-xs ${muted}`}>سبب الرفض: {r.rejectReason}</p>}
            <div className="mt-4 flex gap-2">
              {r.status !== "approved" && (
                <button
                  type="button"
                  disabled={busy === r.id}
                  onClick={() => decide(r.id, "approve", r.updatedAt)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#0B3D2E] px-3 py-1.5 text-xs font-bold text-[#C8A762] disabled:opacity-60"
                >
                  <CheckCircle size={14} /> نشر
                </button>
              )}
              {r.status !== "rejected" && (
                <button
                  type="button"
                  disabled={busy === r.id}
                  onClick={() => decide(r.id, "reject", r.updatedAt)}
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-60 ${
                    isDark ? "bg-white/5 text-rose-400" : "bg-rose-50 text-rose-700"
                  }`}
                >
                  <XCircle size={14} /> {r.status === "approved" ? "إلغاء النشر" : "رفض"}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
