/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07): what POST
 * /api/v1/webhooks/zernio does with one Zernio delivery. The route reads the
 * raw body and calls handleZernioWebhook with the real store (the service
 * client) and Zernio sender; the tests drive it with fakes.
 *
 *   1. ZERNIO_WEBHOOK_SECRET unset → 503 (Zernio retries until it is set).
 *      X-Zernio-Signature checked on the RAW body before anything is parsed
 *      or read → 401 when wrong.
 *   2. The event id (body `id`, else the X-Zernio-Event-Id header, else a
 *      hash of the raw body) opens a row in outreach_webhook_events as
 *      `processing` (outreach_webhook_begin). Review C2: the row means DONE,
 *      not seen —
 *        done        → 200 {duplicate: true}, nothing done twice;
 *        processing  → 503 (another delivery of it is running; a row left
 *                      processing for 60 s is taken over);
 *        any failure → 503: Zernio retries.
 *      Every side effect is idempotent (below). When all of them succeed the
 *      row is marked done and the answer is 200. When ANY of them throws, the
 *      row is released (deleted while still processing) and the answer is
 *      503, so the retry re-enters — never a 200 after a failed write.
 *      Errors are logged with numbers masked.
 *   3. message.sent / .delivered / .read / .failed → outreach_apply_status on
 *      message.platformMessageId (the wamid), then on message.id if that did
 *      not match. A wamid that is not ours (the sign-up codes share the
 *      number) matches nothing and changes nothing. A failed write → 503
 *      (review M14).
 *   4. message.received from a number that is an outreach contact (or, with
 *      no readable number, from that contact's conversation) → classifyReply
 *      → the outreach_replies row FIRST (outreach_record_reply: unique on
 *      event_id, so a retry finds the same row; it adds reply_count + 1 and
 *      the contact's reply fields in the same statement, only when it inserts
 *      — review M4). Any other sender: ignored (only the event row stays).
 *        stop            → opted out (source `button` when the tap carried an
 *                          interactiveId, else `reply`) — every attempt, it is
 *                          idempotent; the stop reply (settings.stop_reply_text)
 *                          is sent only while the row's auto_reply_status is
 *                          null, and not when this row was just made and the
 *                          contact was already opted out.
 *        video_brochure  → the auto-reply when a video or brochure link is
 *                          set and the contact is not opted out; a line whose
 *                          link is empty is dropped; no link → `skipped`. Sent
 *                          only while the row's auto_reply_status is null.
 *      After a send the status is set (only while still null).
 *   4b. «إيقاف العروض» on the LAWYER30 follow-up templates (owner file 02,
 *      stop_button_text; the in-app follow-ups, the free-memo popup and the
 *      day-3 WhatsApp all skip a redemption whose followups_stopped_at is
 *      set). The lawyers who get those templates are platform accounts, not
 *      outreach contacts, so before 2026-12-08 their tap matched no contact
 *      and was dropped. Now any stop (the same classifyReply, the same stop
 *      words) from a readable number — contact or not — also stamps
 *      followups_stopped_at on the LAWYER30 redemptions of every account
 *      whose profiles.phone is that number, only where it is still null
 *      (idempotent; the first stop's time is kept). A non-contact gets no
 *      reply and no outreach_replies row (that table is per contact); the
 *      result carries lawyer30Stopped (rows stamped). A failed read or write
 *      throws → 503, Zernio retries. A non-contact without a readable number
 *      is ignored as before, with no further read.
 *   5. Each Zernio call is capped at 3 s (Zernio wants an answer in 5 s).
 *
 * Payload fields are read defensively (Zernio documents them only in part):
 * see parseZernioEvent.
 *
 * Relative imports only (type-only for Supabase), so `node --test` loads it.
 */

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { eventTime, greetingName, maskPhone, maskPhonesInText, verifyZernioSignature } from "./zernioOutreach.ts";

export { eventTime };
import { classifyReply } from "./replyClassify.ts";
import type { ReplyKind } from "./replyClassify.ts";

export const WEBHOOK_MAX_BYTES = 256 * 1024;
export const RAW_MAX_CHARS = 16 * 1024;
export const DEFAULT_GREETING = "الزميل";
/** The migration's defaults, used only when the settings row cannot be read. */
export const DEFAULT_STOP_KEYWORDS = ["إيقاف", "ايقاف", "إيقاف العرض", "ايقاف العرض", "stop", "الغاء", "إلغاء"];
export const DEFAULT_AUTO_REPLY_TEXT =
  "شكراً لاهتمامك أ. {name}.\nفيديو منصة نظامي: {video}\nالبروشور: {brochure}\nلأي استفسار يسعدنا تواصلك.";

export type DeliveryStatus = "sent" | "delivered" | "read" | "failed";

export type ParsedZernioEvent = {
  eventId: string;
  event: string;
  /** message.platformMessageId — the wamid our send got back. */
  wamid: string | null;
  /** message.id — Zernio's own id (tried when the wamid matches nothing). */
  zernioMessageId: string | null;
  /** The status a status event carries, or null. */
  status: DeliveryStatus | null;
  text: string | null;
  interactiveId: string | null;
  /** The sender as +9665XXXXXXXX, or null. */
  senderPhone: string | null;
  conversationId: string | null;
  /** ISO time of the event (statusAt / timestamp), or null. */
  at: string | null;
  /** A failed event's error, masked, ≤ 300 characters. */
  error: string | null;
};

type Json = Record<string, unknown>;
const asObj = (x: unknown): Json | null => (x !== null && typeof x === "object" && !Array.isArray(x) ? (x as Json) : null);
const asStr = (x: unknown): string | null => (typeof x === "string" && x.trim() !== "" ? x.trim() : null);
const asId = (x: unknown): string | null => asStr(x) ?? (typeof x === "number" && Number.isFinite(x) ? String(x) : null);

/**
 * Any spelling of a Saudi mobile Zernio may use (9665…, +9665…, 009665…,
 * 05…, Arabic-Indic digits) → +9665XXXXXXXX, else null. (The importer has
 * its own normalizer in contactImport.ts; this one only reads Zernio's
 * participant numbers and keeps this module loadable on its own.)
 */
export function normalizeSenderPhone(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  let d = String(raw)
    .replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
    .replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("966")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^5\d{8}$/.test(d) ? `+966${d}` : null;
}

const STATUS_EVENTS: Record<string, DeliveryStatus> = {
  "message.sent": "sent",
  "message.delivered": "delivered",
  "message.read": "read",
  "message.failed": "failed",
};
const STATUS_WORDS: Record<string, DeliveryStatus> = { sent: "sent", delivered: "delivered", read: "read", played: "read", failed: "failed" };

function errorText(e: unknown): string | null {
  const s = asStr(e);
  if (s) return maskPhonesInText(s).slice(0, 300);
  const o = asObj(e);
  if (!o) return null;
  const text = [asId(o.code), asStr(o.title), asStr(o.message)].filter(Boolean).join(" ");
  return text ? maskPhonesInText(text).slice(0, 300) : null;
}

/**
 * The fields this feature uses, read defensively:
 *   event         body.event (or body.type)
 *   wamid         message.platformMessageId (or message.wamid)
 *   text          message.text (a string, or an object's .body / .text),
 *                 else metadata.interactiveTitle / buttonText / title
 *   interactiveId message.metadata.interactiveId (or buttonPayload / payload),
 *                 or message.interactiveId
 *   sender        message.sender.phoneNumber / .phone / .id, message.from,
 *                 body.contact.phoneNumber, conversation.participantId /
 *                 participantPhone / participant.phoneNumber
 *   conversation  body.conversation.id (or message.conversationId / body.conversationId)
 *   time          body.statusAt, body.timestamp, message.timestamp / sentAt
 *   error         body.error {code,title,message}, message.error / deliveryError
 */
export function parseZernioEvent(body: unknown, headerEventId: string | null, rawBody: string): ParsedZernioEvent {
  const b = asObj(body) ?? {};
  const m = asObj(b.message) ?? {};
  const meta = asObj(m.metadata) ?? {};
  const sender = asObj(m.sender) ?? {};
  const conv = asObj(b.conversation) ?? {};
  const contact = asObj(b.contact) ?? {};
  const participant = asObj(conv.participant) ?? {};

  const event = (asStr(b.event) ?? asStr(b.type) ?? "").toLowerCase();
  const eventId =
    asId(b.id) ??
    asStr(headerEventId) ??
    `sha256:${createHash("sha256").update(rawBody, "utf8").digest("hex")}`;

  let status: DeliveryStatus | null = STATUS_EVENTS[event] ?? null;
  if (!status && (event === "message.status" || event === "message.updated")) {
    status = STATUS_WORDS[String(m.deliveryStatus ?? m.status ?? b.status ?? "").toLowerCase()] ?? null;
  }

  const textObj = asObj(m.text);
  const text =
    asStr(m.text) ??
    asStr(textObj?.body) ??
    asStr(textObj?.text) ??
    asStr(meta.interactiveTitle) ??
    asStr(meta.buttonText) ??
    asStr(meta.title) ??
    null;
  const interactiveId = asStr(meta.interactiveId) ?? asStr(meta.buttonPayload) ?? asStr(meta.payload) ?? asStr(m.interactiveId);

  const senderPhone =
    [sender.phoneNumber, sender.phone, sender.id, m.from, contact.phoneNumber, conv.participantId, conv.participantPhone, participant.phoneNumber]
      .map(normalizeSenderPhone)
      .find((p): p is string => p !== null) ?? null;

  return {
    eventId: eventId.slice(0, 200),
    event,
    wamid: asStr(m.platformMessageId) ?? asStr(m.wamid),
    zernioMessageId: asId(m.id),
    status,
    text: text ? text.slice(0, 4000) : null,
    interactiveId: interactiveId ? interactiveId.slice(0, 200) : null,
    senderPhone,
    conversationId: asId(conv.id) ?? asStr(m.conversationId) ?? asStr(b.conversationId),
    at: eventTime(b.statusAt) ?? eventTime(b.timestamp) ?? eventTime(m.timestamp) ?? eventTime(m.sentAt),
    error: errorText(b.error) ?? errorText(m.error) ?? errorText(m.deliveryError),
  };
}

/**
 * The auto-reply text: {name}, {video}, {brochure} filled; a line holding
 * the placeholder of an empty link is dropped. No link at all → null (no
 * auto-reply is sent).
 */
export function renderAutoReply(
  template: string | null | undefined,
  v: { name: string; video: string | null | undefined; brochure: string | null | undefined },
): string | null {
  const video = (v.video ?? "").trim();
  const brochure = (v.brochure ?? "").trim();
  if (!video && !brochure) return null;
  const lines = String(template ?? "")
    .split(/\r?\n/)
    .filter((line) => !(line.includes("{video}") && !video) && !(line.includes("{brochure}") && !brochure));
  const text = lines
    .join("\n")
    .split("{name}").join(v.name)
    .split("{video}").join(video)
    .split("{brochure}").join(brochure)
    .trim();
  return text || null;
}

/** The raw event for outreach_replies.raw: the parsed body when it is ≤ 16 KB, else a trimmed copy. */
export function rawForStorage(body: unknown, rawBody: string): unknown {
  if (rawBody.length <= RAW_MAX_CHARS) return body;
  const b = asObj(body) ?? {};
  const m = asObj(b.message) ?? {};
  return {
    truncated: true,
    id: b.id ?? null,
    event: b.event ?? null,
    timestamp: b.timestamp ?? null,
    message: {
      id: m.id ?? null,
      platformMessageId: m.platformMessageId ?? null,
      text: typeof m.text === "string" ? m.text.slice(0, 2000) : null,
      metadata: m.metadata ?? null,
    },
    conversation: { id: asObj(b.conversation)?.id ?? null },
  };
}

// ─── The store (outreach tables) and the handler ─────────────────────────────

export type WebhookContact = {
  id: string;
  full_name: string | null;
  opted_out_at: string | null;
  zernio_conversation_id: string | null;
};

export type WebhookSettings = {
  video_url: string | null;
  brochure_url: string | null;
  auto_reply_text: string | null;
  stop_reply_text: string | null;
  stop_keywords: string[] | null;
};

export type ReplyRow = {
  contact_id: string;
  message_id: string | null;
  kind: ReplyKind;
  text: string | null;
  interactive_id: string | null;
  received_at: string;
  event_id: string;
  auto_reply_status: "sent" | "failed" | "skipped" | null;
  auto_reply_error: string | null;
  raw: unknown;
};

export type RecordedReply = {
  id: string;
  autoReplyStatus: ReplyRow["auto_reply_status"];
  autoReplyError: string | null;
  /** true when this call inserted the row (false: an earlier attempt of the same event did) */
  created: boolean;
};

export interface WebhookStore {
  /**
   * Opens the event as `processing` (outreach_webhook_begin): "new" (go on),
   * "duplicate" (done before), "busy" (another delivery is handling it) or
   * "error" (could not tell).
   */
  recordEvent(eventId: string, event: string): Promise<"new" | "duplicate" | "busy" | "error">;
  /** Marks the event done — only after every side effect succeeded. Throws on failure. */
  finishEvent(eventId: string): Promise<void>;
  /** Deletes the event row while it is still processing, so Zernio's retry re-enters. */
  releaseEvent(eventId: string): Promise<void>;
  /** outreach_apply_status; true when one of our messages carries this id. Throws on failure. */
  applyStatus(wamid: string, status: DeliveryStatus, at: string, error: string | null): Promise<boolean>;
  findContact(phone: string | null, conversationId: string | null): Promise<WebhookContact | null>;
  /** The contact's most recently sent outreach message, for outreach_replies.message_id. Throws on failure. */
  latestMessageId(contactId: string): Promise<string | null>;
  /**
   * The wamids of the contact's outreach messages still `sent` / `delivered`
   * and sent at or before `before` — what a reply shows was read. Throws on failure.
   */
  unreadMessageIds(contactId: string, before: string): Promise<string[]>;
  /** The settings row; null only when it is missing. Throws on failure. */
  settings(): Promise<WebhookSettings | null>;
  /** Opts the contact out unless already; true only on that transition. */
  optOut(contactId: string, source: "button" | "reply", at: string): Promise<boolean>;
  /**
   * «إيقاف العروض» (4b): followups_stopped_at = `at` on the LAWYER30
   * redemptions of every account whose profiles.phone is `phone`, only where
   * it is still null. Returns how many rows it stamped. Throws on failure.
   */
  stopLawyer30Offers(phone: string, at: string): Promise<number>;
  /**
   * outreach_record_reply: inserts the reply row unless one with this
   * event_id exists, and — only when it inserts — reply_count + 1,
   * last_reply_at / last_reply_kind and the conversation id when the contact
   * had none, in the same statement. Returns the row either way.
   */
  recordReply(row: ReplyRow, conversationId: string | null): Promise<RecordedReply>;
  /** Sets auto_reply_status / _error only while the row's status is still null. Throws on failure. */
  setAutoReply(replyId: string, status: "sent" | "failed" | "skipped", error: string | null): Promise<void>;
}

export interface ZernioWebhookDeps {
  /** ZERNIO_WEBHOOK_SECRET */
  secret: string | undefined;
  /** Built only after the signature is verified. */
  store: () => Promise<WebhookStore>;
  /** Free-form text into a conversation, ≤ 3 s (sendText with WEBHOOK_REPLY_TIMEOUT_MS). */
  sendText: (conversationId: string, text: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  now?: () => Date;
  log?: (message: string) => void;
}

export type ZernioWebhookReply = { status: 200 | 401 | 503; body: Record<string, unknown> };

const LOG = "[webhooks/zernio]";

export async function handleZernioWebhook(
  deps: ZernioWebhookDeps,
  input: { rawBody: string; signature: string | null; eventIdHeader: string | null },
): Promise<ZernioWebhookReply> {
  const log = deps.log ?? ((msg: string) => console.error(msg));
  const secret = (deps.secret ?? "").trim();
  if (!secret) {
    log(`${LOG} ZERNIO_WEBHOOK_SECRET is not set; refusing the delivery (503) so Zernio retries`);
    return { status: 503, body: { received: false, error: "webhook_not_configured" } };
  }
  if (!verifyZernioSignature(input.rawBody, input.signature, secret)) {
    return { status: 401, body: { received: false, error: "bad_signature" } };
  }

  let body: unknown;
  try {
    body = JSON.parse(input.rawBody);
  } catch {
    log(`${LOG} a signed delivery is not JSON; ignored`);
    return { status: 200, body: { received: true, ignored: "bad_json" } };
  }
  const ev = parseZernioEvent(body, input.eventIdHeader, input.rawBody);

  let store: WebhookStore;
  try {
    store = await deps.store();
  } catch {
    log(`${LOG} the service client could not be created (503)`);
    return { status: 503, body: { received: false, retry: true } };
  }

  let recorded: "new" | "duplicate" | "busy" | "error";
  try {
    recorded = await store.recordEvent(ev.eventId, ev.event);
  } catch {
    recorded = "error";
  }
  if (recorded === "duplicate") return { status: 200, body: { received: true, duplicate: true } };
  if (recorded === "busy") {
    log(`${LOG} event ${ev.eventId} is still being handled by another delivery (503, Zernio retries)`);
    return { status: 503, body: { received: false, retry: true } };
  }
  if (recorded === "error") {
    log(`${LOG} recording event ${ev.eventId} failed (503, Zernio retries)`);
    return { status: 503, body: { received: false, retry: true } };
  }

  const now = (deps.now ?? (() => new Date()))();
  try {
    let result: Record<string, unknown>;
    if (ev.status) {
      const at = ev.at ?? now.toISOString();
      const ids = [...new Set([ev.wamid, ev.zernioMessageId].filter((s): s is string => !!s))];
      let matched = false;
      for (const id of ids) {
        if (await store.applyStatus(id, ev.status, at, ev.status === "failed" ? ev.error ?? "failed" : null)) {
          matched = true;
          break;
        }
      }
      result = { status: ev.status, matched };
    } else if (ev.event === "message.received") {
      result = await handleReceived(deps, store, ev, body, input.rawBody, now);
    } else {
      result = { ignored: ev.event || "no_event" };
    }
    // Review C2: the row means done only now.
    await store.finishEvent(ev.eventId);
    return { status: 200, body: { received: true, ...result } };
  } catch (err) {
    log(`${LOG} handling ${ev.event} ${ev.eventId} failed (503, Zernio retries): ${maskPhonesInText(err instanceof Error ? err.message : String(err))}`);
    try {
      await store.releaseEvent(ev.eventId);
    } catch {
      log(`${LOG} releasing event ${ev.eventId} failed; it is taken over after 60 s`);
    }
    return { status: 503, body: { received: false, retry: true } };
  }
}

async function handleReceived(
  deps: ZernioWebhookDeps,
  store: WebhookStore,
  ev: ParsedZernioEvent,
  body: unknown,
  rawBody: string,
  now: Date,
): Promise<Record<string, unknown>> {
  const log = deps.log ?? ((msg: string) => console.error(msg));
  const contact = await store.findContact(ev.senderPhone, ev.conversationId);
  const at = ev.at ?? now.toISOString();
  if (!contact) {
    // 4b: a LAWYER30 lawyer is a platform account, not an outreach contact.
    if (!ev.senderPhone) return { contact: false };
    const kindOf = classifyReply({ text: ev.text, interactiveId: ev.interactiveId }, stopKeywords(await store.settings()));
    if (kindOf !== "stop") return { contact: false };
    return { contact: false, kind: kindOf, lawyer30Stopped: await store.stopLawyer30Offers(ev.senderPhone, at) };
  }

  const settings = await store.settings();
  const kind = classifyReply({ text: ev.text, interactiveId: ev.interactiveId }, stopKeywords(settings));
  const conversationId = ev.conversationId ?? contact.zernio_conversation_id;

  // The message this reply would get, and why not (from the contact as read now).
  let replyText: string | null = null;
  let skip: string | null = null;
  if (kind === "stop") {
    replyText = (settings?.stop_reply_text ?? "").trim() || null;
    // For a NEW row only: a retry of an event whose own earlier attempt opted
    // the contact out still owes the stop reply (decided below by `created`).
    skip = !replyText ? "no_stop_reply_text" : contact.opted_out_at ? "already_opted_out" : null;
  } else if (kind === "video_brochure") {
    replyText = renderAutoReply(settings?.auto_reply_text ?? DEFAULT_AUTO_REPLY_TEXT, {
      name: greetingName(contact.full_name, "first_last") || DEFAULT_GREETING,
      video: settings?.video_url,
      brochure: settings?.brochure_url,
    });
    skip = contact.opted_out_at ? "opted_out" : !replyText ? "no_links" : null;
  }
  const decided = skip ? { status: "skipped" as const, error: skip } : null;

  // Review C2: the reply row FIRST — a retry of this event finds the same row.
  const messageId = await store.latestMessageId(contact.id);
  const reply = await store.recordReply(
    {
      contact_id: contact.id,
      message_id: messageId,
      kind,
      text: ev.text ? ev.text.slice(0, 2000) : null,
      interactive_id: ev.interactiveId,
      received_at: at,
      event_id: ev.eventId,
      auto_reply_status: decided?.status ?? null,
      auto_reply_error: decided?.error ?? null,
      raw: rawForStorage(body, rawBody),
    },
    ev.conversationId,
  );

  // Every attempt: idempotent (only a contact not yet opted out changes).
  const newly = kind === "stop" ? await store.optOut(contact.id, ev.interactiveId ? "button" : "reply", at) : false;
  // 4b: the same stop ends his LAWYER30 follow-ups if he holds an account on this number (idempotent too).
  const lawyer30Stopped = kind === "stop" && ev.senderPhone ? await store.stopLawyer30Offers(ev.senderPhone, at) : null;

  let autoStatus = reply.autoReplyStatus;
  if (autoStatus === null && (kind === "stop" || kind === "video_brochure")) {
    let error: string | null = null;
    if (replyText === null || (kind === "video_brochure" && skip)) {
      // a retry whose earlier attempt stopped before deciding: no text, or opted out meanwhile
      autoStatus = "skipped";
      error = skip ?? "no_links";
    } else if (kind === "stop" && !newly && reply.created) {
      // Opted out by another delivery between the read and now: its own stop reply went.
      autoStatus = "skipped";
      error = "already_opted_out";
    } else if (!conversationId) {
      autoStatus = "failed";
      error = "no_conversation";
    } else {
      const r = await deps.sendText(conversationId, replyText);
      autoStatus = r.ok ? "sent" : "failed";
      error = r.ok ? null : maskPhonesInText(r.error).slice(0, 300);
      if (!r.ok) log(`${LOG} the ${kind} reply to ${maskPhone(ev.senderPhone)} failed: ${error}`);
    }
    await store.setAutoReply(reply.id, autoStatus, error);
  }

  // Owner's live test (2026-12-07): with read receipts off WhatsApp never
  // says «read», but a reply shows the earlier messages were read. Best
  // effort: a failure here is logged, never a 503 (the reply is handled).
  let readByReply = 0;
  try {
    for (const wamid of await store.unreadMessageIds(contact.id, at)) {
      if (await store.applyStatus(wamid, "read", at, null)) readByReply++;
    }
  } catch (err) {
    log(`${LOG} read by reply for ${maskPhone(ev.senderPhone)} failed: ${maskPhonesInText(err instanceof Error ? err.message : String(err))}`);
  }
  return { contact: true, kind, autoReply: autoStatus, readByReply, ...(lawyer30Stopped === null ? {} : { lawyer30Stopped }) };
}

function stopKeywords(settings: WebhookSettings | null): string[] {
  return settings?.stop_keywords?.length ? settings.stop_keywords : DEFAULT_STOP_KEYWORDS;
}

// ─── The Supabase store (service role) ───────────────────────────────────────

/** WebhookStore over the service client. Thin: every rule above lives in handleZernioWebhook. */
export function supabaseWebhookStore(admin: SupabaseClient): WebhookStore {
  return {
    async recordEvent(eventId, event) {
      // outreach_webhook_begin: 'new' | 'duplicate' | 'busy' (review C2)
      const { data, error } = await admin.rpc("outreach_webhook_begin", { p_event_id: eventId, p_event: event || null });
      if (error) return "error";
      return data === "new" || data === "duplicate" || data === "busy" ? data : "error";
    },
    async finishEvent(eventId) {
      const { error } = await admin.from("outreach_webhook_events").update({ state: "done" }).eq("event_id", eventId);
      if (error) throw new Error(`event done: ${error.code ?? "?"}`);
    },
    async releaseEvent(eventId) {
      const { error } = await admin
        .from("outreach_webhook_events")
        .delete()
        .eq("event_id", eventId)
        .eq("state", "processing");
      if (error) throw new Error(`event release: ${error.code ?? "?"}`);
    },
    async applyStatus(wamid, status, at, error) {
      const { data, error: rpcError } = await admin.rpc("outreach_apply_status", {
        p_wamid: wamid,
        p_status: status,
        p_at: at,
        p_error: error,
      });
      if (rpcError) throw new Error(`outreach_apply_status: ${rpcError.code ?? "?"}`);
      return data === true;
    },
    async findContact(phone, conversationId) {
      const cols = "id, full_name, opted_out_at, zernio_conversation_id";
      if (phone) {
        const { data, error } = await admin.from("outreach_contacts").select(cols).eq("phone_e164", phone).maybeSingle();
        if (error) throw new Error(`contact by phone: ${error.code ?? "?"}`);
        if (data) return data as WebhookContact;
      }
      if (conversationId) {
        const { data, error } = await admin
          .from("outreach_contacts")
          .select(cols)
          .eq("zernio_conversation_id", conversationId)
          .limit(1)
          .maybeSingle();
        if (error) throw new Error(`contact by conversation: ${error.code ?? "?"}`);
        if (data) return data as WebhookContact;
      }
      return null;
    },
    async latestMessageId(contactId) {
      const { data, error } = await admin
        .from("outreach_messages")
        .select("id")
        .eq("contact_id", contactId)
        .not("sent_at", "is", null)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`latest message: ${error.code ?? "?"}`);
      return (data as { id?: string } | null)?.id ?? null;
    },
    async unreadMessageIds(contactId, before) {
      const { data, error } = await admin
        .from("outreach_messages")
        .select("zernio_message_id")
        .eq("contact_id", contactId)
        .in("status", ["sent", "delivered"])
        .not("zernio_message_id", "is", null)
        .lte("sent_at", before)
        .limit(50);
      if (error) throw new Error(`unread messages: ${error.code ?? "?"}`);
      return ((data ?? []) as { zernio_message_id?: unknown }[])
        .map((r) => r.zernio_message_id)
        .filter((w): w is string => typeof w === "string" && w !== "");
    },
    async settings() {
      const { data, error } = await admin
        .from("outreach_settings")
        .select("video_url, brochure_url, auto_reply_text, stop_reply_text, stop_keywords")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw new Error(`settings: ${error.code ?? "?"}`);
      return (data as WebhookSettings | null) ?? null;
    },
    async optOut(contactId, source, at) {
      const { data, error } = await admin
        .from("outreach_contacts")
        .update({ opted_out_at: at, opt_out_source: source, updated_at: new Date().toISOString() })
        .eq("id", contactId)
        .is("opted_out_at", null)
        .select("id");
      if (error) throw new Error(`opt-out: ${error.code ?? "?"}`);
      return Array.isArray(data) && data.length > 0;
    },
    async stopLawyer30Offers(phone, at) {
      const { data: people, error } = await admin.from("profiles").select("id").eq("phone", phone).limit(50);
      if (error) throw new Error(`profiles by phone: ${error.code ?? "?"}`);
      const ids = ((people ?? []) as { id: string }[]).map((p) => p.id).filter((id) => typeof id === "string");
      if (ids.length === 0) return 0;
      const { data, error: writeError } = await admin
        .from("library_trial_coupon_redemptions")
        .update({ followups_stopped_at: at })
        .in("user_id", ids)
        .is("followups_stopped_at", null)
        .select("id");
      if (writeError) throw new Error(`lawyer30 stop: ${writeError.code ?? "?"}`);
      return (data ?? []).length;
    },
    async recordReply(row, conversationId) {
      // Review C2 / M4: insert-or-find by event_id, and reply_count + 1 in the same statement.
      const { data, error } = await admin.rpc("outreach_record_reply", { p_reply: row, p_conversation: conversationId });
      if (error) throw new Error(`outreach_record_reply: ${error.code ?? "?"}`);
      const d = (data ?? {}) as { id?: unknown; auto_reply_status?: unknown; auto_reply_error?: unknown; created?: unknown };
      if (typeof d.id !== "string") throw new Error("outreach_record_reply: no row");
      const st = d.auto_reply_status;
      return {
        id: d.id,
        autoReplyStatus: st === "sent" || st === "failed" || st === "skipped" ? st : null,
        autoReplyError: typeof d.auto_reply_error === "string" ? d.auto_reply_error : null,
        created: d.created === true,
      };
    },
    async setAutoReply(replyId, status, error) {
      const { error: dbError } = await admin
        .from("outreach_replies")
        .update({ auto_reply_status: status, auto_reply_error: error })
        .eq("id", replyId)
        .is("auto_reply_status", null);
      if (dbError) throw new Error(`auto-reply status: ${dbError.code ?? "?"}`);
    },
  };
}
