"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HourglassMedium, ShieldCheck, WarningCircle } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { isSupabaseMode } from "@/lib/services/api";
import { bannerRefetchDue, pendingBannerFromReply, type PendingBanner } from "@/lib/lawyerSignup/pendingBanner";

const STATUS_URL = "/api/v1/lawyer/signup-verification/status";

/**
 * Batch l24 «licence» (owner item ١٣ §2): the strip at the top of the lawyer
 * dashboard while his licence is not verified — the state, what waits for the
 * verification, and the way to the verify page. Read from the read-only
 * GET /api/v1/lawyer/signup-verification/status (src/lib/lawyerSignup/
 * pendingBanner.ts has the stages). Lawyer sessions only: this layout also
 * serves firm / provider / admin through /notifications. Nothing while
 * loading, after a failed request, or once verified.
 *
 * B-08 (owner package 12-11): the strip was read once per mount, and the
 * layout stays mounted across pages, so a dashboard opened before the upload
 * kept «ارفع صورة الترخيص» until a full reload. It now reads again on every
 * pathname change, and on focus / visibility at most every ~15 s
 * (bannerRefetchDue). Only the newest reply is shown; a failed one clears the
 * strip. The «unreadable» stage's «أعد المحاولة» reads again in place.
 */
export default function LicencePendingBanner({ className = "" }: { className?: string }) {
  const { userType, loading } = useUser();
  const pathname = usePathname();
  const [banner, setBanner] = useState<PendingBanner | null>(null);
  const lastAt = useRef<number | null>(null);
  const seq = useRef(0);

  const load = useCallback(() => {
    const mine = ++seq.current;
    lastAt.current = Date.now();
    fetch(STATUS_URL, { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (mine === seq.current) setBanner(pendingBannerFromReply(b));
      })
      .catch(() => {
        if (mine === seq.current) setBanner(null);
      });
  }, []);

  // On mount and on every pathname change inside the dashboard: always read
  // again (each read supersedes the one still in flight — the seq check).
  useEffect(() => {
    if (!isSupabaseMode || loading || userType !== "lawyer") return;
    load();
  }, [loading, userType, pathname, load]);

  // Back to the tab / window (e.g. the licence uploaded in another tab): read again, spaced.
  useEffect(() => {
    if (!isSupabaseMode || loading || userType !== "lawyer") return;
    const again = () => {
      if (document.visibilityState === "hidden") return;
      if (bannerRefetchDue(lastAt.current, Date.now())) load();
    };
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [loading, userType, load]);

  if (!banner || userType !== "lawyer") return null;
  const rose = banner.tone === "rose";
  const emerald = banner.tone === "emerald";
  const tone = rose
    ? "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200"
    : emerald
    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
    : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200";
  const Icon = rose ? WarningCircle : emerald ? ShieldCheck : HourglassMedium;
  const action = "inline-block text-[12px] font-bold underline underline-offset-4";
  return (
    <div role="status" dir="rtl" className={`mb-4 flex items-start gap-3 rounded-2xl border px-4 py-3 ${tone} ${className}`}>
      <Icon size={22} weight="fill" className={`mt-0.5 shrink-0 ${rose ? "text-rose-500" : emerald ? "text-emerald-500" : "text-amber-500"}`} />
      <div className="space-y-1">
        <p className="text-[13px] font-bold">{banner.title}</p>
        {banner.body && <p className="text-[12px] leading-6">{banner.body}</p>}
        {banner.heldBack && <p className="text-[12px] leading-6">{banner.heldBack}</p>}
        {banner.stage === "unreadable" ? (
          <button type="button" onClick={load} className={action}>
            {banner.hrefLabel}
          </button>
        ) : (
          <Link href={banner.href} className={action}>
            {banner.hrefLabel}
          </Link>
        )}
      </div>
    </div>
  );
}
