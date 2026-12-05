/**
 * journalGate.ts — Layer 1 of the journal's automatic approval («AI
 * Multi-Filter Gate», owner replies of 4 Dec 2026, batch l26). Pure: no I/O,
 * relative imports only, so `node --test` loads it. The facts it judges
 * against (which laws, articles and pictures exist, the month's other items)
 * are read by journalGateServer.ts; Layer 2 (two model checks) is
 * journalAiReview.ts.
 *
 * A news item from the owner's agent is published automatically only when
 * BOTH layers pass; anything else is held for an admin (fail closed). Layer 1
 * holds an item that:
 *   structure                  would not pass the admin form (parseEntryInput);
 *   links_unresolved           has a /laws/ link whose law slug is not in
 *                              library.laws, or whose #fragment is not an
 *                              article id (library.articles.id) of THAT law;
 *   image_missing              names no picture, or one that does not exist;
 *   issuing_body_missing /
 *   source_url_missing         lacks the issuing body or the source link;
 *   internal_words             carries the library export's audit words
 *                              (AUDIT_INTERNAL_WORDS) or the pipeline's own
 *                              (n8n, placeholders, field names), in any
 *                              spelling (normalizeReviewText);
 *   duplicate                  has the same title and date as another item
 *                              (another key, or typed in) of this or the
 *                              previous month;
 *   published_in_future        is dated after today (Riyadh);
 *   effective_before_published its effective date is before its date;
 *   effective_too_far          its effective date is more than 5 years on;
 *   imminent_without_date      says «سريان وشيك» with no effective date.
 */
import { parseEntryInput, storedLibraryLinks } from "./journal.ts";
import { entryInputOf, type EntryFields } from "./journalAutoApprove.ts";
import { AUDIT_INTERNAL_WORDS } from "../library/lawPreambleBlocks.ts";
import { normalizeReviewText } from "../reviews/reviewAutoModeration.ts";

/** The feature flag (src/lib/featureFlags/featureFlags.ts), default ON. */
export const JOURNAL_GATE_FLAG = "journal_ai_gate" as const;

export type GateState = "pending" | "approved" | "held";

/** The database's check on auto_review_reason (20261226_20). */
export const GATE_REASON_MAX = 300;

export type Layer1Code =
  | "structure"
  | "links_unresolved"
  | "image_missing"
  | "issuing_body_missing"
  | "source_url_missing"
  | "internal_words"
  | "duplicate"
  | "published_in_future"
  | "effective_before_published"
  | "effective_too_far"
  | "imminent_without_date";

/** Each rule in plain Arabic (the admins' alert, the agent's answer). */
export const LAYER1_REASON_AR: Readonly<Record<Layer1Code, string>> = Object.freeze({
  structure: "بيانات الخبر لا تجتاز نموذج الإدارة",
  links_unresolved: "رابط إلى المكتبة لا يدلّ على نظام أو مادة موجودة",
  image_missing: "صورة الخبر غير موجودة",
  issuing_body_missing: "الجهة المصدرة غير مذكورة",
  source_url_missing: "رابط المصدر غير مذكور",
  internal_words: "في النص ألفاظ داخلية أو تقنية",
  duplicate: "خبر بالعنوان والتاريخ نفسيهما موجود",
  published_in_future: "تاريخ الخبر بعد اليوم",
  effective_before_published: "تاريخ النفاذ قبل تاريخ الخبر",
  effective_too_far: "تاريخ النفاذ بعد أكثر من خمس سنوات",
  imminent_without_date: "شارة «سريان وشيك» بلا تاريخ نفاذ",
});

/** One item as the gate reads it (ENTRY_COLUMNS). */
export interface GateEntry extends EntryFields {
  id: string;
  source_key?: string | null;
  status?: string;
}

/** Another item of this or the previous month (the twin rule). */
export interface GateOther {
  id: string;
  source_key: string | null;
  title: string;
  published_on: string;
}

export interface Layer1Facts {
  /** Today in Riyadh, YYYY-MM-DD (riyadhToday). */
  today: string;
  /** library.laws slugs that exist (NFC). */
  laws: ReadonlySet<string>;
  /** library.articles id → its law slug (NFC). */
  articles: ReadonlyMap<string, string>;
  /** Picture paths that exist (on disk or in Storage). */
  images: ReadonlySet<string>;
  /** The items of this and the previous month (the item itself may be among them). */
  others: readonly GateOther[];
}

export type Layer1Result = { ok: true } | { ok: false; codes: Layer1Code[] };

const decode = (s: string): string | null => {
  try {
    return decodeURIComponent(s).normalize("NFC");
  } catch {
    return null;
  }
};

/**
 * Each stored /laws/ link → its law slug and article id (the #fragment, as
 * the reader's anchor), decoded and NFC. A path with more than one segment
 * after /laws/ names no law (slug null).
 */
export function libraryTargets(links: unknown): Array<{ slug: string | null; articleId: string | null }> {
  return storedLibraryLinks(links).map((l) => {
    const rest = l.url.slice("/laws/".length);
    const hashAt = rest.indexOf("#");
    const beforeHash = hashAt === -1 ? rest : rest.slice(0, hashAt);
    const fragment = hashAt === -1 ? "" : rest.slice(hashAt + 1);
    const path = beforeHash.split("?")[0];
    const slug = path && !path.includes("/") ? decode(path) : null;
    return { slug: slug || null, articleId: fragment ? decode(fragment) : null };
  });
}

const foldArabic = (s: string) => s.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");

/** The agent pipeline's own words: field names, placeholders, the tools behind it. */
const PIPELINE_WORDS =
  "(?<![a-z0-9_])(?:n8n|gemini|chatgpt|openai|lorem|ipsum|todo|fixme|placeholder|undefined|source_key|image_path|library_links|impact_lines)(?![a-z0-9_])";

// The pattern folded like the text (ة → ه …), matched case-blind on normalised text.
const INTERNAL_WORDS = new RegExp(`${foldArabic(AUDIT_INTERNAL_WORDS)}|${PIPELINE_WORDS}`, "iu");

/** True when `text` carries an internal or technical word, in any spelling. */
export function hasInternalWords(text: string): boolean {
  return INTERNAL_WORDS.test(normalizeReviewText(text));
}

/** The twin key: the date and the normalised title (diacritics, letter forms, spaces). */
export function gateTwinKey(publishedOn: string, title: string): string {
  return `${publishedOn}|${normalizeReviewText(title).replace(/\s+/g, " ").trim()}`;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

function addYears(iso: string, years: number): string {
  return `${String(Number(iso.slice(0, 4)) + years).padStart(4, "0")}${iso.slice(4)}`;
}

/** Layer 1: every rule, in order; all the failing ones are reported. */
export function layer1Check(entry: GateEntry, facts: Layer1Facts): Layer1Result {
  const codes: Layer1Code[] = [];
  if (!parseEntryInput(entryInputOf(entry)).ok) codes.push("structure");

  const targets = libraryTargets(entry.library_links);
  if (targets.some((t) => !t.slug || !facts.laws.has(t.slug) || (t.articleId !== null && facts.articles.get(t.articleId) !== t.slug))) {
    codes.push("links_unresolved");
  }

  const image = text(entry.image_path).trim();
  if (!image || !facts.images.has(image)) codes.push("image_missing");
  if (!text(entry.issuing_body).trim()) codes.push("issuing_body_missing");
  if (!text(entry.source_url).trim()) codes.push("source_url_missing");

  const words = [
    text(entry.title),
    text(entry.issuing_body),
    ...(Array.isArray(entry.impact_lines) ? entry.impact_lines.map(text) : []),
    ...storedLibraryLinks(entry.library_links).map((l) => l.label),
  ];
  if (words.some((w) => w && hasInternalWords(w))) codes.push("internal_words");

  const key = gateTwinKey(entry.published_on, text(entry.title));
  if (facts.others.some((o) => o.id !== entry.id && gateTwinKey(o.published_on, o.title) === key)) codes.push("duplicate");

  const published = entry.published_on;
  const effective = text(entry.effective_on);
  if (published > facts.today) codes.push("published_in_future");
  if (effective && effective < published) codes.push("effective_before_published");
  if (effective && effective > addYears(published, 5)) codes.push("effective_too_far");
  if (entry.badge === "imminent_effect" && !effective) codes.push("imminent_without_date");

  return codes.length ? { ok: false, codes } : { ok: true };
}

/** One line, at most GATE_REASON_MAX characters (the database's check). */
export function clampGateReason(reason: string): string {
  // by code points: never half of a surrogate pair (char_length counts code points)
  return Array.from(reason.replace(/\s+/g, " ").trim()).slice(0, GATE_REASON_MAX).join("");
}

/** The stored reason of a Layer 1 hold: «l1:» and the rule codes. */
export function layer1Reason(codes: readonly Layer1Code[]): string {
  return clampGateReason(`l1:${codes.join(",")}`);
}

/** The reason an item returned to draft by an admin is held (the sweep's own code). */
export const RETURNED_REASON = "returned";

/** The reason a draft linked to an approved or sent issue is held (the sweep never approves into a closed issue). */
export const ISSUE_LOCKED_REASON = "issue_locked";

/** A stored reason → plain Arabic for the admins (never the model's own words). */
export function gateReasonAr(reason: string): string {
  if (reason.startsWith("l1:")) {
    const labels = reason.slice(3).split(",").map((c) => LAYER1_REASON_AR[c as Layer1Code]).filter(Boolean);
    return labels.length ? labels.join("، ") : "لم يجتز القواعد الثابتة";
  }
  if (reason === RETURNED_REASON) return "أعاده مشرف إلى مسودة، فلا يُعتمد تلقائياً";
  if (reason === ISSUE_LOCKED_REASON) return "مرتبط بعدد اعتُمد أو أُرسل";
  if (/ai_[ab]:hold/.test(reason)) return "لم يجتز الفحص الآلي للصياغة والإسناد";
  if (/^ai_/.test(reason)) return "تعذّر الفحص الآلي هذه المرة";
  return "محجوز للمراجعة";
}
