"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
import { isSupabaseMode } from "@/lib/services/api";
import { parseMyTopupOffers, type MyTopupOffers } from "@/lib/payments/myTopupOffers";

/**
 * The viewer's own discount on the point packs (GET
 * /api/v1/pricing/topup-offers/mine; owner v10, 19 Dec 2026), read for the
 * account on screen and kept with its id, so the next account in the same tab
 * never sees it. null for a guest and after a failed read (the general line
 * shows); "loading" until the session and the answer settle.
 */
export function useMyTopupOffers(): MyTopupOffers | null | "loading" {
  const { loading, isLoggedIn, userId } = useUser();
  const asks = isSupabaseMode && !loading && isLoggedIn;
  const [reply, setReply] = useState<{ userId: string | null | undefined; value: MyTopupOffers | null } | null>(null);
  useEffect(() => {
    if (!asks) return;
    const controller = new AbortController();
    fetch("/api/v1/pricing/topup-offers/mine", { cache: "no-store", signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as unknown) : null))
      .catch(() => null)
      .then((body) => { if (!controller.signal.aborted) setReply({ userId, value: parseMyTopupOffers(body) }); });
    return () => controller.abort();
  }, [asks, userId]);
  if (loading) return "loading";
  if (!asks) return null;
  return reply && reply.userId === userId ? reply.value : "loading";
}
