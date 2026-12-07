"use client";

/**
 * /laws-offer's refresh at a stage's zero (batch l28, Track O; fix round 1,
 * review M7). The card calls the returned function with the stage it counted
 * down (`free` or `paid150`):
 *   - LAWS_OFFER_REFRESH_DELAY_MS later the page is re-rendered on the server
 *     (router.refresh()), which then shows the next stage's card — this card
 *     unmounts, and every timer below is cleared;
 *   - if the server still rendered the old stage (its clock trailed the
 *     estimate by more than that), the stage API is read again
 *     LAWS_OFFER_REFRESH_RETRY_MS apart, at most LAWS_OFFER_REFRESH_TRIES times,
 *     and the page is refreshed once the API answers another stage
 *     (lawsOfferZeroRetry). No-store reads, aborted after the read timeout.
 */
import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { LAWS_OFFER_READ_TIMEOUT_MS } from "@/lib/campaigns/libraryTrialOffer";
import { LAWS_OFFER_STAGE_ENDPOINT, parseLawsOfferStageReply, type LawsOfferStage } from "@/lib/campaigns/lawsOfferStage";
import {
  LAWS_OFFER_REFRESH_DELAY_MS,
  LAWS_OFFER_REFRESH_RETRY_MS,
  lawsOfferZeroRetry,
} from "@/lib/campaigns/lawsOfferStageCopy";

export function useLawsOfferZeroRefresh(): (from: LawsOfferStage) => void {
  const router = useRouter();
  const alive = useRef(true);
  const timers = useRef<number[]>([]);
  const reads = useRef<AbortController[]>([]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const t of timers.current) window.clearTimeout(t);
      for (const c of reads.current) c.abort();
      timers.current = [];
      reads.current = [];
    };
  }, []);

  return useCallback(
    (from: LawsOfferStage) => {
      const later = (ms: number, run: () => void) => {
        timers.current.push(window.setTimeout(run, ms));
      };
      const readAgain = (n: number) =>
        later(LAWS_OFFER_REFRESH_RETRY_MS, () => {
          if (!alive.current) return;
          const ctrl = new AbortController();
          reads.current.push(ctrl);
          const timer = window.setTimeout(() => ctrl.abort(), LAWS_OFFER_READ_TIMEOUT_MS);
          fetch(LAWS_OFFER_STAGE_ENDPOINT, { headers: { Accept: "application/json" }, cache: "no-store", signal: ctrl.signal })
            .then(async (res) => (res.ok ? parseLawsOfferStageReply(await res.json()) : null))
            .catch(() => null)
            .then((reply) => {
              window.clearTimeout(timer);
              if (!alive.current) return;
              const step = lawsOfferZeroRetry(from, reply, n);
              if (step.refresh) router.refresh();
              if (step.next) readAgain(n + 1);
            });
        });
      later(LAWS_OFFER_REFRESH_DELAY_MS, () => {
        if (!alive.current) return;
        router.refresh();
        readAgain(1);
      });
    },
    [router],
  );
}
