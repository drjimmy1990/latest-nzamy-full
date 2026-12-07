/**
 * The campaign send loop of /dashboard/admin/outreach, as pure rules (plan
 * D:\nzwt\reports\outreach-PLAN.md, "UI" §3 and ruling R3).
 *
 * The page sends a campaign by calling POST /campaigns/[id]/send-next, one
 * message per call, for as long as it stays open. Each answer is one of:
 *   { sent: { id, status, error? }, remaining, waitMs }  one message went out (or failed for good)
 *   { waitMs }                                          the interval is not over yet (another tab,
 *                                                       another campaign, or Zernio asked us to slow down)
 *   { dailyLimit: true, sent24h, limit }                the 24-hour limit is reached
 *   { done: true }                                      nothing left to send
 *   { stopped: "paused" | "cancelled" }                 someone paused or cancelled it
 *
 * The rules here decide what the page does next. A bare { waitMs } is normal
 * pacing, never an error. A network error, a 408/425/429, or a 5xx WITHOUT the
 * route's own JSON error (nginx / a restarting app) is retried a few times with
 * a growing wait, then the loop stops (and the page pauses the campaign). A 5xx
 * WITH the route's `{ error }` is the route's own answer (claim, record or
 * re-queue failed; several of them say «أوقف الإرسال»): the loop stops at once,
 * so a database fault can never let it keep sending unrecorded messages.
 * Retrying send-next can never send a message twice: the server claims the
 * NEXT queued row on each call under an advisory lock; it never re-sends the
 * row it claimed before (a row lost mid-request ends as failed/interrupted).
 *
 * Pure, with no imports, so `node --test` loads it (./sendLoop.test.ts).
 */

export const LOOP_LIMITS = Object.freeze({
  /** A waitMs below this is raised to it, so a bad answer can never spin the loop. */
  minWaitMs: 500,
  /** A waitMs above this is lowered to it; the server's own answer comes next anyway. */
  maxWaitMs: 60_000,
  /** Used when a `sent` answer has no usable waitMs (the settings default). */
  defaultWaitMs: 2500,
  /** Waits before the 1st, 2nd and 3rd retry of a failed call; a 4th failure stops the loop. */
  retryDelaysMs: Object.freeze([3000, 8000, 20_000]) as readonly number[],
  /** This many `failed` messages in a row stop the loop (a template or account problem). */
  failStreakLimit: 5,
  /** Our own proxy's 429 without Retry-After: wait at least this long. */
  rateLimitedMinMs: 10_000,
});

export type HttpResult =
  | { kind: "response"; status: number; body: unknown; retryAfterMs?: number | null }
  | { kind: "network" };

export type SendNextOutcome =
  | { kind: "sent"; id: string; ok: boolean; error: string | null; remaining: number | null; waitMs: number }
  | { kind: "wait"; waitMs: number }
  | { kind: "dailyLimit"; sent24h: number | null; limit: number | null }
  | { kind: "done" }
  | { kind: "stopped"; status: string }
  | { kind: "invalid" };

export type StopReason =
  | "done"
  | "dailyLimit"
  | "paused"
  | "cancelled"
  | "user"
  | "network"
  | "failStreak"
  | "rejected"
  | "server"
  | "invalid";

export interface LoopState {
  /** Failed calls in a row (network / 5xx / 429); reset by any good answer. */
  transientErrors: number;
  /** `failed` messages in a row; reset by a `sent` one. */
  failStreak: number;
}

export const INITIAL_LOOP_STATE: LoopState = Object.freeze({ transientErrors: 0, failStreak: 0 });

export type LoopDecision =
  | { next: "send"; waitMs: number }
  | { next: "retry"; waitMs: number; attempt: number; max: number; status: number | null }
  | { next: "stop"; reason: StopReason; serverError: string | null };

/** Why the loop stopped, in the page's words. */
export const STOP_REASON_AR: Readonly<Record<StopReason, string>> = Object.freeze({
  done: "اكتمل إرسال الحملة: لم يبقَ أحد في الانتظار.",
  dailyLimit: "توقّف الإرسال لبلوغ الحد اليومي لرسائل العرض. أكمل الحملة غداً بالضغط على «متابعة الإرسال».",
  paused: "الحملة موقوفة مؤقتاً (أُوقفت من هذه الصفحة أو من صفحة أخرى).",
  cancelled: "أُلغيت الحملة، ولن يُرسل ما بقي منها.",
  user: "أوقفتَ الإرسال.",
  network: "تعذّر الاتصال بالخادم بعد عدة محاولات، فأُوقف الإرسال مؤقتاً. تحقق من الاتصال ثم اضغط «استئناف».",
  failStreak:
    "فشلت عدة رسائل متتالية، فأُوقف الإرسال مؤقتاً حتى لا تفشل البقية بالسبب نفسه. راجع سبب الفشل في سجل الرسائل قبل الاستئناف.",
  rejected: "رفض الخادم الطلب، فتوقّف الإرسال.",
  server: "توقّف الإرسال لخطأ في الخادم، وأُوقفت الحملة مؤقتاً. راجع سجل الرسائل، ثم استأنف بعد قليل.",
  invalid: "وصل من الخادم رد غير متوقع، فأُوقف الإرسال مؤقتاً.",
});

/** Stops after which the page should also pause the campaign on the server. */
export function stopShouldPauseServer(reason: StopReason): boolean {
  return reason === "network" || reason === "failStreak" || reason === "invalid" || reason === "server";
}

function finiteNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** A server wait, clamped to [minWaitMs, maxWaitMs]; `fallback` when missing or not a number. */
export function clampWait(ms: unknown, fallback: number = LOOP_LIMITS.defaultWaitMs): number {
  const n = finiteNumber(ms) ?? fallback;
  return Math.min(LOOP_LIMITS.maxWaitMs, Math.max(LOOP_LIMITS.minWaitMs, Math.round(n)));
}

/** Reads a 2xx body of send-next. Anything outside the contract is `invalid`. */
export function parseSendNext(body: unknown): SendNextOutcome {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { kind: "invalid" };
  const b = body as Record<string, unknown>;
  if (b.done === true) return { kind: "done" };
  if (b.dailyLimit === true) {
    return { kind: "dailyLimit", sent24h: finiteNumber(b.sent24h), limit: finiteNumber(b.limit) };
  }
  if (typeof b.stopped === "string" && b.stopped.trim() !== "") return { kind: "stopped", status: b.stopped };
  if (b.sent !== undefined) {
    const s = b.sent;
    if (!s || typeof s !== "object") return { kind: "invalid" };
    const sent = s as Record<string, unknown>;
    if (typeof sent.id !== "string") return { kind: "invalid" };
    if (sent.status !== "sent" && sent.status !== "failed") {
      // R3: a Zernio 429 / 5xx / network error puts the row back in the queue
      // ("queued" again, attempts + 1) and answers with a longer waitMs. Should
      // the route report that row too, it is pacing, not a result.
      return finiteNumber(b.waitMs) !== null ? { kind: "wait", waitMs: clampWait(b.waitMs) } : { kind: "invalid" };
    }
    const remaining = finiteNumber(b.remaining);
    return {
      kind: "sent",
      id: sent.id,
      ok: sent.status === "sent",
      error: typeof sent.error === "string" && sent.error ? sent.error.slice(0, 300) : null,
      remaining: remaining === null ? null : Math.max(0, Math.round(remaining)),
      waitMs: clampWait(b.waitMs),
    };
  }
  if (finiteNumber(b.waitMs) !== null) return { kind: "wait", waitMs: clampWait(b.waitMs) };
  return { kind: "invalid" };
}

/**
 * Worth retrying: 408 / 425 / 429, and a 5xx that did not come from the route
 * itself (no JSON `{ error }`: a gateway page or a restart). Any other 4xx, and
 * a 5xx carrying the route's own error, is final.
 */
export function isTransientStatus(status: number, hasRouteError = false): boolean {
  if (status === 408 || status === 425 || status === 429) return true;
  return status >= 500 && !hasRouteError;
}

function serverErrorOf(body: unknown): string | null {
  if (body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string") {
    const e = (body as { error: string }).error.trim();
    return e ? e.slice(0, 300) : null;
  }
  return null;
}

/**
 * One step of the loop: given the answer to a send-next call and the loop's
 * counters, what happens next. `outcome` is the parsed 2xx answer (null for a
 * failed call), so the page can record a sent/failed message even when the
 * decision is to stop.
 */
export function decideStep(
  result: HttpResult,
  state: LoopState,
): { state: LoopState; decision: LoopDecision; outcome: SendNextOutcome | null } {
  const max = LOOP_LIMITS.retryDelaysMs.length;

  const transient = (status: number | null, retryAfterMs: number | null, serverError: string | null) => {
    const attempt = state.transientErrors + 1;
    const next: LoopState = { ...state, transientErrors: attempt };
    if (attempt > max) {
      return { state: next, decision: { next: "stop", reason: "network", serverError } as LoopDecision, outcome: null };
    }
    let waitMs = LOOP_LIMITS.retryDelaysMs[attempt - 1];
    if (status === 429) waitMs = Math.max(waitMs, retryAfterMs ?? LOOP_LIMITS.rateLimitedMinMs);
    waitMs = Math.min(waitMs, LOOP_LIMITS.maxWaitMs);
    return { state: next, decision: { next: "retry", waitMs, attempt, max, status } as LoopDecision, outcome: null };
  };

  if (result.kind === "network") return transient(null, null, null);

  const { status, body } = result;
  if (status < 200 || status >= 300) {
    const routeError = serverErrorOf(body);
    if (isTransientStatus(status, routeError !== null)) return transient(status, finiteNumber(result.retryAfterMs ?? null), routeError);
    return { state, decision: { next: "stop", reason: status >= 500 ? "server" : "rejected", serverError: routeError }, outcome: null };
  }

  const outcome = parseSendNext(body);
  const ok: LoopState = { ...state, transientErrors: 0 };
  switch (outcome.kind) {
    case "invalid":
      return { state: ok, decision: { next: "stop", reason: "invalid", serverError: null }, outcome };
    case "done":
      return { state: ok, decision: { next: "stop", reason: "done", serverError: null }, outcome };
    case "dailyLimit":
      return { state: ok, decision: { next: "stop", reason: "dailyLimit", serverError: null }, outcome };
    case "stopped":
      return {
        state: ok,
        decision: { next: "stop", reason: outcome.status === "cancelled" ? "cancelled" : "paused", serverError: null },
        outcome,
      };
    case "wait":
      return { state: ok, decision: { next: "send", waitMs: outcome.waitMs }, outcome };
    case "sent": {
      const failStreak = outcome.ok ? 0 : state.failStreak + 1;
      const next: LoopState = { transientErrors: 0, failStreak };
      if (failStreak >= LOOP_LIMITS.failStreakLimit) {
        return { state: next, decision: { next: "stop", reason: "failStreak", serverError: null }, outcome };
      }
      return { state: next, decision: { next: "send", waitMs: outcome.waitMs }, outcome };
    }
  }
}

export type LoopEvent =
  | { type: "result"; outcome: SendNextOutcome }
  | { type: "waiting"; waitMs: number }
  | { type: "retry"; attempt: number; max: number; waitMs: number; status: number | null }
  | { type: "stopped"; reason: StopReason; serverError: string | null };

export interface LoopDeps {
  /** One POST to send-next; never throws (a thrown fetch is `{ kind: "network" }`). */
  post: () => Promise<HttpResult>;
  /** Waits `ms`; must resolve early once the loop is aborted. */
  sleep: (ms: number) => Promise<void>;
  /** True once the staff pressed pause or the page is closing. */
  aborted: () => boolean;
  onEvent: (e: LoopEvent) => void;
}

/**
 * Runs send-next until a stop. An abort is checked before every call and after
 * every wait; a call already in flight is allowed to finish (aborting it could
 * not stop the server, and its result would be lost), then the loop stops.
 */
export async function runSendLoop(deps: LoopDeps): Promise<{ reason: StopReason; serverError: string | null }> {
  let state: LoopState = { ...INITIAL_LOOP_STATE };
  const stop = (reason: StopReason, serverError: string | null = null) => {
    deps.onEvent({ type: "stopped", reason, serverError });
    return { reason, serverError };
  };
  for (;;) {
    if (deps.aborted()) return stop("user");
    let result: HttpResult;
    try {
      result = await deps.post();
    } catch {
      result = { kind: "network" };
    }
    const step = decideStep(result, state);
    state = step.state;
    if (step.outcome && step.outcome.kind !== "invalid") deps.onEvent({ type: "result", outcome: step.outcome });
    const d = step.decision;
    if (d.next === "stop") return stop(d.reason, d.serverError);
    if (deps.aborted()) return stop("user");
    if (d.next === "retry") {
      deps.onEvent({ type: "retry", attempt: d.attempt, max: d.max, waitMs: d.waitMs, status: d.status });
    } else {
      deps.onEvent({ type: "waiting", waitMs: d.waitMs });
    }
    await deps.sleep(d.waitMs);
  }
}

/* ── One loop per campaign per tab ────────────────────────────────────────────
 * A module-level set, not component state: a second button, a second mounted
 * component or a double click all see the same set, so a campaign can never
 * have two loops in one tab. (Other tabs are kept apart by a Web Lock in the
 * page, and the server's advisory lock + interval check holds in any case.) */
const activeLoops = new Set<string>();

/** Takes the campaign's loop slot; false when a loop for it already runs in this tab. */
export function claimLoop(campaignId: string): boolean {
  if (activeLoops.has(campaignId)) return false;
  activeLoops.add(campaignId);
  return true;
}

export function releaseLoop(campaignId: string): void {
  activeLoops.delete(campaignId);
}

export function isLoopActive(campaignId: string): boolean {
  return activeLoops.has(campaignId);
}
