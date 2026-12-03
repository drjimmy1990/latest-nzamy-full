"use client";

/**
 * The LAWYER30 campaign as GET /api/v1/campaigns/library-trial answers it,
 * plus the offset between the server's clock and the device's (batch l20,
 * spec v3.4 §2 item ٦). `campaign` is "loading" until the route answers, then
 * the campaign or null (no campaign, or a failed read — never a guess).
 *
 * l24 (owner item ١١ place ٦): the read is aborted after
 * LAWS_OFFER_READ_TIMEOUT_MS, so "loading" never lasts; `failed` tells a
 * failed / timed-out read from a route that answered «no campaign»; and
 * `reloadKey` re-reads (the /laws-offer card's retry button) — while the
 * answer for the current key has not arrived, `campaign` is "loading" again.
 */
import { useEffect, useState } from "react";
import {
  LAWS_OFFER_READ_TIMEOUT_MS,
  LIBRARY_TRIAL_ENDPOINT,
  clockOffsetMs,
  libraryTrialFromApi,
  type LibraryTrialCampaign,
} from "@/lib/campaigns/libraryTrialOffer";

export interface LibraryTrialRead {
  campaign: LibraryTrialCampaign | null | "loading";
  /** serverNow − device clock, in ms. */
  offsetMs: number;
  /** l24: the read failed or timed out (campaign is null then). */
  failed: boolean;
}

const LOADING: LibraryTrialRead = { campaign: "loading", offsetMs: 0, failed: false };

export function useLibraryTrial(enabled = true, reloadKey = 0): LibraryTrialRead {
  const [read, setRead] = useState<{ key: number; value: LibraryTrialRead } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), LAWS_OFFER_READ_TIMEOUT_MS);
    fetch(LIBRARY_TRIAL_ENDPOINT, { headers: { Accept: "application/json" }, signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) return null;
        const receivedAt = Date.now();
        const reply = libraryTrialFromApi(await res.json());
        return { reply, offsetMs: clockOffsetMs(reply.serverNow, receivedAt, res.headers.get("age")) };
      })
      .catch(() => null)
      .then((r) => {
        window.clearTimeout(timer);
        if (!alive) return;
        setRead({ key: reloadKey, value: { campaign: r?.reply.campaign ?? null, offsetMs: r?.offsetMs ?? 0, failed: r === null } });
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [enabled, reloadKey]);
  return read !== null && read.key === reloadKey ? read.value : LOADING;
}
