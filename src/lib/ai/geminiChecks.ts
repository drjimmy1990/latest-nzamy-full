/**
 * geminiChecks.ts — where the platform's Gemini CHECKS call generateContent
 * (batch l24 «licence», owner item ١٣): the licence-photo pre-check
 * (lawyerSignup/geminiLicence.ts), the platform-review classification
 * (reviews/reviewAiCheck.ts) and, since batch l26, the journal gate's two
 * model checks (journal/journalAiReview.ts — GEMINI_JOURNAL_MODEL and
 * GEMINI_JOURNAL_MODEL_B, no default model: with either unset, or the backend
 * off, every journal item stays held for an admin). Pure apart from fetch,
 * which is injectable, so `node --test` loads it.
 *
 * The backend is the operator's explicit choice, never guessed from what
 * happens to be in the environment:
 *   GEMINI_CHECKS_BACKEND=vertex → Google Cloud Vertex AI, logged in with the
 *       service account the library embeddings already use
 *       (VERTEX_SERVICE_ACCOUNT_JSON_B64; project VERTEX_PROJECT_ID, else the
 *       account's; location VERTEX_LOCATION, else global — vertexAuth.ts).
 *       An unusable account → off. It never falls back to a key.
 *   anything else → AI Studio with GEMINI_API_KEY, exactly as before; no key → off.
 * It is NOT GRAPH_RAG_EMBEDDING_BACKEND (the library search's switch), and
 * GEMINI_EMBEDDING_API_KEY is never used here.
 * Why a switch and not «the service account is there»: reviews_auto_moderation
 * is on by default, so selecting Vertex by presence would start sending
 * reviews to a model the moment this code is deployed, before the operator
 * has probed it (scripts/vertex-generate-probe.mjs).
 *
 * Off → the licence photo goes to a human, a review stays pending. Every
 * failure is a fixed short code (http_429, timeout, vertex_login_http_400…):
 * never an error message, a response body, a token or a key.
 */

import {
  VertexLoginError,
  forgetVertexToken,
  parseVertexServiceAccount,
  vertexAccessToken,
  vertexLocation,
  vertexModelUrl,
  vertexProjectId,
  type VertexServiceAccount,
} from "./vertexAuth.ts";
import { claudeGenerateContent, isClaudeModel } from "./claudeChecks.ts";

export type Env = Record<string, string | undefined>;

export type GeminiChecksBackend =
  | { kind: "studio"; apiKey: string }
  | { kind: "vertex"; account: VertexServiceAccount; projectId: string; location: string };

const STUDIO_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** The Vertex backend from the service account alone (no switch) — the probe uses it directly. */
export function vertexChecksBackend(env: Env): Extract<GeminiChecksBackend, { kind: "vertex" }> | null {
  const account = parseVertexServiceAccount(env.VERTEX_SERVICE_ACCOUNT_JSON_B64);
  if (!account) return null;
  return { kind: "vertex", account, projectId: vertexProjectId(env, account), location: vertexLocation(env) };
}

/** True when the operator chose Vertex for the checks. */
export function vertexChecksSelected(env: Env): boolean {
  return (env.GEMINI_CHECKS_BACKEND ?? "").trim().toLowerCase() === "vertex";
}

/** Which backend the checks use, or null when they are off. */
export function resolveGeminiChecksBackend(env: Env): GeminiChecksBackend | null {
  if (vertexChecksSelected(env)) return vertexChecksBackend(env);
  const apiKey = (env.GEMINI_API_KEY ?? "").trim();
  return apiKey ? { kind: "studio", apiKey } : null;
}

/**
 * A short classification or extraction needs no thinking budget, and on
 * 2.5 Flash the thinking tokens count against maxOutputTokens: a small budget
 * could end in MAX_TOKENS with no answer. 2.5 Flash / Flash-Lite accept 0
 * (Pro does not, so it keeps its default). 3.5 Flash-Lite, the default since
 * l25, gets nothing: it thinks at its minimal default level.
 */
export function noThinkingFor(model: string): { thinkingConfig?: { thinkingBudget: 0 } } {
  return /^gemini-2\.5-flash/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {};
}

export type GenerateResult =
  | { ok: true; status: number; body: unknown }
  | { ok: false; stage: "login" | "call"; detail: string };

function isTimeout(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  return name === "TimeoutError" || name === "AbortError";
}

/** Rejects with a TimeoutError once `ms` has passed (a shared login must not outlast this caller's budget). */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error("deadline");
      err.name = "TimeoutError";
      reject(err);
    }, ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * One generateContent call on the chosen backend, inside ONE time budget
 * (the Vertex login counts against it). No retries: a check that fails goes
 * to a human, it is not repeated.
 *
 * 10 Dec 2026: a Claude model (the check's model env set to claude-haiku-5-5
 * or claude-sonnet-5-5) goes to Anthropic instead, with ANTHROPIC_API_KEY —
 * claudeChecks.ts translates the request and the reply, so the caller reads
 * it as before. The backend still has to be configured: it is what turns a
 * check on.
 */
export async function geminiGenerateContent(input: {
  backend: GeminiChecksBackend;
  model: string;
  request: unknown;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  /** The Anthropic key for a Claude model (default: ANTHROPIC_API_KEY). */
  anthropicKey?: string;
}): Promise<GenerateResult> {
  if (isClaudeModel(input.model)) {
    return claudeGenerateContent({
      model: input.model,
      request: input.request,
      timeoutMs: input.timeoutMs,
      apiKey: input.anthropicKey ?? process.env.ANTHROPIC_API_KEY,
      fetchImpl: input.fetchImpl,
    });
  }
  const fetchImpl = input.fetchImpl ?? fetch;
  const body = JSON.stringify(input.request);

  if (input.backend.kind === "studio") {
    try {
      const res = await fetchImpl(`${STUDIO_ENDPOINT}/${encodeURIComponent(input.model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": input.backend.apiKey },
        body,
        signal: AbortSignal.timeout(input.timeoutMs),
      });
      if (!res.ok) return { ok: false, stage: "call", detail: `http_${res.status}` };
      return { ok: true, status: res.status, body: await res.json().catch(() => null) };
    } catch (err) {
      return { ok: false, stage: "call", detail: isTimeout(err) ? "timeout" : "network" };
    }
  }

  const { account, projectId, location } = input.backend;
  const deadline = Date.now() + input.timeoutMs;
  let token: string;
  try {
    token = await within(
      vertexAccessToken(account, (url, init) => fetchImpl(url, { ...init, signal: AbortSignal.timeout(input.timeoutMs) })),
      input.timeoutMs,
    );
  } catch (err) {
    if (err instanceof VertexLoginError) return { ok: false, stage: "login", detail: `vertex_login_http_${err.status}` };
    return { ok: false, stage: "login", detail: isTimeout(err) ? "timeout" : "vertex_login" };
  }
  const left = deadline - Date.now();
  if (left <= 0) return { ok: false, stage: "call", detail: "timeout" };
  try {
    const res = await fetchImpl(vertexModelUrl({ projectId, location, model: input.model }, "generateContent"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body,
      signal: AbortSignal.timeout(left),
    });
    // A rejected token: log in again next time instead of reusing it for up to an hour.
    if (res.status === 401) forgetVertexToken(account.clientEmail);
    if (!res.ok) return { ok: false, stage: "call", detail: `http_${res.status}` };
    return { ok: true, status: res.status, body: await res.json().catch(() => null) };
  } catch (err) {
    return { ok: false, stage: "call", detail: isTimeout(err) ? "timeout" : "network" };
  }
}
