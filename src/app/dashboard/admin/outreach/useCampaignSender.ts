"use client";

/**
 * The page-level runner of campaign send loops (plan UI §3, ruling R3).
 *
 * Lives in page.tsx, not in the campaign view, so switching tabs neither stops
 * a loop nor starts a second one. A loop starts only from a click (never from
 * an effect: React's dev double-run of effects would start two). Three guards
 * keep it single:
 *   - claimLoop(): one loop per campaign in this tab (module-level set);
 *   - a Web Lock per campaign: a second tab of this browser is told the
 *     campaign is already sending there (where the browser has Web Locks);
 *   - the server: send-next claims rows under an advisory lock and returns
 *     { waitMs } while the interval is not over, so even two browsers cannot
 *     double-send.
 * Nothing sends without the page open: leaving the page (closing the tab, or
 * moving to another admin page) aborts the loop; a beforeunload prompt warns
 * first while a loop runs. A call already in flight finishes on the server
 * (that message is sent and recorded); no new call starts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { adminToast } from "@/components/admin/adminToast";
import { call, postSendNext } from "./api";
import {
  STOP_REASON_AR,
  claimLoop,
  releaseLoop,
  runSendLoop,
  stopShouldPauseServer,
  type LoopEvent,
  type StopReason,
} from "./sendLoop";
import type { Campaign } from "./types";

export interface RunView {
  campaignId: string;
  campaignName: string;
  running: boolean;
  startedAt: number;
  endedAt: number | null;
  /** Messages this loop sent / that failed for good, as send-next reported them. */
  sentOk: number;
  failed: number;
  /** Queued rows left after the last send (null until the first send). */
  remaining: number | null;
  lastError: string | null;
  retry: { attempt: number; max: number } | null;
  /** When the next send-next goes out (ms epoch), while waiting. */
  nextAt: number | null;
  stop: { reason: StopReason; message: string } | null;
}

type Ctl = { aborted: boolean; wake: (() => void) | null };

const BUSY = Symbol("busy");

/** Runs `fn` under a cross-tab Web Lock; BUSY when another tab holds it. Falls back to no lock. */
async function withTabLock<T>(name: string, fn: () => Promise<T>): Promise<T | typeof BUSY> {
  const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  if (!locks || typeof locks.request !== "function") return fn();
  return locks.request(name, { ifAvailable: true }, async (lock) => (lock ? fn() : BUSY)) as Promise<T | typeof BUSY>;
}

export function useCampaignSender() {
  const [runs, setRuns] = useState<Record<string, RunView>>({});
  const ctls = useRef(new Map<string, Ctl>());

  const patch = useCallback((id: string, f: (r: RunView) => Partial<RunView>) => {
    setRuns((cur) => (cur[id] ? { ...cur, [id]: { ...cur[id], ...f(cur[id]) } } : cur));
  }, []);

  /** Starts sending. `resumeFirst` for a campaign the server holds as `paused`. */
  const start = useCallback(
    async (campaign: Pick<Campaign, "id" | "name">, opts: { resumeFirst?: boolean } = {}) => {
      const id = campaign.id;
      if (!claimLoop(id)) {
        adminToast("هذه الحملة تُرسل الآن من هذه الصفحة.", "info");
        return;
      }
      const ctl: Ctl = { aborted: false, wake: null };
      ctls.current.set(id, ctl);
      const finish = (reason: StopReason, message: string) =>
        patch(id, () => ({ running: false, endedAt: Date.now(), nextAt: null, retry: null, stop: { reason, message } }));

      setRuns((cur) => ({
        ...cur,
        [id]: {
          campaignId: id,
          campaignName: campaign.name,
          running: true,
          startedAt: Date.now(),
          endedAt: null,
          sentOk: 0,
          failed: 0,
          remaining: null,
          lastError: null,
          retry: null,
          nextAt: null,
          stop: null,
        },
      }));

      try {
        if (opts.resumeFirst) {
          const r = await call<{ campaign: Campaign }>(`campaigns/${encodeURIComponent(id)}/resume`, { method: "POST" });
          if (!r.ok) {
            finish("rejected", `تعذّر استئناف الحملة: ${r.error}`);
            return;
          }
        }

        let dailyNote = "";
        const onEvent = (e: LoopEvent) => {
          if (e.type === "result") {
            const o = e.outcome;
            if (o.kind === "sent") {
              patch(id, (r) => ({
                sentOk: r.sentOk + (o.ok ? 1 : 0),
                failed: r.failed + (o.ok ? 0 : 1),
                remaining: o.remaining,
                lastError: o.ok ? r.lastError : o.error ?? "فشل دون سبب معلن",
                retry: null,
              }));
            } else if (o.kind === "dailyLimit" && o.sent24h !== null && o.limit !== null) {
              dailyNote = ` (أُرسل إلى ${o.sent24h} رقماً خلال آخر ٢٤ ساعة، والحد ${o.limit}.)`;
            }
          } else if (e.type === "waiting") {
            patch(id, () => ({ nextAt: Date.now() + e.waitMs, retry: null }));
          } else if (e.type === "retry") {
            patch(id, () => ({ nextAt: Date.now() + e.waitMs, retry: { attempt: e.attempt, max: e.max } }));
          }
        };

        const outcome = await withTabLock(`nzamy-outreach-send:${id}`, () =>
          runSendLoop({
            post: () => postSendNext(id),
            sleep: (ms) =>
              new Promise<void>((resolve) => {
                if (ctl.aborted) return resolve();
                const done = () => {
                  window.clearTimeout(timer);
                  ctl.wake = null;
                  resolve();
                };
                const timer = window.setTimeout(done, ms);
                ctl.wake = done;
              }),
            aborted: () => ctl.aborted,
            onEvent,
          }),
        );

        if (outcome === BUSY) {
          finish("rejected", "هذه الحملة تُرسل الآن من تبويب آخر في هذا المتصفح. تابعها هناك، أو أغلق ذلك التبويب أولاً.");
          return;
        }
        let message = STOP_REASON_AR[outcome.reason];
        if (outcome.reason === "dailyLimit") message += dailyNote;
        if (outcome.serverError) message += ` السبب: ${outcome.serverError}`;
        if (stopShouldPauseServer(outcome.reason)) {
          const p = await call(`campaigns/${encodeURIComponent(id)}/pause`, { method: "POST" });
          if (!p.ok) message += " (ولم يُسجَّل الإيقاف المؤقت على الخادم؛ لن يُرسل شيء ما دامت الصفحة لا ترسل.)";
        }
        finish(outcome.reason, message);
        if (outcome.reason === "done") adminToast(`اكتمل إرسال «${campaign.name}».`, "success");
        else if (outcome.reason !== "user") adminToast(message, outcome.reason === "dailyLimit" || outcome.reason === "paused" ? "info" : "error");
      } catch {
        finish("invalid", STOP_REASON_AR.invalid);
      } finally {
        releaseLoop(id);
        if (ctls.current.get(id) === ctl) ctls.current.delete(id);
      }
    },
    [patch],
  );

  /** Stops this tab's loop (the in-flight call finishes) and pauses the campaign on the server. */
  const pause = useCallback(async (id: string) => {
    const ctl = ctls.current.get(id);
    if (ctl) {
      ctl.aborted = true;
      ctl.wake?.();
    }
    const r = await call<{ campaign: Campaign }>(`campaigns/${encodeURIComponent(id)}/pause`, { method: "POST" });
    if (!r.ok) adminToast(`أُوقف الإرسال من هذه الصفحة، لكن تعذّر تسجيل الإيقاف المؤقت على الخادم: ${r.error}`);
    return r.ok;
  }, []);

  /** Stops this tab's loop without touching the server (before a cancel). */
  const abortLocal = useCallback((id: string) => {
    const ctl = ctls.current.get(id);
    if (ctl) {
      ctl.aborted = true;
      ctl.wake?.();
    }
  }, []);

  const anyRunning = Object.values(runs).some((r) => r.running);

  // Leaving the page: warn while sending; on unmount stop every loop.
  useEffect(() => {
    if (!anyRunning) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [anyRunning]);

  useEffect(() => {
    const map = ctls.current;
    return () => {
      for (const ctl of map.values()) {
        ctl.aborted = true;
        ctl.wake?.();
      }
    };
  }, []);

  return { runs, start, pause, abortLocal, anyRunning };
}

export type CampaignSender = ReturnType<typeof useCampaignSender>;
