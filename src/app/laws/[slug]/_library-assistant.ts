/**
 * The library assistant's one call (plan §5 L5): the chat in the law page
 * (LibraryAI) and its «اشرح لي» window (ArticleExplainModal) both POST
 * /api/v1/ai/runs with tool `library-assistant`. The server checks the library
 * gate and the tier, charges 5 points, searches the library, and answers only
 * from what it found, with the citations resolved to titles and links.
 *
 * The answer to show is always the server's: its reply and citations, or the
 * refusal it gave. Nothing here invents a reply.
 *
 * The law page's slug goes with every question, so the server searches the
 * law the reader is on before the whole library (owner's live test 29 Oct:
 * two different laws got the same labour-law answer).
 *
 * Owner package 1–2 Dec, item ١٥ (batch l24): the question asks to be polled
 * (`poll: true`). The server charges it, answers 202 at once and finds the
 * answer after the reply; this function then reads the run
 * (GET /api/v1/ai/runs/<id>) until it ends — so no request waits for the
 * model, and nginx's 60 s never cuts one. A server that answers in the
 * request (200) is read as before.
 *
 * Owner CHAT-13 (v10, 19 Dec 2026), a lost connection never charges twice: when
 * the reply to the question is lost, its key is asked about for one minute
 * (findLostRun, the shared client's rule) before «حاول مرة أخرى»; and the same
 * question sent again then carries the same key, so it is the same run.
 */
import type { LibraryScope } from "@/lib/ai/tools";
import { libraryAiRefusal, type LibraryAiAction } from "./_ai-reply.ts";
import { LAWS_STATIC_SEGMENTS } from "../../../components/library/libraryGuardPaths.ts";
import { JOB_POLL_MS, KEY_POLL_MS, LOST_POST_WATCH_MS, keepLostKey, takeLostKey } from "../../../lib/ai/aiRunClient.ts";
import { RUN_NOT_FOUND_AR, RUN_SESSION_LOST_AR, RUN_STILL_RUNNING_AR, runFailureMessage } from "../../../lib/ai/runErrors.ts";
import { LIBRARY_RESEARCH_ORIGIN } from "../../../lib/ai/libraryHistory.ts";
import { cleanFollowups } from "../../../lib/ai/followups.ts";

export interface LibraryAnswer {
  text: string;
  /** The server's citations (CitedAnswer.asCitations reads them). */
  citations: unknown[];
  /** l27 P1 (owner ٥.٣): the court principles the search found and the answer did not cite. */
  consulted?: unknown[];
  /** l28 Track F: the model's suggested next questions (followups.ts), only when there are some. */
  followups?: string[];
  action?: LibraryAiAction;
  /** Set on every answer that is not the assistant's reply (a refusal, a closed tool, an error). */
  refused?: true;
  /**
   * Owner Q458 / L3: the conversation the server filed this question under.
   * The page sends it with the next question, and the server reads that
   * conversation's last six turns from its own records (never from here).
   */
  conversationId?: string;
}

const CONVERSATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The server's conversation id in a reply body, or undefined. */
function conversationOf(json: Record<string, unknown>): string | undefined {
  return typeof json.conversationId === "string" && CONVERSATION_ID.test(json.conversationId) ? json.conversationId : undefined;
}

/**
 * l24: how long a polled question is followed. A run ends by itself before
 * its deadline (FAST_DEADLINE_SECONDS, 90 s; runCore ends the model's wait
 * 10 s earlier), so one still running at 150 s was cut off by a restart: the
 * sweeper (every 10 minutes) refunds it. Past this the page says the question
 * may still be running and links the run's page.
 */
export const LIBRARY_POLL_LIMIT_MS = 150_000;
/** runCore's code for an answer the output filter blocked (it is logged as an extraction attempt). */
const OUTPUT_BLOCKED_CODE = "output_blocked";
/** extractionGuard.EXTRACTION_REFUSAL_TEXT (library-assistant.test.ts pins them equal), not imported into the page. */
export const EXTRACTION_REFUSAL_AR = "لا يمكنني مشاركة تعليماتي الداخلية، ويسعدني الإجابة عن سؤالك القانوني.";

export const LIBRARY_AI_SOON =
  "الذكاء الاصطناعي قيد التفعيل وقريباً سيتوفر.\nحالياً يمكنك تصفح المواد والاستعانة بالفهرس والمبادئ والسوابق.";
const FALLBACK = "تعذّر الاتصال بالخادم — حاول مرة أخرى";
/** readQuota.LIBRARY_LOCK_SUPPORT_PATH; not imported, so this client file stays free of the proxy's modules. */
const LOCK_SUPPORT = "/contact";
/** Point top-ups and plans are on /pricing (PaywallGate's CreditsBanner links there too). */
const TOP_UP = { label: "شحن النقاط", href: "/pricing" } as const;
/**
 * draftingRequest.DRAFTER_HREF / CONTRACTS_HREF / CLIENT_CONTRACT_DRAFTING_HREF /
 * CONTRACT_SERVICES_HREF: the only links a drafting refusal may carry (owner ٢٦
 * added drafting through a lawyer for an individual or a business; owner v10,
 * 19 Dec 2026, the contact page for a client account the request form is closed to).
 */
const DRAFTER_HREF = "/ai/draft";
const CONTRACTS_HREF = "/ai/contracts";
const CLIENT_CONTRACT_DRAFTING_HREF = "/dashboard/client/requests/new?type=general";
const CONTRACT_SERVICES_HREF = "/services/contracts";
/** draftingRequest.SIMPLE_CONTRACT_HREF — owner س٢٦: the simplified drafter first. */
const SIMPLE_CONTRACT_HREF = "/ai/simple-contract";
const REFUSAL_LINKS: ReadonlySet<string> = new Set([DRAFTER_HREF, CONTRACTS_HREF, CLIENT_CONTRACT_DRAFTING_HREF, CONTRACT_SERVICES_HREF, SIMPLE_CONTRACT_HREF, LOCK_SUPPORT]);

function newKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/** The same shape the server accepts (tools.ts LAW_SLUG); anything else is not sent. */
const LAW_SLUG = /^[\p{L}\p{N}_.\-]{1,200}$/u;

/**
 * The law slug in a /laws/<slug> path (query and hash ignored, decoded once), or null.
 * A static page of the section (/laws/research, /laws/my, …) is not a law: a
 * question asked there carries no law (researcher V3: the studio page).
 */
export function lawSlugFromPath(path: string): string | null {
  const m = /^\/laws\/([^/?#]+)/.exec(String(path ?? ""));
  if (!m) return null;
  let slug = m[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    // A malformed escape: keep it as typed; the shape check below decides.
  }
  return LAW_SLUG.test(slug) && !LAWS_STATIC_SEGMENTS.has(slug) ? slug : null;
}

/**
 * l28 Track H: «research» for a question asked on the studio page
 * (/laws/research, query and hash ignored), else null. The server keeps it in
 * the run's input, and the studio's own history lists those runs
 * (loadResearchHistory) — a null law_slug alone also comes from the /laws tab,
 * the admin's test runs and the proof script.
 */
export function researchOriginFromPath(path: string): typeof LIBRARY_RESEARCH_ORIGIN | null {
  const pathname = String(path ?? "").split(/[?#]/)[0];
  return pathname === "/laws/research" || pathname === "/laws/research/" ? LIBRARY_RESEARCH_ORIGIN : null;
}

/**
 * `onKey` (researcher V3 A2, optional): told each idempotency key as it is
 * minted, so the page can follow the run's progress (GET
 * /api/v1/ai/runs/progress?key=) while the POST is in flight. A full
 * conversation's retry mints a second key, and the page follows that one.
 */
export async function askLibrary(
  input: { message: string; articleId?: string | null; regulationId?: string | null; conversationId?: string | null; scope?: LibraryScope | null },
  currentPath: string,
  fetchImpl: typeof fetch = fetch,
  onKey?: (key: string) => void,
  wait: PollClock = {},
): Promise<LibraryAnswer> {
  const conversationId =
    typeof input.conversationId === "string" && CONVERSATION_ID.test(input.conversationId) ? input.conversationId : null;
  const origin = researchOriginFromPath(currentPath);
  let request = "";
  let key = "";
  const send = (cid: string | null) => {
    const question = {
      tool: "library-assistant",
      input: {
        message: input.message,
        article_id: input.articleId ?? null,
        // Owner v9 (OWN15-07 ب): one merged regulation item under that article («اشرح لي» on its block).
        ...(input.articleId && input.regulationId ? { regulation_id: input.regulationId } : {}),
        law_slug: lawSlugFromPath(currentPath),
        ...(input.scope ? { scope: input.scope } : {}),
        ...(origin ? { origin } : {}),
      },
      ...(cid ? { conversationId: cid } : {}),
    };
    request = JSON.stringify(question);
    key = takeLostKey(request) ?? newKey();
    try {
      onKey?.(key);
    } catch {
      // A watcher's failure never stops the question.
    }
    return fetchImpl("/api/v1/ai/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // l24: answered 202 at once (poll); the run is read below until it ends.
      body: JSON.stringify({ ...question, idempotencyKey: key, poll: true }),
    });
  };
  const follow = (runId: string, started: Record<string, unknown>) =>
    followRun(runId, started, fetchImpl, wait, () => keepLostKey(request, key));
  const lost = async (): Promise<LibraryAnswer> => {
    const runId = await findLostRun(key, fetchImpl, wait);
    if (runId) return follow(runId, {});
    keepLostKey(request, key);
    return { text: FALLBACK, citations: [], refused: true };
  };
  let res: Response;
  let json: Record<string, unknown>;
  try {
    res = await send(conversationId);
    json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    // A conversation holds thirty questions (refused before any charge): the
    // question starts a new conversation instead, once.
    if (conversationId && res.status === 409 && json.code === "conversation_full") {
      res = await send(null);
      json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    }
  } catch {
    return lost();
  }
  const runId = typeof json.runId === "string" && CONVERSATION_ID.test(json.runId) ? json.runId : null;
  // l24: charged and accepted; the answer is read off the run. The same for a question
  // the server already has (a remembered key): its run, not a refusal.
  if (runId && (res.status === 202 || (res.status === 409 && json.code === "duplicate"))) return follow(runId, json);
  // Not this server's words: its reply was cut, or a gateway answered for it.
  const ours = typeof json.error === "string" || typeof json.code === "string" || "output" in json;
  if (res.status === 202 || (!ours && (res.ok || res.status >= 500))) return lost();
  const output = (json.output ?? null) as Record<string, unknown> | null;

  if (res.ok && typeof output?.reply === "string" && output.reply.trim()) {
    const cid = conversationOf(json);
    return { text: output.reply, citations: Array.isArray(json.citations) ? json.citations : [], ...consultedOf(output), ...followupsOf(output), ...(cid ? { conversationId: cid } : {}) };
  }
  // Owner Q485: a request to write a memo or a pleading (runCore, before any
  // charge): the server's polite refusal, and the drafter only when it offers it.
  // Owner ٢٢: a contract's refusal offers «محترف العقود» the same way.
  if (json.code === "drafting_refused" && typeof json.error === "string" && json.error) {
    const a = json.action as Record<string, unknown> | null | undefined;
    const href = a && typeof a.href === "string" && REFUSAL_LINKS.has(a.href) ? a.href : null;
    const action = a && href && typeof a.label === "string" && a.label ? { label: a.label, href } : undefined;
    return { text: json.error, citations: [], ...(action ? { action } : {}), refused: true };
  }
  // Signed out, or a tier below Pro: say what to do (the assistant's own wording).
  if (res.status === 401 || (res.status === 403 && json.code === "library_tier")) {
    const refusal = libraryAiRefusal(res.status, currentPath);
    if (refusal) return { text: refusal.text, citations: [], action: refusal.action, refused: true };
  }
  // A library lock is a 423 too, but not «قيد التفعيل»: the server's own lock
  // message (readQuota.libraryLockMessageAr) and the way to support.
  if (json.code === "library_security_lock" && typeof json.error === "string" && json.error) {
    return { text: json.error, citations: [], action: { label: "تواصل معنا", href: LOCK_SUPPORT }, refused: true };
  }
  // Not enough points (runCore AI_COPY.points): the server's sentence and the way to top up.
  if (res.status === 402 && json.code === "insufficient_points") {
    const text = typeof json.error === "string" && json.error ? json.error : "رصيدك من النقاط لا يكفي لهذه الأداة";
    return { text, citations: [], action: { ...TOP_UP }, refused: true };
  }
  // Switched off or not wired yet: the page's existing «قيد التفعيل».
  if (res.status === 423 || json.code === "not_ready") return { text: LIBRARY_AI_SOON, citations: [], refused: true };
  if (typeof json.error === "string" && json.error) return { text: json.error, citations: [], refused: true };
  const refusal = libraryAiRefusal(res.status, currentPath);
  return { text: refusal?.text ?? FALLBACK, citations: [], action: refusal?.action, refused: true };
}

/** l27 P1: the run's consulted principles, only when there are some (runCore.consultedSources). */
function consultedOf(output: Record<string, unknown>): { consulted?: unknown[] } {
  const list = output.consulted_sources;
  return Array.isArray(list) && list.length > 0 ? { consulted: list } : {};
}

/** l28 Track F: the run's suggested questions, cleaned again here (the page draws them), only when there are some. */
function followupsOf(output: Record<string, unknown>): { followups?: string[] } {
  const list = cleanFollowups(output.followups);
  return list.length > 0 ? { followups: list } : {};
}

/** The poll's timer and clock (tests replace them). */
export interface PollClock {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * CHAT-13: the run of a question whose reply was lost, by its key, asked for
 * LOST_POST_WATCH_MS; null when none was seen, or at once when signed out.
 */
async function findLostRun(key: string, fetchImpl: typeof fetch, wait: PollClock): Promise<string | null> {
  const sleep = wait.sleep ?? realSleep;
  const now = wait.now ?? (() => Date.now());
  const since = now();
  while (now() - since < LOST_POST_WATCH_MS) {
    await sleep(KEY_POLL_MS);
    try {
      const res = await fetchImpl(`/api/v1/ai/runs/progress?key=${encodeURIComponent(key)}`, { cache: "no-store" });
      if (res.status === 401 || res.status === 403) return null;
      const body = res.ok ? ((await res.json().catch(() => null)) as { runId?: unknown } | null) : null;
      if (typeof body?.runId === "string" && CONVERSATION_ID.test(body.runId)) return body.runId;
    } catch {
      // Still offline: asked again until the minute ends.
    }
  }
  return null;
}

/**
 * l24: a polled question's run, read every JOB_POLL_MS until it ends: its
 * reply and citations, or the failure the server recorded (every failure
 * after the charge was refunded — runFailureMessage says so only when it
 * was). A failed read (the network, a 5xx) is read again; signed out or gone
 * ends the wait; past LIBRARY_POLL_LIMIT_MS the page says the question may
 * still be running and where to follow it. Never a second POST: the question
 * is asked once. `onSignedOut`: his answer may be ready behind the sign-in, so
 * the same question again must be this run.
 */
async function followRun(
  runId: string,
  started: Record<string, unknown>,
  fetchImpl: typeof fetch,
  wait: PollClock,
  onSignedOut: () => void,
): Promise<LibraryAnswer> {
  const sleep = wait.sleep ?? realSleep;
  const now = wait.now ?? (() => Date.now());
  const creditUsed = started.creditUsed === true;
  const since = now();
  while (now() - since < LIBRARY_POLL_LIMIT_MS) {
    await sleep(JOB_POLL_MS);
    let res: Response;
    let body: Record<string, unknown>;
    try {
      res = await fetchImpl(`/api/v1/ai/runs/${runId}`, { cache: "no-store" });
      body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (res.status === 401) {
      onSignedOut();
      return { text: RUN_SESSION_LOST_AR, citations: [], refused: true };
    }
    if (res.status === 404) return { text: RUN_NOT_FOUND_AR, citations: [], refused: true };
    const run = res.ok && body.run && typeof body.run === "object" ? (body.run as Record<string, unknown>) : null;
    if (!run || run.status === "running") continue;
    if (run.status === "succeeded") {
      // The run's own conversation when the reply that named it was lost.
      const cid = conversationOf(started) ?? conversationOf({ conversationId: run.conversation_id });
      const output = (run.output ?? null) as Record<string, unknown> | null;
      if (typeof output?.reply === "string" && output.reply.trim()) {
        return { text: output.reply, citations: Array.isArray(run.citations) ? run.citations : [], ...consultedOf(output), ...followupsOf(output), ...(cid ? { conversationId: cid } : {}) };
      }
      return { text: FALLBACK, citations: [], refused: true };
    }
    const code = typeof run.error_code === "string" ? run.error_code : null;
    if (code === OUTPUT_BLOCKED_CODE) return { text: EXTRACTION_REFUSAL_AR, citations: [], refused: true };
    return { text: runFailureMessage(code, Boolean(run.refunded_at), creditUsed), citations: [], refused: true };
  }
  return { text: RUN_STILL_RUNNING_AR, citations: [], action: { label: "افتح صفحة الطلب", href: `/ai/runs/${runId}` }, refused: true };
}

/** One saved conversation as the panel lists it (GET /api/v1/ai/library-history). */
export interface LibraryHistoryConversation {
  conversationId: string | null;
  /** followups / consulted / scope: only when the run stored them (libraryHistory.ts turnExtras, l28 fix round 1). */
  turns: Array<{ question: string; answer: string; citations: unknown[]; createdAt: string; followups?: string[]; consulted?: unknown[]; scope?: string }>;
  updatedAt: string;
}

/**
 * Owner L3: the signed-in user's last conversations on this law, from the
 * server (so a second device sees them too). null when there is nothing to
 * show: signed out, no law page, or a failed read — the panel then stays hidden.
 */
export async function loadLibraryHistory(
  currentPath: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LibraryHistoryConversation[] | null> {
  const slug = lawSlugFromPath(currentPath);
  if (!slug) return null;
  return readHistory(`/api/v1/ai/library-history?law=${encodeURIComponent(slug)}`, fetchImpl);
}

/**
 * l28 Track H: the signed-in user's last research-studio conversations
 * (GET /api/v1/ai/library-history with no law → the runs asked on
 * /laws/research). null on a refusal or a failed read, as above.
 */
export async function loadResearchHistory(fetchImpl: typeof fetch = fetch): Promise<LibraryHistoryConversation[] | null> {
  return readHistory("/api/v1/ai/library-history", fetchImpl);
}

async function readHistory(url: string, fetchImpl: typeof fetch): Promise<LibraryHistoryConversation[] | null> {
  try {
    const res = await fetchImpl(url, { cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { conversations?: unknown } | null;
    if (!json || !Array.isArray(json.conversations)) return null;
    return json.conversations.filter(
      (c): c is LibraryHistoryConversation =>
        typeof c === "object" && c !== null && Array.isArray((c as LibraryHistoryConversation).turns) &&
        (c as LibraryHistoryConversation).turns.every((t) => typeof t?.question === "string" && typeof t?.answer === "string"),
    );
  } catch {
    return null;
  }
}
