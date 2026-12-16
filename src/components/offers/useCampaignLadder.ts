"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
import { isSupabaseMode } from "@/lib/services/api";
import { LADDER_ENDPOINT, parseLadderReply, type LadderReply } from "@/lib/campaigns/campaignLadderView";

/**
 * GET /api/v1/campaigns/ladder for the browser (owner package v3, N-07): the
 * staged offers card, the dashboard's founder de-duplication and the offers
 * popup share one request (only while pending for the same account). A
 * signed-out, failed, slow (aborted after LADDER_TIMEOUT_MS) or unreadable
 * answer is null: the card shows nothing and the founder cards and the popup
 * behave as before — nothing is shown on a guess.
 */

export const LADDER_TIMEOUT_MS = 8_000;
let inflight: { userId: string; promise: Promise<LadderReply | null> } | null = null;

export function fetchCampaignLadder(userId: string | null | undefined): Promise<LadderReply | null> {
  if (!userId) return Promise.resolve(null);
  if (inflight?.userId === userId) return inflight.promise;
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
  inflight = { userId, promise };
  void promise.then(() => {
    if (inflight?.promise === promise) inflight = null;
  });
  return promise;
}

/** undefined while loading, null when there is no ladder to show (disabled, demo mode, failed). */
export function useCampaignLadder(enabled: boolean): LadderReply | null | undefined {
  const { userId, loading } = useUser();
  const [reply, setReply] = useState<{ userId: string; data: LadderReply | null }>();
  useEffect(() => {
    if (!enabled || !isSupabaseMode || loading || !userId) return;
    let live = true;
    void fetchCampaignLadder(userId).then((r) => {
      if (live) setReply({ userId, data: r });
    });
    return () => {
      live = false;
    };
  }, [enabled, userId, loading]);
  if (!enabled || !isSupabaseMode) return null;
  if (loading) return undefined;
  if (!userId) return null;
  return reply?.userId === userId ? reply.data : undefined;
}
