/**
 * Pure helpers of /dashboard/admin/outreach: labels, formatting, CSV bytes,
 * chunking, filters → query string, reply order, and the template preview.
 *
 * The preview is rendered HERE, not with builder B's zernioOutreach.ts: that
 * module also holds the webhook's timing-safe signature check (node:crypto)
 * and the server fetch helpers, which must never reach the browser bundle. The
 * rules below follow the contract in the plan (flat params: header-text vars,
 * then body vars, then URL-button vars; body {{n}} ↔ params[headerVars + n - 1])
 * and the server's buildParams stays the authority on what is actually sent.
 *
 * No runtime imports (types only), so `node --test` loads it (./outreachUi.test.ts).
 */
import type {
  CampaignStatus,
  ContactRow,
  Facets,
  MessageStatus,
  OutreachFilters,
  OutreachTemplate,
  ReplyKind,
  ReplyRow,
  VarSource,
} from "./types.ts";

/* ── labels ─────────────────────────────────────────────────────────────── */

export const IMPORT_FORMAT_AR: Readonly<Record<"gold" | "firms" | "generic", string>> = Object.freeze({
  gold: "قائمة المحامين المرخّصين",
  firms: "قائمة المكاتب والشركات",
  generic: "قائمة عامة (اسم وجوال)",
});

export const SOURCE_AR: Readonly<Record<string, string>> = Object.freeze({
  gold: "قائمة المحامين",
  firms: "قائمة المكاتب",
  generic: "قائمة عامة",
  manual: "أُضيف يدوياً",
});

export const IMPORT_STATUS_AR: Readonly<Record<string, string>> = Object.freeze({
  running: "لم يكتمل",
  done: "اكتمل",
  failed: "فشل",
});

export const CAMPAIGN_STATUS_AR: Readonly<Record<CampaignStatus, string>> = Object.freeze({
  ready: "جاهزة للإرسال",
  sending: "قيد الإرسال",
  paused: "موقوفة مؤقتاً",
  done: "اكتملت",
  cancelled: "أُلغيت",
});

export const MESSAGE_STATUS_AR: Readonly<Record<MessageStatus, string>> = Object.freeze({
  queued: "في الانتظار",
  sending: "قيد الإرسال",
  sent: "أُرسلت",
  delivered: "وصلت",
  read: "قُرئت",
  failed: "فشلت",
  skipped: "تُخطّيت",
});

export const MESSAGE_STATUS_ORDER: readonly MessageStatus[] = Object.freeze([
  "queued",
  "sending",
  "sent",
  "delivered",
  "read",
  "failed",
  "skipped",
]);

export const REPLY_KIND_AR: Readonly<Record<ReplyKind, string>> = Object.freeze({
  call_request: "طلب موعد مكالمة",
  video_brochure: "طلب الفيديو والبروشور",
  text: "رد نصي",
  stop: "طلب إيقاف العرض",
});

export const OPT_OUT_SOURCE_AR: Readonly<Record<string, string>> = Object.freeze({
  button: "ضغط زر «إيقاف العرض»",
  reply: "ردّ بكلمة إيقاف",
  manual: "أُوقف يدوياً",
});

export const AUTO_REPLY_STATUS_AR: Readonly<Record<string, string>> = Object.freeze({
  sent: "أُرسل الرد الآلي",
  failed: "فشل الرد الآلي",
  skipped: "لم يُرسل رد آلي",
});

export const FIELD_AR: Readonly<Record<Extract<VarSource, { kind: "field" }>["field"], string>> = Object.freeze({
  first_last: "الاسم الأول واسم العائلة",
  first_name: "الاسم الأول",
  full_name: "الاسم الكامل",
  city: "المدينة",
  office_name: "اسم المكتب",
});

export const HEADER_FORMAT_AR: Readonly<Record<string, string>> = Object.freeze({
  IMAGE: "صورة",
  VIDEO: "فيديو",
  DOCUMENT: "مستند",
  TEXT: "نص",
});

export function kindAr(c: Pick<ContactRow, "is_lawyer" | "is_firm">): string {
  if (c.is_lawyer && c.is_firm) return "محامٍ ومكتب";
  if (c.is_lawyer) return "محامٍ";
  if (c.is_firm) return "مكتب أو شركة";
  return "—";
}

/* ── formatting ─────────────────────────────────────────────────────────── */

export function fmtNum(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US");
}

function validDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fmtDateTime(iso: string | null | undefined): string {
  const d = validDate(iso);
  if (!d) return "—";
  return d.toLocaleString("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" });
}

export function fmtDay(iso: string | null | undefined): string {
  const d = validDate(iso);
  if (!d) return "—";
  return d.toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { timeZone: "Asia/Riyadh", dateStyle: "medium" });
}

/** 75_000 → "01:15"; 3_725_000 → "1:02:05". */
export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (x: number) => String(x).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
}

/* ── import ─────────────────────────────────────────────────────────────── */

export const IMPORT_CHUNK_SIZE = 500;

export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size < 1) throw new RangeError("chunk size must be a positive integer");
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Excel and other spreadsheet files: the importer reads CSV only (no spreadsheet library). */
export function isSpreadsheetFile(name: string): boolean {
  return /\.(xlsx|xlsm|xlsb|xls|ods|numbers)$/i.test(name.trim());
}

/**
 * The CSV's bytes as text. UTF-8 first (with or without BOM); a file that is
 * not valid UTF-8 is most often Excel's plain «CSV» on an Arabic Windows,
 * which is Windows-1256, so that is tried next. `encoding` tells the page which
 * one was used so it can say so.
 */
export function decodeCsvBytes(bytes: Uint8Array): { text: string; encoding: "utf-8" | "windows-1256" } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1256").decode(bytes), encoding: "windows-1256" };
  }
}

export function countInvalid(invalid: readonly { reason: string }[]): { no_phone: number; bad_phone: number } {
  let noPhone = 0;
  let badPhone = 0;
  for (const r of invalid) {
    if (r.reason === "no_phone") noPhone += 1;
    else badPhone += 1;
  }
  return { no_phone: noPhone, bad_phone: badPhone };
}

/* ── filters ────────────────────────────────────────────────────────────── */

/** Drops empty / default values so the query string carries only what narrows the list. */
export function cleanFilters(f: OutreachFilters): OutreachFilters {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === null) continue;
    if (typeof v === "string") {
      const t = v.trim();
      if (t === "" || t === "any") continue;
      out[k] = t;
    } else if (Array.isArray(v)) {
      if (v.length > 0) out[k] = v;
    } else if (typeof v === "number") {
      if (Number.isFinite(v)) out[k] = v;
    } else if (typeof v === "boolean") {
      if (v) out[k] = v;
    }
  }
  // a template mode without a template narrows nothing; a template without a
  // mode means «لم يُرسل لهم», as the dropdown shows (review C1 — the same
  // rule as sanitizeFilters and outreach_search)
  if (!out.template) delete out.templateMode;
  else if (out.templateMode !== "sent") out.templateMode = "not_sent";
  // «هم فقط» (20261231_20): outreach_search keeps the opted-out only with includeOptedOut
  if (out.optedOutOnly) out.includeOptedOut = true;
  // created_desc is the server's default order
  if (out.order === "created_desc") delete out.order;
  return out as OutreachFilters;
}

/**
 * The body of POST contacts/search (review M2): the filters travel in the
 * body, never in a URL, because they carry the search text (a name or a
 * phone number) and a query string lands in the access logs.
 */
export function contactsSearchBody(f: OutreachFilters, limit: number, offset: number): { filters: OutreachFilters; limit: number; offset: number } {
  return { filters: cleanFilters(f), limit, offset };
}

/** POST campaigns' `skipped` (review C3: alreadySent beside optedOut). */
export type CreateSkipped = { optedOut: number; alreadySent: number; missing: number };

/**
 * The create result's notice: who the new campaign left out and why, only
 * the non-zero reasons; null when nobody was left out.
 */
export function createdSkippedNote(s: Partial<CreateSkipped> | null | undefined): string | null {
  if (!s) return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const parts: string[] = [];
  if (n(s.alreadySent)) parts.push(`${fmtNum(n(s.alreadySent))} وصلهم هذا القالب من قبل`);
  if (n(s.optedOut)) parts.push(`${fmtNum(n(s.optedOut))} أوقفوا رسائل العرض`);
  if (n(s.missing)) parts.push(`${fmtNum(n(s.missing))} حُذفوا من القائمة`);
  return parts.length ? `أُنشئت الحملة دون: ${parts.join("، ")}.` : null;
}

/** Whether two filter sets narrow the list the same way (blank values, key order and list order ignored). */
/**
 * Owner's note 4: the confirmation's line under the server's count (dryRun) —
 * who will not receive the template and why; null when nobody is left out.
 */
export function previewSkippedNote(s: Partial<CreateSkipped> | null | undefined): string | null {
  const body = createdSkippedNote(s);
  return body ? body.replace(/^أُنشئت الحملة دون: /, "لن يصل القالب إلى: ") : null;
}

export function sameFilters(a: OutreachFilters, b: OutreachFilters): boolean {
  const canon = (f: OutreachFilters) => {
    const c = cleanFilters(f) as Record<string, unknown>;
    return JSON.stringify(
      Object.keys(c)
        .sort()
        .map((k) => [k, Array.isArray(c[k]) ? [...(c[k] as unknown[])].map(String).sort() : c[k]]),
    );
  };
  return canon(a) === canon(b);
}

/** How many filters are set (for the «الفلاتر (٣)» badge). */
export function activeFilterCount(f: OutreachFilters): number {
  const c = cleanFilters(f) as Record<string, unknown>;
  let n = 0;
  for (const k of Object.keys(c)) {
    if (k === "order" || k === "templateMode") continue;
    if (k === "includeOptedOut" && c.optedOutOnly) continue; // one choice: «هم فقط»
    n += 1;
  }
  return n;
}

/** «من أوقفوا العرض» in the contacts filters: hidden (default), shown too, or only them (20261231_20). */
export type OptOutMode = "hide" | "show" | "only";

export function optOutModeOf(f: OutreachFilters): OptOutMode {
  if (f.optedOutOnly) return "only";
  return f.includeOptedOut ? "show" : "hide";
}

export function withOptOutMode(f: OutreachFilters, mode: OptOutMode): OutreachFilters {
  const rest: OutreachFilters = { ...f };
  delete rest.includeOptedOut;
  delete rest.optedOutOnly;
  if (mode === "show") return { ...rest, includeOptedOut: true };
  if (mode === "only") return { ...rest, includeOptedOut: true, optedOutOnly: true };
  return rest;
}

/**
 * The «الردود» choice. «طلب إيقاف العرض» also shows the opted-out: everyone who
 * asked to stop is opted out, so with them hidden the list would always be empty.
 */
export function withReplied(f: OutreachFilters, replied: NonNullable<OutreachFilters["replied"]>): OutreachFilters {
  const next: OutreachFilters = { ...f, replied };
  return replied === "stop" && optOutModeOf(next) === "hide" ? withOptOutMode(next, "show") : next;
}

/**
 * What the pick buttons must say about the applied filters. The pick always
 * drops includeOptedOut (contacts/pick), so:
 *   - "only": «هم فقط» — the pick would match nobody; the buttons are disabled.
 *   - "stop": «طلب إيقاف العرض» with the opted-out shown — the list shows every
 *     stop-replier, the pick only those brought back in; the buttons say so.
 */
export function pickNoteOf(f: OutreachFilters): "only" | "stop" | null {
  const mode = optOutModeOf(f);
  if (mode === "only") return "only";
  if (f.replied === "stop" && mode === "show") return "stop";
  return null;
}

/* ── replies ────────────────────────────────────────────────────────────── */

/**
 * The follow-up order (plan UI §4): call requests first, then video/brochure
 * requests that did NOT get the auto-reply, then free text, then answered
 * video/brochure requests, then stops (already handled by the opt-out). Newest
 * first inside each group.
 */
export function replyRank(r: Pick<ReplyRow, "kind" | "auto_reply_status">): number {
  if (r.kind === "call_request") return 0;
  if (r.kind === "video_brochure") return r.auto_reply_status === "sent" ? 3 : 1;
  if (r.kind === "text") return 2;
  return 4;
}

export function sortReplies<T extends Pick<ReplyRow, "kind" | "auto_reply_status" | "received_at">>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const r = replyRank(a) - replyRank(b);
    if (r !== 0) return r;
    return (Date.parse(b.received_at) || 0) - (Date.parse(a.received_at) || 0);
  });
}

const MEDIA_AR: Readonly<Record<string, string>> = Object.freeze({
  audio: "مقطع صوتي",
  image: "صورة",
  video: "فيديو",
  file: "ملف",
  sticker: "ملصق",
  share: "رابط مُشارَك",
});

/**
 * What a reply carried besides text (owner's live test 2026-12-07: voice
 * notes showed as empty cards). Zernio's first attachment: `type` and, for a
 * voice note, `payload.voice` (read from JSON as the string "true").
 */
export function mediaLabel(type: string | null | undefined, voice: string | boolean | null | undefined): string | null {
  const t = typeof type === "string" ? type.trim().toLowerCase() : "";
  if (!t) return null;
  if (t === "audio" && (voice === true || voice === "true")) return "رسالة صوتية";
  return MEDIA_AR[t] ?? "مرفق";
}

/**
 * The «فلاتر إضافية» button names only what the panel will show: العضوية and
 * التوثيق appear only when the lists carry them (owner's live test 2026-12-07).
 */
export function extraFiltersLabel(facets: Pick<Facets, "memberships" | "verifications"> | null | undefined): string {
  const parts = ["القالب", "عدد مرات الإرسال وتاريخه"];
  if ((facets?.memberships ?? []).length > 0) parts.push("العضوية");
  if ((facets?.verifications ?? []).length > 0) parts.push("التوثيق");
  parts.push("المصدر");
  return `فلاتر إضافية: ${parts.join("، ")}`;
}

/* ── campaigns ──────────────────────────────────────────────────────────── */

export function campaignProgress(counts: Partial<Record<MessageStatus, number>> | undefined, total: number) {
  const c = (s: MessageStatus) => (counts && typeof counts[s] === "number" ? (counts[s] as number) : 0);
  const delivered = c("delivered") + c("read");
  const sentOk = c("sent") + delivered;
  const failed = c("failed");
  const skipped = c("skipped");
  const waiting = c("queued") + c("sending");
  const finished = sentOk + failed + skipped;
  const base = Math.max(total, finished + waiting, 1);
  return { sentOk, delivered, read: c("read"), failed, skipped, waiting, finished, pct: Math.round((finished / base) * 100) };
}

/* ── settings ───────────────────────────────────────────────────────────── */

export function isHttpsUrl(s: string): boolean {
  try {
    const u = new URL(s.trim());
    return u.protocol === "https:" && !!u.hostname;
  } catch {
    return false;
  }
}

/** «إيقاف، stop\nالغاء» → ["إيقاف","stop","الغاء"] (trimmed, de-duplicated, blanks dropped). */
export function parseKeywords(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,،\n\r]+/)) {
    const k = part.trim().replace(/\s+/g, " ");
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
  }
  return out;
}

/* ── template preview ───────────────────────────────────────────────────── */

export type PreviewContact = { full_name: string | null; city: string | null; office_name: string | null };
type FieldName = Extract<VarSource, { kind: "field" }>["field"];

/*
 * MIRROR of builder B's src/lib/outreach/zernioOutreach.ts (greetingName,
 * cleanParam, fieldValue, buildParams, renderPreview). That module imports
 * node:crypto and the server fetch helpers, so the browser cannot import it;
 * outreachUi.test.ts runs both on the same inputs and fails if they drift.
 */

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
/** Binds the last word to the one before it: «آل سعود», «بن لادن». */
const JOIN_PREV = new Set(["آل", "ال", "بن", "ابن", "بنت", "أبو", "ابو", "عبد"]);

function nameWords(full: string | null | undefined): string[] {
  const s = String(full ?? "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[\u064B-\u0670\u065F\u0640]/g, "") // tashkeel, tatweel
    .replace(/[^\u0621-\u064A\u0671-\u06D3A-Za-z\s]/g, " ") // letters only
    .trim();
  const words = s.split(/\s+/).filter(Boolean);
  while (words.length > 0 && TITLES.has(words[0])) words.shift();
  while (words.length > 0 && (JOIN_PREV.has(words[words.length - 1]) || JOIN_NEXT.has(words[words.length - 1]))) words.pop();
  return words;
}

/** The name to greet with ("" for no name or an organisation → the fallback is used). */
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

/** Whitespace collapsed (WhatsApp refuses new lines / tabs / runs of spaces in a parameter), capped. */
function cleanParam(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function fieldValue(c: PreviewContact, field: FieldName): string {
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

/** The template's slots; mapping[i] fills paramSlots[i] (header → body → button, as the server builds them). */
export function orderedSlots(t: OutreachTemplate): OutreachTemplate["paramSlots"] {
  return t.paramSlots;
}

/** The body's first variable → «الاسم الأول واسم العائلة» with «الزميل»; anything else → fixed text from the example. */
export function defaultMapping(t: OutreachTemplate): VarSource[] {
  const firstBody = t.paramSlots.findIndex((s) => s.where === "body");
  return t.paramSlots.map((s, i) =>
    i === firstBody ? { kind: "field", field: "first_last", fallback: "الزميل" } : { kind: "text", value: s.example ?? "" },
  );
}

/**
 * Arabic problems that block creating the campaign; empty = ok. The server
 * refuses a contact whose value AND fallback are empty, so a field needs a
 * fallback and a fixed text must not be blank.
 */
export function mappingProblems(t: OutreachTemplate, mapping: readonly VarSource[]): string[] {
  const out: string[] = [];
  if (mapping.length !== t.paramCount) out.push("عدد المتغيرات لا يطابق القالب؛ أعد اختيار القالب.");
  t.paramSlots.forEach((s, i) => {
    const m = mapping[i];
    if (!m) return;
    const max = s.where === "header" ? 60 : 1000;
    if (m.kind === "text" && !cleanParam(m.value, max)) out.push(`${s.label}: النص الثابت فارغ.`);
    if (m.kind === "field" && !cleanParam(m.fallback, max)) out.push(`${s.label}: أدخل قيمة بديلة لمن لا تتوفر بياناته (مثل «الزميل»).`);
  });
  return out;
}

/** One contact's flat params as the server's buildParams would make them ("" where it would refuse). */
export function previewParams(t: OutreachTemplate, mapping: readonly VarSource[], c: PreviewContact): string[] {
  return t.paramSlots.map((s, i) => {
    const m = mapping[i];
    if (!m) return "";
    const max = s.where === "header" ? 60 : 1000;
    return m.kind === "text" ? cleanParam(m.value, max) : cleanParam(fieldValue(c, m.field), max) || cleanParam(m.fallback, max);
  });
}

export type TextSegment = { kind: "text"; text: string } | { kind: "var"; n: number; value: string | null };

/** The distinct {{n}} numbers of a text, ascending. */
function varNumbers(text: string): number[] {
  const seen = new Set<number>();
  for (const m of text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) seen.add(Number(m[1]));
  return [...seen].sort((a, b) => a - b);
}

/**
 * Splits `{{n}}` out of a template text. With params, a variable is filled
 * from `params[offset + rank]`, rank = its place among the text's distinct
 * numbers (as the server does); an empty value stays a variable.
 */
export function segmentTemplate(text: string, params: readonly string[] | null, offset: number): TextSegment[] {
  const order = varNumbers(text);
  const out: TextSegment[] = [];
  const re = /\{\{\s*(\d+)\s*\}\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    const n = Number(m[1]);
    const v = params ? params[offset + order.indexOf(n)] : undefined;
    out.push({ kind: "var", n, value: typeof v === "string" && v !== "" ? v : null });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

/** Where the body's first variable sits in the flat params. */
export function bodyOffset(t: OutreachTemplate): number {
  return t.header?.varCount ?? 0;
}

/** The body as one contact would read it (= the server's renderPreview). */
export function renderBody(t: OutreachTemplate, params: readonly string[]): string {
  return segmentTemplate(t.body.text, params, bodyOffset(t))
    .map((s) => (s.kind === "text" ? s.text : (s.value ?? `{{${s.n}}}`)))
    .join("");
}
