/**
 * route.test.ts — source pins on POST /api/v1/webhooks/zernio. The route
 * imports next/server and the Supabase client, so `node --test` cannot run
 * it; its decisions live in src/lib/outreach/zernioWebhook.ts (executed by
 * zernioWebhook.test.ts). This file pins the wiring: the RAW body reaches
 * the signature check, the secret and headers are the right ones, the
 * service client is built lazily (after the signature), each reply is capped
 * at 3 s, and the route has no staff gate or session read.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/webhooks/zernio/route.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const code = readFileSync(join(import.meta.dirname, "route.ts"), "utf8")
  .split(/\r?\n/)
  .filter((l) => !/^\s*(\*|\/\*|\/\/)/.test(l))
  .join("\n");

test("the raw body is read as text and handed to the handler unparsed", () => {
  assert.ok(code.includes("await request.text()"));
  assert.equal(code.includes("request.json("), false, "parsing first would break the HMAC over the raw body");
  assert.ok(code.includes("rawBody,"));
});

test("the secret, the signature and the event-id headers", () => {
  assert.ok(code.includes("secret: process.env.ZERNIO_WEBHOOK_SECRET"));
  assert.ok(code.includes('signature: request.headers.get("x-zernio-signature")'));
  assert.ok(code.includes('eventIdHeader: request.headers.get("x-zernio-event-id")'));
});

test("the service client is built only when the handler asks for it (after the signature)", () => {
  assert.ok(code.includes("store: async () => supabaseWebhookStore(await createServiceClient())"));
  assert.equal(code.split("createServiceClient(").length - 1, 1);
});

test("each reply to Zernio is capped at WEBHOOK_REPLY_TIMEOUT_MS (3 s)", () => {
  // capWebhookTimeout: ≤ WEBHOOK_REPLY_TIMEOUT_MS (zernioWebhook.test.ts); the text and the media alike
  assert.equal((code.match(/timeoutMs: capWebhookTimeout\(opts\?\.timeoutMs\)/g) ?? []).length, 2);
  assert.equal(/timeoutMs: (?!capWebhookTimeout)/.test(code), false, "no send without the cap");
});

test("not staff-gated, no session: the signature is the gate", () => {
  for (const gate of ["requireStaff(", "requireAdmin(", "assertRole(", "auth.getUser(", "requireApiUser("]) {
    assert.equal(code.includes(gate), false, gate);
  }
  assert.ok(code.includes("WEBHOOK_MAX_BYTES"), "an oversized body is refused before it is read");
});
