/**
 * reviewAutoModeration.ts — the automatic check of a verified lawyer's
 * platform review (owner replies of 1 Dec 2026, file 01 §٧ «س٢٦م»; batch l23
 * «reviews»):
 *
 *   «التقييم النظيف الواضح يُعتمد ويُنشر آلياً مع إشعار فوري للمالك وزر
 *    إخفاء/تعليق، بينما يُحجز أي تقييم فيه إساءة أو أرقام هواتف أو روابط أو
 *    شبهة سبام للمراجعة اليدوية لـ super_admin و partner_ops».
 *
 * Order (decideReviewModeration):
 *   1. fixed rules on the body AND the public display name (both are printed
 *      on the card): phone numbers (Arabic and Persian digits too), links and
 *      domain names, e-mails, @handles, a request to be contacted / a promo
 *      code, repeated characters or words, a short Arabic + English abuse
 *      list. Any hit → held, and the text never reaches the AI;
 *   2. the switch `reviews_auto_moderation` off → held («switch_off»), as
 *      before the switch existed (every review waits for a moderator);
 *   3. no AI key on the server → held («ai_unavailable»);
 *   4. ONE AI classification (reviewAiCheck.ts): exactly "clean" → approve;
 *      abusive / spam / off_topic / personal_data → held with that reason;
 *      blocked, error, timeout, unreadable answer → held (fail closed).
 *
 * The decision is stored by public.platform_review_auto_approve /
 * _auto_hold (20261223_40), bound to the text that was checked.
 *
 * Pure (no imports), so `node --test` loads it and the admin page can import
 * the Arabic reason names.
 */

/** Reasons the fixed rules hold a review for. */
export type ReviewRuleCode = "phone" | "url" | "email" | "handle" | "solicit" | "repeated" | "abuse";
/** The AI's answer categories (the only values accepted from it). */
export const REVIEW_AI_VERDICTS = ["clean", "abusive", "spam", "off_topic", "personal_data"] as const;
export type ReviewAiVerdict = (typeof REVIEW_AI_VERDICTS)[number];

export type ReviewReasonCode =
  | ReviewRuleCode
  | "ai_clean"
  | "ai_abusive"
  | "ai_spam"
  | "ai_off_topic"
  | "ai_personal_data"
  | "ai_blocked"
  | "ai_error"
  | "ai_timeout"
  | "ai_unavailable"
  | "switch_off";

/** The admin page's Arabic name for each stored reason code (staff-facing only). */
export const REVIEW_REASON_AR: Readonly<Record<ReviewReasonCode, string>> = Object.freeze({
  phone: "رقم هاتف",
  url: "رابط أو اسم موقع",
  email: "بريد إلكتروني",
  handle: "معرّف حساب (@)",
  solicit: "طلب تواصل أو ترويج",
  repeated: "تكرار أحرف أو كلمات (شبهة إعلان مزعج)",
  abuse: "لفظ مسيء",
  ai_clean: "نص سليم واضح",
  ai_abusive: "إساءة",
  ai_spam: "إعلان أو ترويج مزعج",
  ai_off_topic: "خارج موضوع المنصة",
  ai_personal_data: "بيانات شخصية",
  ai_blocked: "رفض الفحص الآلي قراءة النص",
  ai_error: "تعذّر الفحص الآلي",
  ai_timeout: "انتهت مهلة الفحص الآلي",
  ai_unavailable: "الفحص الآلي غير مفعّل على الخادم",
  switch_off: "النشر الآلي موقوف",
});

/** Stored reason text ("phone,url") → the Arabic names, unknown codes dropped. */
export function reviewReasonsAr(stored: string | null | undefined): string[] {
  if (!stored) return [];
  return stored
    .split(",")
    .map((c) => c.trim())
    .filter((c): c is ReviewReasonCode => Object.hasOwn(REVIEW_REASON_AR, c))
    .map((c) => REVIEW_REASON_AR[c]);
}

// ── normalisation ───────────────────────────────────────────────────────────

const ZERO_WIDTH = /[​-‏‪-‮⁠-⁤﻿­]/g;
const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const TATWEEL = /ـ/g;

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits → 0-9. */
export function asciiDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (d) => {
    const c = d.charCodeAt(0);
    return String(c >= 0x06f0 ? c - 0x06f0 : c - 0x0660);
  });
}

/**
 * The form every rule reads: NFKC (presentation forms, full-width digits),
 * ASCII digits, no zero-width / bidi marks, no diacritics, no tatweel, one
 * alef, ى → ي, ة → ه, lower case.
 */
export function normalizeReviewText(text: string): string {
  return asciiDigits(text.normalize("NFKC"))
    .replace(ZERO_WIDTH, "")
    .replace(TASHKEEL, "")
    .replace(TATWEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase();
}

// ── the fixed rules ─────────────────────────────────────────────────────────

/**
 * A phone number: 9+ digits, allowing at most two separators (space - . / ( ))
 * between two digits, with an optional + or 00. Short numbers (م/237,
 * ١٤٤٧هـ, «2025 2026», a date 1447/05/12) are not phones.
 */
const PHONE = /(?:\+|00)?\d(?:[\s\-./()]{0,2}\d){8,}/;
const URL_SCHEME = /\b(?:https?:\/\/|www\.)/i;
// a dot with no space ("site.com"), or an obfuscated one ("site [.] com", "site (.) com")
const DOMAIN =
  /\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.|\s?\[\.\]\s?|\s?\(\.\)\s?)(?:com|net|org|sa|io|me|co|info|app|link|ly|xyz|store|shop|online|site|biz|tv|ai|dev|gg|cc|to|ae|page|top|club|website)\b/i;
const DOMAIN_WORDS = /(?:دوت|نقطه)\s*(?:كوم|نت|اورج)|\bdot\s?(?:com|net|org)\b/i;
const EMAIL = /[a-z0-9._%+-]+\s?@\s?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/i;
const HANDLE = /(?:^|[^\p{L}\p{N}_.])@[\p{L}\p{N}_.]{2,}/u;
const CHAR_RUN = /(\S)\1{5,}/u;
const WORD_RUN = /(?:^|\s)(\S+)(?:\s+\1){3,}(?=\s|$)/u;

/**
 * Promotion cues (normalised, matched on whole words). Arabic contact verbs
 * («اتصل بي», «تواصلوا معي», «كلمني») are left out on purpose: the same
 * spelling is also the past tense («the support team called me»), and the
 * contact data itself (phone, e-mail, link, @handle) is caught above.
 */
const SOLICIT_PHRASES = [
  "كود خصم",
  "كود الخصم",
  "رابط في البايو",
  "contact me",
  "call me",
  "dm me",
  "text me",
  "whatsapp me",
  "promo code",
  "discount code",
].map((p) => wordsOf(normalizeReviewText(p)));

/** " w1 w2 … " — letters and digits only, one space between words, a space at both ends. */
function wordsOf(normalized: string): string {
  return ` ${normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ")} `;
}

/** A short list of insults (Arabic + English); whole words only, after normalisation. */
const ABUSE_WORDS_SOURCE = [
  // Arabic
  "حمار", "حمير", "كلب", "كلاب", "خنزير", "خنازير", "غبي", "غبية", "اغبياء", "تافه", "تافهة", "تافهين",
  "حقير", "حقيرة", "حقيرين", "زبالة", "وسخ", "وسخين", "قذر", "قذرة", "لعنة", "يلعن", "ملعون", "ملاعين",
  // not «نصاب» (also the zakat threshold) nor «خرا» («فخراً» minus its «ف»)
  "نصابين", "حرامي", "حرامية", "شرموط", "شرموطة", "عاهرة", "قحبة", "منيوك", "خراء", "طز",
  "نذل", "انذال", "سافل", "سفلة", "حثالة", "معفن", "معفنين", "كذاب", "كذابين", "دجال", "دجالين",
  // English
  "fuck", "fucking", "fucked", "shit", "bullshit", "bitch", "bastard", "asshole", "idiot", "idiots",
  "stupid", "moron", "dumb", "crap", "wtf", "stfu", "scammer", "scammers", "loser",
];
const ABUSE_WORDS: ReadonlySet<string> = new Set(ABUSE_WORDS_SOURCE.map(normalizeReviewText));
/** Attached Arabic prefixes stripped before the lookup (longest first). */
const PREFIXES = ["وال", "بال", "فال", "كال", "لل", "ال", "و", "ف", "ب", "ل", "ك"];

function hasAbuse(normalized: string): boolean {
  for (const token of normalized.split(/[^\p{L}\p{N}]+/u)) {
    if (!token) continue;
    if (ABUSE_WORDS.has(token)) return true;
    for (const p of PREFIXES) {
      if (token.length > p.length + 1 && token.startsWith(p) && ABUSE_WORDS.has(token.slice(p.length))) return true;
    }
  }
  return false;
}

/** The fixed rules on one text → the reason codes it hits (empty = none). */
export function reviewRuleHits(text: string): ReviewRuleCode[] {
  const n = normalizeReviewText(text);
  const hits: ReviewRuleCode[] = [];
  if (PHONE.test(n)) hits.push("phone");
  if (URL_SCHEME.test(n) || DOMAIN.test(n) || DOMAIN_WORDS.test(n)) hits.push("url");
  const email = EMAIL.test(n);
  if (email) hits.push("email");
  if (HANDLE.test(email ? n.replace(new RegExp(EMAIL.source, "gi"), " ") : n)) hits.push("handle");
  const words = wordsOf(n);
  if (SOLICIT_PHRASES.some((p) => words.includes(p))) hits.push("solicit");
  if (CHAR_RUN.test(n) || WORD_RUN.test(n)) hits.push("repeated");
  if (hasAbuse(n)) hits.push("abuse");
  return hits;
}

/** The body and the public display name together (both are printed on the card). */
export function reviewRuleHitsFor(body: string, displayName: string | null): ReviewRuleCode[] {
  const all = new Set<ReviewRuleCode>([...reviewRuleHits(body), ...(displayName ? reviewRuleHits(displayName) : [])]);
  return [...all];
}

// ── the decision ────────────────────────────────────────────────────────────

/** What the AI step answered (reviewAiCheck.ts). */
export type ReviewAiOutcome =
  | { kind: "verdict"; verdict: ReviewAiVerdict }
  | { kind: "blocked" }
  | { kind: "error"; detail: string };

export type ReviewModerationDecision =
  | { decision: "approve"; reason: "ai_clean" }
  | { decision: "hold"; reason: string };

export async function decideReviewModeration(input: {
  body: string;
  displayName: string | null;
  /** feature flag reviews_auto_moderation */
  autoOn: boolean;
  /** a Gemini backend is set on the server (GEMINI_API_KEY, or Vertex — src/lib/ai/geminiChecks.ts) */
  aiConfigured: boolean;
  /** the single AI classification; called only when everything above passed */
  classify: () => Promise<ReviewAiOutcome>;
}): Promise<ReviewModerationDecision> {
  const hits = reviewRuleHitsFor(input.body, input.displayName);
  if (hits.length) return { decision: "hold", reason: hits.join(",") };
  if (!input.autoOn) return { decision: "hold", reason: "switch_off" };
  if (!input.aiConfigured) return { decision: "hold", reason: "ai_unavailable" };
  let outcome: ReviewAiOutcome;
  try {
    outcome = await input.classify();
  } catch {
    return { decision: "hold", reason: "ai_error" };
  }
  if (outcome.kind === "verdict") {
    return outcome.verdict === "clean" ? { decision: "approve", reason: "ai_clean" } : { decision: "hold", reason: `ai_${outcome.verdict}` };
  }
  if (outcome.kind === "blocked") return { decision: "hold", reason: "ai_blocked" };
  return { decision: "hold", reason: outcome.detail === "timeout" ? "ai_timeout" : "ai_error" };
}

// ── the admin link and the alerts ───────────────────────────────────────────

/** The admin page opened on one review (the owner's «إخفاء» is one press there). */
export function reviewAdminHref(reviewId: string): string {
  return `/dashboard/admin/reviews?review=${encodeURIComponent(reviewId)}`;
}

/** The admins' in-app notification for a review that was just checked. */
export function reviewBellNotice(
  status: "approved" | "pending",
  excerpt: string,
  reason: string | null,
): { title: string; body: string } {
  if (status === "approved") {
    return {
      title: "نُشر تقييم موثّق تلقائياً",
      body: `اجتاز الفحص الآلي ونُشر الآن: «${excerpt}». افتحه لإخفائه بضغطة إن لزم.`,
    };
  }
  const why = reviewReasonsAr(reason);
  return {
    title: "تقييم موثّق بانتظار المراجعة",
    body: `${why.length ? `حُجز للمراجعة (${why.join("، ")}): ` : "وصل للمراجعة: "}«${excerpt}».`,
  };
}
