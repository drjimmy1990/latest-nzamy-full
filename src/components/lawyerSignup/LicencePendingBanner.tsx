"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { HourglassMedium, WarningCircle } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { isSupabaseMode } from "@/lib/services/api";
import { pendingBannerFromReply, type PendingBanner } from "@/lib/lawyerSignup/pendingBanner";

/**
 * Batch l24 «licence» (owner item ١٣ §2): the strip at the top of the lawyer
 * dashboard while his licence is not verified — the state, what waits for the
 * verification, and the way to the verify page. Read from the read-only
 * GET /api/v1/lawyer/signup-verification/status (src/lib/lawyerSignup/
 * pendingBanner.ts has the stages). Lawyer sessions only: this layout also
 * serves firm / provider / admin through /notifications. Nothing while
 * loading, after a failed read, or once verified.
 */
export default function LicencePendingBanner({ className = "" }: { className?: string }) {
  const { userType, loading } = useUser();
  const [banner, setBanner] = useState<PendingBanner | null>(null);

  useEffect(() => {
    if (!isSupabaseMode || loading || userType !== "lawyer") return;
    let alive = true;
    fetch("/api/v1/lawyer/signup-verification/status", { cache: "no-store", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (alive) setBanner(pendingBannerFromReply(b));
      })
      .catch(() => {
        if (alive) setBanner(null);
      });
    return () => {
      alive = false;
    };
  }, [loading, userType]);

  if (!banner || userType !== "lawyer") return null;
  const rose = banner.tone === "rose";
  const tone = rose
    ? "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200"
    : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200";
  const Icon = rose ? WarningCircle : HourglassMedium;
  return (
    <div role="status" dir="rtl" className={`mb-4 flex items-start gap-3 rounded-2xl border px-4 py-3 ${tone} ${className}`}>
      <Icon size={22} weight="fill" className={`mt-0.5 shrink-0 ${rose ? "text-rose-500" : "text-amber-500"}`} />
      <div className="space-y-1">
        <p className="text-[13px] font-bold">{banner.title}</p>
        {banner.body && <p className="text-[12px] leading-6">{banner.body}</p>}
        {banner.heldBack && <p className="text-[12px] leading-6">{banner.heldBack}</p>}
        <Link href={banner.href} className="inline-block text-[12px] font-bold underline underline-offset-4">
          {banner.hrefLabel}
        </Link>
      </div>
    </div>
  );
}
