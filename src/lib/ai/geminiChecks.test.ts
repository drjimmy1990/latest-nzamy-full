/**
 * geminiChecks.test.ts — batch l24 «licence» (owner item ١٣): the one
 * generateContent call of the licence-photo check and the review check, on
 * AI Studio (key) or Vertex (service account, GEMINI_CHECKS_BACKEND=vertex).
 *
 * NEGATIVE CONTROLS (noted in the l24 report): select Vertex by the mere
 * presence of the service account → "the switch is explicit" fails; drop the
 * 401 forget → "a rejected Vertex token is dropped" fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/geminiChecks.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";

import { geminiGenerateContent, noThinkingFor, resolveGeminiChecksBackend, vertexChecksBackend } from "./geminiChecks.ts";
import { resetVertexTokenCache } from "./vertexAuth.ts";

function fakeServiceAccountB64(email: string): string {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return Buffer.from(
    JSON.stringify({
      type: "service_account",
      project_id: "demo-project",
      client_email: email,
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    }),
  ).toString("base64");
}

const SA = fakeServiceAccountB64("checks@demo-project.iam.gserviceaccount.com");
const ANSWER = { candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"ok":true}' }] } }] };

test("the switch is explicit: Vertex only with GEMINI_CHECKS_BACKEND=vertex, never by presence, never a fall back", () => {
  assert.equal(resolveGeminiChecksBackend({}), null);
  assert.equal(resolveGeminiChecksBackend({ VERTEX_SERVICE_ACCOUNT_JSON_B64: SA }), null, "the account alone is not a choice");
  assert.equal(
    resolveGeminiChecksBackend({ VERTEX_SERVICE_ACCOUNT_JSON_B64: SA, GRAPH_RAG_EMBEDDING_BACKEND: "vertex" }),
    null,
    "the library search's switch is not this one",
  );
  assert.equal(resolveGeminiChecksBackend({ GEMINI_EMBEDDING_API_KEY: "e" }), null, "the embeddings key is never used here");
  assert.deepEqual(resolveGeminiChecksBackend({ GEMINI_API_KEY: " k " }), { kind: "studio", apiKey: "k" });

  const v = resolveGeminiChecksBackend({ GEMINI_CHECKS_BACKEND: " Vertex ", VERTEX_SERVICE_ACCOUNT_JSON_B64: SA, GEMINI_API_KEY: "k" });
  assert.equal(v?.kind, "vertex", "the switch wins over a key");
  assert.equal(v?.kind === "vertex" && v.location, "global");
  assert.equal(v?.kind === "vertex" && v.projectId, "demo-project");
  assert.equal(
    resolveGeminiChecksBackend({ GEMINI_CHECKS_BACKEND: "vertex", VERTEX_SERVICE_ACCOUNT_JSON_B64: "bm90LWpzb24=", GEMINI_API_KEY: "k" }),
    null,
    "a broken account is off — no silent fall back to the key",
  );
  const regional = vertexChecksBackend({ VERTEX_SERVICE_ACCOUNT_JSON_B64: SA, VERTEX_LOCATION: "europe-west4", VERTEX_PROJECT_ID: "p2" });
  assert.equal(regional?.location, "europe-west4");
  assert.equal(regional?.projectId, "p2");
});

test("no thinking budget on 2.5 Flash / Flash-Lite only", () => {
  assert.deepEqual(noThinkingFor("gemini-2.5-flash"), { thinkingConfig: { thinkingBudget: 0 } });
  assert.deepEqual(noThinkingFor("gemini-2.5-flash-lite"), { thinkingConfig: { thinkingBudget: 0 } });
  assert.deepEqual(noThinkingFor("gemini-2.5-pro"), {});
});

test("AI Studio: the l23 call unchanged — key in the header, never in the URL; errors are short codes", async () => {
  let url = "";
  let init: RequestInit | undefined;
  const ok = await geminiGenerateContent({
    backend: { kind: "studio", apiKey: "k-test" },
    model: "gemini-2.5-flash",
    request: { a: 1 },
    timeoutMs: 1000,
    fetchImpl: (async (u: string, i: RequestInit) => {
      url = u;
      init = i;
      return new Response(JSON.stringify(ANSWER), { status: 200 });
    }) as unknown as typeof fetch,
  });
  assert.deepEqual(ok, { ok: true, status: 200, body: ANSWER });
  assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
  assert.equal((init?.headers as Record<string, string>)["x-goog-api-key"], "k-test");
  assert.equal(init?.body, '{"a":1}');
  const http = await geminiGenerateContent({
    backend: { kind: "studio", apiKey: "k" },
    model: "m",
    request: {},
    timeoutMs: 1000,
    fetchImpl: (async () => new Response('{"error":{"message":"detail with secrets"}}', { status: 403 })) as typeof fetch,
  });
  assert.deepEqual(http, { ok: false, stage: "call", detail: "http_403" });
});

test("Vertex: logs in with the service account, Bearer to the publisher model address, one shared login", async () => {
  resetVertexTokenCache();
  const calls: Array<{ url: string; auth?: string; body?: string }> = [];
  const fetchImpl = (async (u: string, i: RequestInit) => {
    if (u === "https://oauth2.googleapis.com/token") {
      calls.push({ url: u });
      return new Response(JSON.stringify({ access_token: "tok-1", expires_in: 3600 }), { status: 200 });
    }
    calls.push({ url: u, auth: (i.headers as Record<string, string>).Authorization, body: String(i.body) });
    return new Response(JSON.stringify(ANSWER), { status: 200 });
  }) as unknown as typeof fetch;
  const backend = resolveGeminiChecksBackend({ GEMINI_CHECKS_BACKEND: "vertex", VERTEX_SERVICE_ACCOUNT_JSON_B64: SA })!;
  const [a, b] = await Promise.all([
    geminiGenerateContent({ backend, model: "gemini-2.5-flash", request: { x: 1 }, timeoutMs: 5000, fetchImpl }),
    geminiGenerateContent({ backend, model: "gemini-2.5-flash", request: { x: 2 }, timeoutMs: 5000, fetchImpl }),
  ]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(calls.filter((c) => c.url.includes("oauth2")).length, 1, "one login for both");
  const call = calls.find((c) => c.url.includes("aiplatform"))!;
  assert.equal(
    call.url,
    "https://aiplatform.googleapis.com/v1/projects/demo-project/locations/global/publishers/google/models/gemini-2.5-flash:generateContent",
  );
  assert.equal(call.auth, "Bearer tok-1");
  assert.doesNotMatch(call.url, /key=|tok-1/);

  const regional = vertexChecksBackend({ VERTEX_SERVICE_ACCOUNT_JSON_B64: SA, VERTEX_LOCATION: "us-central1" })!;
  await geminiGenerateContent({ backend: regional, model: "gemini-2.5-flash", request: {}, timeoutMs: 5000, fetchImpl });
  assert.equal(
    calls.at(-1)?.url,
    "https://us-central1-aiplatform.googleapis.com/v1/projects/demo-project/locations/us-central1/publishers/google/models/gemini-2.5-flash:generateContent",
  );
  resetVertexTokenCache();
});

test("Vertex: a refused login, a rejected token, a slow login and a slow call all fail closed with short codes", async () => {
  resetVertexTokenCache();
  const backend = vertexChecksBackend({ VERTEX_SERVICE_ACCOUNT_JSON_B64: SA })!;

  const refused = await geminiGenerateContent({
    backend,
    model: "m",
    request: {},
    timeoutMs: 1000,
    fetchImpl: (async () => new Response('{"error_description":"secret"}', { status: 400 })) as typeof fetch,
  });
  assert.deepEqual(refused, { ok: false, stage: "login", detail: "vertex_login_http_400" });

  let logins = 0;
  let reject = true;
  const fetchImpl = (async (u: string) => {
    if (u.includes("oauth2")) {
      logins++;
      return new Response(JSON.stringify({ access_token: `tok-${logins}`, expires_in: 3600 }), { status: 200 });
    }
    if (reject) {
      reject = false;
      return new Response("{}", { status: 401 });
    }
    return new Response(JSON.stringify(ANSWER), { status: 200 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await geminiGenerateContent({ backend, model: "m", request: {}, timeoutMs: 1000, fetchImpl }), {
    ok: false,
    stage: "call",
    detail: "http_401",
  });
  const again = await geminiGenerateContent({ backend, model: "m", request: {}, timeoutMs: 1000, fetchImpl });
  assert.equal(again.ok, true);
  assert.equal(logins, 2, "a rejected Vertex token is dropped and the next call logs in again");

  resetVertexTokenCache();
  const hang = ((_u: string, i: RequestInit) =>
    new Promise((_resolve, rejectP) => i.signal?.addEventListener("abort", () => rejectP(i.signal?.reason)))) as unknown as typeof fetch;
  assert.deepEqual(await geminiGenerateContent({ backend, model: "m", request: {}, timeoutMs: 30, fetchImpl: hang }), {
    ok: false,
    stage: "login",
    detail: "timeout",
  });

  resetVertexTokenCache();
  const slowCall = (async (u: string, i: RequestInit) => {
    if (u.includes("oauth2")) return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }), { status: 200 });
    return new Promise((_resolve, rejectP) => i.signal?.addEventListener("abort", () => rejectP(i.signal?.reason)));
  }) as unknown as typeof fetch;
  assert.deepEqual(await geminiGenerateContent({ backend, model: "m", request: {}, timeoutMs: 40, fetchImpl: slowCall }), {
    ok: false,
    stage: "call",
    detail: "timeout",
  });

  const net = await geminiGenerateContent({
    backend,
    model: "m",
    request: {},
    timeoutMs: 1000,
    fetchImpl: (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch,
  });
  assert.equal(net.ok, false);
  assert.equal(!net.ok && net.detail, "network", "the token is cached; the call itself failed");
  resetVertexTokenCache();
});

test("l26: the header names the journal gate as the third check, its two model envs and its fail-closed rule", () => {
  const src = readFileSync(new URL("./geminiChecks.ts", import.meta.url), "utf8");
  const header = src.slice(0, src.indexOf("import {"));
  assert.ok(header.includes("journal/journalAiReview.ts"));
  assert.match(header, /GEMINI_JOURNAL_MODEL\b/);
  assert.match(header, /GEMINI_JOURNAL_MODEL_B/);
  assert.match(header, /journal item stays held/);
});
