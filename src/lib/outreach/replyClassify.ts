/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07): what a lawyer's reply
 * means.
 *
 *   stop            «إيقاف العرض», «إيقاف» / «ايقاف» (always, review M5), or
 *                   any stop keyword (settings) as the WHOLE message —
 *                   «أريد إيقاف الرسائل؟» is a question, not a stop;
 *   video_brochure  mentions both «فيديو» and «بروشور» (the quick-reply
 *                   «الفيديو والبروشور», or the same words typed);
 *   call_request    mentions both «موعد» and «مكالمة» («تحديد موعد مكالمة»);
 *   text            anything else (it waits in the follow-up list).
 *
 * A quick-reply tap reaches the webhook as `metadata.interactiveId` (the
 * button payload — for a template sent without payloads, Meta uses the
 * button's text) and maybe as `text`; Zernio does not document which, so the
 * interactiveId is read first and the text second.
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

function kindOf(raw: string | null | undefined, stops: Set<string>): ReplyKind | null {
  const f = foldArabic(raw);
  if (!f) return null;
  if (stops.has(f)) return "stop";
  if (f.includes("فيديو") && f.includes("بروشور")) return "video_brochure";
  if (f.includes("موعد") && f.includes("مكالمه")) return "call_request";
  return null;
}

export function classifyReply(
  input: { text?: string | null; interactiveId?: string | null },
  stopKeywords: string[],
): ReplyKind {
  const stops = new Set(
    [STOP_BUTTON_TITLE, ...ALWAYS_STOP_KEYWORDS, ...(Array.isArray(stopKeywords) ? stopKeywords : [])]
      .filter((k): k is string => typeof k === "string")
      .map(foldArabic)
      .filter((k) => k !== ""),
  );
  return kindOf(input.interactiveId, stops) ?? kindOf(input.text, stops) ?? "text";
}
