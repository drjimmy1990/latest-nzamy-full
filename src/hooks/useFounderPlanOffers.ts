"use client";

import { useEffect, useState } from "react";
import { founderPlanOffersFromApi, type FounderPlanOffers } from "@/lib/pricing/founderPlanCards";

/**
 * useFounderPlanOffers — the sale state and the seats of the client and the
 * company founder plans (GET /api/v1/campaigns/founder-plans), read once per
 * mount. null until it answers (a server render carries no seat count); a
 * failed read is «unavailable» for both, never a sale.
 */
export function useFounderPlanOffers(): FounderPlanOffers | null {
  const [offers, setOffers] = useState<FounderPlanOffers | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/campaigns/founder-plans", { signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as unknown) : null))
      .catch(() => null)
      .then((body) => {
        if (!controller.signal.aborted) setOffers(founderPlanOffersFromApi(body));
      });
    return () => controller.abort();
  }, []);
  return offers;
}
