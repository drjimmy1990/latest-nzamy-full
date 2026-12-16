import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handleZernioWebhook } from "../outreach/zernioWebhook.ts";
import type { WebhookStore } from "../outreach/zernioWebhook.ts";
import { sendWhatsAppCode } from "./zernioWhatsApp.ts";
import { deliveryErrorCode, messageFingerprint } from "./signupDelivery.ts";

const id = "wamid.synthetic";
const send = (body: unknown, purpose: "signup" | "reset" = "signup") => sendWhatsAppCode({
  env: { ZERNIO_API_KEY: "test", ZERNIO_WHATSAPP_ACCOUNT_ID: "synthetic" },
  e164: "+966500000000", code: "123456", trackSignup: true, purpose,
  fetchImpl: async () => ({ ok: true, status: 201, json: async () => body }),
});

test("only an accepted signup with a message id carries a digest", async () => {
  const body = { data: { messageId: id } };
  const result = await send(body);
  assert.equal(result.fingerprint, messageFingerprint(id));
  assert.match(result.fingerprint!, /^[a-f0-9]{64}$/);
  assert.equal((await send(body, "reset")).fingerprint, undefined);
  assert.equal((await send({ ...body, success: false })).fingerprint, undefined);
  assert.equal((await send({ data: { conversationId: id } })).fingerprint, undefined);
});

test("no free text, recipients or message contents in delivery codes", () => {
  assert.equal(deliveryErrorCode({ error: "test 123456" }), null);
  assert.equal(deliveryErrorCode({ message: { deliveryError: { code: "131026" } } }), "131026");
  assert.equal(deliveryErrorCode({ error: { code: "+966500000000" } }), null);
});

test("signed unmatched failure matches the send, without recording campaign or unsigned events", async () => {
  const secret = "test-webhook-secret";
  const rawBody = JSON.stringify({ id: "event", event: "message.failed", message: { platformMessageId: id },
    error: { code: 131026, message: "private text" } });
  const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
  const rows: unknown[] = [];
  let campaign = false;
  const store = {
    recordEvent: async () => "new", finishEvent: async () => {},
    applyStatus: async () => campaign,
    recordReceipt: async (...args: unknown[]) => { rows.push(args); },
  } as unknown as WebhookStore;
  const run = (sig: string) => handleZernioWebhook({
    secret, store: async () => store, sendText: async () => ({ ok: true as const }),
  }, { rawBody, signature: sig, eventIdHeader: null });
  assert.equal((await run("wrong")).status, 401);
  campaign = true;
  assert.equal((await run(signature)).status, 200);
  assert.equal(rows.length, 0);
  campaign = false;
  assert.equal((await run(signature)).status, 200);
  assert.deepEqual(rows, [[(await send({ data: { messageId: id } })).fingerprint, "failed", "131026"]]);
});
