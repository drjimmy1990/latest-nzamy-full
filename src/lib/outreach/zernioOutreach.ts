/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07) — everything the campaign
 * page says to Zernio, and the template logic its routes share.
 *
 * Pure parts (no network): parseTemplate, buildParams, renderPreview,
 * greetingName, sanitizeVarSource, sniffOutreachImage, maskPhone,
 * maskPhonesInText, verifyZernioSignature.
 * Fetch helpers (server only; each takes an injected fetch so `node --test`
 * drives them without a network): listTemplates, sendTemplate, sendText, sendMedia,
 * fetchConversationStatuses.
 *
 * Zernio (docs.zernio.com; reports/outreach-PLAN.md "Zernio facts"):
 *   - the same account and key as the sign-up codes: readZernioConfig and
 *     zernioParticipantId come from src/lib/phoneOtp/zernioWhatsApp.ts and the
 *     create-conversation URL is its ZERNIO_SEND_URL;
 *   - templateParams is ONE flat array: header-text variables, then body
 *     variables, then button variables (a URL button's {{1}}, a copy-code
 *     button's code);
 *   - every create-conversation call carries `Idempotency-Key: <our
 *     outreach_messages.id>` (ruling R3; harmless if Zernio ignores it);
 *   - the webhook signature is lowercase hex HMAC-SHA256 of the RAW body.
 *
 * What a send's answer means (ruling R3, sendTemplate):
 *   2xx with a messageId                   → sent
 *   2xx with success:false / no messageId  → failed (never resent: it may have gone)
 *   429                                    → retry in 30 s (back to queued, attempts+1)
 *   502 / 503 / 504                        → retry in 10 s
 *   a connect-phase network error          → retry in 10 s (nothing reached Zernio)
 *   any other 4xx                          → failed with Zernio's text, numbers masked
 *   500 / 501 / any other 5xx              → failed (Zernio may have accepted it)
 *   our timeout / a mid-request socket end → failed: timeout_unknown / network_unknown
 *
 * READS (listTemplates, fetchConversationStatuses) are different — owner's
 * note 3 (2026-12-08): a 502 / 503 / 504 or a connect-phase error is asked
 * again up to twice (READ_RETRY_WAITS_MS) inside the call's own time cap
 * (callZernioRead). Sends are never repeated in place.
 *
 * Relative imports only, so `node --test` loads it. It imports node:crypto
 * (the signature), so a client component takes only TYPES from here
 * (`import type`); the routes and the webhook take the values.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { readZernioConfig, zernioParticipantId, ZERNIO_SEND_URL } from "../phoneOtp/zernioWhatsApp.ts";
import type { ZernioEnv } from "../phoneOtp/zernioWhatsApp.ts";

export const ZERNIO_API_BASE = "https://zernio.com/api/v1";
/** A campaign send: long enough that a slow answer is rarely cut (a cut send is failed, never resent). */
export const SEND_TIMEOUT_MS = 15000;
export const LIST_TIMEOUT_MS = 10000;
export const STATUS_TIMEOUT_MS = 8000;
/** The webhook's own replies (auto-reply, stop confirmation): Zernio wants the webhook answered in 5 s. */
export const WEBHOOK_REPLY_TIMEOUT_MS = 3000;
export const RETRY_WAIT_429_MS = 30000;
export const RETRY_WAIT_MS = 10000;

// ─── Types (the shared contract) ─────────────────────────────────────────────

export type HeaderFormat = "IMAGE" | "VIDEO" | "DOCUMENT" | "TEXT";
export type TemplateButton = { type: string; text: string; url?: string; hasVar: boolean };
export type ParamSlot = { slot: number; where: "header" | "body" | "button"; label: string; example?: string };
export type OutreachTemplate = {
  name: string;
  language: string;
  status: string;
  category: string;
  header: { format: HeaderFormat; text?: string; sampleUrl?: string; varCount: number } | null;
  body: { text: string; varCount: number };
  footer: string | null;
  buttons: TemplateButton[];
  /** header vars + body vars + button vars */
  paramCount: number;
  paramSlots: ParamSlot[];
};

export type VarField = "full_name" | "first_name" | "first_last" | "city" | "office_name";
export type VarSource = { kind: "field"; field: VarField; fallback: string } | { kind: "text"; value: string };
export type ParamContact = { full_name: string | null; city: string | null; office_name: string | null };

export const VAR_FIELDS: readonly VarField[] = ["full_name", "first_name", "first_last", "city", "office_name"];

// ─── Small readers ───────────────────────────────────────────────────────────

type Json = Record<string, unknown>;

function asObj(x: unknown): Json | null {
  return x !== null && typeof x === "object" && !Array.isArray(x) ? (x as Json) : null;
}

function asStr(x: unknown): string | null {
  return typeof x === "string" && x.trim() !== "" ? x : null;
}

const VAR_RE = /\{\{\s*(\d+)\s*\}\}/g;
/** {{name}}-style (NAMED) parameters: Zernio's flat positional array cannot fill them. */
const NAMED_VAR_RE = /\{\{\s*[A-Za-z_][^}]*\}\}/;

/** The distinct {{n}} numbers of a text, ascending. */
function varNumbers(text: string): number[] {
  const seen = new Set<number>();
  for (const m of text.matchAll(VAR_RE)) seen.add(Number(m[1]));
  return [...seen].sort((a, b) => a - b);
}

/** A string, or the first string of an array (Meta's `example` fields are both). */
function firstString(x: unknown): string | undefined {
  if (typeof x === "string" && x.trim() !== "") return x;
  if (Array.isArray(x)) {
    for (const v of x) {
      const s = firstString(v);
      if (s) return s;
    }
  }
  return undefined;
}

// ─── Templates ───────────────────────────────────────────────────────────────

const HEADER_FORMATS: readonly HeaderFormat[] = ["IMAGE", "VIDEO", "DOCUMENT", "TEXT"];
/** Button types that take one value in templateParams. */
const VALUE_BUTTONS = new Set(["COPY_CODE", "OTP"]);

/**
 * One Zernio template → OutreachTemplate, or null when this page cannot send
 * it: no name or body, a header that is not IMAGE / VIDEO / DOCUMENT / TEXT
 * (LOCATION …), or NAMED parameters ({{first_name}}).
 */
export function parseTemplate(raw: unknown): OutreachTemplate | null {
  const t = asObj(raw);
  if (!t) return null;
  const name = asStr(t.name);
  if (!name) return null;
  const components = Array.isArray(t.components) ? t.components.map(asObj).filter((c): c is Json => c !== null) : [];
  const of = (type: string) => components.find((c) => String(c.type ?? "").toUpperCase() === type) ?? null;

  const bodyC = of("BODY");
  const bodyText = bodyC ? asStr(bodyC.text) : null;
  if (!bodyText) return null;

  const headerC = of("HEADER");
  let header: OutreachTemplate["header"] = null;
  let headerVars: number[] = [];
  let headerExamples: string[] = [];
  if (headerC) {
    const format = String(headerC.format ?? "").toUpperCase() as HeaderFormat;
    if (!HEADER_FORMATS.includes(format)) return null;
    const example = asObj(headerC.example);
    if (format === "TEXT") {
      const text = asStr(headerC.text) ?? "";
      headerVars = varNumbers(text);
      headerExamples = Array.isArray(example?.header_text) ? example.header_text.map((v) => String(v)) : [];
      header = { format, text, varCount: headerVars.length };
    } else {
      const sampleUrl = firstString(example?.header_handle);
      header = { format, varCount: 0, ...(sampleUrl ? { sampleUrl } : {}) };
    }
  }

  const footerC = of("FOOTER");
  const footer = footerC ? asStr(footerC.text) : null;

  const buttonsC = of("BUTTONS");
  const rawButtons = buttonsC && Array.isArray(buttonsC.buttons) ? buttonsC.buttons.map(asObj).filter((b): b is Json => b !== null) : [];
  const buttons: TemplateButton[] = [];
  const buttonExamples: (string | undefined)[] = [];
  for (const b of rawButtons) {
    const type = String(b.type ?? "").toUpperCase();
    const text = typeof b.text === "string" ? b.text : "";
    const url = asStr(b.url) ?? undefined;
    const hasVar = (type === "URL" && !!url && varNumbers(url).length > 0) || VALUE_BUTTONS.has(type);
    if (url && NAMED_VAR_RE.test(url)) return null;
    buttons.push({ type, text, ...(url ? { url } : {}), hasVar });
    buttonExamples.push(hasVar ? firstString(b.example) : undefined);
  }

  if (NAMED_VAR_RE.test(bodyText) || NAMED_VAR_RE.test(header?.text ?? "")) return null;

  const bodyVars = varNumbers(bodyText);
  const bodyExample = asObj(bodyC?.example);
  const bodyExamples: string[] = Array.isArray(bodyExample?.body_text)
    ? (Array.isArray(bodyExample.body_text[0]) ? (bodyExample.body_text[0] as unknown[]) : (bodyExample.body_text as unknown[])).map((v) => String(v))
    : [];

  const paramSlots: ParamSlot[] = [];
  headerVars.forEach((n, i) =>
    paramSlots.push({ slot: paramSlots.length + 1, where: "header", label: `متغير العنوان {{${n}}}`, ...(headerExamples[i] ? { example: headerExamples[i] } : {}) }),
  );
  bodyVars.forEach((n, i) =>
    paramSlots.push({ slot: paramSlots.length + 1, where: "body", label: `متغير النص {{${n}}}`, ...(bodyExamples[i] ? { example: bodyExamples[i] } : {}) }),
  );
  buttons.forEach((b, i) => {
    if (!b.hasVar) return;
    const example = buttonExamples[i];
    paramSlots.push({ slot: paramSlots.length + 1, where: "button", label: `متغير الزر «${b.text}»`, ...(example ? { example } : {}) });
  });

  return {
    name,
    language: asStr(t.language) ?? "",
    status: String(t.status ?? "").toUpperCase(),
    category: String(t.category ?? "").toUpperCase(),
    header,
    body: { text: bodyText, varCount: bodyVars.length },
    footer,
    buttons,
    paramCount: paramSlots.length,
    paramSlots,
  };
}

/**
 * Whether the campaign picker offers it: APPROVED, and never an
 * AUTHENTICATION template (the sign-up / reset code templates live on the
 * same number; Meta forbids them for marketing).
 */
export function isCampaignTemplate(t: OutreachTemplate): boolean {
  return t.status === "APPROVED" && t.category !== "AUTHENTICATION";
}

// ─── Names ───────────────────────────────────────────────────────────────────

/** Titles dropped from the front of a name (the template already says «أ.»). */
const TITLES = new Set([
  "المحامي", "المحاميه", "المحامية", "الاستاذ", "الأستاذ", "الاستاذه", "الأستاذة", "الاستاذة",
  "أ", "ا", "د", "م", "الدكتور", "الدكتورة", "الدكتوره", "الشيخ", "المستشار", "المستشارة", "المستشاره",
  "السيد", "السيدة", "السيده", "المهندس", "المهندسة",
]);
/** A name that is an organisation, not a person: no greeting by name. */
const ORG_FIRST = new Set(["شركة", "شركه", "مكتب", "مؤسسة", "مؤسسه", "مجموعة", "مجموعه"]);
/** Binds to the word after it: «عبد الرحمن», «أبو بكر». */
const JOIN_NEXT = new Set(["عبد", "أبو", "ابو", "أبا", "ابا", "أم", "ام"]);
/** Binds the last word to the one before it: «آل سعود», «بن لادن», «عبد الله». */
const JOIN_PREV = new Set(["آل", "ال", "بن", "ابن", "بنت", "أبو", "ابو", "عبد"]);

function nameWords(full: string | null | undefined): string[] {
  const s = String(full ?? "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[ً-ٰٟـ]/g, "") // tashkeel, tatweel
    .replace(/[^ء-يٱ-ۓA-Za-z\s]/g, " ") // letters only (digits, dots, dashes → space)
    .trim();
  const words = s.split(/\s+/).filter(Boolean);
  while (words.length > 0 && TITLES.has(words[0])) words.shift();
  while (words.length > 0 && (JOIN_PREV.has(words[words.length - 1]) || JOIN_NEXT.has(words[words.length - 1]))) words.pop();
  return words;
}

/**
 * The name to greet with. "first": the first name; "first_last": the first
 * name and the last word of the full name (the family name), keeping «عبد»,
 * «أبو», «آل», «بن» with the word they belong to. Titles are dropped. An
 * empty name, or an organisation's name (شركة / مكتب / مؤسسة …), gives "" —
 * the caller's fallback (e.g. «الزميل») is used.
 */
export function greetingName(full: string | null | undefined, mode: "first" | "first_last"): string {
  const words = nameWords(full);
  if (words.length === 0 || ORG_FIRST.has(words[0])) return "";
  const firstLen = words.length >= 2 && JOIN_NEXT.has(words[0]) ? 2 : 1;
  const first = words.slice(0, firstLen).join(" ");
  if (mode === "first" || words.length <= firstLen) return first;
  const n = words.length;
  const lastStart = n - 2 >= firstLen && JOIN_PREV.has(words[n - 2]) ? n - 2 : n - 1;
  return `${first} ${words.slice(lastStart).join(" ")}`;
}

// ─── Params ──────────────────────────────────────────────────────────────────

/** WhatsApp refuses a parameter with a new line, a tab or 4+ spaces in a row. */
function cleanParam(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function fieldValue(c: ParamContact, field: VarField): string {
  switch (field) {
    case "full_name":
      return cleanParam(c.full_name, 200);
    case "first_name":
      return greetingName(c.full_name, "first");
    case "first_last":
      return greetingName(c.full_name, "first_last");
    case "city":
      return cleanParam(c.city, 200);
    case "office_name":
      return cleanParam(c.office_name, 200);
  }
}

/** A VarSource from the page, or null. Fixed text and fallback are capped at 500 characters. */
export function sanitizeVarSource(x: unknown): VarSource | null {
  const o = asObj(x);
  if (!o) return null;
  if (o.kind === "text") {
    return typeof o.value === "string" ? { kind: "text", value: o.value.slice(0, 500) } : null;
  }
  if (o.kind === "field" && typeof o.field === "string" && (VAR_FIELDS as readonly string[]).includes(o.field)) {
    return { kind: "field", field: o.field as VarField, fallback: typeof o.fallback === "string" ? o.fallback.slice(0, 500) : "" };
  }
  return null;
}

/**
 * One contact's templateParams in Zernio's order (header → body → button),
 * or an error naming the first empty variable. A header-text value is capped
 * at 60 characters (Meta's header limit), any other at 1000.
 */
export function buildParams(t: OutreachTemplate, mapping: VarSource[], c: ParamContact): string[] | { error: string } {
  if (!Array.isArray(mapping) || mapping.length !== t.paramCount) {
    return { error: `عدد المتغيرات (${Array.isArray(mapping) ? mapping.length : 0}) لا يطابق القالب (${t.paramCount})` };
  }
  const out: string[] = [];
  for (let i = 0; i < t.paramCount; i++) {
    const slot = t.paramSlots[i];
    const max = slot.where === "header" ? 60 : 1000;
    const src = mapping[i];
    const value =
      src.kind === "text"
        ? cleanParam(src.value, max)
        : cleanParam(fieldValue(c, src.field), max) || cleanParam(src.fallback, max);
    if (!value) return { error: `${slot.label} فارغ — أضف قيمة احتياطية أو نصاً ثابتاً` };
    out.push(value);
  }
  return out;
}

/** The body with its {{n}} filled from `params` (header variables come first in the array). */
export function renderPreview(t: OutreachTemplate, params: string[]): string {
  const offset = t.header?.varCount ?? 0;
  const order = varNumbers(t.body.text);
  return t.body.text.replace(VAR_RE, (whole, n: string) => {
    const rank = order.indexOf(Number(n));
    const v = rank >= 0 ? params[offset + rank] : undefined;
    return typeof v === "string" && v !== "" ? v : whole;
  });
}

// ─── Images (the header upload) ──────────────────────────────────────────────

export const OUTREACH_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** JPEG or PNG from the file's BYTES (never its name or Content-Type), else null. */
export function sniffOutreachImage(bytes: Uint8Array): { mime: "image/jpeg" | "image/png"; ext: "jpg" | "png" } | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((b, i) => bytes[i] === b)) return { mime: "image/png", ext: "png" };
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  return null;
}

// ─── Masking (logs and stored error text never carry a whole number) ─────────

/** "+966512345123" → "+9665•••••123". Any other string of 6+ digits keeps its first 4 and last 3. */
export function maskPhone(raw: string | null | undefined): string {
  const s = String(raw ?? "");
  const digits = s.replace(/\D/g, "");
  if (digits.length < 6) return "•••";
  return `${s.trim().startsWith("+") ? "+" : ""}${digits.slice(0, 4)}•••••${digits.slice(-3)}`;
}

/** Every phone-like run (8+ digits, spaces / dashes allowed) in a text, masked. */
export function maskPhonesInText(text: string): string {
  return text.replace(/\+?\d[\d\s-]{6,}\d/g, (m) => (m.replace(/\D/g, "").length >= 8 ? maskPhone(m) : m));
}

/** An ISO time from an ISO string or unix seconds / milliseconds, else null. */
export function eventTime(x: unknown): string | null {
  if (typeof x === "number" || (typeof x === "string" && /^\d{9,13}$/.test(x.trim()))) {
    const n = Number(x);
    const ms = n < 1e12 ? n * 1000 : n;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  if (typeof x === "string" && x.trim() !== "") {
    const t = Date.parse(x);
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
  }
  return null;
}

// ─── The webhook signature ───────────────────────────────────────────────────

/**
 * X-Zernio-Signature = lowercase hex HMAC-SHA256 of the RAW body with the
 * webhook secret. Upper-case hex and a «sha256=» prefix are accepted; a
 * missing header or secret, a wrong length or a non-hex value is false. The
 * comparison is timing-safe.
 */
export function verifyZernioSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!secret || !header) return false;
  let sig = header.trim().toLowerCase();
  if (sig.startsWith("sha256=")) sig = sig.slice(7);
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const given = Buffer.from(sig, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ─── Fetch helpers ───────────────────────────────────────────────────────────

export type OutreachFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

type CallResult =
  | { kind: "response"; status: number; ok: boolean; body: unknown }
  | { kind: "timeout" }
  | { kind: "network"; code: string | null };

/** Network errors raised before anything reached Zernio: safe to send again. */
const CONNECT_PHASE_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "ENETUNREACH",
  "EHOSTUNREACH",
]);

function errorCode(err: unknown): string | null {
  const e = asObj(err);
  const cause = asObj(e?.cause);
  const code = cause?.code ?? e?.code;
  return typeof code === "string" ? code : null;
}

async function callZernio(
  fetchImpl: OutreachFetch,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  timeoutMs: number,
): Promise<CallResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { kind: "response", status: res.status, ok: res.ok, body };
  } catch (err) {
    if (controller.signal.aborted) return { kind: "timeout" };
    return { kind: "network", code: errorCode(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Owner's note 3 (2026-12-08): a transient gateway answer (502 / 503 / 504)
 * or a connect-phase network error on an idempotent READ — the status pull,
 * the template list — is asked again, at most twice, after these short waits.
 * All tries share the call's own time cap: a retry whose wait (plus a minimal
 * try) would pass it is not made. Sends (sendTemplate, sendText, sendMedia)
 * never come through here: a send is never repeated in place.
 */
export const READ_RETRY_WAITS_MS: readonly number[] = Object.freeze([300, 700]);
/** The least time left for a retry to be worth making. */
const READ_RETRY_MIN_TRY_MS = 250;

function transientRead(r: CallResult): boolean {
  if (r.kind === "response") return r.status === 502 || r.status === 503 || r.status === 504;
  return r.kind === "network" && !!r.code && CONNECT_PHASE_CODES.has(r.code);
}

async function callZernioRead(
  fetchImpl: OutreachFetch,
  url: string,
  init: { method: "GET"; headers: Record<string, string> },
  timeoutMs: number,
  sleep: (ms: number) => Promise<void>,
): Promise<CallResult> {
  const deadline = Date.now() + timeoutMs;
  let r = await callZernio(fetchImpl, url, init, timeoutMs);
  for (const wait of READ_RETRY_WAITS_MS) {
    if (!transientRead(r)) return r;
    if (deadline - Date.now() < wait + READ_RETRY_MIN_TRY_MS) return r;
    await sleep(wait);
    r = await callZernio(fetchImpl, url, init, Math.max(1, deadline - Date.now()));
  }
  return r;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function headersFor(apiKey: string, extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json", ...extra };
}

/** Zernio's error text from a refusal body, numbers masked, ≤ 300 characters. */
export function zernioErrorText(status: number | null, body: unknown): string {
  const b = asObj(body);
  const err = asObj(b?.error);
  const parts = [
    asStr(b?.error),
    asStr(err?.message),
    asStr(err?.title),
    asStr(b?.message),
    asStr(b?.detail),
    asStr(b?.details),
  ].filter((s): s is string => !!s);
  const text = parts.length ? parts[0] : "";
  const head = status === null ? "zernio" : `http_${status}`;
  return maskPhonesInText(text ? `${head}: ${text}` : head).slice(0, 300);
}

export type SendTemplateOutcome =
  | { kind: "sent"; messageId: string; conversationId: string | null }
  | { kind: "failed"; error: string; httpStatus: number | null }
  | { kind: "retry"; error: string; httpStatus: number | null; waitMs: number }
  | { kind: "unavailable" };

/**
 * One template message to one contact (POST /inbox/conversations).
 * `idempotencyKey` is our outreach_messages.id (R3). See the header for what
 * each answer means; "retry" goes back to the queue, "failed" never does.
 */
export async function sendTemplate(input: {
  env: ZernioEnv;
  fetchImpl: OutreachFetch;
  idempotencyKey: string;
  e164: string;
  templateName: string;
  templateLanguage: string;
  params: string[];
  headerMediaUrl: string | null;
  timeoutMs?: number;
}): Promise<SendTemplateOutcome> {
  const config = readZernioConfig(input.env);
  if (!config.ready || !config.apiKey) return { kind: "unavailable" };
  const participantId = zernioParticipantId(input.e164);
  if (!participantId) return { kind: "failed", error: "bad_phone", httpStatus: null };

  const payload: Json = {
    accountId: config.accountId,
    participantId,
    templateName: input.templateName,
    templateLanguage: input.templateLanguage,
    templateParams: input.params,
  };
  if (input.headerMediaUrl) payload.headerMedia = { link: input.headerMediaUrl };

  const r = await callZernio(
    input.fetchImpl,
    ZERNIO_SEND_URL,
    { method: "POST", headers: headersFor(config.apiKey, { "Idempotency-Key": input.idempotencyKey }), body: JSON.stringify(payload) },
    input.timeoutMs ?? SEND_TIMEOUT_MS,
  );
  if (r.kind === "timeout") return { kind: "failed", error: "timeout_unknown", httpStatus: null };
  if (r.kind === "network") {
    if (r.code && CONNECT_PHASE_CODES.has(r.code)) {
      return { kind: "retry", error: `network: ${r.code}`, httpStatus: null, waitMs: RETRY_WAIT_MS };
    }
    return { kind: "failed", error: `network_unknown${r.code ? `: ${r.code}` : ""}`, httpStatus: null };
  }
  if (r.status === 429) return { kind: "retry", error: zernioErrorText(429, r.body), httpStatus: 429, waitMs: RETRY_WAIT_429_MS };
  if (r.status === 502 || r.status === 503 || r.status === 504) {
    return { kind: "retry", error: zernioErrorText(r.status, r.body), httpStatus: r.status, waitMs: RETRY_WAIT_MS };
  }
  if (!r.ok) return { kind: "failed", error: zernioErrorText(r.status, r.body), httpStatus: r.status };

  const b = asObj(r.body);
  if (b?.success === false) return { kind: "failed", error: zernioErrorText(r.status, r.body), httpStatus: r.status };
  const data = asObj(b?.data) ?? b;
  const messageId = asStr(data?.messageId) ?? asStr(data?.message_id);
  if (!messageId) return { kind: "failed", error: "no_message_id", httpStatus: r.status };
  return { kind: "sent", messageId, conversationId: asStr(data?.conversationId) ?? asStr(data?.conversation_id) };
}

type InboxSendResult = { ok: true; messageId: string | null } | { ok: false; error: string };

/**
 * One message into an open conversation (POST /inbox/conversations/{id}/messages,
 * inside WhatsApp's 24 h window), once — never repeated in place. With an
 * idempotencyKey, Zernio replays a 2xx it already gave for that key (24 h)
 * instead of sending again; the same key with a different body is a 422.
 */
async function sendToConversation(
  input: { env: ZernioEnv; fetchImpl: OutreachFetch; conversationId: string; idempotencyKey?: string; timeoutMs?: number },
  payload: Json,
): Promise<InboxSendResult> {
  const config = readZernioConfig(input.env);
  if (!config.ready || !config.apiKey) return { ok: false, error: "zernio_unconfigured" };
  const url = `${ZERNIO_API_BASE}/inbox/conversations/${encodeURIComponent(input.conversationId)}/messages`;
  const extra: Record<string, string> = input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {};
  const r = await callZernio(
    input.fetchImpl,
    url,
    { method: "POST", headers: headersFor(config.apiKey, extra), body: JSON.stringify({ accountId: config.accountId, ...payload }) },
    input.timeoutMs ?? WEBHOOK_REPLY_TIMEOUT_MS,
  );
  if (r.kind === "timeout") return { ok: false, error: "timeout_unknown" };
  if (r.kind === "network") return { ok: false, error: `network${r.code ? `: ${r.code}` : ""}` };
  const b = asObj(r.body);
  if (!r.ok || b?.success === false) return { ok: false, error: zernioErrorText(r.status, r.body) };
  const data = asObj(b?.data) ?? b;
  return { ok: true, messageId: asStr(data?.messageId) };
}

/** Free-form text into an open conversation (inside WhatsApp's 24 h window). */
export async function sendText(input: {
  env: ZernioEnv;
  fetchImpl: OutreachFetch;
  conversationId: string;
  text: string;
  idempotencyKey?: string;
  timeoutMs?: number;
}): Promise<InboxSendResult> {
  return sendToConversation(input, { message: input.text });
}

/**
 * A real video or document into an open conversation (owner's package
 * 2026-12-07 §3 item 2; docs.zernio.com/messages/send-inbox-message):
 * { accountId, attachmentUrl, attachmentType: "video" | "file",
 *   attachmentName } — attachmentName is WhatsApp's document name (without
 * it WhatsApp shows "Untitled"), sent for a file only. Zernio fetches the
 * link itself: a link it cannot fetch is a 422 attachment_fetch_failed
 * (nothing sent). Like sendText: once, capped, never repeated in place.
 */
export async function sendMedia(input: {
  env: ZernioEnv;
  fetchImpl: OutreachFetch;
  conversationId: string;
  kind: "video" | "file";
  url: string;
  name?: string | null;
  idempotencyKey?: string;
  timeoutMs?: number;
}): Promise<InboxSendResult> {
  const payload: Json = { attachmentUrl: input.url, attachmentType: input.kind };
  if (input.kind === "file" && input.name) payload.attachmentName = input.name;
  return sendToConversation(input, payload);
}

/** The account's templates as Zernio sends them (parse each with parseTemplate). */
export async function listTemplates(input: {
  env: ZernioEnv;
  fetchImpl: OutreachFetch;
  timeoutMs?: number;
  /** injectable for tests (the note-3 retry waits) */
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ ok: true; templates: unknown[] } | { ok: false; error: string; httpStatus: number | null; unavailable?: true }> {
  const config = readZernioConfig(input.env);
  if (!config.ready || !config.apiKey || !config.accountId) {
    return { ok: false, error: "zernio_unconfigured", httpStatus: null, unavailable: true };
  }
  const url = `${ZERNIO_API_BASE}/whatsapp/templates?accountId=${encodeURIComponent(config.accountId)}`;
  const r = await callZernioRead(input.fetchImpl, url, { method: "GET", headers: headersFor(config.apiKey) }, input.timeoutMs ?? LIST_TIMEOUT_MS, input.sleep ?? realSleep);
  if (r.kind === "timeout") return { ok: false, error: "timeout", httpStatus: null };
  if (r.kind === "network") return { ok: false, error: `network${r.code ? `: ${r.code}` : ""}`, httpStatus: null };
  if (!r.ok) return { ok: false, error: zernioErrorText(r.status, r.body), httpStatus: r.status };
  const b = asObj(r.body);
  const data = b?.data;
  const list = Array.isArray(b?.templates)
    ? b.templates
    : Array.isArray(asObj(data)?.templates)
      ? (asObj(data)?.templates as unknown[])
      : Array.isArray(data)
        ? data
        : Array.isArray(r.body)
          ? (r.body as unknown[])
          : null;
  if (!list) return { ok: false, error: "unexpected_shape", httpStatus: r.status };
  return { ok: true, templates: list };
}

export type PulledStatus = {
  /** Every id the message carries (platformMessageId / wamid / id): the caller matches its own wamids. */
  ids: string[];
  status: "sent" | "delivered" | "read" | "failed";
  at: string | null;
  error: string | null;
};

const PULL_STATUS: Record<string, PulledStatus["status"]> = {
  sent: "sent",
  delivered: "delivered",
  read: "read",
  played: "read",
  failed: "failed",
};

/** One delivery-status entry from Zernio's message list, or null (deleted / unknown). Exported for tests. */
export function pulledStatusOf(raw: unknown): PulledStatus | null {
  const m = asObj(raw);
  if (!m) return null;
  const status = PULL_STATUS[String(m.deliveryStatus ?? m.status ?? "").toLowerCase()];
  if (!status) return null;
  const ids = [...new Set([asStr(m.platformMessageId), asStr(m.wamid), asStr(m.id)].filter((s): s is string => !!s))];
  if (ids.length === 0) return null;
  const at =
    status === "read"
      ? eventTime(m.readAt) ?? eventTime(m.playedAt)
      : status === "delivered"
        ? eventTime(m.deliveredAt)
        : status === "failed"
          ? eventTime(m.failedAt) ?? eventTime(m.updatedAt)
          : eventTime(m.sentAt);
  let error: string | null = null;
  if (status === "failed") {
    const e = m.deliveryError ?? m.error;
    const eo = asObj(e);
    const text = asStr(e) ?? [asStr(eo?.code) ?? (typeof eo?.code === "number" ? String(eo.code) : null), asStr(eo?.title), asStr(eo?.message)].filter(Boolean).join(" ");
    error = text ? maskPhonesInText(text).slice(0, 300) : "failed";
  }
  return { ids, status, at, error };
}

/** Pages read per conversation at most (each is one request of the 60/min budget shared with the sign-up codes). */
export const STATUS_MAX_PAGES = 3;
/** The wait before each later page — the same ≥ 1 s spacing as between conversations (R3). */
export const STATUS_PAGE_GAP_MS = 1000;

function messageList(body: unknown): unknown[] {
  const b = asObj(body);
  const data = b?.data;
  return Array.isArray(b?.messages)
    ? b.messages
    : Array.isArray(asObj(data)?.messages)
      ? (asObj(data)?.messages as unknown[])
      : Array.isArray(data)
        ? data
        : Array.isArray(body)
          ? (body as unknown[])
          : [];
}

function nextCursorOf(body: unknown): string | null {
  const b = asObj(body);
  const p = asObj(b?.pagination) ?? asObj(asObj(b?.data)?.pagination);
  if (!p || p.hasMore !== true) return null;
  return asStr(p.nextCursor);
}

/**
 * The delivery statuses of one conversation's messages
 * (GET /inbox/conversations/{id}/messages).
 *
 * Owner's live test (2026-12-07): Zernio lists OLDEST first, 100 a page, so in
 * a long conversation the campaign's messages were never on the page read
 * («تحديث الحالات» → checked 0). Now newest first (`sortOrder=desc`), and with
 * `wantIds` the cursor is followed until every wanted id is found, the oldest
 * message on a page predates `since` (the campaign's first send), there is no
 * next cursor, or `maxPages`. A failure after page 1 keeps what was found.
 */
export async function fetchConversationStatuses(input: {
  env: ZernioEnv;
  fetchImpl: OutreachFetch;
  conversationId: string;
  timeoutMs?: number;
  wantIds?: readonly string[];
  since?: string | null;
  maxPages?: number;
  /** injectable for tests */
  sleep?: (ms: number) => Promise<void>;
}): Promise<
  | { ok: true; statuses: PulledStatus[]; rateLimited: boolean }
  | { ok: false; error: string; httpStatus: number | null }
> {
  const config = readZernioConfig(input.env);
  if (!config.ready || !config.apiKey || !config.accountId) return { ok: false, error: "zernio_unconfigured", httpStatus: null };
  const base =
    `${ZERNIO_API_BASE}/inbox/conversations/${encodeURIComponent(input.conversationId)}/messages` +
    `?accountId=${encodeURIComponent(config.accountId)}&sortOrder=desc`;
  const want = new Set((input.wantIds ?? []).filter((x) => typeof x === "string" && x !== ""));
  const sinceMs = input.since ? Date.parse(input.since) : NaN;
  const maxPages = want.size > 0 ? Math.max(1, Math.min(input.maxPages ?? STATUS_MAX_PAGES, 10)) : 1;

  const sleep = input.sleep ?? realSleep;
  const statuses: PulledStatus[] = [];
  let rateLimited = false;
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    if (page > 0) await sleep(STATUS_PAGE_GAP_MS);
    const url = cursor ? `${base}&cursor=${encodeURIComponent(cursor)}` : base;
    // note 3: a transient 502 / 503 / 504 is asked again inside this page's cap
    const r = await callZernioRead(input.fetchImpl, url, { method: "GET", headers: headersFor(config.apiKey) }, input.timeoutMs ?? STATUS_TIMEOUT_MS, sleep);
    if (r.kind !== "response" || !r.ok) {
      if (page > 0) {
        // keep what the earlier pages found; a 429 still stops the caller's round
        rateLimited = r.kind === "response" && r.status === 429;
        break;
      }
      if (r.kind === "timeout") return { ok: false, error: "timeout", httpStatus: null };
      if (r.kind === "network") return { ok: false, error: `network${r.code ? `: ${r.code}` : ""}`, httpStatus: null };
      return { ok: false, error: zernioErrorText(r.status, r.body), httpStatus: r.status };
    }
    const list = messageList(r.body);
    for (const raw of list) {
      const st = pulledStatusOf(raw);
      if (!st) continue;
      statuses.push(st);
      for (const id of st.ids) want.delete(id);
    }
    if (want.size === 0) break;
    cursor = nextCursorOf(r.body);
    if (!cursor) break;
    if (Number.isFinite(sinceMs)) {
      const times = list
        .map((m) => {
          const o = asObj(m);
          const t = eventTime(o?.sentAt) ?? eventTime(o?.createdAt);
          return t ? Date.parse(t) : NaN;
        })
        .filter((t) => Number.isFinite(t));
      if (times.length > 0 && Math.min(...times) < sinceMs) break;
    }
  }
  return { ok: true, statuses, rateLimited };
}
