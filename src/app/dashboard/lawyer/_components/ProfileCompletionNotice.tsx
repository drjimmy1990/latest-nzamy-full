"use client";

import Link from "next/link";
import { IdentificationCard } from "@phosphor-icons/react";
import { profileCompletionNotice, type ProfileGap } from "@/lib/lawyers/profileComplete";

/**
 * L-36 (owner package 12-11): the lawyer's sign-up no longer asks the city,
 * the specialties or the years. Until they are filled in under «أكمل ملفك»
 * the public directory does not list him (src/lib/lawyers/profileComplete.ts,
 * the same rule the directory applies) — this strip says so, names what is
 * missing and links to the editor. `gaps` null (not read yet, or the read
 * failed) shows nothing.
 */
export default function ProfileCompletionNotice({ gaps }: { gaps: readonly ProfileGap[] | null }) {
  const notice = profileCompletionNotice(gaps ?? []);
  if (!notice) return null;
  return (
    <div
      role="status"
      dir="rtl"
      className="flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-amber-800 dark:text-amber-200"
    >
      <IdentificationCard size={22} weight="fill" className="mt-0.5 shrink-0 text-amber-500" />
      <div className="space-y-1">
        <p className="text-[13px] font-bold">{notice.title}</p>
        <p className="text-[12px] leading-6">{notice.body}</p>
        <Link href={notice.href} className="inline-block text-[12px] font-bold underline underline-offset-4">
          {notice.hrefLabel}
        </Link>
      </div>
    </div>
  );
}
