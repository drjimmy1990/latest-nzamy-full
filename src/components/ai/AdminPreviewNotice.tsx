"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { PREVIEW_BADGE_AR, clearToolSamples, sampleToolOnPage } from "@/lib/ai/adminToolSamples";

/**
 * Owner v10 (19 Dec 2026), OWN19-01: one line above a tool opened from
 * «معاينة الورك فلوز والأدوات», so nobody takes the sample for a real case.
 * It shows only while a marked sample waits for this page in this tab
 * (adminToolSamples.ts, written by the super admin's page alone); for everyone
 * else it draws nothing. «إنهاء المعاينة» drops the sample, so the page opens
 * empty next time; what is already in the box stays.
 */
function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export default function AdminPreviewNotice() {
  const pathname = usePathname() ?? "";
  const [shown, setShown] = useState(false);
  useEffect(() => {
    // Browser storage is read after mount (there is none on the server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShown(sampleToolOnPage(tabStorage(), pathname, Date.now()) !== null);
  }, [pathname]);

  if (!shown) return null;
  return (
    <div
      role="note"
      dir="rtl"
      className="mx-auto mt-3 flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-2 text-[11.5px] leading-relaxed text-sky-900 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300"
    >
      <span className="min-w-0 flex-1">
        <strong>{PREVIEW_BADGE_AR}:</strong> ما في الخانات بيانات تجريبية وُضعت من صفحة معاينة الأدوات، وليست قضية حقيقية. لا يبدأ أي تشغيل من تلقاء نفسه.
      </span>
      <button
        type="button"
        onClick={() => {
          clearToolSamples(tabStorage(), Date.now());
          setShown(false);
        }}
        className="shrink-0 font-bold underline"
      >
        إنهاء المعاينة
      </button>
    </div>
  );
}
