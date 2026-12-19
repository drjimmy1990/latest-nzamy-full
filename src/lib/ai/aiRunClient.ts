/**
 * aiRunClient.ts — the machine behind useAiRun, the one client for the AI tools.
 * `start(tool, input)` POSTs /api/v1/ai/runs with a fresh idempotency key:
 *
 *   while the POST is in flight → GET /runs/progress?key= every 1.5 s, so a fast
 *     tool's searches and the moment before a job's 202 still show. Its failures
 *     are ignored: the POST's reply is the real answer.
 *   fast tool → the answer comes back on the POST;
 *   job tool  → 202, then GET /runs/<id>/events every 3 s, and once it is final
 *     one GET /runs/<id> for the output.
 *
 * Only a final state, the 20-minute limit or a signed-out / missing reply ends a
 * run's screen. A failed poll or a 429 keeps it going, because the run is not over
 * and it is already charged: nothing here says «حاول مرة أخرى» after a 202, since a
 * retry mints a new key and is a second charge. A POST cut at the gateway after the
 * run was seen follows that run for the same reason.
 *
 * Errors are the server's Arabic message (402 points, 429 daily limit, 423 tool
 * off…) or runFailureMessage, never an invented result. A failed credit run says
 * «أُعيد رصيد باقة المؤسس», never «أُعيدت نقاطك» (R20); a page passes useCredit only
 * when the run qualifies (founderCreditChoiceView), so the two agree.
 *
 * Owner CHAT-13 (v10, 19 Dec 2026), a lost connection never charges twice: when
 * the minute after a lost POST also ends with nothing known, or this page stops
 * watching a run before its end, the request's key is remembered (lostKeys). The very same request sent again takes that key, so the
 * server answers with the run it already has (409 duplicate), which is followed
 * like any other; a request that never arrived simply runs. The key is forgotten
 * as soon as it is used, so a run that had failed is told once and the next press
 * is a new run.
 *
 * A conversation tool answers with its `conversationId`; it is kept so the page
 * can send the next turn into the same conversation. When the reply was lost it is
 * read off the run itself.
 *
 * l28 Track H: `open(runId, tool)` draws a stored run again from one GET (no
 * charge, no poll) — what a tool page opened from «سجل أعمالك السابقة في هذه
 * الأداة» with `?run=<id>` shows.
 *
 * Exactly one timer at a time, and no interval: every step schedules the next only
 * if it is still the current one. Stopping (unmount) or resetting clears the timer
 * and drops any reply still on its way.
 *
 * Pure, with timers and fetch injectable, so `node --test` can count what is left.
 */
import { founderCreditRefundText } from "../membership/founderPlan.ts";
import {
  mergeProgressEvents,
  RUN_NOT_FOUND_AR,
  RUN_SESSION_LOST_AR,
  RUN_STILL_RUNNING_AR,
  runFailureMessage,
  type ProgressItem,
} from "./runErrors.ts";

export type AiRunPhase = "idle" | "starting" | "running" | "done" | "review" | "error";

export interface AiRunState {
  phase: AiRunPhase;
  runId: string | null;
  output: Record<string, unknown> | null;
  citations: unknown[];
  chargedPoints: number;
  /** True when the run was paid with a founder credit instead of points. */
  creditUsed: boolean;
  step: string | null;
  error: string | null;
  code: string | null;
  conversationId: string | null;
  /** What the run reported so far: titles and stage names only (R7). */
  events: ProgressItem[];
  /** Set by start(), a real clock on the client; null until then. */
  startedAt: number | null;
  /** The last job poll failed; the run itself may be fine. A 429 does not set it. */
  stale: boolean;
  /**
   * A refusal's structured `details` from the server, or null: a 409
   * price_changed of a drafter section edit carries the memo's edit counts
   * (owner ٤١٠), so the screen shows the right price again.
   */
  details: Record<string, unknown> | null;
  /**
   * l28 Track H: the screen shows a stored run opened again with open()
   * (`?run=<id>`, nothing charged), not a run started here. start() clears it.
   */
  reopened: boolean;
}

export const IDLE_RUN: AiRunState = {
  phase: "idle",
  runId: null,
  output: null,
  citations: [],
  chargedPoints: 0,
  creditUsed: false,
  step: null,
  error: null,
  code: null,
  conversationId: null,
  events: [],
  startedAt: null,
  stale: false,
  details: null,
  reopened: false,
};

/** The code a screen reads to link to /ai/runs/<id>: the run outlived this page's watching. */
export const RUN_STILL_RUNNING_CODE = "still_running";

/** l28 Track H: open() of a run that is still working — the page does not follow it. */
export const RUN_REOPEN_RUNNING_AR = "هذا الطلب ما زال قيد التنفيذ؛ تابعه من صفحة الطلب، وتظهر نتيجته في سجلّك حين يكتمل.";
/** l28 Track H: open() of a run that ended without a result. */
export const RUN_REOPEN_FAILED_AR = "هذا الطلب لم يكتمل، فلا نتيجة له تُعرض.";
/** The code of that failed-run line. */
export const RUN_REOPEN_FAILED_CODE = "reopen_failed";
/** l28 fix round 1 (review minor 9): open() could not read the run (404, 401, 503, a broken reply) — never a silent empty form. */
export const RUN_REOPEN_UNAVAILABLE_AR = "تعذّر فتح هذه النتيجة الآن";
/** The code of that line. */
export const RUN_REOPEN_UNAVAILABLE_CODE = "reopen_unavailable";

/** The code of a start refused because no one is signed in (a 401 that names no code of its own). */
export const SIGNED_OUT_CODE = "signed_out";

/** What open() did: drew the run, said it has no result yet, or left the screen alone. */
export type AiRunOpenResult = "opened" | "not_ready" | "ignored";

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const KEY_POLL_MS = 1500;
export const JOB_POLL_MS = 3000;
export const POLL_LIMIT_MS = 20 * 60 * 1000;
/** A POST's reply was lost with no run seen: how long the key is still asked about. */
export const LOST_POST_WATCH_MS = 60_000;
const RETRY_AFTER_MAX_MS = 30_000;
const FALLBACK_ERROR = "تعذّر الاتصال بالخادم — حاول مرة أخرى";

/** Requests whose fate stayed unknown → their idempotency keys; the tab's memory only. */
const lostKeys = new Map<string, string>();
const LOST_KEYS_MAX = 20;

/** The key this same request was sent with when its reply was lost, once; null otherwise. */
export function takeLostKey(request: string): string | null {
  const key = lostKeys.get(request) ?? null;
  lostKeys.delete(request);
  return key;
}

export function keepLostKey(request: string, key: string): void {
  if (lostKeys.size >= LOST_KEYS_MAX) lostKeys.delete(lostKeys.keys().next().value as string);
  lostKeys.set(request, key);
}

export interface AiRunStartOptions {
  variant?: string;
  fileIds?: string[];
  conversationId?: string;
  useCredit?: boolean;
  /**
   * The price the screen showed and the user confirmed: the server refuses the
   * run, uncharged (409 price_changed), when its own price differs (owner ٤١٠).
   */
  expectedPrice?: number;
}

export interface AiRunClientDeps {
  onChange: (state: AiRunState) => void;
  fetch?: typeof fetch;
  setTimeout?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (id: ReturnType<typeof setTimeout>) => void;
  now?: () => number;
  newKey?: () => string;
}

function defaultKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

function waitAfter429(res: Response, base: number): number {
  const raw = res.headers.get("retry-after") ?? "";
  if (!/^\d+$/.test(raw)) return base;
  return Math.max(base, Math.min(Number(raw) * 1000, RETRY_AFTER_MAX_MS));
}

type Reading =
  | { kind: "ok"; body: Record<string, unknown> }
  | { kind: "limited"; wait: number }
  | { kind: "denied" }
  | { kind: "gone" }
  | { kind: "trouble" };

export function createAiRunClient(deps: AiRunClientDeps) {
  const http: typeof fetch = deps.fetch ?? ((input, init) => fetch(input, init));
  const later = deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = deps.clearTimeout ?? ((id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  const now = deps.now ?? (() => Date.now());
  const newKey = deps.newKey ?? defaultKey;

  let state: AiRunState = IDLE_RUN;
  let startGen = 0; // start, reset and stop: a POST reply of an older one is dropped
  let pollGen = 0; // the same for a poll, and it also moves when the POST settles
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cursor = 0;
  let seenRunId: string | null = null;
  let asked: { request: string; key: string } | null = null; // what start() sent last

  const put = (patch: Partial<AiRunState>) => {
    state = { ...state, ...patch };
    deps.onChange(state);
  };

  const stopPolling = () => {
    pollGen++;
    if (timer !== null) cancel(timer);
    timer = null;
  };

  const next = (gen: number, step: () => void | Promise<void>, ms: number) => {
    if (gen !== pollGen) return;
    if (timer !== null) cancel(timer);
    timer = later(() => {
      timer = null;
      if (gen === pollGen) void step();
    }, ms);
  };

  const read = async (url: string, base: number): Promise<Reading> => {
    try {
      const res = await http(url, { cache: "no-store" });
      if (res.status === 429) return { kind: "limited", wait: waitAfter429(res, base) };
      if (res.status === 401 || res.status === 403) return { kind: "denied" };
      if (res.status === 404) return { kind: "gone" };
      if (!res.ok) return { kind: "trouble" };
      const body: unknown = await res.json();
      return body !== null && typeof body === "object" ? { kind: "ok", body: body as Record<string, unknown> } : { kind: "trouble" };
    } catch {
      return { kind: "trouble" };
    }
  };

  /** A good reply: its events and step, and the screen is no longer stale. */
  const take = (body: Record<string, unknown>) => {
    const rows = (Array.isArray(body.events) ? body.events : []) as ProgressItem[];
    for (const row of rows) if (typeof row?.id === "number" && row.id > cursor) cursor = row.id;
    const step = typeof body.step === "string" ? body.step : state.step;
    if (rows.length === 0 && step === state.step && !state.stale) return;
    put({ events: rows.length > 0 ? mergeProgressEvents(state.events, rows) : state.events, step, stale: false });
  };

  const end = (patch: Partial<AiRunState>) => {
    stopPolling();
    put({ stale: false, ...patch });
  };

  const stillRunning = (error: string) => {
    if (asked) keepLostKey(asked.request, asked.key);
    end({ phase: "error", code: RUN_STILL_RUNNING_CODE, error });
  };

  // ── After a 202 ────────────────────────────────────────────────────────────

  const follow = (runId: string) => {
    const gen = ++pollGen;
    const since = now();

    /** A reply that settled nothing: wait, or stop watching at the limit. */
    const again = (step: () => Promise<void>, ms: number) => {
      if (now() - since >= POLL_LIMIT_MS) stillRunning(RUN_STILL_RUNNING_AR);
      else next(gen, step, ms);
    };
    const unsettled = (reading: Exclude<Reading, { kind: "ok" }>, step: () => Promise<void>) => {
      if (reading.kind === "denied") return stillRunning(RUN_SESSION_LOST_AR);
      if (reading.kind === "gone") return end({ phase: "error", code: "not_found", error: RUN_NOT_FOUND_AR });
      if (reading.kind === "trouble" && !state.stale) put({ stale: true });
      again(step, reading.kind === "limited" ? reading.wait : JOB_POLL_MS);
    };

    const events = async () => {
      const reading = await read(`/api/v1/ai/runs/${runId}/events?after=${cursor}`, JOB_POLL_MS);
      if (gen !== pollGen) return;
      if (reading.kind !== "ok") return unsettled(reading, events);
      take(reading.body);
      if (reading.body.final === true) return result();
      again(events, JOB_POLL_MS);
    };

    const result = async () => {
      const reading = await read(`/api/v1/ai/runs/${runId}`, JOB_POLL_MS);
      if (gen !== pollGen) return;
      if (reading.kind !== "ok") return unsettled(reading, result);
      const run = reading.body.run as Record<string, unknown> | undefined;
      if (!run || typeof run !== "object") return unsettled({ kind: "trouble" }, result);
      if (run.status === "running") return again(events, JOB_POLL_MS);
      if (run.status === "succeeded") {
        return end({
          phase: "done",
          output: (run.output as Record<string, unknown>) ?? null,
          citations: Array.isArray(run.citations) ? run.citations : [],
          conversationId: typeof run.conversation_id === "string" ? run.conversation_id : state.conversationId,
          chargedPoints: typeof run.charged_points === "number" ? run.charged_points : state.chargedPoints,
        });
      }
      if (run.status === "review") return end({ phase: "review" });
      const code = typeof run.error_code === "string" ? run.error_code : null;
      end({
        phase: "error",
        code: code ?? "failed",
        error: runFailureMessage(code, Boolean(run.refunded_at), state.creditUsed),
      });
    };

    next(gen, events, JOB_POLL_MS);
  };

  // ── While the POST is in flight ────────────────────────────────────────────

  const watchKey = (key: string) => {
    const gen = ++pollGen;
    const since = now();
    const tick = async () => {
      const reading = await read(`/api/v1/ai/runs/progress?key=${encodeURIComponent(key)}&after=${cursor}`, KEY_POLL_MS);
      if (gen !== pollGen) return;
      if (reading.kind === "ok") {
        if (typeof reading.body.runId === "string") seenRunId = reading.body.runId;
        take(reading.body);
        if (reading.body.final === true) return;
      }
      if (now() - since >= POLL_LIMIT_MS) return;
      next(gen, tick, reading.kind === "limited" ? reading.wait : KEY_POLL_MS);
    };
    next(gen, tick, KEY_POLL_MS);
  };

  // ── The public three ───────────────────────────────────────────────────────

  const start = async (tool: string, input: Record<string, unknown>, opts: AiRunStartOptions = {}): Promise<void> => {
    const gen = ++startGen;
    stopPolling();
    cursor = 0;
    seenRunId = null;
    put({ ...IDLE_RUN, phase: "starting", startedAt: now() });
    const request = JSON.stringify({ tool, input, ...opts });
    const key = takeLostKey(request) ?? newKey();
    asked = { request, key };
    watchKey(key);

    const followSeen = (runId: string) => {
      put({ phase: "running", runId, creditUsed: opts.useCredit === true, conversationId: opts.conversationId ?? null });
      follow(runId);
    };

    /**
     * A reply that is not an answer: follow a run that was seen. With none seen the
     * server may still have taken the request and charged it, so the key is asked
     * about for a minute before «حاول مرة أخرى». The phase stays "starting", so the
     * button stays busy. stop() ends this like any poll.
     */
    const lost = () => {
      stopPolling();
      if (seenRunId) return followSeen(seenRunId);
      const giveUp = () => {
        stopPolling();
        keepLostKey(request, key);
        put({ phase: "error", error: FALLBACK_ERROR });
      };
      const watch = ++pollGen;
      const since = now();
      const tick = async () => {
        const reading = await read(`/api/v1/ai/runs/progress?key=${encodeURIComponent(key)}&after=${cursor}`, KEY_POLL_MS);
        if (watch !== pollGen) return;
        if (reading.kind === "denied") return giveUp();
        if (reading.kind === "ok") {
          take(reading.body);
          if (typeof reading.body.runId === "string") {
            seenRunId = reading.body.runId;
            return followSeen(seenRunId);
          }
        }
        if (now() - since >= LOST_POST_WATCH_MS) return giveUp();
        next(watch, tick, reading.kind === "limited" ? reading.wait : KEY_POLL_MS);
      };
      next(watch, tick, KEY_POLL_MS);
    };

    let res: Response;
    let json: Record<string, unknown>;
    try {
      res = await http("/api/v1/ai/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool, input, ...opts, idempotencyKey: key }),
      });
      json = ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    } catch {
      if (gen === startGen) lost();
      return;
    }
    if (gen !== startGen) return;
    stopPolling();

    const runId = typeof json.runId === "string" ? json.runId : null;
    const chargedPoints = typeof json.chargedPoints === "number" ? json.chargedPoints : 0;
    const creditUsed = json.creditUsed === true;
    const conversationId = typeof json.conversationId === "string" ? json.conversationId : opts.conversationId ?? null;

    if (res.status === 202 && runId) {
      put({ phase: "running", runId, chargedPoints, creditUsed, conversationId });
      follow(runId);
      return;
    }
    if (res.ok && json.status === "review") {
      put({ phase: "review", runId, chargedPoints, creditUsed, conversationId });
      return;
    }
    // A 200 cut half-way carries no output: the answer is on the run, not lost.
    if (res.ok && "output" in json) {
      put({
        phase: "done",
        runId,
        chargedPoints,
        creditUsed,
        conversationId,
        output: (json.output as Record<string, unknown>) ?? null,
        citations: Array.isArray(json.citations) ? json.citations : [],
      });
      return;
    }
    if (typeof json.error !== "string") return lost();
    // The server already has this request (a remembered key): its run, not a refusal.
    if (res.status === 409 && json.code === "duplicate" && runId) return followSeen(runId);
    put({
      phase: "error",
      runId,
      conversationId,
      code: typeof json.code === "string" ? json.code : res.status === 401 ? SIGNED_OUT_CODE : null,
      details: json.details !== null && typeof json.details === "object" && !Array.isArray(json.details) ? (json.details as Record<string, unknown>) : null,
      // A credit run that failed after it started got its credit back,
      // though the server's message says «وأُعيدت نقاطك» (R20).
      error: founderCreditRefundText(json.error, opts.useCredit === true),
    });
  };

  /**
   * l28 Track H: draw a stored run of `tool` again, at no charge — one GET of
   * /api/v1/ai/runs/<id>, never a POST, never a poll. The route answers 404 for
   * a run that is not the session user's or that he deleted; that, or any other
   * failed read (401, 429, 503, a broken reply, the network), draws nothing of
   * the run and shows «تعذّر فتح هذه النتيجة الآن» (review minor 9: never a
   * silent empty form). A succeeded run of the same tool is drawn as done; a running
   * one gets a short line and the link to follow it on its own page; a failed
   * one says it has no result; a held one shows the page's held line; a run of
   * another tool is left alone silently. A run already in progress on the page
   * is never replaced, and a start / reset / stop while the read is out wins.
   */
  const open = async (runId: string, tool: string): Promise<AiRunOpenResult> => {
    if (!RUN_ID.test(runId) || !tool) return "ignored";
    // A function, not an inline test: `state` may change while the read is out.
    const busy = () => state.phase === "starting" || state.phase === "running";
    if (busy()) return "ignored";
    const gen = startGen;
    const reading = await read(`/api/v1/ai/runs/${encodeURIComponent(runId)}`, JOB_POLL_MS);
    if (gen !== startGen || busy()) return "ignored";
    const run = reading.kind === "ok" ? (reading.body.run as Record<string, unknown> | undefined) : undefined;
    if (!run || typeof run !== "object") {
      put({ ...IDLE_RUN, phase: "error", runId, code: RUN_REOPEN_UNAVAILABLE_CODE, error: RUN_REOPEN_UNAVAILABLE_AR, reopened: true });
      return "not_ready";
    }
    if (run.tool !== tool) return "ignored";
    if (run.status === "succeeded") {
      put({
        ...IDLE_RUN,
        phase: "done",
        runId,
        output: run.output !== null && typeof run.output === "object" ? (run.output as Record<string, unknown>) : null,
        citations: Array.isArray(run.citations) ? run.citations : [],
        reopened: true,
      });
      return "opened";
    }
    if (run.status === "running") {
      put({ ...IDLE_RUN, phase: "error", runId, code: RUN_STILL_RUNNING_CODE, error: RUN_REOPEN_RUNNING_AR, reopened: true });
    } else if (run.status === "review") {
      put({ ...IDLE_RUN, phase: "review", runId, reopened: true });
    } else {
      put({ ...IDLE_RUN, phase: "error", runId, code: RUN_REOPEN_FAILED_CODE, error: RUN_REOPEN_FAILED_AR, reopened: true });
    }
    return "not_ready";
  };

  const stop = () => {
    startGen++;
    stopPolling();
  };

  const reset = () => {
    stop();
    state = IDLE_RUN;
    deps.onChange(state);
  };

  return { start, open, reset, stop, getState: () => state };
}

export type AiRunClient = ReturnType<typeof createAiRunClient>;

/**
 * The same client for a screen that asks one question at a time and awaits its
 * answer (the advisor's chat, the case board's law card): ask() resolves with
 * the run's final state, or null when the page left or asked again first.
 * onChange still sees every step, for <AiThinkingStage/>.
 */
export function createRunAsker(deps: Partial<AiRunClientDeps> = {}) {
  let waiting: ((state: AiRunState | null) => void) | null = null;
  const finish = (state: AiRunState | null) => {
    const resolve = waiting;
    waiting = null;
    resolve?.(state);
  };
  const client = createAiRunClient({
    ...deps,
    onChange: (state) => {
      deps.onChange?.(state);
      if (state.phase === "done" || state.phase === "review" || state.phase === "error") finish(state);
    },
  });
  return {
    ask: (tool: string, input: Record<string, unknown>, opts?: AiRunStartOptions): Promise<AiRunState | null> => {
      finish(null);
      return new Promise((resolve) => {
        waiting = resolve;
        void client.start(tool, input, opts);
      });
    },
    stop: () => {
      client.stop();
      finish(null);
    },
  };
}

export type RunAsker = ReturnType<typeof createRunAsker>;
