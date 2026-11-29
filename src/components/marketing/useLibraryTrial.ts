"use client";

/**
 * The LAWYER30 campaign as GET /api/v1/campaigns/library-trial answers it,
 * plus the offset between the server's clock and the device's (batch l20,
 * spec v3.4 §2 item ٦). `campaign` is "loading" until the route answers, then
 * the campaign or null (no campaign, or a failed read — never a guess).
 */
import { useEffect, useState } from "react";
import {
  LIBRARY_TRIAL_ENDPOINT,
  clockOffsetMs,
  libraryTrialFromApi,
  type LibraryTrialCampaign,
} from "@/lib/campaigns/libraryTrialOffer";

export interface LibraryTrialRead {
  campaign: LibraryTrialCampaign | null | "loading";
  /** serverNow − device clock, in ms. */
  offsetMs: number;
}

export function useLibraryTrial(enabled = true): LibraryTrialRead {
  const [read, setRead] = useState<LibraryTrialRead>({ campaign: "loading", offsetMs: 0 });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch(LIBRARY_TRIAL_ENDPOINT, { headers: { Accept: "application/json" } })
      .then(async (res) => {
        if (!res.ok) return null;
        const receivedAt = Date.now();
        const reply = libraryTrialFromApi(await res.json().catch(() => null));
        return { reply, offsetMs: clockOffsetMs(reply.serverNow, receivedAt, res.headers.get("age")) };
      })
      .catch(() => null)
      .then((r) => {
        if (!alive) return;
        setRead({ campaign: r?.reply.campaign ?? null, offsetMs: r?.offsetMs ?? 0 });
      });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return read;
}
