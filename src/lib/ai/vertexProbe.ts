/**
 * vertexProbe.ts — the pure half of scripts/vertex-generate-probe.mjs (batch
 * l24 «licence», owner item ١٣): ONE tiny generateContent call on Vertex with
 * the server's service account, before GEMINI_CHECKS_BACKEND=vertex is set,
 * so the operator knows the login, the model address and the request shape
 * are accepted.
 *
 * What it prints is ONE line: the step (login / generateContent), the HTTP
 * status (or timeout / network), the model and the location. Never the
 * answer's body, the token, the key, the project or the service account.
 * It reads the .env file into a private object (never into process.env),
 * writes nothing anywhere, and touches no database.
 *
 *   --kind=licence (default)  the licence check's exact request shape, with a
 *                              16×16 white PNG instead of a licence photo
 *   --kind=review              the review check's request shape (enum schema)
 *   --dotenv=<path>          another .env file (default: <repo>/.env.local)
 *
 * Pure apart from what it imports, so `node --test` loads it.
 */

import { vertexChecksBackend, type GenerateResult, type GeminiChecksBackend } from "./geminiChecks.ts";
import { licenceRequestBody } from "../lawyerSignup/geminiLicence.ts";
import { DEFAULT_GEMINI_LICENCE_MODEL } from "../lawyerSignup/providerConfig.ts";
import { DEFAULT_GEMINI_REVIEW_MODEL, reviewAiRequestBody } from "../reviews/reviewAiCheck.ts";

export type ProbeKind = "licence" | "review";

export type ProbeArgs = { kind: ProbeKind; envFile: string | null };

/** A 16×16 white RGB PNG (77 bytes) — stands in for the licence photo. */
export const PROBE_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFElEQVR42mP4TyJgGNUwqmH4agAAr639H23ooMoAAAAASUVORK5CYII=";

/** A short, clean review text for --kind=review (no person, no number). */
export const PROBE_REVIEW_TEXT = "المكتبة واضحة وسريعة في البحث.";

export const PROBE_TIMEOUT_MS = 25_000;

export function parseProbeArgs(argv: readonly string[]): ProbeArgs | { error: string } {
  let kind: ProbeKind = "licence";
  let envFile: string | null = null;
  for (const a of argv) {
    if (a === "--kind=licence" || a === "--kind=review") kind = a.slice("--kind=".length) as ProbeKind;
    else if (a.startsWith("--dotenv=") && a.length > "--dotenv=".length) envFile = a.slice("--dotenv=".length);
    else return { error: `unknown argument: ${a.startsWith("--") ? a.split("=")[0] : "(value)"}` };
  }
  return { kind, envFile };
}

/** KEY=value lines → an object (comments, blank lines, `export `, quotes, CRLF). Values are never printed. */
export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, "");
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (val.length >= 2 && ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))) val = val.slice(1, -1);
    if (!(key in out)) out[key] = val;
  }
  return out;
}

export type ProbePlan =
  | { ok: true; backend: Extract<GeminiChecksBackend, { kind: "vertex" }>; model: string; location: string }
  | { ok: false; line: string };

/** The Vertex target from the env — regardless of GEMINI_CHECKS_BACKEND (it is probed BEFORE that line is added). */
export function planVertexProbe(env: Record<string, string | undefined>, kind: ProbeKind): ProbePlan {
  const model =
    kind === "licence"
      ? (env.GEMINI_LICENCE_MODEL ?? "").trim() || DEFAULT_GEMINI_LICENCE_MODEL
      : (env.GEMINI_REVIEW_MODEL ?? "").trim() || DEFAULT_GEMINI_REVIEW_MODEL;
  const backend = vertexChecksBackend(env);
  if (!backend) return { ok: false, line: `vertex probe: no usable VERTEX_SERVICE_ACCOUNT_JSON_B64 in the env file · model=${model}` };
  return { ok: true, backend, model, location: backend.location };
}

/** The request the probe sends: the check's own shape, tiny. */
export function probeRequest(kind: ProbeKind, model: string): unknown {
  return kind === "licence"
    ? licenceRequestBody(PROBE_PNG_B64, "image/png", model)
    : reviewAiRequestBody(PROBE_REVIEW_TEXT, null, model);
}

/** The one line printed: step, status, model, location — nothing else from the answer. */
export function probeLine(result: GenerateResult, model: string, location: string): string {
  let step: "login" | "generateContent";
  let status: string;
  if (result.ok) {
    step = "generateContent";
    status = String(result.status);
  } else {
    step = result.stage === "login" ? "login" : "generateContent";
    const http = /^(?:vertex_login_)?http_(\d{3})$/.exec(result.detail);
    status = http ? http[1] : result.detail === "vertex_login" ? "network" : result.detail === "timeout" ? "timeout" : "network";
  }
  return `vertex probe: step=${step} status=${status} model=${model} location=${location}`;
}

/** 0 only when generateContent answered 2xx. */
export function probeExitCode(result: GenerateResult): number {
  return result.ok ? 0 : 1;
}
