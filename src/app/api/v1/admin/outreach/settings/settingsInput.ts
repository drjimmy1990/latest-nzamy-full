/**
 * PUT /api/v1/admin/outreach/settings — the pure check of its body, so
 * `node --test` executes it (./settingsInput.test.ts). The route imports
 * next/server and cannot load there.
 *
 * Any of the fields may be sent; an unknown key is ignored; a known key
 * with a bad value is a 400 naming it. The limits are the migration's own
 * CHECKs (20261230_10 outreach_settings), so a value that passes here never
 * fails there.
 */
import { ALWAYS_STOP_KEYWORDS, triggerStopClash } from "../../../../../../lib/outreach/replyClassify.ts";
import { DOCUMENT_NAME_MAX, isTrack, TRACK_TEXT_MAX } from "../../../../../../lib/outreach/autoReplyMedia.ts";
import type { AutoReplyTrack, TrackReply } from "../../../../../../lib/outreach/autoReplyMedia.ts";

export type OutreachSettingsPatch = Partial<{
  video_url: string | null;
  brochure_url: string | null;
  auto_reply_text: string;
  stop_reply_text: string | null;
  stop_keywords: string[];
  daily_limit: number;
  send_interval_ms: number;
  /** Owner's note 4 (20270101_10): the TEST numbers a super admin may re-test a template on. */
  test_phones: string[];
  /** §3 (20270101_20): «كلمات/أزرار تشغيل الرد الآلي». */
  trigger_keywords: string[];
  /** §3 (20270101_20): per campaign kind, the video / PDF / link / text; the route merges it into the stored object. */
  auto_replies: Partial<Record<AutoReplyTrack, TrackReply>>;
}>;

const URL_MAX = 1000;
const AUTO_REPLY_MAX = 2000;
const STOP_REPLY_MAX = 1000;
const KEYWORDS_MAX = 50;
const KEYWORD_MAX = 100;
/** The migration's CHECK (20270101_20): 1..30 triggers. */
export const TRIGGERS_MAX = 30;

/** An https URL of ≤ 1000 chars with a host, or null for "", null; anything else is undefined (refused). */
function httpsUrl(v: unknown): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s) return null;
  if (s.length > URL_MAX || !/^https:\/\//i.test(s) || /\s/.test(s)) return undefined;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || !u.hostname) return undefined;
  } catch {
    return undefined;
  }
  return s;
}

/** The migration's CHECK (20270101_10): at most five test numbers. */
export const TEST_PHONES_MAX = 5;

/**
 * One test number, strictly: Arabic-Indic digits made Latin, spaces / dashes /
 * «+» dropped, then a leading 00 / 966 / 0 dropped; valid iff 5 and 8 digits
 * are left → +9665XXXXXXXX. Anything else (letters, two numbers) is null.
 */
function strictSaudiMobile(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[\s\-+()]/g, "");
  if (!/^\d+$/.test(s)) return null;
  let d = s;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("966")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^5\d{8}$/.test(d) ? `+966${d}` : null;
}

/** The body → the columns to write, or an Arabic error. */
export function parseSettingsPatch(body: unknown): { patch: OutreachSettingsPatch } | { error: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  const has = (k: string) => Object.prototype.hasOwnProperty.call(b, k);
  const patch: OutreachSettingsPatch = {};

  for (const key of ["video_url", "brochure_url"] as const) {
    if (!has(key)) continue;
    const url = httpsUrl(b[key]);
    if (url === undefined) {
      return { error: key === "video_url" ? "رابط الفيديو يجب أن يبدأ بـ https://" : "رابط البروشور يجب أن يبدأ بـ https://" };
    }
    patch[key] = url;
  }

  if (has("auto_reply_text")) {
    const t = typeof b.auto_reply_text === "string" ? b.auto_reply_text.trim() : "";
    if (!t || t.length > AUTO_REPLY_MAX) return { error: `نص الرد الآلي بين حرف و${AUTO_REPLY_MAX} حرف` };
    patch.auto_reply_text = t;
  }

  if (has("stop_reply_text")) {
    const v = b.stop_reply_text;
    if (v !== null && typeof v !== "string") return { error: "نص رد الإيقاف غير صالح" };
    const t = typeof v === "string" ? v.trim() : "";
    if (t.length > STOP_REPLY_MAX) return { error: `نص رد الإيقاف لا يتجاوز ${STOP_REPLY_MAX} حرف` };
    patch.stop_reply_text = t || null;
  }

  if (has("stop_keywords")) {
    if (!Array.isArray(b.stop_keywords)) return { error: "كلمات الإيقاف قائمة نصوص" };
    const out: string[] = [];
    for (const k of b.stop_keywords) {
      if (typeof k !== "string") return { error: "كلمات الإيقاف قائمة نصوص" };
      const t = k.replace(/\s+/g, " ").trim();
      if (!t) continue;
      if (t.length > KEYWORD_MAX) return { error: `كلمة الإيقاف لا تتجاوز ${KEYWORD_MAX} حرف` };
      if (!out.includes(t)) out.push(t);
    }
    // Review M5: a lawyer's typed «إيقاف» / «ايقاف» must always stop the
    // messages, so both are always saved (replyClassify unions them again
    // when it reads a reply). The list is therefore never empty.
    for (const k of ALWAYS_STOP_KEYWORDS) if (!out.includes(k)) out.push(k);
    if (out.length > KEYWORDS_MAX) return { error: `كلمات الإيقاف ${KEYWORDS_MAX} كلمة على الأكثر (مع «إيقاف» و«ايقاف»)` };
    patch.stop_keywords = out;
  }

  if (has("daily_limit")) {
    const n = b.daily_limit;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 100_000) return { error: "الحد اليومي عدد صحيح بين 1 و100000" };
    patch.daily_limit = n;
  }

  if (has("send_interval_ms")) {
    const n = b.send_interval_ms;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 2000 || n > 60_000) {
      // review M10: 2 s floor — the number also sends the sign-up codes, and Zernio allows 60 requests a minute
      return { error: "الفاصل بين رسالتين بين ثانيتين و60 ثانية" };
    }
    patch.send_interval_ms = n;
  }

  if (has("test_phones")) {
    // Only a super admin may send this key: the route checks the role.
    if (!Array.isArray(b.test_phones)) return { error: "أرقام الاختبار قائمة أرقام" };
    const out: string[] = [];
    for (const raw of b.test_phones) {
      if (typeof raw === "string" && raw.trim() === "") continue;
      const phone = strictSaudiMobile(raw);
      if (!phone) return { error: "أحد أرقام الاختبار غير صالح؛ اكتبه جوالاً سعودياً مثل 05XXXXXXXX." };
      if (!out.includes(phone)) out.push(phone);
    }
    if (out.length > TEST_PHONES_MAX) return { error: `أرقام الاختبار ${TEST_PHONES_MAX} على الأكثر` };
    patch.test_phones = out;
  }

  if (has("trigger_keywords")) {
    if (!Array.isArray(b.trigger_keywords)) return { error: "كلمات تشغيل الرد الآلي قائمة نصوص" };
    const out: string[] = [];
    for (const k of b.trigger_keywords) {
      if (typeof k !== "string") return { error: "كلمات تشغيل الرد الآلي قائمة نصوص" };
      const t = k.replace(/\s+/g, " ").trim();
      if (!t) continue;
      if (t.length > KEYWORD_MAX) return { error: `كلمة التشغيل لا تتجاوز ${KEYWORD_MAX} حرف` };
      if (!out.includes(t)) out.push(t);
    }
    if (out.length === 0) return { error: "اكتب كلمة تشغيل واحدة على الأقل." };
    if (out.length > TRIGGERS_MAX) return { error: `كلمات التشغيل ${TRIGGERS_MAX} كلمة على الأكثر` };
    patch.trigger_keywords = out;
  }

  if (has("auto_replies")) {
    const v = b.auto_replies;
    if (v === null || typeof v !== "object" || Array.isArray(v)) return { error: "إعدادات الرد الآلي لكل حملة غير صالحة" };
    const out: Partial<Record<AutoReplyTrack, TrackReply>> = {};
    for (const [key, raw] of Object.entries(v as Record<string, unknown>)) {
      if (!isTrack(key)) return { error: "نوع حملة غير معروف في الرد الآلي" };
      const r = parseTrackReply(raw);
      if ("error" in r) return { error: r.error };
      out[key] = r.reply;
    }
    if (Object.keys(out).length === 0) return { error: "إعدادات الرد الآلي لكل حملة غير صالحة" };
    patch.auto_replies = out;
  }

  if (Object.keys(patch).length === 0) return { error: "لا توجد حقول للتحديث" };
  return { patch };
}

/** One campaign kind's auto-reply: https links or empty, a PDF with its WhatsApp name, a text ≤ 1500. */
function parseTrackReply(raw: unknown): { reply: TrackReply } | { error: string } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { error: "إعدادات الرد الآلي لكل حملة غير صالحة" };
  const o = raw as Record<string, unknown>;
  const links: Record<"video_url" | "document_url" | "link_url", string | null> = { video_url: null, document_url: null, link_url: null };
  const label = { video_url: "رابط الفيديو", document_url: "رابط البروشور (PDF)", link_url: "رابط صفحة الحملة" } as const;
  for (const k of ["video_url", "document_url", "link_url"] as const) {
    const u = o[k] === undefined ? null : httpsUrl(o[k]);
    if (u === undefined) return { error: `${label[k]} يجب أن يبدأ بـ https://` };
    links[k] = u;
  }
  let documentName: string | null = null;
  if (o.document_name !== undefined && o.document_name !== null) {
    if (typeof o.document_name !== "string") return { error: "اسم ملف البروشور غير صالح" };
    documentName = o.document_name.replace(/\s+/g, " ").trim() || null;
  }
  if (documentName && (documentName.length > DOCUMENT_NAME_MAX || /[\\/]/.test(documentName))) {
    return { error: `اسم ملف البروشور حتى ${DOCUMENT_NAME_MAX} حرف، بلا «/»` };
  }
  if (links.document_url && !documentName) return { error: "اكتب اسم ملف البروشور كما يظهر في واتساب." };
  if (o.text !== undefined && o.text !== null && typeof o.text !== "string") return { error: "نص الرد الآلي غير صالح" };
  const text = typeof o.text === "string" ? o.text.trim() : "";
  if (text.length > TRACK_TEXT_MAX) return { error: `نص الرد الآلي لا يتجاوز ${TRACK_TEXT_MAX} حرف` };
  return { reply: { video_url: links.video_url, document_url: links.document_url, document_name: documentName, link_url: links.link_url, text } };
}

/**
 * §3: a trigger that is also a stop word never fires (a stop wins), so it is
 * refused — checked against the STORED row when only one list is saved
 * (the route passes `before`). null when fine.
 */
export function settingsClash(
  patch: OutreachSettingsPatch,
  before: { stop_keywords?: unknown; trigger_keywords?: unknown },
): string | null {
  if (!patch.trigger_keywords && !patch.stop_keywords) return null;
  const strings = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : null);
  const triggers = patch.trigger_keywords ?? strings(before.trigger_keywords);
  if (!triggers || triggers.length === 0) return null;
  const clash = triggerStopClash(triggers, patch.stop_keywords ?? strings(before.stop_keywords));
  return clash ? `«${clash}» كلمة إيقاف أيضاً، والإيقاف يغلب؛ احذفها من إحدى القائمتين.` : null;
}
