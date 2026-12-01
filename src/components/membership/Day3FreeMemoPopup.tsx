"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  FREE_MEMO_ENDPOINT,
  FREE_MEMO_HREF,
  FREE_MEMO_NUDGE_ENDPOINT,
  freeMemoPopupCopy,
  parseFreeMemoView,
  type FreeMemoView,
} from "@/lib/membership/freeMemo";

/**
 * <Day3FreeMemoPopup /> — owner v4.5 file 03 §4 (TC-12). In the lawyer app:
 * from day 3 to day 14 after the LAWYER30 free memo credit, while it is
 * unused and no request exists, at most once every 48 h after «لاحقاً», never
 * after «لا تذكرني». The server decides (GET /api/v1/ai/free-memo →
 * popupDue, freeMemo.freeMemoPopupDue); this only renders it and records the
 * button (POST …/nudge). Renders nothing while loading, on any error, and for
 * every account without a free memo.
 */
export default function Day3FreeMemoPopup() {
  const [view, setView] = useState<FreeMemoView | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(FREE_MEMO_ENDPOINT, { cache: "no-store", signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: unknown) => {
        if (ctrl.signal.aborted) return;
        const v = parseFreeMemoView(json);
        setView(v);
        setOpen(v?.popupDue === true);
      })
      .catch(() => {
        // hidden on any failure
      });
    return () => ctrl.abort();
  }, []);

  function close(action: "later" | "never") {
    setOpen(false);
    void fetch(FREE_MEMO_NUDGE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => {
      // the popup is closed for this visit either way
    });
  }

  if (!open || !view) return null;
  const copy = freeMemoPopupCopy(view.endsAt, new Date());
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="free-memo-popup-title"
      dir="rtl"
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-4 sm:items-center"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#C8A762]/40 bg-white p-5 shadow-xl dark:border-[#C8A762]/25 dark:bg-zinc-900">
        <h2 id="free-memo-popup-title" className="text-[16px] font-bold text-[#0B3D2E] dark:text-[#C8A762]">
          {copy.title}
        </h2>
        <p className="mt-2 text-[13px] leading-relaxed text-zinc-700 dark:text-zinc-300">{copy.body}</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Link
            href={FREE_MEMO_HREF}
            onClick={() => setOpen(false)}
            className="rounded-xl bg-[#0B3D2E] px-4 py-2.5 text-center text-[13px] font-bold text-white hover:bg-[#0B3D2E]/90"
          >
            {copy.cta}
          </Link>
          <button
            type="button"
            onClick={() => close("later")}
            className="rounded-xl border border-zinc-300 px-4 py-2.5 text-[12px] font-semibold text-zinc-600 dark:border-white/10 dark:text-zinc-400"
          >
            لاحقاً
          </button>
          <button
            type="button"
            onClick={() => close("never")}
            className="px-2 py-2 text-[11px] font-semibold text-zinc-500 underline-offset-2 hover:underline dark:text-zinc-500"
          >
            لا تذكرني
          </button>
        </div>
      </div>
    </div>
  );
}
