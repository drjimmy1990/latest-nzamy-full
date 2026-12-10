/**
 * claudeChecks.ts — 10 Dec 2026: the platform's own model checks on Claude.
 *
 * The checks (the licence photo, a platform review, the journal gate's two
 * checks, the files' facts) build a Gemini generateContent body and read a
 * Gemini reply. When the check's model env names a Claude model
 * (GEMINI_LICENCE_MODEL / GEMINI_FACTS_MODEL / GEMINI_REVIEW_MODEL /
 * GEMINI_JOURNAL_MODEL / GEMINI_JOURNAL_MODEL_B = claude-haiku-5-5 …),
 * geminiGenerateContent sends the call here instead: the body is translated
 * to a Messages request, sent with the official SDK and ANTHROPIC_API_KEY,
 * and the reply translated back, so every check keeps its own parser.
 * Setting the env back to a Gemini model is the rollback.
 *
 * The request (Claude Haiku / Sonnet 5.5): no temperature (a non-default one
 * is refused), thinking off (a one-word classification or a short extraction;
 * thinking would count against max_tokens and could end before the answer),
 * room to answer, the schema as a strict JSON schema when the check asks for
 * one. No retries: a check that fails goes to a human. Every failure is a
 * fixed short code, never a message, a body or a key.
 */

import Anthropic, { APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import type { MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/messages/messages";

const CLAUDE_MODEL = /^claude-[0-9a-z.-]+$/;
const ANTHROPIC_API_BASE = "https://api.anthropic.com";

/** "claude-haiku-5-5" (or "models/claude-haiku-5-5") → true; a Gemini name → false. */
export function isClaudeModel(model: string): boolean {
  const m = String(model ?? "").replace(/^models\//, "");
  return m.length <= 80 && CLAUDE_MODEL.test(m);
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** Room for the answer on top of what the Gemini body allowed (Claude counts the same text as more tokens). */
const ANSWER_ROOM = 1024;

type GeminiSchema = Record<string, unknown>;

/** Gemini's OpenAPI-subset response schema → a strict JSON schema for output_config.format. */
export function jsonSchemaFromGemini(schema: GeminiSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const type = typeof schema.type === "string" ? schema.type.toLowerCase() : undefined;
  if (type) out.type = schema.nullable === true ? [type, "null"] : type;
  if (typeof schema.description === "string") out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum;
  if (schema.items && typeof schema.items === "object") out.items = jsonSchemaFromGemini(schema.items as GeminiSchema);
  if (schema.properties && typeof schema.properties === "object") {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties as Record<string, GeminiSchema>).map(([k, v]) => [k, jsonSchemaFromGemini(v)]),
    );
    if (Array.isArray(schema.required)) out.required = schema.required;
    out.additionalProperties = false;
  }
  return out;
}

type Part = { text?: unknown; inlineData?: { mimeType?: unknown; data?: unknown }; inline_data?: { mime_type?: unknown; data?: unknown } };
type Block = MessageCreateParamsNonStreaming["messages"][number]["content"];
type ContentBlock = Exclude<Block, string>[number];

function blockOf(part: Part): ContentBlock | null | "unsupported" {
  if (typeof part.text === "string") return { type: "text", text: part.text };
  const inline = part.inlineData ?? (part.inline_data ? { mimeType: part.inline_data.mime_type, data: part.inline_data.data } : null);
  if (!inline) return null;
  const given = String(inline.mimeType ?? "").toLowerCase().split(";")[0].trim();
  const mime = given === "image/jpg" ? "image/jpeg" : given;
  const data = String(inline.data ?? "");
  if (mime === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
  if (IMAGE_TYPES.has(mime)) {
    return { type: "image", source: { type: "base64", media_type: mime as "image/jpeg" | "image/png" | "image/webp" | "image/gif", data } };
  }
  if (mime.startsWith("text/")) return { type: "document", source: { type: "text", media_type: "text/plain", data: Buffer.from(data, "base64").toString("utf8") } };
  return "unsupported";
}

/**
 * Thinking off, as each model takes it: Claude Sonnet 5.5 refuses {type:"disabled"} with a 400
 * and turns thinking off with {type:"between_tools"} (no tools here, so it does not think);
 * every other model refuses "between_tools" and takes "disabled" (proven live 2026-12-10).
 */
export function thinkingOffFor(model: string): MessageCreateParamsNonStreaming["thinking"] {
  return model.replace(/^models\//, "") === "claude-sonnet-5-5" ? { type: "between_tools" } : { type: "disabled" };
}

export type ClaudeRequest = { ok: true; request: MessageCreateParamsNonStreaming } | { ok: false; detail: "unsupported_file_type" | "empty_request" };

/** One check's Gemini generateContent body → the Messages request. */
export function claudeRequestFromGemini(body: unknown, model: string): ClaudeRequest {
  const b = (body ?? {}) as {
    systemInstruction?: { parts?: Part[] };
    contents?: Array<{ role?: string; parts?: Part[] }>;
    generationConfig?: { maxOutputTokens?: number; responseSchema?: GeminiSchema };
  };
  const system = (b.systemInstruction?.parts ?? []).map((p) => (typeof p.text === "string" ? p.text : "")).join("\n").trim();
  const messages: MessageCreateParamsNonStreaming["messages"] = [];
  for (const c of b.contents ?? []) {
    const content: ContentBlock[] = [];
    for (const p of c.parts ?? []) {
      const block = blockOf(p);
      if (block === "unsupported") return { ok: false, detail: "unsupported_file_type" };
      if (block) content.push(block);
    }
    if (content.length) messages.push({ role: c.role === "model" ? "assistant" : "user", content });
  }
  if (!messages.length) return { ok: false, detail: "empty_request" };
  const asked = Number(b.generationConfig?.maxOutputTokens);
  const request: MessageCreateParamsNonStreaming = {
    model: model.replace(/^models\//, ""),
    max_tokens: (Number.isFinite(asked) && asked > 0 ? Math.round(asked) : 1024) + ANSWER_ROOM,
    thinking: thinkingOffFor(model),
    messages,
    ...(system ? { system } : {}),
    ...(b.generationConfig?.responseSchema ? { output_config: { format: { type: "json_schema" as const, schema: jsonSchemaFromGemini(b.generationConfig.responseSchema) } } } : {}),
  };
  return { ok: true, request };
}

const FINISH: Record<string, string> = { end_turn: "STOP", stop_sequence: "STOP", max_tokens: "MAX_TOKENS", refusal: "SAFETY" };

/** Claude's reply → the Gemini body the checks read: the text blocks only, the stop reason as a finish reason. */
export function geminiBodyFromClaude(reply: unknown): unknown {
  const r = (reply ?? {}) as { content?: Array<{ type?: string; text?: unknown }>; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number }; model?: string };
  const text = (r.content ?? []).filter((b) => b && b.type === "text" && typeof b.text === "string").map((b) => b.text as string).join("");
  return {
    candidates: [{ finishReason: FINISH[r.stop_reason ?? ""] ?? "OTHER", content: { role: "model", parts: [{ text }] } }],
    usageMetadata: { promptTokenCount: r.usage?.input_tokens ?? 0, candidatesTokenCount: r.usage?.output_tokens ?? 0 },
    modelVersion: r.model ?? "",
  };
}

export type ClaudeCallResult = { ok: true; status: number; body: unknown } | { ok: false; stage: "call"; detail: string };

/** Claude refuses one image over 10 MB once base64-encoded (seen live, 10 Dec 2026). */
export const CLAUDE_IMAGE_MAX_BASE64 = 10 * 1024 * 1024;
/** Claude reads an image at 2576 px on its long edge at most, so a photo shrunk to it loses nothing Claude would see. */
const CLAUDE_IMAGE_LONG_EDGE = 2576;

/**
 * Shrinks, in place, each image too big for Claude (a facts check takes up to 14 MB).
 * False when one cannot be made to fit or cannot be decoded. sharp loads only then.
 */
async function fitImagesForClaude(request: MessageCreateParamsNonStreaming): Promise<boolean> {
  for (const message of request.messages) {
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type !== "image" || block.source.type !== "base64" || block.source.data.length <= CLAUDE_IMAGE_MAX_BASE64) continue;
      try {
        const { default: sharp } = await import("sharp");
        const original = Buffer.from(block.source.data, "base64");
        let data = "";
        for (const quality of [85, 70]) {
          const out = await sharp(original)
            .rotate()
            .resize({ width: CLAUDE_IMAGE_LONG_EDGE, height: CLAUDE_IMAGE_LONG_EDGE, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality })
            .toBuffer();
          data = out.toString("base64");
          if (data.length <= CLAUDE_IMAGE_MAX_BASE64) break;
        }
        if (data.length > CLAUDE_IMAGE_MAX_BASE64) return false;
        block.source = { type: "base64", media_type: "image/jpeg", data };
      } catch {
        return false;
      }
    }
  }
  return true;
}

/** One Messages call for one check, inside one time budget, never retried. */
export async function claudeGenerateContent(input: {
  model: string;
  request: unknown;
  timeoutMs: number;
  apiKey: string | undefined;
  fetchImpl?: typeof fetch;
}): Promise<ClaudeCallResult> {
  const apiKey = (input.apiKey ?? "").trim();
  if (!apiKey) return { ok: false, stage: "call", detail: "anthropic_key_missing" };
  const translated = claudeRequestFromGemini(input.request, input.model);
  if (!translated.ok) return { ok: false, stage: "call", detail: translated.detail };
  if (!(await fitImagesForClaude(translated.request))) return { ok: false, stage: "call", detail: "image_too_large" };
  // The address is fixed: an ANTHROPIC_BASE_URL in the environment would otherwise receive the key.
  const client = new Anthropic({
    apiKey,
    baseURL: ANTHROPIC_API_BASE,
    maxRetries: 0,
    timeout: input.timeoutMs,
    ...(input.fetchImpl ? { fetch: input.fetchImpl } : {}),
  });
  try {
    const reply = await client.messages.create(translated.request);
    return { ok: true, status: 200, body: geminiBodyFromClaude(reply) };
  } catch (err) {
    if (err instanceof APIConnectionTimeoutError || err instanceof APIUserAbortError) return { ok: false, stage: "call", detail: "timeout" };
    if (err instanceof APIError && typeof err.status === "number") return { ok: false, stage: "call", detail: `http_${err.status}` };
    const name = err instanceof Error ? err.name : "";
    return { ok: false, stage: "call", detail: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
  }
}
