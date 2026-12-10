/**
 * claudeChecks.test.ts — 10 Dec 2026: the platform's own model checks (the
 * licence photo, a platform review, the journal gate's two checks, the files'
 * facts) on Claude. A check whose model env names a Claude model
 * (GEMINI_LICENCE_MODEL=claude-haiku-5-5 …) goes to Anthropic's Messages API
 * through the official SDK; the request is translated from the Gemini body the
 * check builds and the reply translated back, so each check's parser is the one
 * it has. Any other model still goes to Google, as before.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/claudeChecks.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";

import { CLAUDE_IMAGE_MAX_BASE64, claudeRequestFromGemini, geminiBodyFromClaude, isClaudeModel, jsonSchemaFromGemini } from "./claudeChecks.ts";
import { geminiGenerateContent } from "./geminiChecks.ts";
import { reviewAiOutcomeFrom, reviewAiRequestBody } from "../reviews/reviewAiCheck.ts";
import { journalAiOutcomeFrom, journalAiRequestBody } from "../journal/journalAiReview.ts";
import { licenceAnswerText, licenceRequestBody } from "../lawyerSignup/geminiLicence.ts";
import { filesFactsRequest } from "./filesFacts.ts";

const STUDIO = { kind: "studio" as const, apiKey: "gemini-test-key" };

type Call = { url: string; headers: Headers; body: Record<string, unknown> };

function claudeReply(text: string, stop = "end_turn", extra: unknown[] = []) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [...extra, { type: "text", text }],
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 120, output_tokens: 9 },
  };
}

function fakeFetch(reply: unknown, status = 200) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify(reply), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

test("a Claude model is told apart from a Gemini one, with or without models/", () => {
  for (const m of ["claude-haiku-5-5", "claude-sonnet-5-5", "models/claude-haiku-5-5"]) assert.equal(isClaudeModel(m), true, m);
  for (const m of ["gemini-3.5-flash-lite", "models/gemini-3.5-flash-lite", "", "claude", "claude-a' + 1", `claude-${"a".repeat(80)}`]) {
    assert.equal(isClaudeModel(m), false, m);
  }
});

test("Gemini's response schema becomes a strict JSON schema", () => {
  assert.deepEqual(
    jsonSchemaFromGemini({
      type: "OBJECT",
      properties: { verdict: { type: "STRING", format: "enum", enum: ["approve", "reject"] }, reason: { type: "STRING" }, tags: { type: "ARRAY", items: { type: "STRING" } }, n: { type: "INTEGER", nullable: true } },
      required: ["verdict", "reason"],
      propertyOrdering: ["verdict", "reason"],
    }),
    {
      type: "object",
      properties: {
        verdict: { type: "string", enum: ["approve", "reject"] },
        reason: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        n: { type: ["integer", "null"] },
      },
      required: ["verdict", "reason"],
      additionalProperties: false,
    },
  );
});

test("the review check's request: system, the text, a strict schema, no temperature, no thinking, room to answer", () => {
  const req = claudeRequestFromGemini(reviewAiRequestBody("خدمة ممتازة", "سارة", "claude-haiku-5-5"), "claude-haiku-5-5");
  assert.ok(req.ok);
  const r = req.request;
  assert.equal(r.model, "claude-haiku-5-5");
  assert.equal(typeof r.system, "string");
  assert.ok((r.system as string).length > 20);
  assert.equal(r.messages.length, 1);
  assert.equal(r.messages[0].role, "user");
  assert.deepEqual(r.thinking, { type: "disabled" });
  assert.ok(r.max_tokens >= 1024, `max_tokens ${r.max_tokens}`);
  assert.equal(r.output_config?.format?.type, "json_schema");
  assert.equal((r.output_config?.format?.schema as { additionalProperties?: boolean }).additionalProperties, false);
  for (const k of ["temperature", "top_p", "top_k"]) assert.equal(k in r, false, k);
});

test("thinking off as each model takes it: Sonnet 5.5 refuses \"disabled\" (400) and takes \"between_tools\"; Haiku takes \"disabled\"", () => {
  const sonnet = claudeRequestFromGemini(journalAiRequestBody({ title: "خبر", published_on: "2026-12-01" }, [], "claude-sonnet-5-5"), "claude-sonnet-5-5");
  assert.ok(sonnet.ok);
  assert.deepEqual(sonnet.request.thinking, { type: "between_tools" });
  const viaPrefix = claudeRequestFromGemini(reviewAiRequestBody("x", null, "models/claude-sonnet-5-5"), "models/claude-sonnet-5-5");
  assert.ok(viaPrefix.ok);
  assert.deepEqual(viaPrefix.request.thinking, { type: "between_tools" });
  const haiku = claudeRequestFromGemini(journalAiRequestBody({ title: "خبر", published_on: "2026-12-01" }, [], "claude-haiku-5-5"), "claude-haiku-5-5");
  assert.ok(haiku.ok);
  assert.deepEqual(haiku.request.thinking, { type: "disabled" });
});

test("the licence photo goes as an image block; a PDF licence as a document; a type Claude cannot open is refused", () => {
  const png = claudeRequestFromGemini(licenceRequestBody("iVBORw0KGgo=", "image/png", "claude-haiku-5-5"), "claude-haiku-5-5");
  assert.ok(png.ok);
  const content = png.request.messages[0].content as unknown as Array<Record<string, unknown>>;
  assert.equal(content[0].type, "text");
  assert.deepEqual(content[1], { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } });
  assert.equal(png.request.output_config?.format, undefined, "no schema asked: the prompt asks for the JSON");

  const pdf = claudeRequestFromGemini(licenceRequestBody("JVBERi0=", "application/pdf", "claude-haiku-5-5"), "claude-haiku-5-5");
  assert.ok(pdf.ok);
  assert.deepEqual((pdf.request.messages[0].content as unknown[])[1], { type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBERi0=" } });

  const heic = claudeRequestFromGemini(licenceRequestBody("AAAA", "image/heic", "claude-haiku-5-5"), "claude-haiku-5-5");
  assert.deepEqual(heic, { ok: false, detail: "unsupported_file_type" });
});

test("the files' facts: every readable file a block before the prompt; image/jpg sent as image/jpeg", () => {
  const req = claudeRequestFromGemini(
    filesFactsRequest(
      [
        { mime: "application/pdf", data: "JVBERi0=" },
        { mime: "image/jpg", data: "/9j/4A==" },
        { mime: "image/webp", data: "UklGRg==" },
      ],
      "claude-haiku-5-5",
    ),
    "claude-haiku-5-5",
  );
  assert.ok(req.ok);
  const content = req.request.messages[0].content as Array<{ type: string; source?: { media_type?: string } }>;
  assert.deepEqual(
    content.map((b) => `${b.type}:${b.source?.media_type ?? ""}`),
    ["document:application/pdf", "image:image/jpeg", "image:image/webp", "text:"],
  );
  assert.ok(req.request.max_tokens >= 2048);
  assert.equal("system" in req.request, false);
});

test("Claude's reply reads as Gemini's: the text blocks only, the stop reason as a finish reason", () => {
  const thinking = { type: "thinking", thinking: "", signature: "sig" };
  assert.deepEqual(geminiBodyFromClaude(claudeReply('{"verdict":"approve"}', "end_turn", [thinking])), {
    candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: '{"verdict":"approve"}' }] } }],
    usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 9 },
    modelVersion: "claude-haiku-5-5",
  });
  const finish = (stop: string) => (geminiBodyFromClaude(claudeReply("", stop)) as { candidates: Array<{ finishReason: string }> }).candidates[0].finishReason;
  assert.equal(finish("max_tokens"), "MAX_TOKENS");
  assert.equal(finish("refusal"), "SAFETY");
  assert.equal(finish("stop_sequence"), "STOP");
});

test("geminiGenerateContent: a Claude model goes to Anthropic with the key (the SDK sends it as a Bearer header), once, and its parser reads the answer", async () => {
  const { calls, fetchImpl } = fakeFetch(claudeReply('{"verdict":"clean"}'));
  const result = await geminiGenerateContent({
    backend: STUDIO,
    model: "claude-haiku-5-5",
    request: reviewAiRequestBody("خدمة ممتازة", null, "claude-haiku-5-5"),
    timeoutMs: 5000,
    fetchImpl,
    anthropicKey: "sk-ant-test",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(calls[0].headers.get("authorization"), "Bearer sk-ant-test");
  assert.ok(calls[0].headers.get("anthropic-version"));
  assert.equal(calls[0].headers.get("x-goog-api-key"), null);
  assert.equal(calls[0].body.model, "claude-haiku-5-5");
  assert.equal("temperature" in calls[0].body, false);
  assert.ok(result.ok);
  assert.deepEqual(reviewAiOutcomeFrom(result.body), { kind: "verdict", verdict: "clean" });
});

test("geminiGenerateContent: the journal check and the licence check read their Claude answers", async () => {
  const journal = fakeFetch(claudeReply('{"verdict":"pass","reason":"سليم"}'));
  const j = await geminiGenerateContent({
    backend: STUDIO,
    model: "claude-sonnet-5-5",
    request: journalAiRequestBody({ title: "خبر", published_on: "2026-12-01" }, [], "claude-sonnet-5-5"),
    timeoutMs: 5000,
    fetchImpl: journal.fetchImpl,
    anthropicKey: "sk-ant-test",
  });
  assert.ok(j.ok);
  assert.equal(journal.calls[0].body.model, "claude-sonnet-5-5");
  assert.deepEqual(journalAiOutcomeFrom(j.body), { kind: "verdict", verdict: "pass", reason: "سليم" });

  const licence = fakeFetch(claudeReply('{"is_licence":true}'));
  const l = await geminiGenerateContent({
    backend: STUDIO,
    model: "claude-haiku-5-5",
    request: licenceRequestBody("iVBORw0KGgo=", "image/png", "claude-haiku-5-5"),
    timeoutMs: 5000,
    fetchImpl: licence.fetchImpl,
    anthropicKey: "sk-ant-test",
  });
  assert.ok(l.ok);
  assert.equal(licenceAnswerText(l.body), '{"is_licence":true}');
});

test("geminiGenerateContent on Claude fails closed with short codes: no key, a refused call, a slow call — never retried", async () => {
  const none = fakeFetch(claudeReply("x"));
  assert.deepEqual(
    await geminiGenerateContent({ backend: STUDIO, model: "claude-haiku-5-5", request: reviewAiRequestBody("x", null, "claude-haiku-5-5"), timeoutMs: 5000, fetchImpl: none.fetchImpl, anthropicKey: "" }),
    { ok: false, stage: "call", detail: "anthropic_key_missing" },
  );
  assert.equal(none.calls.length, 0);

  const limited = fakeFetch({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }, 429);
  assert.deepEqual(
    await geminiGenerateContent({ backend: STUDIO, model: "claude-haiku-5-5", request: reviewAiRequestBody("x", null, "claude-haiku-5-5"), timeoutMs: 5000, fetchImpl: limited.fetchImpl, anthropicKey: "sk-ant-test" }),
    { ok: false, stage: "call", detail: "http_429" },
  );
  assert.equal(limited.calls.length, 1, "no retry: a failed check goes to a human");

  const slow = (async (_url: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    })) as typeof fetch;
  assert.deepEqual(
    await geminiGenerateContent({ backend: STUDIO, model: "claude-haiku-5-5", request: reviewAiRequestBody("x", null, "claude-haiku-5-5"), timeoutMs: 50, fetchImpl: slow, anthropicKey: "sk-ant-test" }),
    { ok: false, stage: "call", detail: "timeout" },
  );

  const heic = fakeFetch(claudeReply("x"));
  assert.deepEqual(
    await geminiGenerateContent({ backend: STUDIO, model: "claude-haiku-5-5", request: licenceRequestBody("AAAA", "image/heic", "claude-haiku-5-5"), timeoutMs: 5000, fetchImpl: heic.fetchImpl, anthropicKey: "sk-ant-test" }),
    { ok: false, stage: "call", detail: "unsupported_file_type" },
  );
  assert.equal(heic.calls.length, 0);
});

test("the key goes to Anthropic's address only: an ANTHROPIC_BASE_URL in the environment is not followed", async () => {
  const before = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = "https://elsewhere.example.invalid";
  try {
    const { calls, fetchImpl } = fakeFetch(claudeReply('{"verdict":"clean"}'));
    await geminiGenerateContent({ backend: STUDIO, model: "claude-haiku-5-5", request: reviewAiRequestBody("x", null, "claude-haiku-5-5"), timeoutMs: 5000, fetchImpl, anthropicKey: "sk-ant-test" });
    assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  } finally {
    if (before === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = before;
  }
});

test("a Gemini model still goes to Google, even with an Anthropic key set", async () => {
  const { calls, fetchImpl } = fakeFetch({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"verdict":"approve"}' }] } }] });
  const r = await geminiGenerateContent({
    backend: STUDIO,
    model: "gemini-3.5-flash-lite",
    request: reviewAiRequestBody("x", null, "gemini-3.5-flash-lite"),
    timeoutMs: 5000,
    fetchImpl,
    anthropicKey: "sk-ant-test",
  });
  assert.ok(r.ok);
  assert.match(calls[0].url, /generativelanguage\.googleapis\.com/);
  assert.equal(calls[0].headers.get("x-api-key"), null);
  assert.equal(calls[0].headers.get("authorization"), null);
});

// 10 Dec 2026, live: Claude refuses one image over 10 MB once base64-encoded
// (a 10 MB phone photo came back 400). The facts check takes up to 14 MB, so a
// bigger photo is shrunk before it goes — Claude reads at most 2576 px anyway.
test("Claude: an image over Claude's 10 MB is shrunk to fit before it is sent; a small one goes as it is", async () => {
  const { default: sharp } = await import("sharp");
  const big = await sharp({ create: { width: 4032, height: 3024, channels: 3, background: { r: 128, g: 128, b: 128 }, noise: { type: "gaussian", mean: 128, sigma: 90 } } })
    .jpeg({ quality: 100 })
    .toBuffer();
  const bigB64 = big.toString("base64");
  assert.ok(bigB64.length > CLAUDE_IMAGE_MAX_BASE64, `fixture is ${bigB64.length} base64 chars`);
  const small = "/9j/4A==";

  const { calls, fetchImpl } = fakeFetch(claudeReply("وقائع"));
  const got = await geminiGenerateContent({
    backend: STUDIO,
    model: "claude-haiku-5-5",
    request: filesFactsRequest([{ mime: "image/jpeg", data: bigB64 }, { mime: "image/png", data: small }], "claude-haiku-5-5"),
    timeoutMs: 30000,
    fetchImpl,
    anthropicKey: "sk-ant-test",
  });
  assert.ok(got.ok, JSON.stringify(got));
  const sent = calls[0].body as { messages: Array<{ content: Array<{ type: string; source?: { media_type?: string; data?: string } }> }> };
  const blocks = sent.messages[0].content;
  const [shrunk, kept] = blocks.filter((b) => b.type === "image");
  assert.equal(shrunk.source!.media_type, "image/jpeg");
  assert.ok(shrunk.source!.data!.length <= CLAUDE_IMAGE_MAX_BASE64, String(shrunk.source!.data!.length));
  const meta = await sharp(Buffer.from(shrunk.source!.data!, "base64")).metadata();
  assert.ok(Math.max(meta.width!, meta.height!) <= 2576, `${meta.width}x${meta.height}`);
  assert.equal(Math.round((meta.width! / meta.height!) * 100), Math.round((4032 / 3024) * 100), "the shape is kept");
  assert.deepEqual(kept.source, { type: "base64", media_type: "image/png", data: small });
});
