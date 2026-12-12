"use client";

import { useEffect, useState } from "react";
import { isSupabaseMode } from "@/lib/services/api";
import { LADDER_ENDPOINT, parseLadderReply, type LadderReply } from "@/lib/campaigns/campaignLadderView";

/**
 * GET /api/v1/campaigns/ladder for the browser (owner package v3, N-07): the
 * staged offers card, the dashboard's founder de-duplication and the offers
 * popup share one request (reused for a few seconds, as useOffers). A
 * signed-out, failed, slow (aborted after LADDER_TIMEOUT_MS) or unreadable
 * answer is null: the card shows nothing and the founder cards and the popup
 * behave as before — nothing is shown on a guess.
 */

const REUSE_MS = 5_000;
export const LADDER_TIMEOUT_MS = 8_000;
let inflight: { at: number; promise: Promise<LadderReply | null> } | null = null;

export function fetchCampaignLadder(): Promise<LadderReply | null> {
  const now = Date.now();
  if (inflight && now - inflight.at < REUSE_MS) return inflight.promise;
  const promise = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LADDER_TIMEOUT_MS);
    try {
      const res = await fetch(LADDER_ENDPOINT, { cache: "no-store", credentials: "same-origin", signal: ctrl.signal });
      if (!res.ok) return null;
      return parseLadderReply(await res.json());
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();
  inflight = { at: now, promise };
  return promise;
}

/** undefined while loading, null when there is no ladder to show (disabled, demo mode, failed). */
export function useCampaignLadder(enabled: boolean): LadderReply | null | undefined {
  const [reply, setReply] = useState<LadderReply | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !isSupabaseMode) return;
    let live = true;
    void fetchCampaignLadder().then((r) => {
      if (live) setReply(r);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled && isSupabaseMode ? reply : null;
}
