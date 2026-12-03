/**
 * The AI pre-check adapter (decision ٢٠) — Gemini. Server-only.
 *
 * Privacy (decision ٢١):
 *   - the image is sent INLINE in the request (generateContent inlineData),
 *     never through a files API, so no copy is kept on the provider side to
 *     delete afterwards; the row records provider_copy = 'inline_not_stored';
 *   - the provider must not train on the data: an AI Studio key of a PAID
 *     (billing-enabled) project, or Google Cloud Vertex AI (batch l24, owner
 *     item ١٣: GEMINI_CHECKS_BACKEND=vertex, the service account the library
 *     embeddings already use — src/lib/ai/geminiChecks.ts). That is an
 *     owner/ops decision, and the reason the check also needs
 *     LAWYER_LICENCE_AI=on (providerConfig.ts).
 * Off (switch or backend missing) → 'skipped' → the photo goes to a human.
 * Any error (HTTP, login, network, the 25-second timeout, an answer that is
 * not the JSON asked for) → 'error' → the photo goes to a human.
 */

import { LICENCE_PROMPT, parseModelAnswer, type ExtractedLicence } from "./aiLicenceCheck.ts";
import { geminiGenerateContent, noThinkingFor, type GeminiChecksBackend } from "../ai/geminiChecks.ts";

export type GeminiOutcome =
  | { kind: "skipped" }
  | { kind: "read"; extracted: ExtractedLicence }
  | { kind: "error"; detail: string };

export const LICENCE_AI_TIMEOUT_MS = 25_000;

/** The generateContent body: the prompt and the photo inline, JSON only, temperature 0. */
export function licenceRequestBody(base64: string, mime: string, model: string) {
  return {
    contents: [
      {
        role: "user",
        parts: [{ text: LICENCE_PROMPT }, { inlineData: { mimeType: mime, data: base64 } }],
      },
    ],
    generationConfig: { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 400, ...noThinkingFor(model) },
  };
}

/** The provider's JSON body → the answer's text ("" when there is none). */
export function licenceAnswerText(body: unknown): string {
  const b = body as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> } | null;
  return b?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}

export async function readLicenceWithGemini(input: {
  enabled: boolean;
  backend: GeminiChecksBackend | null;
  model: string;
  bytes: ArrayBuffer;
  mime: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<GeminiOutcome> {
  if (!input.enabled || !input.backend) return { kind: "skipped" };
  const result = await geminiGenerateContent({
    backend: input.backend,
    model: input.model,
    request: licenceRequestBody(Buffer.from(input.bytes).toString("base64"), input.mime, input.model),
    timeoutMs: input.timeoutMs ?? LICENCE_AI_TIMEOUT_MS,
    fetchImpl: input.fetchImpl,
  });
  if (!result.ok) return { kind: "error", detail: result.detail };
  const extracted = parseModelAnswer(licenceAnswerText(result.body));
  return extracted ? { kind: "read", extracted } : { kind: "error", detail: "unparsable_answer" };
}
