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
import { ALWAYS_STOP_KEYWORDS } from "../../../../../../lib/outreach/replyClassify.ts";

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
}>;

const URL_MAX = 1000;
const AUTO_REPLY_MAX = 2000;
const STOP_REPLY_MAX = 1000;
const KEYWORDS_MAX = 50;
const KEYWORD_MAX = 100;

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

  if (Object.keys(patch).length === 0) return { error: "لا توجد حقول للتحديث" };
  return { patch };
}
