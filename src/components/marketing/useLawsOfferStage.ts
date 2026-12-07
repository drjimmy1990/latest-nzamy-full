"use client";

/**
 * The /laws-offer welcome offer's stage as GET /api/v1/campaigns/laws-offer-stage
 * answers it, plus the offset between the server's clock and the device's
 * (batch l28, Track O). Read on the client, so a cached page never shows a
 * stale stage, price-rise line or countdown (the SSR cached-date trap).
 * `reply` is "loading" until the route answers, then the parsed reply or null
 * (a failed, timed-out or unexpected read — callers then show nothing new).
 * Same shape and timeout as useLibraryTrial.
 */
import { useEffect, useState } from "react";
import { LAWS_OFFER_READ_TIMEOUT_MS, clockOffsetMs } from "@/lib/campaigns/libraryTrialOffer";
import { LAWS_OFFER_STAGE_ENDPOINT, parseLawsOfferStageReply, type LawsOfferStageReply } from "@/lib/campaigns/lawsOfferStage";

export interface LawsOfferStageRead {
  reply: LawsOfferStageReply | null | "loading";
  /** serverNow − device clock, in ms. */
  offsetMs: number;
}

const LOADING: LawsOfferStageRead = { reply: "loading", offsetMs: 0 };

export function useLawsOfferStage(enabled = true, reloadKey = 0): LawsOfferStageRead {
  const [read, setRead] = useState<{ key: number; value: LawsOfferStageRead } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), LAWS_OFFER_READ_TIMEOUT_MS);
    fetch(LAWS_OFFER_STAGE_ENDPOINT, { headers: { Accept: "application/json" }, cache: "no-store", signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) return null;
        const receivedAt = Date.now();
        const reply = parseLawsOfferStageReply(await res.json());
        if (!reply) return null;
        return { reply, offsetMs: clockOffsetMs(reply.serverNow, receivedAt, res.headers.get("age")) };
      })
      .catch(() => null)
      .then((r) => {
        window.clearTimeout(timer);
        if (!alive) return;
        setRead({ key: reloadKey, value: { reply: r?.reply ?? null, offsetMs: r?.offsetMs ?? 0 } });
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [enabled, reloadKey]);
  return read !== null && read.key === reloadKey ? read.value : LOADING;
}
