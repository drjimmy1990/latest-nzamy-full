/**
 * articleFootnotes.ts — batch l21, library delivery 30-Nov-2026 §2.2م.
 *
 * The parser keeps every `<details>` block of an article it cannot classify
 * in `articles.unparsed_details` (scripts/parsers/lib/article-history.ts).
 * Until now no route sent it. The library team asked to show the official
 * text among it — mostly «حواشٍ» that carry decisions — in a section of its
 * own, apart from the article's text. This turns the stored blocks into
 * {title, text} items for the reader's «حواشٍ» section, FAIL-SAFE:
 *
 *   - a block holding any mark of an internal note (a dated correction, a
 *     verification remark, an OCR / source-file / issue-log reference …) is
 *     dropped WHOLE — never trimmed, so no half of an editorial note shows;
 *   - so is a block the audit-note stripper would change at all;
 *   - HTML tags and comments go, quote markers go; nothing else is rewritten;
 *   - at most 20 blocks, each at most 20,000 characters.
 *
 * The law route sends the result for UNLOCKED articles only. Pure (no
 * imports outside this folder): `node --test` loads it directly.
 */
import { stripArticleAuditNotes } from "./lawPreambleBlocks.ts";

export interface ArticleFootnote {
  /** The block's own heading (its <summary>), or «حاشية». */
  title: string;
  /** The block's text, markdown as stored. */
  text: string;
}

export const FOOTNOTES_HEADING = "حواشٍ";
const MAX_BLOCKS = 20;
const MAX_CHARS = 20_000;

/**
 * Marks of the corpus's own editorial / pipeline notes (never statutory
 * wording). Matched on the text with diacritics removed.
 */
const INTERNAL_NOTE_RE = new RegExp(
  [
    "تصحيح\\s*(?:جوهري|منهجي)?\\s*\\(?\\s*20\\d\\d",
    "تحقق\\s+(?:بصري|مباشر|آلي)",
    "تم\\s+التحقق",
    "المحفوظ[ةه]?\\s+محلي",
    "محفوظ[ةه]?\\s+محلي",
    "المخزن\\s+هنا",
    "\\bOCR\\b",
    "تصحيف",
    "سجل\\s+المشاكل",
    "السجل\\s+المركزي",
    "قارئ\\s+ثان",
    "حملة\\s+سابقة",
    "مراجعة\\s+يدوية",
    "ncar\\.gov",
    "uqn\\.gov",
    "\\.pdf\\b",
    "\\.md\\b",
    "`",
    "(?:^|[\\s(])ب\\s?\\d{2,4}(?:[\\s)/،.]|$)",
    "فجوة\\s+معروفة",
    "لا\\s+اختراع",
  ].join("|"),
  "iu",
);

const TASHKEEL = /[ً-ْٰـ]/g;

function plainBlock(block: string): { title: string; text: string } {
  const summary = (block.match(/<summary>([\s\S]*?)<\/summary>/i)?.[1] ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const text = block
    .replace(/<summary>[\s\S]*?<\/summary>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?details[^>]*>/gi, "")
    .replace(/<[^>]+>/g, "")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:>\s?)+/, "").replace(/\s+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title: summary.slice(0, 120) || "حاشية", text };
}

/** The stored `unparsed_details` → the reader's «حواشٍ» items (see the file comment). */
export function footnotesFromUnparsed(raw: unknown): ArticleFootnote[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const blocks = raw.match(/<details[^>]*>[\s\S]*?<\/details>/gi) ?? [raw];
  const out: ArticleFootnote[] = [];
  for (const block of blocks) {
    if (out.length >= MAX_BLOCKS) break;
    const { title, text } = plainBlock(block);
    if (!text) continue;
    const probe = `${title}\n${text}`.replace(TASHKEEL, "");
    if (INTERNAL_NOTE_RE.test(probe)) continue;
    if (stripArticleAuditNotes(text) !== text || stripArticleAuditNotes(title) !== title) continue;
    out.push({ title, text: text.slice(0, MAX_CHARS) });
  }
  return out;
}

/** The API field → items, defensively (the client side). */
export function readFootnotes(raw: unknown): ArticleFootnote[] {
  if (!Array.isArray(raw)) return [];
  const out: ArticleFootnote[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const title = typeof (x as Record<string, unknown>).title === "string" ? String((x as Record<string, unknown>).title).trim() : "";
    const text = typeof (x as Record<string, unknown>).text === "string" ? String((x as Record<string, unknown>).text).trim() : "";
    if (text) out.push({ title: title || "حاشية", text });
  }
  return out.slice(0, MAX_BLOCKS);
}
