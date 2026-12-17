"use client";

/**
 * Owner v9 (16 Dec 2026), rule ح١٣: the top-up button of the balance card, drawn
 * only for an account that has a point-priced tool open to it today
 * (src/lib/ai/pointsAudience.ts); any other account reads why there is none.
 */
import Link from "next/link";
import { useUser } from "@/hooks/useUser";
import { useAiToolsLive } from "@/components/pricing/useAiToolsLive";
import { NO_POINT_TOOL_AR, offersTopup } from "@/lib/ai/pointsAudience";
import { TOPUP_BUTTON_AR, TOPUP_HREF } from "@/lib/payments/topUpLinks";

export default function EligibleTopupLink() {
  const { userType, tier } = useUser();
  const live = useAiToolsLive();
  if (offersTopup(userType, live, tier)) {
    return (
      <Link href={TOPUP_HREF} className="rounded-xl bg-[#0B3D2E] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3D2E]/90 dark:bg-[#C8A762] dark:text-[#0B3D2E]">
        {TOPUP_BUTTON_AR}
      </Link>
    );
  }
  if (live === null) return null;
  return <p className="max-w-[260px] text-xs text-zinc-500 dark:text-zinc-400">{NO_POINT_TOOL_AR}</p>;
}
