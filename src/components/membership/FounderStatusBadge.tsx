"use client";

import Link from "next/link";
import { Crown } from "@phosphor-icons/react";
import { useFounderPlanStatus } from "@/hooks/useFounderPlanStatus";
import { FOUNDER_NOTES_PATH, FOUNDER_NOTES_TITLE_AR } from "@/lib/membership/founderNotes";

/**
 * «عميل مؤسس» / «شركة مؤسسة» beside the account's own name (release 30, owner
 * v9, 16 Dec 2026) — the lawyer profile's «المحامي المؤسس» pill. Drawn only
 * when the server says the status runs (useFounderPlanStatus); otherwise
 * nothing. `onGreen` is for the green welcome cards. Beside it, the way to the
 * founder's notes to the team (owner v10, 19 Dec 2026, A 2.16 + 2.27).
 */
export function FounderStatusBadge({ onGreen = false }: { onGreen?: boolean }) {
  const { status } = useFounderPlanStatus();
  if (!status) return null;
  return (
    <>
      <span
        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-normal text-white ${
          onGreen ? "border border-[#C8A762]/60 bg-black/20" : "bg-[#0B3D2E]"
        }`}
      >
        <Crown size={12} weight="fill" className="text-[#C8A762]" aria-hidden />
        {status.labelAr}
      </span>
      <Link
        href={FOUNDER_NOTES_PATH}
        className={`ms-2 inline-flex items-center text-[11px] font-bold tracking-normal underline underline-offset-4 ${
          onGreen ? "text-[#E6CD8E]" : "text-[#0B3D2E] dark:text-[#E6CD8E]"
        }`}
      >
        {FOUNDER_NOTES_TITLE_AR}
      </Link>
    </>
  );
}
