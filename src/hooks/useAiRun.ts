"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createAiRunClient,
  IDLE_RUN,
  type AiRunOpenResult,
  type AiRunPhase,
  type AiRunStartOptions,
  type AiRunState,
} from "@/lib/ai/aiRunClient";
import { forgetReopenIntent, hasReopenIntent, reopenRunIdFrom, withoutRunParam } from "@/lib/ai/aiToolHistory";
import {
  clearToolDraft,
  INSUFFICIENT_POINTS_CODE,
  INSUFFICIENT_POINTS_EVENT,
  loadToolDraft,
  saveToolDraft,
} from "@/lib/payments/topUpDraft";
import { LICENCE_REQUIRED_EVENT, UNVERIFIED_PROVIDER_CODE } from "@/lib/auth/verifiedProvider";

/**
 * useAiRun — the one client for the AI tools (plan §2.4), as a React state.
 * The machine is src/lib/ai/aiRunClient.ts: it POSTs the run, follows its progress
 * events until a final state, and keeps at most one timer, which unmounting clears.
 *
 * `start(tool, input, { useCredit: true })` asks to pay with a founder credit (P3)
 * instead of points; the server decides whether the run qualifies and answers
 * `creditUsed`. A run that does not qualify is charged points as usual; no credit
 * left is a 402 «لا يتبقى لك رصيد من باقة المؤسس لهذه الأداة».
 *
 * l6-pay (TopUpModal): a 402 insufficient_points refusal keeps the run's input
 * in sessionStorage for this tool (topUpDraft.ts) and sends
 * INSUFFICIENT_POINTS_EVENT, which the /ai layout's TopUpModalHost answers with
 * a top-up modal in place. A run the server accepts (running / done / review)
 * clears the tool's draft; an error never does.
 *
 * l11 (T8-Q511a): `draftState` (optional) is what is kept instead of the
 * run's input — the page's own form state (the labels, ids and raw fields
 * it can put back), for pages that send a transformed input. The page reads
 * it back with useToolDraft. Absent → the input is kept, as before.
 *
 * l28 Track H (owner ٨, «سجل أعمالك السابقة في هذه الأداة»): `useAiRun("<tool>")`
 * opts the page in to opening a stored run. On mount it reads `?run=<id>` from
 * the address (window.location, not the router's search-params hook, so no
 * page needs a Suspense boundary for it) and draws that run if it is the user's own, not deleted, succeeded
 * and of THIS tool (aiRunClient.open: one GET, nothing charged). A page that
 * passes no tool — or a hook of a page that runs several tools, for the
 * others — is unchanged. `open(runId)` does the same on demand.
 */

function session(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export type { AiRunPhase, AiRunState };

export function useAiRun(tool?: string) {
  const [state, setState] = useState<AiRunState>(IDLE_RUN);
  const [client] = useState(() => createAiRunClient({ onChange: setState }));

  useEffect(() => {
    return () => client.stop();
  }, [client]);

  // l28 Track H: a page opened with ?run=<id> draws that stored run (on mount
  // only: `client` and `tool` do not change for a mounted page). Fix round 1
  // (review minor 3): once drawn, `run` leaves the address, so a top-up return
  // or a tab switch never carries it back; and a tool draft waiting to be
  // restored (the top-up return) wins, unless «افتح النتيجة» was just pressed
  // for this run (aiToolHistory.markReopenIntent).
  useEffect(() => {
    if (!tool) return;
    const runId = reopenRunIdFrom(window.location.search);
    if (!runId) return;
    const storage = session();
    const dropRunParam = () => {
      try {
        window.history.replaceState(window.history.state, "", withoutRunParam(window.location.href));
      } catch {
        // the address keeps run=; nothing else depends on it
      }
    };
    if (!hasReopenIntent(storage, runId) && loadToolDraft(storage, tool, Date.now())) {
      dropRunParam();
      return;
    }
    void client.open(runId, tool).then((result) => {
      if (result === "ignored") return;
      forgetReopenIntent(storage);
      dropRunParam();
    });
  }, [client, tool]);

  const open = useCallback(
    (runId: string): Promise<AiRunOpenResult> => (tool ? client.open(runId, tool) : Promise.resolve("ignored")),
    [client, tool],
  );

  const start = useCallback(
    async (
      tool: string,
      input: Record<string, unknown>,
      opts?: AiRunStartOptions,
      draftState?: Record<string, unknown>,
    ): Promise<void> => {
      await client.start(tool, input, opts);
      const after = client.getState();
      if (after.phase === "error" && after.code === INSUFFICIENT_POINTS_CODE) {
        saveToolDraft(session(), tool, draftState ?? input, Date.now());
        try {
          window.dispatchEvent(new CustomEvent(INSUFFICIENT_POINTS_EVENT, { detail: { tool } }));
        } catch {
          // no window: nothing to open
        }
      } else if (after.phase === "error" && after.code === UNVERIFIED_PROVIDER_CODE) {
        // Owner س٢١٤ (batch l16): the /ai layout shows «وثّق رخصتك» with its link.
        try {
          window.dispatchEvent(new CustomEvent(LICENCE_REQUIRED_EVENT, { detail: { tool } }));
        } catch {
          // no window: the error line still says it
        }
      } else if (after.phase === "running" || after.phase === "done" || after.phase === "review") {
        clearToolDraft(session(), tool);
      }
    },
    [client],
  );

  return { ...state, start, open, reset: client.reset, busy: state.phase === "starting" || state.phase === "running" };
}
