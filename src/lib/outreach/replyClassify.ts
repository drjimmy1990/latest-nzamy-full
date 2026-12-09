/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07): what a lawyer's reply
 * means.
 *
 *   stop            «إيقاف العرض», «إيقاف» / «ايقاف» (always, review M5), or
 *                   any stop keyword (settings) as the WHOLE message —
 *                   «أريد إيقاف الرسائل؟» is a question, not a stop;
 *   video_brochure  a trigger keyword as the whole message — the saved
 *                   «كلمات/أزرار تشغيل الرد الآلي» (outreach_settings.
 *                   trigger_keywords, 20270101_20), or, when none are
 *                   saved, the four button titles (DEFAULT_TRIGGER_KEYWORDS)
 *                   — or any text mentioning both «فيديو» and «بروشور»;
 *   call_request    mentions both «موعد» and «مكالمة» («تحديد موعد مكالمة»);
 *   text            anything else (it waits in the follow-up list).
 *
 * A quick-reply tap reaches the webhook as `metadata.interactiveId` (the
 * button payload — for a template sent without payloads, Meta uses the
 * button's text) and maybe as `text`; Zernio does not document which, so the
 * interactiveId is read first and the text second.
 *
 * A stop always wins: the stop words are checked before the triggers, and
 * the settings PUT refuses a trigger equal to a stop word (triggerStopClash).
 *
 * Comparison is on folded text: Arabic diacritics and tatweel dropped, the
 * alef / ya / ta-marbuta / hamza-seat variants unified, Arabic-Indic digits
 * made Latin, Latin lower-cased, punctuation and emoji turned to spaces.
 *
 * Pure, with no imports, so `node --test` loads it.
 */

export type ReplyKind = "stop" | "video_brochure" | "call_request" | "text";
export const REPLY_KINDS: readonly ReplyKind[] = ["stop", "video_brochure", "call_request", "text"];

/** The stop button of the approved template; a stop whatever the settings say. */
export const STOP_BUTTON_TITLE = "إيقاف العرض";

/**
 * Owner's live test (2026-12-07): the older lib30 templates carry other
 * button titles. Each is matched as the WHOLE message, like the stop words.
 *   stop:           «إيقاف العروض» (plural);
 *   video_brochure: «الفيديو ورابط التفعيل», «بروشور الترقية»,
 *                   «تفاصيل وشروط العرض» — all three ask for the material.
 */
export const EXTRA_STOP_BUTTON_TITLES: readonly string[] = Object.freeze(["إيقاف العروض"]);
export const VIDEO_BROCHURE_BUTTON_TITLES: readonly string[] = Object.freeze([
  "الفيديو والبروشور",
  "الفيديو ورابط التفعيل",
  "بروشور الترقية",
  "تفاصيل وشروط العرض",
]);

/** The triggers when none are saved (before 20270101_20, or an empty list): the four button titles. */
export const DEFAULT_TRIGGER_KEYWORDS: readonly string[] = VIDEO_BROCHURE_BUTTON_TITLES;

/**
 * Review M5 (2026-12-07): a typed «إيقاف» always stops the messages, whatever
 * the saved stop_keywords say. Unioned in here (classify time) and by the
 * settings PUT (save time, settingsInput.ts).
 */
export const ALWAYS_STOP_KEYWORDS: readonly string[] = Object.freeze(["إيقاف", "ايقاف"]);

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

export function foldArabic(input: string | null | undefined): string {
  let s = String(input ?? "").normalize("NFKC").toLowerCase();
  s = s.replace(/[​-‏‪-‮⁦-⁩﻿]/g, ""); // zero-width / direction marks
  s = s.replace(/[ً-ٰٟـ]/g, ""); // tashkeel, superscript alef, tatweel
  s = s.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  s = s.replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d))).replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
  s = s.replace(/[^ء-يٱ-ۓa-z0-9]+/g, " ");
  return s.trim();
}

// After foldArabic and its digit tables (no temporal-dead-zone trap).
const VIDEO_BROCHURE_FOLDED = new Set(VIDEO_BROCHURE_BUTTON_TITLES.map((t) => foldArabic(t)));

function kindOf(raw: string | null | undefined, stops: Set<string>, triggers: Set<string>): ReplyKind | null {
  const f = foldArabic(raw);
  if (!f) return null;
  if (stops.has(f)) return "stop";
  if (triggers.has(f)) return "video_brochure";
  if (f.includes("فيديو") && f.includes("بروشور")) return "video_brochure";
  if (f.includes("موعد") && f.includes("مكالمه")) return "call_request";
  return null;
}

/** Every stop, folded: the stop buttons, «إيقاف» / «ايقاف», and the saved list. */
function stopSet(stopKeywords: readonly unknown[] | null | undefined): Set<string> {
  return new Set(
    [STOP_BUTTON_TITLE, ...EXTRA_STOP_BUTTON_TITLES, ...ALWAYS_STOP_KEYWORDS, ...(Array.isArray(stopKeywords) ? stopKeywords : [])]
      .filter((k): k is string => typeof k === "string")
      .map(foldArabic)
      .filter((k) => k !== ""),
  );
}

/** The saved triggers, folded; none saved (null, empty) → the four button titles. */
function triggerSet(triggerKeywords: readonly unknown[] | null | undefined): Set<string> {
  const saved = (Array.isArray(triggerKeywords) ? triggerKeywords : [])
    .filter((k): k is string => typeof k === "string")
    .map(foldArabic)
    .filter((k) => k !== "");
  return saved.length > 0 ? new Set(saved) : VIDEO_BROCHURE_FOLDED;
}

export function classifyReply(
  input: { text?: string | null; interactiveId?: string | null },
  stopKeywords: string[],
  triggerKeywords?: readonly string[] | null,
): ReplyKind {
  const stops = stopSet(stopKeywords);
  const triggers = triggerSet(triggerKeywords);
  return kindOf(input.interactiveId, stops, triggers) ?? kindOf(input.text, stops, triggers) ?? "text";
}

/**
 * The first trigger that is also a stop (folded; the built-in stops
 * included), or null. The settings PUT refuses such a list: a stop wins
 * anyway, so the trigger would never fire.
 */
export function triggerStopClash(triggerKeywords: readonly string[], stopKeywords: readonly string[] | null | undefined): string | null {
  const stops = stopSet(stopKeywords);
  return triggerKeywords.find((t) => stops.has(foldArabic(t))) ?? null;
}
