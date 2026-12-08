/**
 * zernioWebhook.test.ts — the decision logic of POST /api/v1/webhooks/zernio
 * (handleZernioWebhook) with an in-memory store and a fake Zernio sender:
 * the secret and the signature first, dedupe before anything, status events
 * (the sign-up codes' own wamids are harmless), replies, opt-out, the
 * auto-reply and its placeholders.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/outreach/zernioWebhook.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  eventTime,
  handleZernioWebhook,
  normalizeSenderPhone,
  parseZernioEvent,
  rawForStorage,
  renderAutoReply,
  RAW_MAX_CHARS,
} from "./zernioWebhook.ts";
import type { DeliveryStatus, ReplyRow, WebhookContact, WebhookSettings, WebhookStore, ZernioWebhookDeps } from "./zernioWebhook.ts";
import type { ReplyKind } from "./replyClassify.ts";

const SECRET = "whsec_test_only_abcdef";
const sign = (raw: string) => createHmac("sha256", SECRET).update(raw, "utf8").digest("hex");

const SETTINGS: WebhookSettings = {
  video_url: "https://nezamy.sa/v/founder",
  brochure_url: "https://nezamy.sa/b/founder.pdf",
  auto_reply_text: "شكراً لاهتمامك أ. {name}.\nفيديو منصة نظامي: {video}\nالبروشور: {brochure}\nلأي استفسار يسعدنا تواصلك.",
  stop_reply_text: "تم إيقاف رسائل العرض، ولن تصلك منا رسائل تسويقية بعد الآن. شكراً لك.",
  stop_keywords: ["إيقاف", "ايقاف", "إيقاف العرض", "ايقاف العرض", "stop", "الغاء", "إلغاء"],
};

function contact(over: Partial<WebhookContact> = {}): WebhookContact {
  return { id: "c-1", full_name: "المحامي محمد عبدالله العتيبي", opted_out_at: null, zernio_conversation_id: "conv_1", ...over };
}

type StoreStep = "applyStatus" | "findContact" | "settings" | "latestMessageId" | "optOut" | "recordReply" | "setAutoReply" | "finishEvent" | "unreadMessageIds" | "stopLawyer30Offers";

class FakeStore implements WebhookStore {
  /** outreach_webhook_events: event id → state (review C2: "done" means done, not seen). */
  events = new Map<string, "processing" | "done">();
  recordFails = false;
  ourWamids = new Map<string, DeliveryStatus>();
  statusCalls: { wamid: string; status: DeliveryStatus; at: string; error: string | null }[] = [];
  contacts: Record<string, WebhookContact> = {};
  settingsRow: WebhookSettings | null = SETTINGS;
  optOuts: { id: string; source: string }[] = [];
  /** another delivery opted the contact out between findContact and optOut */
  optOutRaced = false;
  replies: (ReplyRow & { id: string })[] = [];
  /** outreach_record_reply's atomic reply_count + 1 (review M4) — only when it inserts the row */
  bumps: { id: string; kind: ReplyKind; conversationId: string | null }[] = [];
  /** each named step throws once (a transient database error) */
  failOnce = new Set<StoreStep>();
  /** profiles.phone → the accounts with that number */
  accountsByPhone: Record<string, string[]> = {};
  /** LAWYER30 redemptions: user id → followups_stopped_at */
  lawyer30: Record<string, string | null> = {};
  settingsReads = 0;

  private step(name: StoreStep) {
    if (this.failOnce.delete(name)) throw new Error(`${name}: 08006 connection lost (+966512345678)`);
  }
  async recordEvent(eventId: string) {
    if (this.recordFails) return "error" as const;
    const state = this.events.get(eventId);
    if (state === "done") return "duplicate" as const;
    if (state === "processing") return "busy" as const;
    this.events.set(eventId, "processing");
    return "new" as const;
  }
  async finishEvent(eventId: string) {
    this.step("finishEvent");
    this.events.set(eventId, "done");
  }
  async releaseEvent(eventId: string) {
    if (this.events.get(eventId) === "processing") this.events.delete(eventId);
  }
  async applyStatus(wamid: string, status: DeliveryStatus, at: string, error: string | null) {
    this.step("applyStatus");
    this.statusCalls.push({ wamid, status, at, error });
    if (!this.ourWamids.has(wamid)) return false;
    this.ourWamids.set(wamid, status);
    return true;
  }
  async findContact(phone: string | null, conversationId: string | null) {
    this.step("findContact");
    const found =
      (phone && this.contacts[phone]) ||
      (conversationId ? Object.values(this.contacts).find((c) => c.zernio_conversation_id === conversationId) : undefined);
    return found ? { ...found } : null; // a snapshot, as a database read is
  }
  async latestMessageId() {
    this.step("latestMessageId");
    return "m-1";
  }
  /** outreach_messages of a contact: wamid, status, sent_at */
  sentMessages: { contactId: string; wamid: string; status: DeliveryStatus; sentAt: string }[] = [];
  unreadAsked: { contactId: string; before: string }[] = [];
  async unreadMessageIds(contactId: string, before: string) {
    this.step("unreadMessageIds");
    this.unreadAsked.push({ contactId, before });
    return this.sentMessages
      .filter((m) => m.contactId === contactId && (m.status === "sent" || m.status === "delivered") && m.sentAt <= before)
      .map((m) => m.wamid);
  }
  async settings() {
    this.step("settings");
    this.settingsReads++;
    return this.settingsRow;
  }
  async stopLawyer30Offers(phone: string, at: string) {
    this.step("stopLawyer30Offers");
    let stamped = 0;
    for (const userId of this.accountsByPhone[phone] ?? []) {
      if (userId in this.lawyer30 && this.lawyer30[userId] === null) {
        this.lawyer30[userId] = at;
        stamped++;
      }
    }
    return stamped;
  }
  async optOut(contactId: string, source: "button" | "reply", at: string) {
    this.step("optOut");
    const c = Object.values(this.contacts).find((x) => x.id === contactId);
    if (this.optOutRaced && c) c.opted_out_at = c.opted_out_at ?? at;
    if (!c || c.opted_out_at) return false;
    c.opted_out_at = at;
    this.optOuts.push({ id: contactId, source });
    return true;
  }
  async recordReply(row: ReplyRow, conversationId: string | null) {
    this.step("recordReply");
    const existing = this.replies.find((r) => r.event_id === row.event_id);
    if (existing) {
      return { id: existing.id, autoReplyStatus: existing.auto_reply_status, autoReplyError: existing.auto_reply_error, created: false };
    }
    const id = `rep-${this.replies.length + 1}`;
    this.replies.push({ ...row, id });
    this.bumps.push({ id: row.contact_id, kind: row.kind, conversationId });
    return { id, autoReplyStatus: row.auto_reply_status, autoReplyError: row.auto_reply_error, created: true };
  }
  async setAutoReply(replyId: string, status: "sent" | "failed" | "skipped", error: string | null) {
    this.step("setAutoReply");
    const r = this.replies.find((x) => x.id === replyId);
    if (r && r.auto_reply_status === null) {
      r.auto_reply_status = status;
      r.auto_reply_error = error;
    }
  }
}

function harness(opts: { secret?: string | undefined; sendOk?: boolean; sendThrowsOnce?: boolean } = {}) {
  const store = new FakeStore();
  const sent: { conversationId: string; text: string }[] = [];
  const logs: string[] = [];
  let storeBuilt = 0;
  const deps: ZernioWebhookDeps = {
    secret: "secret" in opts ? opts.secret : SECRET,
    store: async () => {
      storeBuilt++;
      return store;
    },
    sendText: async (conversationId, text) => {
      if (opts.sendThrowsOnce) {
        opts.sendThrowsOnce = false;
        throw new Error("fetch failed"); // the process dies mid-send, nothing went out
      }
      sent.push({ conversationId, text });
      return opts.sendOk === false ? { ok: false as const, error: "http_422: window closed for +966512345678" } : { ok: true as const };
    },
    now: () => new Date("2026-12-07T12:00:00.000Z"),
    log: (m) => logs.push(m),
  };
  const deliver = (body: unknown, over: { signature?: string | null; eventIdHeader?: string | null; raw?: string } = {}) => {
    const raw = over.raw ?? JSON.stringify(body);
    return handleZernioWebhook(deps, {
      rawBody: raw,
      signature: over.signature === undefined ? sign(raw) : over.signature,
      eventIdHeader: over.eventIdHeader ?? null,
    });
  };
  return { store, sent, logs, deliver, storeBuilt: () => storeBuilt };
}

const received = (id: string, message: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id,
  event: "message.received",
  message: { id: `zm_${id}`, sender: { phoneNumber: "966512345678", name: "محمد" }, ...message },
  conversation: { id: "conv_1" },
  timestamp: "2026-12-07T11:59:00Z",
  ...extra,
});

// ─── the gate ────────────────────────────────────────────────────────────────

test("no secret → 503; a bad or missing signature → 401; the store is never built", async () => {
  const none = harness({ secret: undefined });
  assert.equal((await none.deliver({ id: "e1", event: "message.read" })).status, 503);
  assert.equal((await harness({ secret: "  " }).deliver({ id: "e1" })).status, 503);
  assert.equal(none.storeBuilt(), 0);

  const h = harness();
  const raw = JSON.stringify({ id: "e1", event: "message.received" });
  assert.equal((await h.deliver(null, { raw, signature: "0".repeat(64) })).status, 401, "forged");
  assert.equal((await h.deliver(null, { raw, signature: null })).status, 401, "missing");
  assert.equal((await h.deliver(null, { raw: raw.replace("e1", "e2"), signature: sign(raw) })).status, 401, "tampered body");
  assert.equal(h.storeBuilt(), 0);
  assert.equal(h.store.events.size, 0);
});

test("a signed body that is not JSON is acknowledged and ignored", async () => {
  const h = harness();
  const r = await h.deliver(null, { raw: "not json" });
  assert.deepEqual(r, { status: 200, body: { received: true, ignored: "bad_json" } });
  assert.equal(h.store.events.size, 0);
});

// ─── dedupe ──────────────────────────────────────────────────────────────────

test("a replayed event does nothing twice (no second reply, opt-out or stop message)", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  const ev = received("evt_stop", { text: "إيقاف العرض", metadata: { interactiveType: "button_reply", interactiveId: "إيقاف العرض" } });
  const first = await h.deliver(ev);
  assert.equal(first.status, 200);
  assert.equal(first.body.kind, "stop");
  const again = await h.deliver(ev);
  assert.deepEqual(again, { status: 200, body: { received: true, duplicate: true } });
  assert.equal(h.store.replies.length, 1);
  assert.equal(h.store.optOuts.length, 1);
  assert.equal(h.sent.length, 1);
  assert.equal(h.store.bumps.length, 1);
});

test("the event id: body id, else the header, else a hash of the raw body", () => {
  assert.equal(parseZernioEvent({ id: "evt_9" }, "hdr_1", "{}").eventId, "evt_9");
  assert.equal(parseZernioEvent({}, "hdr_1", "{}").eventId, "hdr_1");
  const a = parseZernioEvent({}, null, '{"x":1}').eventId;
  assert.ok(a.startsWith("sha256:"));
  assert.equal(parseZernioEvent({}, null, '{"x":1}').eventId, a, "the same raw body replays to the same id");
  assert.notEqual(parseZernioEvent({}, null, '{"x":2}').eventId, a);
});

test("when the dedupe row cannot be written → 503 and nothing is done", async () => {
  const h = harness();
  h.store.recordFails = true;
  h.store.contacts["+966512345678"] = contact();
  const r = await h.deliver(received("evt_x", { text: "إيقاف" }));
  assert.equal(r.status, 503);
  assert.equal(h.store.optOuts.length, 0);
  assert.equal(h.sent.length, 0);
});

// ─── statuses ────────────────────────────────────────────────────────────────

test("status events apply to our wamid, with the event's time", async () => {
  const h = harness();
  h.store.ourWamids.set("wamid.OURS", "sent");
  const r = await h.deliver({ id: "s1", event: "message.delivered", message: { id: "zm_1", platformMessageId: "wamid.OURS" }, statusAt: "2026-12-07T10:00:00Z" });
  assert.deepEqual(r, { status: 200, body: { received: true, status: "delivered", matched: true } });
  assert.deepEqual(h.store.statusCalls, [{ wamid: "wamid.OURS", status: "delivered", at: "2026-12-07T10:00:00.000Z", error: null }]);
  assert.equal(h.store.ourWamids.get("wamid.OURS"), "delivered");
});

test("a status for a wamid that is not ours (a sign-up code) is harmless", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  const r = await h.deliver({ id: "s2", event: "message.read", message: { id: "zm_otp", platformMessageId: "wamid.OTP" } });
  assert.deepEqual(r, { status: 200, body: { received: true, status: "read", matched: false } });
  assert.deepEqual(h.store.statusCalls.map((c) => c.wamid), ["wamid.OTP", "zm_otp"], "the wamid, then Zernio's own id");
  assert.equal(h.store.replies.length + h.store.optOuts.length + h.store.bumps.length + h.sent.length, 0);
});

test("a failed event carries its error, masked; Zernio's own id is tried when the wamid does not match", async () => {
  const h = harness();
  h.store.ourWamids.set("zm_7", "sent");
  await h.deliver({
    id: "s3",
    event: "message.failed",
    message: { id: "zm_7", platformMessageId: "wamid.unknown" },
    error: { code: 131026, title: "Message undeliverable", message: "+966512345678 is not on WhatsApp" },
  });
  assert.equal(h.store.statusCalls.length, 2);
  assert.equal(h.store.statusCalls[1].wamid, "zm_7");
  assert.equal(h.store.statusCalls[1].error, "131026 Message undeliverable +9665•••••678 is not on WhatsApp");
});

test("unknown events are acknowledged and ignored", async () => {
  const h = harness();
  const r = await h.deliver({ id: "u1", event: "conversation.updated" });
  assert.deepEqual(r, { status: 200, body: { received: true, ignored: "conversation.updated" } });
});

// ─── replies ─────────────────────────────────────────────────────────────────

test("a message from a number that is not a contact is ignored (only the dedupe row stays)", async () => {
  const h = harness();
  const r = await h.deliver(received("r0", { text: "مرحبا" }));
  assert.deepEqual(r, { status: 200, body: { received: true, contact: false } });
  assert.equal(h.store.events.size, 1);
  assert.equal(h.store.replies.length, 0);
});

// ─── «إيقاف العروض» stops the LAWYER30 follow-ups (followups_stopped_at) ──────

const TAP_OFFERS_STOP = { text: "إيقاف العروض", metadata: { interactiveType: "button_reply", interactiveId: "إيقاف العروض" } };

test("a LAWYER30 lawyer who is not an outreach contact taps «إيقاف العروض»: his redemption is stopped, nothing is sent", async () => {
  const h = harness();
  h.store.accountsByPhone["+966512345678"] = ["lawyer-1"];
  h.store.lawyer30["lawyer-1"] = null;
  const r = await h.deliver(received("l30a", TAP_OFFERS_STOP));
  assert.deepEqual(r, { status: 200, body: { received: true, contact: false, kind: "stop", lawyer30Stopped: 1 } });
  assert.equal(h.store.lawyer30["lawyer-1"], "2026-12-07T11:59:00.000Z", "the event's own time");
  assert.equal(h.store.replies.length + h.store.optOuts.length + h.sent.length, 0);
  assert.equal(h.store.events.get("l30a"), "done");
});

test("a typed «إيقاف» stops him too; any other message from a non-contact stops nothing", async () => {
  const h = harness();
  h.store.accountsByPhone["+966512345678"] = ["lawyer-1"];
  h.store.lawyer30["lawyer-1"] = null;
  assert.deepEqual((await h.deliver(received("l30b", { text: "مرحبا" }))).body, { received: true, contact: false });
  assert.equal(h.store.lawyer30["lawyer-1"], null);
  assert.equal((await h.deliver(received("l30c", { text: "إيقاف" }))).body.lawyer30Stopped, 1);
  assert.notEqual(h.store.lawyer30["lawyer-1"], null);
});

test("stopping twice keeps the first time; a replayed event is a duplicate", async () => {
  const h = harness();
  h.store.accountsByPhone["+966512345678"] = ["lawyer-1"];
  h.store.lawyer30["lawyer-1"] = "2026-12-01T08:00:00.000Z";
  const r = await h.deliver(received("l30d", TAP_OFFERS_STOP));
  assert.equal(r.body.lawyer30Stopped, 0);
  assert.equal(h.store.lawyer30["lawyer-1"], "2026-12-01T08:00:00.000Z");
  assert.deepEqual(await h.deliver(received("l30d", TAP_OFFERS_STOP)), { status: 200, body: { received: true, duplicate: true } });
});

test("every account on that number is stopped; a number with no account stops nothing", async () => {
  const h = harness();
  h.store.accountsByPhone["+966512345678"] = ["lawyer-1", "lawyer-2", "no-redemption"];
  h.store.lawyer30["lawyer-1"] = null;
  h.store.lawyer30["lawyer-2"] = null;
  assert.equal((await h.deliver(received("l30e", TAP_OFFERS_STOP))).body.lawyer30Stopped, 2);
  const other = harness();
  assert.deepEqual((await other.deliver(received("l30f", TAP_OFFERS_STOP))).body, { received: true, contact: false, kind: "stop", lawyer30Stopped: 0 });
});

test("an outreach contact who is also a LAWYER30 lawyer: opted out AND his redemption stopped", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  h.store.accountsByPhone["+966512345678"] = ["lawyer-1"];
  h.store.lawyer30["lawyer-1"] = null;
  const r = await h.deliver(received("l30g", TAP_OFFERS_STOP));
  assert.equal(r.body.kind, "stop");
  assert.equal(r.body.lawyer30Stopped, 1);
  assert.deepEqual(h.store.optOuts, [{ id: "c-1", source: "button" }]);
  assert.notEqual(h.store.lawyer30["lawyer-1"], null);
  // a non-stop reply from a contact never touches the redemption
  const h2 = harness();
  h2.store.contacts["+966512345678"] = contact();
  h2.store.accountsByPhone["+966512345678"] = ["lawyer-1"];
  h2.store.lawyer30["lawyer-1"] = null;
  const r2 = await h2.deliver(received("l30h", { text: "الفيديو والبروشور" }));
  assert.equal("lawyer30Stopped" in r2.body, false);
  assert.equal(h2.store.lawyer30["lawyer-1"], null);
});

test("a failed stop write → 503 and released; the retry stops him", async () => {
  const h = harness();
  h.store.accountsByPhone["+966512345678"] = ["lawyer-1"];
  h.store.lawyer30["lawyer-1"] = null;
  h.store.failOnce.add("stopLawyer30Offers");
  assert.deepEqual(await h.deliver(received("l30i", TAP_OFFERS_STOP)), { status: 503, body: { received: false, retry: true } });
  assert.equal(h.store.events.has("l30i"), false);
  assert.equal(h.store.lawyer30["lawyer-1"], null);
  assert.equal((await h.deliver(received("l30i", TAP_OFFERS_STOP))).body.lawyer30Stopped, 1);
});

test("a non-contact message with no readable number reads nothing more", async () => {
  const h = harness();
  const r = await h.deliver({ id: "l30j", event: "message.received", message: { id: "zm", text: "إيقاف العروض" }, conversation: { id: "conv_9" } });
  assert.deepEqual(r.body, { received: true, contact: false });
  assert.equal(h.store.settingsReads, 0);
});

test("stop by the button: opted out (button), the stop reply sent once, the reply recorded", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  const r = await h.deliver(received("r1", { text: "إيقاف العرض", metadata: { interactiveType: "button_reply", interactiveId: "إيقاف العرض" } }));
  assert.equal(r.body.kind, "stop");
  assert.deepEqual(h.store.optOuts, [{ id: "c-1", source: "button" }]);
  assert.deepEqual(h.sent, [{ conversationId: "conv_1", text: SETTINGS.stop_reply_text }]);
  const row = h.store.replies[0];
  assert.equal(row.kind, "stop");
  assert.equal(row.interactive_id, "إيقاف العرض");
  assert.equal(row.auto_reply_status, "sent");
  assert.equal(row.message_id, "m-1");
  assert.equal(row.event_id, "r1");
  assert.equal(row.received_at, "2026-12-07T11:59:00.000Z");
  assert.deepEqual(h.store.bumps, [{ id: "c-1", kind: "stop", conversationId: "conv_1" }]);
});

test("stop by typed text: source reply; an already opted-out contact gets no second stop message", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  await h.deliver(received("r2", { text: "  ايقاف  " }));
  assert.deepEqual(h.store.optOuts, [{ id: "c-1", source: "reply" }]);
  await h.deliver(received("r3", { text: "STOP" }));
  assert.equal(h.store.optOuts.length, 1);
  assert.equal(h.sent.length, 1);
  assert.equal(h.store.replies[1].auto_reply_status, "skipped");
  assert.equal(h.store.replies[1].auto_reply_error, "already_opted_out");
});

test("stop with no stop text set: opted out, nothing sent", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  h.store.settingsRow = { ...SETTINGS, stop_reply_text: null };
  await h.deliver(received("r4", { text: "إيقاف" }));
  assert.equal(h.store.optOuts.length, 1);
  assert.equal(h.sent.length, 0);
  assert.equal(h.store.replies[0].auto_reply_status, "skipped");
});

test("«إيقاف العرض» stops even if the settings row is missing (default keywords)", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  h.store.settingsRow = null;
  await h.deliver(received("r5", { text: "ايقاف" }));
  assert.equal(h.store.optOuts.length, 1);
});

test("video and brochure: the auto-reply with {name} {video} {brochure} filled", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  const r = await h.deliver(received("r6", { text: "الفيديو والبروشور", metadata: { interactiveId: "الفيديو والبروشور" } }));
  assert.equal(r.body.kind, "video_brochure");
  assert.equal(r.body.autoReply, "sent");
  assert.equal(
    h.sent[0].text,
    "شكراً لاهتمامك أ. محمد العتيبي.\nفيديو منصة نظامي: https://nezamy.sa/v/founder\nالبروشور: https://nezamy.sa/b/founder.pdf\nلأي استفسار يسعدنا تواصلك.",
  );
  assert.equal(h.store.optOuts.length, 0);
});

test("video and brochure: an empty link's line is dropped; no link → skipped, nothing sent", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact({ full_name: null });
  h.store.settingsRow = { ...SETTINGS, brochure_url: "" };
  await h.deliver(received("r7", { text: "الفيديو والبروشور" }));
  assert.equal(h.sent[0].text, "شكراً لاهتمامك أ. الزميل.\nفيديو منصة نظامي: https://nezamy.sa/v/founder\nلأي استفسار يسعدنا تواصلك.");

  h.store.settingsRow = { ...SETTINGS, video_url: null, brochure_url: null };
  await h.deliver(received("r8", { text: "الفيديو والبروشور" }));
  assert.equal(h.sent.length, 1, "no second send");
  assert.equal(h.store.replies[1].auto_reply_status, "skipped");
  assert.equal(h.store.replies[1].auto_reply_error, "no_links");
});

test("video and brochure from an opted-out contact: recorded, no auto-reply", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact({ opted_out_at: "2026-12-01T00:00:00Z" });
  await h.deliver(received("r9", { text: "الفيديو والبروشور" }));
  assert.equal(h.sent.length, 0);
  assert.equal(h.store.replies[0].auto_reply_status, "skipped");
  assert.equal(h.store.replies[0].auto_reply_error, "opted_out");
});

test("a failed auto-reply is recorded as failed, its error masked", async () => {
  const h = harness({ sendOk: false });
  h.store.contacts["+966512345678"] = contact();
  await h.deliver(received("r10", { text: "الفيديو والبروشور" }));
  assert.equal(h.store.replies[0].auto_reply_status, "failed");
  assert.equal(h.store.replies[0].auto_reply_error, "http_422: window closed for +9665•••••678");
  assert.ok(h.logs.every((l) => !l.includes("512345678")), "no whole number in the logs");
});

test("a call request and free text: recorded, no reply sent", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  await h.deliver(received("r11", { text: "تحديد موعد مكالمة" }));
  await h.deliver(received("r12", { text: "كم سعر الاشتراك؟" }));
  assert.deepEqual(h.store.replies.map((r) => [r.kind, r.auto_reply_status]), [["call_request", null], ["text", null]]);
  assert.equal(h.sent.length, 0);
});

test("no readable number: the contact is found by its conversation", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact({ zernio_conversation_id: "conv_77" });
  await h.deliver({ id: "r13", event: "message.received", message: { id: "zm", text: "شكرا", sender: { name: "x" } }, conversation: { id: "conv_77" } });
  assert.equal(h.store.replies.length, 1);
});

test("review C2: a failed write after the event row is a 503 (logged, masked), the event released, never a 200", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  h.store.failOnce.add("recordReply");
  const r = await h.deliver(received("r14", { text: "شكرا" }));
  assert.deepEqual(r, { status: 503, body: { received: false, retry: true } });
  assert.equal(h.store.events.has("r14"), false, "released: Zernio's retry re-enters");
  assert.ok(h.logs.some((l) => l.includes("+9665•••••678")));
  assert.ok(h.logs.every((l) => !l.includes("966512345678")));
  // the retry does the work, once
  const again = await h.deliver(received("r14", { text: "شكرا" }));
  assert.equal(again.status, 200);
  assert.equal(h.store.replies.length, 1);
  assert.equal(h.store.bumps.length, 1);
  assert.equal(h.store.events.get("r14"), "done");
});

test("review C2: a stop whose opt-out write fails → 503; the retry opts out and sends the stop reply once", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  h.store.failOnce.add("optOut");
  const ev = received("r20", { text: "إيقاف العرض", metadata: { interactiveId: "إيقاف العرض" } });
  const first = await h.deliver(ev);
  assert.equal(first.status, 503);
  assert.equal(h.store.contacts["+966512345678"].opted_out_at, null, "not yet opted out");
  assert.equal(h.sent.length, 0);
  assert.equal(h.store.replies.length, 1, "the reply row went in first");
  assert.equal(h.store.replies[0].auto_reply_status, null);

  const retry = await h.deliver(ev);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.kind, "stop");
  assert.deepEqual(h.store.optOuts, [{ id: "c-1", source: "button" }]);
  assert.equal(h.sent.length, 1, "the stop reply, once");
  assert.equal(h.store.replies.length, 1, "no second reply row (event_id is unique)");
  assert.equal(h.store.replies[0].auto_reply_status, "sent");
  assert.equal(h.store.bumps.length, 1, "reply_count + 1 once");

  const replay = await h.deliver(ev);
  assert.deepEqual(replay, { status: 200, body: { received: true, duplicate: true } }, "done means done");
  assert.equal(h.sent.length, 1);
});

test("review C2: when only the final 'done' mark fails, the retry finds the reply row's status set and sends nothing again", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  h.store.failOnce.add("finishEvent");
  const ev = received("r21", { text: "الفيديو والبروشور" });
  assert.equal((await h.deliver(ev)).status, 503);
  assert.equal(h.sent.length, 1);
  const retry = await h.deliver(ev);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.autoReply, "sent");
  assert.equal(h.sent.length, 1, "the auto-reply only while auto_reply_status is null");
  assert.equal(h.store.replies.length, 1);
  assert.equal(h.store.bumps.length, 1);
});

test("review C2: a failed auto-reply status write → 503; the settings or message read failing → 503, nothing sent", async () => {
  for (const step of ["settings", "latestMessageId", "findContact", "setAutoReply"] as const) {
    const h = harness();
    h.store.contacts["+966512345678"] = contact();
    h.store.failOnce.add(step);
    const r = await h.deliver(received(`r22_${step}`, { text: "الفيديو والبروشور" }));
    assert.equal(r.status, 503, step);
    assert.equal(h.store.events.has(`r22_${step}`), false, `${step}: released`);
    if (step !== "setAutoReply") assert.equal(h.sent.length, 0, `${step}: nothing sent before the failure`);
  }
});

test("review C2: a delivery of an event still being handled is a 503 (busy), not a duplicate", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  h.store.events.set("r23", "processing");
  const r = await h.deliver(received("r23", { text: "إيقاف" }));
  assert.deepEqual(r, { status: 503, body: { received: false, retry: true } });
  assert.equal(h.store.optOuts.length + h.store.replies.length + h.sent.length, 0);
  assert.equal(h.store.events.get("r23"), "processing", "the other delivery's row is left alone");
});

test("review C2: a stop whose contact was opted out meanwhile (the row just made, optOut false) sends no second stop reply", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  h.store.optOutRaced = true;
  const r = await h.deliver(received("r24", { text: "إيقاف" }));
  assert.equal(r.status, 200);
  assert.equal(h.sent.length, 0);
  assert.equal(h.store.replies[0].auto_reply_status, "skipped");
  assert.equal(h.store.replies[0].auto_reply_error, "already_opted_out");
});

test("review C2: cut off after the opt-out but before the stop reply — the retry still owes and sends it, once", async () => {
  const h = harness({ sendThrowsOnce: true });
  h.store.contacts["+966512345678"] = contact();
  const ev = received("r25", { text: "إيقاف" });
  assert.equal((await h.deliver(ev)).status, 503);
  assert.ok(h.store.contacts["+966512345678"].opted_out_at, "the opt-out landed");
  assert.equal(h.store.replies[0].auto_reply_status, null);
  const retry = await h.deliver(ev);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.autoReply, "sent");
  assert.deepEqual(h.sent, [{ conversationId: "conv_1", text: SETTINGS.stop_reply_text }]);
  assert.equal(h.store.optOuts.length, 1);
});

test("review M14: a status event whose write fails → 503 and released; the retry applies it", async () => {
  const h = harness();
  h.store.ourWamids.set("wamid.OURS", "sent");
  h.store.failOnce.add("applyStatus");
  const ev = { id: "s9", event: "message.read", message: { id: "zm_9", platformMessageId: "wamid.OURS" } };
  assert.deepEqual(await h.deliver(ev), { status: 503, body: { received: false, retry: true } });
  assert.equal(h.store.events.has("s9"), false);
  assert.equal(h.store.ourWamids.get("wamid.OURS"), "sent");
  const retry = await h.deliver(ev);
  assert.deepEqual(retry, { status: 200, body: { received: true, status: "read", matched: true } });
  assert.equal(h.store.events.get("s9"), "done");
});

test("review C2 / M4: the Supabase store — begin / finish / release by RPC, the reply row first with reply_count + 1 in SQL, reads that throw", () => {
  const src = readFileSync(new URL("./zernioWebhook.ts", import.meta.url), "utf8");
  const store = src.slice(src.indexOf("export function supabaseWebhookStore("));
  assert.ok(store.includes('.rpc("outreach_webhook_begin"'), "the event row as processing");
  assert.ok(store.includes('.rpc("outreach_record_reply"'), "the reply row first; reply_count + 1 in the same statement");
  assert.equal(store.includes('select("reply_count")'), false, "no read-then-write of reply_count (M4)");
  assert.equal(store.includes('from("outreach_replies").insert('), false);
  assert.ok(/\.update\(\{ state: "done" \}\)/.test(store));
  assert.ok(/\.delete\(\)\s*\.eq\("event_id", eventId\)\s*\.eq\("state", "processing"\)/.test(store), "release only an unfinished row");
  assert.ok(/\.is\("auto_reply_status", null\)/.test(store), "the auto-reply status set only while null");
  // «إيقاف العروض»: every account on the number, only redemptions not stopped yet; a failed read or write throws
  const stop = store.slice(store.indexOf("async stopLawyer30Offers("), store.indexOf("\n    },", store.indexOf("async stopLawyer30Offers(")));
  assert.ok(/from\("profiles"\)\s*\.select\("id"\)\s*\.eq\("phone", phone\)/.test(stop), "accounts by their stored number");
  assert.ok(/from\("library_trial_coupon_redemptions"\)\s*\.update\(\{ followups_stopped_at: at \}\)/.test(stop));
  assert.ok(/\.is\("followups_stopped_at", null\)/.test(stop), "the first stop's time is kept");
  assert.equal((stop.match(/throw new Error\(/g) ?? []).length >= 2, true, "both the read and the write throw on a database error");
  for (const read of ["async latestMessageId(", "async settings("]) {
    const body = store.slice(store.indexOf(read), store.indexOf("\n    },", store.indexOf(read)));
    assert.ok(/if \(error\) throw new Error\(/.test(body), `${read} throws on a database error (null only when the row is missing)`);
  }
});

test("a large event is stored trimmed (≤ 16 KB)", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  const long = "ن".repeat(RAW_MAX_CHARS + 10);
  await h.deliver(received("r15", { text: long }));
  const raw = h.store.replies[0].raw as { truncated?: boolean; message?: { text?: string } };
  assert.equal(raw.truncated, true);
  assert.equal(raw.message?.text?.length, 2000);
  assert.ok(JSON.stringify(raw).length < RAW_MAX_CHARS);
  assert.equal(h.store.replies[0].text?.length, 2000);
});

// ─── pure helpers ────────────────────────────────────────────────────────────

test("parseZernioEvent reads the documented fields and the likely variants", () => {
  const p = parseZernioEvent(
    {
      id: "e",
      event: "message.received",
      message: { id: "zm", platformMessageId: "wamid.in", text: { body: "مرحبا" }, sender: { id: "+966 51 234 5678" }, metadata: { buttonPayload: "P1" } },
      conversation: { id: 42 },
      timestamp: 1765108800,
    },
    null,
    "{}",
  );
  assert.equal(p.text, "مرحبا");
  assert.equal(p.interactiveId, "P1");
  assert.equal(p.senderPhone, "+966512345678");
  assert.equal(p.conversationId, "42");
  assert.equal(p.at, new Date(1765108800 * 1000).toISOString());
  assert.equal(p.status, null);
  const st = parseZernioEvent({ event: "message.status", message: { deliveryStatus: "played" } }, null, "{}");
  assert.equal(st.status, "read");
});

test("normalizeSenderPhone and eventTime", () => {
  for (const raw of ["966512345678", "+966512345678", "00966512345678", "0512345678", "512345678", "٠٥١٢٣٤٥٦٧٨", 966512345678]) {
    assert.equal(normalizeSenderPhone(raw), "+966512345678", String(raw));
  }
  for (const raw of ["0112345678", "+201001234567", "abc", null, ""]) assert.equal(normalizeSenderPhone(raw), null, String(raw));
  assert.equal(eventTime("2026-12-07T10:00:00Z"), "2026-12-07T10:00:00.000Z");
  assert.equal(eventTime(1765108800000), new Date(1765108800000).toISOString());
  assert.equal(eventTime("nope"), null);
  assert.equal(eventTime(undefined), null);
});

test("renderAutoReply: placeholders, dropped lines, no links → null", () => {
  const tpl = "أهلاً {name}\nالفيديو: {video}\nالبروشور: {brochure}\nمع التحية";
  assert.equal(renderAutoReply(tpl, { name: "سارة", video: "https://v", brochure: "https://b" }), "أهلاً سارة\nالفيديو: https://v\nالبروشور: https://b\nمع التحية");
  assert.equal(renderAutoReply(tpl, { name: "سارة", video: "", brochure: "https://b" }), "أهلاً سارة\nالبروشور: https://b\nمع التحية");
  assert.equal(renderAutoReply(tpl, { name: "سارة", video: " ", brochure: null }), null);
  assert.equal(renderAutoReply("روابطنا: {video} و {brochure}", { name: "x", video: "https://v", brochure: "" }), null, "the only line held an empty link");
});

test("rawForStorage keeps a small event whole", () => {
  const body = { id: "e", event: "message.received", message: { text: "hi" } };
  assert.equal(rawForStorage(body, JSON.stringify(body)), body);
});

// Owner's live test (2026-12-07): no message ever showed «قُرئت». WhatsApp
// sends no read receipt when the reader turned them off — but a reply means
// the message was read. A reply now marks the contact's earlier sent /
// delivered campaign messages read, at the reply's time.
test("a reply marks the contact's earlier campaign messages read; later ones and other contacts are left", async () => {
  const h = harness();
  h.store.contacts["+966512345678"] = contact();
  for (const w of ["wamid.A", "wamid.B", "wamid.LATER", "wamid.OTHER"]) h.store.ourWamids.set(w, "delivered");
  h.store.sentMessages = [
    { contactId: "c-1", wamid: "wamid.A", status: "delivered", sentAt: "2026-12-07T10:00:00.000Z" },
    { contactId: "c-1", wamid: "wamid.B", status: "sent", sentAt: "2026-12-07T11:00:00.000Z" },
    { contactId: "c-1", wamid: "wamid.LATER", status: "sent", sentAt: "2026-12-07T11:59:30.000Z" },
    { contactId: "c-2", wamid: "wamid.OTHER", status: "delivered", sentAt: "2026-12-07T10:00:00.000Z" },
  ];
  const r = await h.deliver(received("rr1", { text: "شكراً" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.readByReply, 2);
  assert.deepEqual(h.store.unreadAsked, [{ contactId: "c-1", before: "2026-12-07T11:59:00.000Z" }]);
  assert.deepEqual(h.store.statusCalls, [
    { wamid: "wamid.A", status: "read", at: "2026-12-07T11:59:00.000Z", error: null },
    { wamid: "wamid.B", status: "read", at: "2026-12-07T11:59:00.000Z", error: null },
  ]);
});

test("read-by-reply failing is logged, never a 503: the reply itself is handled", async () => {
  for (const step of ["unreadMessageIds", "applyStatus"] as const) {
    const h = harness();
    h.store.contacts["+966512345678"] = contact();
    h.store.ourWamids.set("wamid.A", "delivered");
    h.store.sentMessages = [{ contactId: "c-1", wamid: "wamid.A", status: "delivered", sentAt: "2026-12-07T10:00:00.000Z" }];
    h.store.failOnce.add(step);
    const r = await h.deliver(received(`rr2_${step}`, { text: "الفيديو والبروشور" }));
    assert.equal(r.status, 200, step);
    assert.equal(r.body.autoReply, "sent", step);
    assert.equal(h.store.events.get(`rr2_${step}`), "done", step);
    assert.ok(h.logs.some((l) => l.includes("read by reply") && !l.includes("966512345678")), `${step}: logged, phone masked`);
  }
});
