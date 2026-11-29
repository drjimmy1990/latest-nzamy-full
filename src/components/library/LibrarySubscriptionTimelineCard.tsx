"use client";

import { useEffect, useState } from "react";
import type { LibrarySegment } from "@/lib/library/librarySegments";
import { toArabicDigits } from "@/lib/services/arabicCount";

/**
 * <LibrarySubscriptionTimelineCard /> — the account's stacked library periods
 * (LAWYER30 spec v3.4 §4, T-LIB30-14): the free month, then the founder year
 * that starts by itself after it, each with its dates and the days left.
 * Reads GET /api/v1/library/my-grant (`segments`). Renders nothing for a
 * visitor, for an account without a library period, or on a failed read —
 * never a guessed date. Riyadh dates.
 */

const DATE = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-arab", { timeZone: "Asia/Riyadh", day: "numeric", month: "long", year: "numeric" });

function dateAr(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? DATE.format(new Date(t)) : "";
}

function daysAr(n: number): string {
  if (n === 1) return "يوم واحد";
  if (n === 2) return "يومان";
  const d = toArabicDigits(String(n));
  return n >= 3 && n <= 10 ? `${d} أيام` : `${d} يوماً`;
}

const STAGE = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة"];

export function isSegmentList(v: unknown): v is LibrarySegment[] {
  return Array.isArray(v) && v.every((s) => s && typeof s === "object" && typeof (s as LibrarySegment).labelAr === "string"
    && typeof (s as LibrarySegment).startsAt === "string" && typeof (s as LibrarySegment).endsAt === "string"
    && Number.isInteger((s as LibrarySegment).days) && Number.isInteger((s as LibrarySegment).daysLeft));
}

export default function LibrarySubscriptionTimelineCard({ className = "" }: { className?: string }) {
  const [segments, setSegments] = useState<LibrarySegment[] | null>(null);
  const [total, setTotal] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/library/my-grant", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { segments?: unknown; segmentsTotalDays?: unknown } | null) => {
        if (cancelled || !body) return;
        if (isSegmentList(body.segments) && body.segments.length > 0) {
          setSegments(body.segments);
          setTotal(typeof body.segmentsTotalDays === "number" && Number.isInteger(body.segmentsTotalDays) ? body.segmentsTotalDays : 0);
        }
      })
      .catch(() => {
        /* nothing shown */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!segments) return null;

  return (
    <section
      dir="rtl"
      aria-label="فترات اشتراك المكتبة"
      className={`rounded-2xl border border-emerald-200 bg-white p-5 text-zinc-900 dark:border-emerald-800 dark:bg-zinc-900 dark:text-zinc-100 ${className}`}
    >
      <h2 className="text-base font-bold">اشتراكك في المكتبة القانونية</h2>
      <ol className="mt-3 space-y-3">
        {segments.map((s, i) => (
          <li key={`${s.startsAt}-${s.planRef}`} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
            <p className="text-sm font-bold">
              المرحلة {STAGE[i] ?? toArabicDigits(String(i + 1))}: {s.labelAr}
            </p>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              {s.status === "active" ? "بدأت في" : "تبدأ تلقائياً في"} {dateAr(s.startsAt)} وتنتهي في {dateAr(s.endsAt)} ({daysAr(s.days)})
            </p>
            <p className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {s.status === "active" ? `المتبقي منها: ${daysAr(s.daysLeft)}` : "لم تبدأ بعد"}
            </p>
          </li>
        ))}
      </ol>
      {segments.length > 1 && total > 0 ? (
        <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">المجموع: {daysAr(total)} متصلة دون انقطاع.</p>
      ) : null}
    </section>
  );
}
