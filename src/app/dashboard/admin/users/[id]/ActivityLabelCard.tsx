"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ActivityBadge } from "@/components/admin/ActivityBadge";
import type { ActivityLabel } from "@/lib/admin/activityLabel";

/**
 * «تصنيف النشاط» on the account's page (owner v9 OWN15-02): the same label and
 * reasons as «نشاط المكتبة», with the way there. It only describes; nothing is
 * blocked by it. A staff role the library monitor is closed to sees no card.
 */
export default function ActivityLabelCard({ userId, card }: { userId: string; card: string }) {
  const [state, setState] = useState<{ label: ActivityLabel } | "loading" | "failed" | "hidden">("loading");

  useEffect(() => {
    const ctrl = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/activity-label`, { cache: "no-store", signal: ctrl.signal });
        if (res.status === 403) return setState("hidden");
        const body = (await res.json()) as ActivityLabel;
        setState(res.ok && Array.isArray(body?.reasons) ? { label: body } : "failed");
      } catch {
        if (!ctrl.signal.aborted) setState("failed");
      }
    })();
    return () => ctrl.abort();
  }, [userId]);

  if (state === "hidden") return null;
  return (
    <section className={`${card} p-5`} aria-label="تصنيف النشاط">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13px] font-bold text-white">تصنيف النشاط</h2>
        <Link href="/dashboard/admin/security?tab=library_activity" className="text-[12px] text-[#C8A762] underline underline-offset-4">فتح مراقب نشاط المكتبة</Link>
      </div>
      <div className="mt-3">
        {state === "loading" ? (
          <p role="status" className="text-[12px] text-zinc-400">جارٍ التحميل…</p>
        ) : state === "failed" ? (
          <p role="alert" className="text-[12px] text-red-400">تعذّر تحميل تصنيف النشاط الآن.</p>
        ) : (
          <>
            <ActivityBadge label={state.label} />
            {state.label.facts.map((f) => <p key={f} className="mt-1 text-[12px] leading-6 text-zinc-400">{f}</p>)}
            <p className="mt-2 text-[11px] text-zinc-500">وصف للمراجعة فقط: لا يوقف الحساب ولا يقيّده. ولا تسجّل المنصة عمليات التصدير، فلا تدخل في التصنيف.</p>
          </>
        )}
      </div>
    </section>
  );
}
