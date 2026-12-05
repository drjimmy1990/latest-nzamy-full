#!/usr/bin/env npx ts-node
/**
 * parse-laws.ts
 * ─────────────────────────────────────────────────────────────────────────
 * Parses Saudi legal‑system markdown files into structured JSON.
 *
 * Two variants are supported:
 *   BOE  – law-only (هيئة الخبراء format, no regulations)
 *   Qadha – law + merged executive regulation (جمعية قضاء format,
 *           regulation text in block-quotes after each article)
 *
 * Markers handled:
 *   <!-- ARTICLE_START {JSON} -->  …  <!-- ARTICLE_END -->
 *   <!-- CHAPTER_START {JSON} -->  …  <!-- CHAPTER_END -->
 *       optional "level": 1|2 (absent → 1); markers stay flat, a level-2
 *       chapter follows its level-1 heading (see resolveChapterParents)
 *   <!-- REGULATION {JSON} -->
 *   <!-- AMENDMENT  {JSON} -->
 *
 * Usage:
 *   npx ts-node scripts/parsers/parse-laws.ts --input ./data/laws --output ./output/laws
 *   npx ts-node scripts/parsers/parse-laws.ts --input ./data/laws/companies-law.md
 * ─────────────────────────────────────────────────────────────────────────
 */

import * as fs from "fs";
import * as path from "path";
import { resolveCorpusScope, assertCorpusScopeContract, type CorpusScopeDecision } from "./corpus-scope";
const corpusScopeDecisions: CorpusScopeDecision[] = [];
import {
  normalizeType,
  normalizeStatus,
  validateEnum,
  nullIfForbidden,
  filterMeta,
  assertManifestLoadable,
  getRejectedEnumValues,
  clearRejectedEnumValues,
} from "./manifest";
import { parseFrontmatter } from "./lib/frontmatter";
import { slugifyArabic as sharedSlugify, findSlugCollisions, nameForId } from "./lib/slug";
import { applyExclusions, formatExclusionSummary } from "./lib/exclusions";
import {
  buildEntityIndexFromCategoryInput,
  buildSlugIndexFromCategoryInput,
  resolveCrossDomain,
  resolvePathSurvivor,
  resolveSlugSurvivor,
} from "./lib/entity-prescan";
import {
  extractArticleHistory,
  stripDetails,
  stripArticleHeading,
  unwrapLiveAnnexes,
  type AmendmentRecord,
} from "./lib/article-history";
// Owner 2026-11-07: the corpus's own audit notes never reach an amendment summary.
import { stripAuditNotes } from "../../src/lib/library/lawPreambleBlocks";
import { writeParseReport, printCapped, bindParseReportToOutput } from "./lib/report";
import { describeOwnerLinkCut, extractOwnerLinks, type OwnerLink } from "../../src/lib/library/ownerLinks";
import { tallyOwnerLinks } from "./lib/owner-links-tally";
import {
  applyImplementsArticle,
  cutRegulationSections,
  implementsArticleNumbers,
  linkBasisOf,
  mergedInstrumentLinksOf,
  positionalOverloads,
  textBeforeFirstItem,
  type MergedInstrumentLinks,
} from "../../src/lib/library/regulationSections";
import {
  anchorShortfall,
  bodyLineOffset,
  formatAnchorJoins,
  formatAnchorProblems,
  prepareAnchors,
  totalArticlesMismatch,
  type AnchorKind,
} from "./lib/anchors";

/** The anchor kinds this parser reads (the anchor gate, l10 items 1.4 / 4.3). */
const LAW_ANCHOR_KINDS: readonly AnchorKind[] = [
  "ARTICLE_START", "CHAPTER_START", "AMENDMENT", "REGULATION", "ATTACHED_REGULATION",
];
/**
 * Owner package 19 Nov, item 1.4: an anchor whose JSON spans lines (or holds
 * «-->» inside a value) is rewritten to one line before parsing. Each one is
 * listed here. Informational: the text is read in full.
 */
const anchorJoins: string[] = [];
/**
 * The anchor gate: an anchor the parser cannot read (JSON that does not parse,
 * no JSON, not closed on its line) and any file where fewer (or more)
 * articles, chapters, amendment cards or regulations were parsed than its
 * anchors open. GATES the exit code, like
 * malformedAnchorFiles: each line is text that would vanish from the site.
 */
const anchorProblems: string[] = [];
/**
 * Delivery 30-Nov §2.1 bug 2 («أوقف البناء إذا كان النص السابق عنواناً فقط»):
 * an article whose recovered prior text is only a heading line. GATES the
 * exit code: a card that says nothing must not reach the site.
 */
const labelOnlyHistoryTexts: string[] = [];
/**
 * Delivery 30-Nov §2.2م («نبّهونا في تقرير المحلّل حين يحجب قسماً»): every
 * article whose <details> block(s) the parser could not classify — kept in
 * unparsed_details; since l21 the law route shows them to subscribers as
 * «حواشٍ» (articleFootnotes.ts drops any block with an internal note).
 * Informational, never gating.
 */
const quarantinedDetailsBlocks: string[] = [];
/**
 * Item 4.3: frontmatter `total_articles` ≠ the parsed article count.
 * Informational — the site stores and shows the parsed count.
 */
const totalArticlesMismatches: string[] = [];
/** Item 1.3: owner links dropped or shortened by the caps of ownerLinks.ts. Informational. */
const ownerLinkCuts: string[] = [];
/** Latent-recovered articles suppressed by parseArticlesInBlock (merged into a regulation on purpose), per file. */
let latentArticlesSuppressed = 0;
/**
 * Delivery 30-Nov §2.3 (library plan «خطة ربط اللوائح» §4), opt-in with
 * parseLaws(…, { regulationSections: true }) / `--regulation-sections`.
 * false: the parser runs exactly as before §2.3 and none of the lists below
 * is ever filled.
 */
let regulationSectionsMode = false;
/** §2.3: a REGULATION_SECTION that is unbalanced, nested or holds a structural anchor. GATES the exit code (flag only). */
const regulationSectionProblems: string[] = [];
/** §2.3, plan §4 step 3: an article with more than 5 items and no link_basis. GATES the exit code (flag only). */
const positionalRegulationOverloads: string[] = [];
/** §2.3: implements_article naming no article (or a shared number), and link_basis outside the three values. Informational. */
const implementsArticleProblems: string[] = [];
/** §2.3: text written inside a section before its first item (a heading) — not shown. Informational. */
const regulationSectionLostText: string[] = [];
/** §2.3: per file, sections cut and items moved. Informational. */
const regulationSectionSummary: string[] = [];
/** AMENDMENT anchors that became an amendment record (readable or not), per file. */
let amendmentAnchorsRead = 0;

/** Collected across a whole run so YAML problems are reported, never swallowed. */
const frontmatterWarnings: string[] = [];
/**
 * Distribution of frontmatter `schema_version` across a run — was completely
 * invisible before (nothing reads/branches on this field anywhere in the
 * pipeline, confirmed by grep, so no functional bug from the fragmentation
 * itself; but 6 real variants across the library, incl. 1,409 files with no
 * field at all, went undocumented for weeks because no run ever surfaced it).
 * "(missing)" is the bucket key when the field is absent.
 */
const schemaVersionCounts: Record<string, number> = {};
/** Articles that carry neither live text nor recovered historical text. */
const emptyArticles: string[] = [];
const verifiedEmptyArticles: string[] = [];
/**
 * ب-115: a REGULATION anchor found before any article has opened in its
 * chapter — no preceding article to attach it to. Collected (not thrown)
 * so a full run surfaces every occurrence at once instead of aborting on the
 * first one; gates the exit code at the end, same as slug collisions below.
 */
const orphanRegulationAnchors: string[] = [];
/**
 * Owner package 2026-11-06 items 5/16: a REGULATION anchor's own `status`
 * now reaches the parser output. A nonblank value outside the article status
 * contract is NOT guessed into a status: the regulation keeps no status (the
 * seeder stores status_undeclared) and the value is listed here, so a full run
 * shows it instead of failing the whole file. Reported, not gating.
 */
const unknownRegulationStatuses: string[] = [];
/**
 * Owner package 2026-11-06 item 26: REGULATION anchors whose body is still
 * empty after the latent-article recovery below. They come from the source
 * (an anchor with no text under it), not from the parser, so they are kept as
 * they are (the owner reserves the hide-or-refer decision, and the latent
 * recovery depends on empty anchors existing) and listed here so a run shows
 * them. The reader must not draw a headed, empty regulation section for them.
 */
const emptyRegulationBlocks: string[] = [];
/**
 * ب-133: `status: superseded_duplicate` is a LIBRARY DEDUP bookkeeping flag,
 * not a legal status — correctly absent from the manifest's `status` enum
 * (active/partially_active/deferred_effective/issued_publication_unverified/
 * suspended/repealed all describe a law's legal force; this describes a
 * FILE's relationship to another file). Before this fix, `validateEnum`
 * rejected it as unrecognized and silently fell back to "active" — so the
 * file kept competing for its slug exactly like the file that superseded it.
 *
 * `library.laws.slug` is the PRIMARY KEY and seed-library.ts collapses
 * duplicate slugs via `new Map(rows.map(r => [r.slug, r]))` — last-processed
 * silently wins. Whether the correct or the superseded text reached the DB
 * depended on directory-iteration order, not on which file was right.
 *
 * Caught 2026-08-22 running the full-library stress test findSlugCollisions()
 * is designed to catch (see the "Never auto-disambiguate" comment below) —
 * 3 of the library's collisions were NOT unresolved duplicates needing a
 * judgment call: a prior session (2026-08-20, registry note on LAW-17-0084)
 * had already done that judgment call and recorded it in both the file's own
 * frontmatter and the registry. The pipeline just never had code that acted
 * on it. Most severe instance: النظام الأساسي للحكم (Basic Law of Governance)
 * — the superseded copy predates two real constitutional amendments to the
 * royal-succession article (Royal Orders أ/135 1427H and أ/256 1438H).
 *
 * Skipping here (before slug/collision bookkeeping even sees the file) is
 * NOT the auto-disambiguation the comment below warns against — that warning
 * is about a machine GUESSING which duplicate wins. Here a human judgment
 * already happened and was already written into the source file; this only
 * makes the parser stop ignoring it.
 */
const supersededDuplicateSkipped: string[] = [];
/**
 * ب-134: files carrying `gate_zero_status` — a prior review already
 * determined these are not legislative/regulatory text at all (an internal
 * org chart, an ISO quality policy, a description of an internal process).
 * See parseSingleLaw's early-return for why this needs to actually exclude
 * the file, not just document the finding.
 */
const gateZeroExcluded: string[] = [];
/**
 * ب-135: per-file extraction coverage — captured characters (preamble +
 * every article's text/original_text/unparsed_details/historic_regulation_text
 * + every nested regulation's text) vs. the body length after frontmatter is
 * stripped. Built INSIDE the real parser deliberately, reusing its actual
 * extraction results — NOT a standalone reimplementation.
 *
 * Why this matters: investigating ب-120 (GACAR) 2026-08-22, an external
 * Python script attempting the same measurement went through three rounds of
 * self-correction (missed frontmatter stripping, missed the trailing-gap
 * REGULATION mechanism, produced at least one full false positive — نظام
 * الاستثمار التعديني looked catastrophically broken until direct reading
 * showed its "gap" was legitimate REGULATION content the script just didn't
 * know how to recognize) before its numbers were trustworthy even for the
 * worst outliers. Measuring coverage by re-deriving the parser's own logic
 * externally is fragile by construction; this does the same computation
 * from inside the one place that already has the real, correct answer.
 */
const lowCoverageFiles: Array<{ file: string; bodyLen: number; capturedLen: number; coveragePct: number }> = [];

function sumCapturedChars(chapters: ParsedChapter[]): number {
  let total = 0;
  for (const ch of chapters) {
    for (const art of ch.articles) {
      total += art.text.length;
      total += art.original_text?.length ?? 0;
      total += art.unparsed_details?.length ?? 0;
      total += art.historic_regulation_text?.length ?? 0;
      for (const reg of art.regulations) total += reg.text.length;
    }
  }
  return total;
}
/**
 * 2026-08-21 (تعاميم audit): a document with ZERO `ARTICLE_START` anchors
 * anywhere in its body — 513/515 مجلس الوزراء decisions + 498/703 SAMA
 * circulars measured with real, complete legal text sitting in plain
 * markdown, parsed into 0 articles because nothing marks it up. A single
 * synthetic whole-document article is substituted (council-reviewed: Codex +
 * Antigravity, both explicitly rejected auto-splitting by "أولاً/ثانياً" as
 * too risky — a decision's own internal enumeration is not a reliable
 * article boundary). Tracked here so a full run reports how many documents
 * relied on the fallback instead of proper per-article anchoring.
 */
const syntheticWholeDocumentArticles: string[] = [];
/**
 * A document has an `ARTICLE_END` with no matching `ARTICLE_START` (or vice
 * versa) — the fallback above must NOT fire here, since that would mask
 * genuine corruption/encoding damage instead of surfacing it (council review:
 * Codex). Collected and gates the exit code like the other invariants.
 */
const malformedAnchorFiles: string[] = [];
/**
 * Two-level chapters (2026-10-04): a CHAPTER_START whose `level` is not 1/2
 * (clamped or ignored), and a level-2 chapter with no level-1 chapter before it
 * in the same part of the file (kept, with no parent — never guessed).
 * Informational: recorded in the report, does NOT gate the exit code (a markup
 * slip in one heading must not block the whole library).
 */
const chapterLevelDiagnostics: string[] = [];
/**
 * Merged regulations (owner file 19 Nov §1.9): an ATTACHED_REGULATION block
 * whose title is unreadable or not found verbatim (whitespace collapsed) among
 * the file's merged_regulation_details[].name, or a block left unclosed.
 * Informational, never gating: the block's articles keep no regulation_ref
 * when the title is unreadable; with a readable title they keep it.
 */
const regulationRefProblems: string[] = [];
/**
 * `text_availability: official_text_unpublished` documents: the ones whose
 * notice was kept as `description` instead of a synthetic «الصفحة 1» article,
 * and the ones whose flag disagrees with what the file holds (anchors present,
 * or a positive total_articles) — those are parsed exactly as before.
 * Informational, never gating.
 */
const unpublishedTextNotices: string[] = [];
/**
 * Owner file 18, م4: an article whose `number_text` (or `number`) says «مكرر»
 * but whose `number` is not the one format «23 مكرر» / «9 مكرر 2». Parsed as
 * before (no number, position id); the list goes back to the library agent —
 * a published article is never renumbered here (ع6). Informational.
 */
const mukarrarNumberProblems: string[] = [];
/**
 * Owner file 18, item 3: amendment cards whose anchor says
 * `"text_status": "unavailable"` — the list the reply asks the agent to send
 * back, kept from our side too. Informational.
 */
const amendmentTextUnavailable: string[] = [];
/**
 * Owner file 18, item 3: an AMENDMENT anchor whose JSON does not parse, an
 * anchor with no text after it and no `text_status`, `"decree": ""`, a
 * `text_status` outside available / unavailable, or one that disagrees with
 * the text found. Each card is still loaded as read. Informational.
 */
const amendmentAnchorProblems: string[] = [];
/**
 * Owner file 18, item 4: frontmatter summary / summary_brief / summary_status /
 * summary_reviewed_at that break the reply's rules (length, plain text, a
 * status other than draft / reviewed, a date not YYYY-MM-DD). The text is
 * loaded as written; a bad status or date is loaded as null. Informational.
 */
const lawSummaryProblems: string[] = [];
/**
 * Owner file 18, item 5: the link is read from the CHILD's frontmatter
 * (parent_law_id = the parent file's id). Listed, never changed: a
 * parent_law_id on a `type: نظام` file, one pointing at the file itself, and
 * one that names no law of this run (no link is made — it used to drop
 * silently). Informational.
 */
const parentLinkProblems: string[] = [];

// ══════════════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════════════

// "added" (45 articles) and "merged" (1) occur in the delivered corpus but were
// absent from this union, so they were silently cast to a value the rest of the
// pipeline treats as meaningful. Both are real lifecycle states.
export type ArticleStatus =
  | "active"
  | "amended"
  | "repealed"
  | "suspended"
  | "added"
  | "merged"
  // The source may explicitly say nothing about an article's lifecycle. This
  // is a declared absence, not evidence that the article is active.
  | "status_undeclared";

/** Internal parse provenance used only to preserve storage identity on reseed. */
export type ArticleStatusProvenance = "explicit" | "missing" | "synthetic_parent_legacy";

const KNOWN_ARTICLE_STATUSES: readonly string[] = [
  "active", "amended", "repealed", "suspended", "added", "merged", "status_undeclared",
];

/**
 * Article lifecycle is independent from the parent law's lifecycle. Missing
 * or blank article evidence is an explicit unknown, never evidence of active
 * status; a nonblank token outside the documented contract still fails closed.
 */
export function resolveArticleStatus(rawValue: unknown): ArticleStatus {
  const rawStatus = rawValue == null ? "" : String(rawValue).trim();
  if (rawStatus === "") return "status_undeclared";
  if (!KNOWN_ARTICLE_STATUSES.includes(rawStatus)) {
    throw new Error(
      `unknown article status "${rawStatus}". Known: ${KNOWN_ARTICLE_STATUSES.join(", ")}`,
    );
  }
  return rawStatus as ArticleStatus;
}

/**
 * A REGULATION anchor's `status` (owner 2026-11-06 items 5/16).
 * undefined: the anchor states none (blank or absent) — passed on as absent.
 * null: a nonblank value outside the article status contract (reported).
 * Otherwise the token itself, exactly as the anchor wrote it.
 */
export function regulationStatusOf(rawValue: unknown): ArticleStatus | undefined | null {
  const raw = rawValue == null ? "" : String(rawValue).trim();
  if (raw === "") return undefined;
  return KNOWN_ARTICLE_STATUSES.includes(raw) ? (raw as ArticleStatus) : null;
}

export interface AmendmentEntry {
  date: string;
  decree: string;
  summary: string;
  original_text?: string;
  /**
   * The amendment's real kind (e.g. "تعديل"/"إلغاء"/"إضافة"/"دمج") — either
   * read verbatim from a real `<!-- AMENDMENT {"type": ...} -->` anchor, or
   * mapped from a recovered HistoryEntry.kind ("amended"/"repealed") when no
   * anchor exists. Was silently dropped before this field existed: anchors
   * carry a real `type` in the source (measured: إلغاء 242، تعديل 178،
   * إضافة 24، دمج 2، + 2 rarer values) that nothing ever read, and every
   * article_amendments.type in the database was the same hardcoded
   * seed-library.ts fallback regardless of the amendment's actual nature.
   */
  type?: string;
  /**
   * Owner file 18, item 3: the amending instrument's own library id, as the
   * anchor's `decree_id` states it (the reader can link it). Absent when the
   * anchor states none.
   */
  decree_id?: string;
  /** The paragraph(s) the amendment touched, as the anchor writes them («5، 7»). */
  paragraphs?: string;
  /**
   * "unavailable": the source keeps no prior text for this amendment (the
   * card says so instead of showing an empty box). "available" or absent
   * otherwise — never inferred.
   */
  text_status?: "available" | "unavailable";
  /**
   * l26 (library 2.7ب-3): the card comes from a «تعديلات المادة» block — an
   * amendment not merged into the article's text; `original_text` is then the
   * amending instrument's text. Seeded as article_amendments.unmerged
   * (migration 20261226_30). Absent otherwise.
   */
  unmerged?: true;
}

/**
 * An AMENDMENT anchor INSIDE a `<details>` block becomes
 * `<!-- AMENDMENT_IN_DETAILS … -->`, which no regulation boundary matches
 * (`AMENDMENT\b` stops at the underscore). Used only where a regulation block
 * is cut out of an article (its text, and its removal from the live text).
 *
 * Why (owner file 18, item 1; 2026-11-20): a regulation block ends at the
 * next AMENDMENT anchor, so when the regulation's own «📜 الإصدارات السابقة»
 * block holds one (نظام القضاء «سابعاً»; المرافعات (6/75)), the regulation
 * ended mid-block — its text kept a dangling `<details>`, and the rest (the
 * «🔄 تعديل» notes, the prior texts, even a following regulation article with
 * no anchor of its own) stayed in the system article's LIVE text. The cards
 * themselves still come from extractArticleHistory on the unmasked body.
 */
export function maskAnchorsInDetails(text: string): string {
  return text.replace(/<details[^>]*>[\s\S]*?<\/details>/g, (block) =>
    block.replace(/<!--(\s*)AMENDMENT(\s)/g, "<!--$1AMENDMENT_IN_DETAILS$2"),
  );
}

/**
 * An article body with its regulation blocks cut out — the REGULATION_PREAMBLE
 * pairs and every `<!-- REGULATION {…} -->` block, with the same terminators
 * the live-text cleaning uses — and every other byte as written (the masked
 * AMENDMENT anchors of the article's own `<details>` are restored).
 * Delivery 30-Nov §2.1 bug 1: the article's history is read from this.
 */
export function withoutRegulationBlocks(articleBody: string): string {
  return maskAnchorsInDetails(
    articleBody.replace(/<!--\s*REGULATION_PREAMBLE\s*-->[\s\S]*?<!--\s*REGULATION_PREAMBLE_END\s*-->/g, ""),
  )
    .replace(
      /<!--\s*REGULATION\s[\s\S]*?(?=<!--\s*(?:REGULATION_PREAMBLE(?:_END)?|REGULATION|ARTICLE_START|ARTICLE_END|CHAPTER_START|CHAPTER_END|AMENDMENT)\b|$)/g,
      // A `<details>` written OUTSIDE the regulation's quote («<details>» at a
      // line start, not «> <details>») after the regulation is the system
      // article's own history: المرافعات الشرعية م65 keeps its م/78 card
      // (10-03 corpus: 170 articles carry this layout). Only the quoted
      // blocks are the regulation item's.
      (span) => (span.match(/^[ \t]*<details[^>]*>[\s\S]*?<\/details>/gm) ?? []).join("\n"),
    )
    .replace(/<!--(\s*)AMENDMENT_IN_DETAILS(\s)/g, "<!--$1AMENDMENT$2");
}

/** `<!-- AMENDMENT … -->` anchors in a text (the masked form included). */
export function countAmendmentAnchors(text: string): number {
  return (text.match(/<!--\s*AMENDMENT(?:_IN_DETAILS)?\s/g) ?? []).length;
}

/** «23 مكرر», «23مكرر», «9 مكرر 2», «9 مكرر (2)», «23 مكررا» — digits already Latin. */
const MUKARRAR_NUMBER_RE = /^(\d+)\s*مكرر(?:ًا|اً|ا)?(?:\s*\(?\s*(\d+)\s*\)?)?$/u;

/**
 * An ARTICLE_START `number` (owner file 18, م4 and «خامساً» 4).
 *
 * «مكرر»: `"number": "23 مكرر"` (or «9 مكرر 2» for the second one) used to
 * become NaN → no number: stored as "0" with an id built from its position in
 * the chapter. Now `number` is the base (23) and `number_label` the label as
 * written, normalised («23 مكرر», «9 مكرر 2»); the seeder stores the label and
 * builds the id from it (`__art-23-mukarrar`). Everything else is read exactly
 * as before (`Number(raw || 0)`), and a «مكرر» in another shape is reported,
 * never guessed.
 */
export function readArticleNumber(raw: unknown, numberText?: unknown): { number: number; number_label?: string; problem?: string } {
  const legacy = Number(raw || 0);
  const written = typeof raw === "string" ? normalizeDigits(raw).replace(/\s+/g, " ").trim() : "";
  const m = written.match(MUKARRAR_NUMBER_RE);
  if (m) {
    const base = Number(m[1]);
    const nth = m[2] ? Number(m[2]) : 0;
    if (Number.isSafeInteger(base) && base > 0) {
      return { number: base, number_label: nth > 0 ? `${base} مكرر ${nth}` : `${base} مكرر` };
    }
  }
  const saysMukarrar = /مكرر/u.test(written) || (typeof numberText === "string" && /مكرر/u.test(numberText));
  return saysMukarrar
    ? { number: legacy, problem: "«مكرر» not written as \"<n> مكرر\" or \"<n> مكرر <k>\" in `number` — parsed as before" }
    : { number: legacy };
}

/** An anchor value as text: trimmed, a placeholder («غير متوفر», "null" …) counts as absent. */
function anchorValue(v: unknown): string | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s || s.toLowerCase() === "null") return undefined;
  return nullIfForbidden(s) ?? undefined;
}

/**
 * One card from one paired record (lib/article-history.ts, AmendmentRecord).
 * Several before-texts of ONE amendment (the decree changed paragraphs 5 and
 * 7) become one card: each text under its own label. Nothing is guessed: no
 * date or decree for a record with no anchor, no text where none was found.
 */
export function amendmentFromRecord(record: AmendmentRecord, where = "<unknown>"): AmendmentEntry {
  const a = record.anchor ?? {};
  const texts = record.texts;
  const fromTexts = texts.length === 0
    ? undefined
    : texts.length === 1
      ? texts[0].original_text
      : texts.map((t) => `${t.label}:\n${t.original_text}`).join("\n\n");
  // The anchor's own `original_text` (older files; the reply asks the agent
  // not to write it any more) — still read when no label carries the text.
  const original_text = fromTexts ?? (typeof a.original_text === "string" && a.original_text.trim() ? a.original_text : undefined);
  const kind = texts[0]?.kind;
  const type = anchorValue(a.type) ?? (kind === "amended" ? "تعديل" : kind === "repealed" ? "إلغاء" : undefined);
  const summary = stripAuditNotes(anchorValue(a.summary) ?? record.notes.join("\n"), "summary");

  const entry: AmendmentEntry = {
    date: String(a.date || ""),
    decree: String(a.decree || ""),
    summary,
    original_text,
    type,
  };
  const decreeId = anchorValue(a.decree_id);
  if (decreeId) entry.decree_id = decreeId;
  const paragraphs = anchorValue(a.paragraphs);
  if (paragraphs) entry.paragraphs = paragraphs;

  const rawStatus = anchorValue(a.text_status);
  if (rawStatus === "available" || rawStatus === "unavailable") entry.text_status = rawStatus;
  if (record.unmerged) entry.unmerged = true;

  if (record.anchorUnreadable) {
    amendmentAnchorProblems.push(`${where} — AMENDMENT anchor JSON does not parse (one line, no "-->"); card kept with no date or decree`);
  }
  if (record.anchor) {
    if (rawStatus && !entry.text_status) {
      amendmentAnchorProblems.push(`${where} — text_status ${JSON.stringify(rawStatus)} is not available / unavailable; ignored`);
    }
    if (a.decree === "") amendmentAnchorProblems.push(`${where} — "decree": "" (write the instrument, or null)`);
    if (entry.text_status === "unavailable") {
      amendmentTextUnavailable.push(`${where} — ${entry.decree || "(no decree)"} ${entry.date}`.trim());
      if (original_text) amendmentAnchorProblems.push(`${where} — text_status unavailable but a prior text follows the anchor; both kept`);
    } else if (!original_text) {
      amendmentAnchorProblems.push(
        `${where} — anchor ${entry.decree || "(no decree)"} has no prior text after it` +
          (entry.text_status === "available" ? " although text_status is available" : " and no text_status"),
      );
    }
  }
  return entry;
}

/** The plain-text rules of the reply (item 4): no heading, link, table, HTML or footnote. */
const SUMMARY_MARKUP_RE = /<[a-z!/][^>]*>|\]\(|^\s*#{1,6}\s|^\s*\|.*\||\[\^/imu;

/**
 * Owner file 18, item 4: the document's summaries in the frontmatter —
 * `summary` (300–1,200 characters, above the document), `summary_brief` (≤ 250,
 * the /laws card), `summary_status` (draft | reviewed) and
 * `summary_reviewed_at` (YYYY-MM-DD). `review_status` is NOT read: every
 * `review_*` key is internal and dropped (src/lib/library/internalContentFields.ts).
 * Texts are loaded as written (a rule broken is reported, never cut); a bad
 * status or date is loaded as null. Only a `reviewed` brief reaches the card
 * (migration 20261129_70).
 */
export function readLawSummaries(meta: Record<string, unknown>, where = "<unknown>"): {
  summary: string | null;
  summary_brief: string | null;
  summary_status: "draft" | "reviewed" | null;
  summary_reviewed_at: string | null;
} {
  const problems: string[] = [];
  const text = (key: string): string | null => {
    const v = meta[key];
    if (v != null && typeof v !== "string" && typeof v !== "number") {
      problems.push(`${key} is not text — ignored`);
      return null;
    }
    const s = nullIfForbidden(v);
    if (s == null || s.toLowerCase() === "null") return null;
    return s.replace(/\r\n/g, "\n");
  };
  const summary = text("summary");
  const summary_brief = text("summary_brief");

  const rawStatus = text("summary_status");
  const status = rawStatus ? rawStatus.toLowerCase() : null;
  const summary_status = status === "draft" || status === "reviewed" ? status : null;
  if (rawStatus && !summary_status) problems.push(`summary_status ${JSON.stringify(rawStatus)} is not draft / reviewed — loaded as null (not shown)`);

  // YAML reads an unquoted 2026-11-20 as a Date.
  const rawDate = meta.summary_reviewed_at;
  let summary_reviewed_at: string | null = null;
  if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
    summary_reviewed_at = rawDate.toISOString().slice(0, 10);
  } else {
    const d = text("summary_reviewed_at");
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))) summary_reviewed_at = d;
    else if (d) problems.push(`summary_reviewed_at ${JSON.stringify(d)} is not YYYY-MM-DD — loaded as null`);
  }

  if (summary != null && (summary.length < 300 || summary.length > 1200)) problems.push(`summary is ${summary.length} characters (300–1,200)`);
  if (summary_brief != null && summary_brief.length > 250) problems.push(`summary_brief is ${summary_brief.length} characters (≤ 250)`);
  for (const [key, value] of [["summary", summary], ["summary_brief", summary_brief]] as const) {
    if (value != null && SUMMARY_MARKUP_RE.test(value)) problems.push(`${key} carries markup (heading, link, table, HTML or footnote) — plain text only`);
  }
  if ((summary != null || summary_brief != null) && !summary_status) problems.push("a summary with no summary_status — treated as a draft (not shown)");
  if (summary_status === "reviewed" && !summary_reviewed_at) problems.push("summary_status reviewed with no summary_reviewed_at");
  if (summary_status === "reviewed" && summary_brief == null && summary == null) problems.push("summary_status reviewed but both summaries are null");
  if ("review_status" in meta) problems.push("review_status is internal and never loaded — write summary_status");

  for (const p of problems) lawSummaryProblems.push(`${where} :: ${p}`);
  return { summary, summary_brief, summary_status, summary_reviewed_at };
}

/** One entry of `merged_regulation_details`, as stored (owner item 4). */
export interface MergedRegulationDetail {
  name: string;
  type?: string;
  status?: string;
  total_articles?: number;
  issuing_instrument?: string;
  /** §2.3, under --regulation-sections only (regulationSections.ts mergedInstrumentLinksOf). */
  enabling_article?: string;
  /** §2.3, under --regulation-sections only: other laws (instrument_id) the instrument also serves. */
  linked_laws?: string[];
}

/** §2.3: the merged details with their enabling_article / linked_laws added by name. */
function withInstrumentLinks(
  details: MergedRegulationDetail[] | null,
  links: MergedInstrumentLinks[] | null,
): MergedRegulationDetail[] | null {
  if (!details || !links) return details;
  const byName = new Map(links.map((l) => [l.name, l]));
  return details.map((d) => {
    const l = byName.get(d.name);
    if (!l) return d;
    return {
      ...d,
      ...(l.enabling_article ? { enabling_article: l.enabling_article } : {}),
      ...(l.linked_laws?.length ? { linked_laws: l.linked_laws } : {}),
    };
  });
}

/** §2.3: implements_article / link_basis of one REGULATION block (keys only when stated). */
function regulationLinkFieldsOf(meta: Record<string, unknown> | null, label: string): { implements_article?: string; link_basis?: string } {
  const out: { implements_article?: string; link_basis?: string } = {};
  const numbers = implementsArticleNumbers(meta?.implements_article);
  if (numbers.length) out.implements_article = numbers.join(",");
  const rawBasis = meta?.link_basis;
  if (rawBasis !== undefined && rawBasis !== null && rawBasis !== "") {
    const basis = linkBasisOf(rawBasis);
    if (basis) out.link_basis = basis;
    else implementsArticleProblems.push(`${label} — link_basis ${JSON.stringify(rawBasis)} is not explicit_text / explicit_numbering / parallel_documented; stored as none`);
  }
  return out;
}

/**
 * The card fields of frontmatter `merged_regulation_details` (owner item 4).
 * Each entry needs a nonblank `name` (or `title`, the other spelling the
 * library uses); entries without one are skipped. Only the whitelisted keys
 * are copied, strings trimmed, total_articles only as a non-negative integer.
 * Duplicate names keep their first entry. null when nothing named is left.
 */
export function mergedRegulationDetailsOf(raw: unknown): MergedRegulationDetail[] | null {
  if (!Array.isArray(raw)) return null;
  const out: MergedRegulationDetail[] = [];
  const seen = new Set<string>();
  // A placeholder («غير محدد», "null" as text…) is not a value (manifest
  // conventions.forbidden_in_frontmatter): it counts as absent.
  const PLACEHOLDERS = new Set(["غير متوفر في المصدر", "غير محدد", "لا يوجد", "غير متوفر", "N/A", "null", "None"]);
  const text = (v: unknown): string => {
    const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
    return PLACEHOLDERS.has(s) ? "" : s;
  };
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    const name = text(e.name) || text(e.title);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const detail: MergedRegulationDetail = { name };
    const type = text(e.type);
    if (type) detail.type = type;
    const status = text(e.status);
    if (status) detail.status = status;
    const total = typeof e.total_articles === "number" ? e.total_articles : Number(text(e.total_articles) || NaN);
    if (Number.isInteger(total) && total >= 0) detail.total_articles = total;
    const instrument = text(e.issuing_instrument);
    if (instrument) detail.issuing_instrument = instrument;
    out.push(detail);
  }
  return out.length ? out : null;
}

export interface ExecutiveRegulation {
  instrument: string;
  ref: string;
  text: string;
  /**
   * The anchor's own lifecycle (owner 2026-11-06 items 5/16), one of the
   * article status tokens. Absent when the anchor states none: the source is
   * passed on as it is (the seeder stores status_undeclared), never "active".
   */
  status?: ArticleStatus;
  regNum?: string;
  sortKey?: string;
  isSecondaryDisplay?: boolean;
  /**
   * §2.3, under --regulation-sections only: the article number(s) of the law
   * this item implements, as the block states them («17» or «17,18», digits
   * Latin); the parser has already moved the item there when every number
   * names exactly one article of the law.
   */
  implements_article?: string;
  /** §2.3, under --regulation-sections only: explicit_text | explicit_numbering | parallel_documented. */
  link_basis?: string;
}

export interface ParsedArticle {
  /** Absolute UTF-16 marker offset in the parsed body; used only for ordering. */
  source_index?: number;
  number: number;
  /**
   * «مكرر» only (owner file 18, م4): the printed number, normalised — «23 مكرر»,
   * «9 مكرر 2». `number` is then its base (23). Absent for every other article.
   */
  number_label?: string;
  number_text: string;
  title: string;
  status: ArticleStatus;
  /** Never seeded as a DB column: distinguishes a real sentinel from absence. */
  status_provenance: ArticleStatusProvenance;
  /** The lifecycle token used by pre-57 identity construction, not display state. */
  status_legacy_identity: ArticleStatus;
  text: string;
  /**
   * The article's superseded wording, recovered from its `<details>` block.
   * For a REPEALED article this is usually the entire substantive content —
   * `text` is legitimately empty because the live article no longer exists.
   * Null means the source carries no prior wording; never synthesised.
   */
  original_text?: string;
  /**
   * `<details>` blocks the extractor could not classify, preserved VERBATIM.
   * Never seeded into any visible column and never indexed — it exists so that
   * unrecognised content is quarantined for human review instead of dropped.
   */
  unparsed_details?: string;
  /** Historic executive-regulation text found inside the article's details. */
  historic_regulation_text?: string;
  /**
   * English title, read directly from the ARTICLE_START anchor's own
   * `title_en` field (2026-08-21) — confirmed present per-article in at
   * least one bilingual regulation's source (e-waste management, all 17
   * articles). Independent of `ParsedLaw.title_en`, which only ever reflects
   * the LAW's frontmatter, not each article's own anchor metadata.
   */
  title_en?: string;
  /**
   * English courtesy translation of `text`, recovered from a `<details>`
   * block (see HistoryResult.englishText). Never the authoritative text —
   * Arabic remains authoritative per Art. 1 of the Basic Law of Governance —
   * and never indexed into the Arabic `fts` column.
   */
  text_en?: string;
  /**
   * Provenance flag for `text_en`: whether its status as an official vs.
   * unofficial translation has been verified against the primary source.
   * Always "unverified" until a dedicated verification pass runs — never
   * "official" or "unofficial" on an unproven guess (council review: Codex).
   */
  english_text_status?: "unverified";
  chapter_title: string;
  chapter_number?: number;
  /**
   * Owner file 19 Nov §1.9: the name of the merged regulation (the title of the
   * ATTACHED_REGULATION block) this article sits in. Absent outside a block.
   */
  regulation_ref?: string;
  regulations: ExecutiveRegulation[];
  amendments: AmendmentEntry[];
  free: boolean;
  instrument?: string;
}

/** Heading depth of a chapter: 1 = «الباب»/«الفصل», 2 = «الفصل»/«الفرع» under it. */
export type ChapterLevel = 1 | 2;

export interface ParsedChapter {
  /** Absolute UTF-16 chapter-marker offset in the parsed body; used only for ordering. */
  source_index?: number;
  number: number;
  title: string;
  /**
   * Read from the CHAPTER_START marker's own `"level"` (owner-approved
   * 2026-10-04, «الفصول بمستويين معتمد»). Absent → 1, so every file written
   * before the library adds the field parses exactly as before plus `level: 1`.
   * Markers stay FLAT in the source: a level-2 chapter is a sibling marker that
   * follows its level-1 heading, never nested inside it.
   */
  level: ChapterLevel;
  /**
   * source_index of the level-1 chapter this level-2 chapter sits under: the
   * last level-1 chapter before it in the same part of the file (main text, or
   * one ATTACHED_REGULATION block). Absent for level 1, and absent for a
   * level-2 chapter with no such heading — reported, never guessed. The key is
   * only ever set when there is a parent (an explicit `undefined` would make
   * the parse output differ from a file without levels).
   */
  parent_source_index?: number;
  /** Owner file 19 Nov §1.9: the ATTACHED_REGULATION block's title. Absent outside a block. */
  regulation_ref?: string;
  articles: ParsedArticle[];
}

export interface ParsedLaw {
  corpus_scope: "public_corpus";
  corpus_scope_provenance: CorpusScopeDecision;
  id: string;
  slug: string;
  title: string;
  title_en: string;
  type: string;                    // "نظام" | "نظام_ولائحة" | "لائحة" …
  section_code: string;
  section_name: string;
  issuing_body: string;
  issuance_decree: string;
  issuance_date: string;
  latest_update: Record<string, unknown> | null;
  total_articles: number;
  has_executive_reg: boolean;
  regulation_decree: string;
  preamble: string;
  regulation_preamble: string;
  law_status: string;
  /**
   * Canonical source/registry status before mapping to the narrower DB CHECK.
   * Internal only: archival states may be valid source metadata but must never
   * reach `library.laws.status` as seedable rows.
   */
  sourceStatus: string;
  source: string;
  boe_url: string;
  // New (manifest v1.2) fields — emitted via alias resolution below.
  issue_date_hijri: string;
  issue_date_gregorian: string;
  /**
   * ك-12 (2026-08-24): the manifest (schema_manifest.json:522-544, rule ق-15)
   * has documented these four fields since before this parser existed, and
   * `laws.publication_date_hijri`/`effective_date_hijri` are real DB columns
   * — but nothing here ever read them from frontmatter into ParsedLaw, so
   * the seeder had nothing to write (COLUMN_UNWRITTEN, confirmed by
   * verify-contract). Same class of bug as ب-114/ب-127 (issuing_instrument,
   * latest_update): a real source field, silently never promoted.
   */
  publication_date_hijri: string | null;
  publication_date_gregorian: string | null;
  effective_date_hijri: string | null;
  effective_date_gregorian: string | null;
  effective_date_note: string | null;
  boe_source_url: string;
  official_source_url: string;
  has_merged_regulation: boolean;
  /**
   * Owner package 2026-11-06 item 4 (11-04 message §3): the frontmatter
   * `merged_regulation_details` list, reduced to the card fields — the name
   * (`name` or `title`), and type / status / total_articles /
   * issuing_instrument when the entry states them. Editorial keys
   * (status_note, note, …) are never copied. null when the file has no named
   * entry. Seeded into library.laws.merged_regulations (server-only); the /laws
   * card's «يشتمل على: …» line prefers these names.
   */
  merged_regulations: MergedRegulationDetail[] | null;
  /**
   * §2.3, under --regulation-sections only: the items of the law's
   * REGULATION_SECTION spans — «لائحة عامة», attached to no article. The
   * seeder writes them with article_id NULL (migration 20261220_75).
   */
  document_regulations?: ExecutiveRegulation[];
  /**
   * The owner's own links in the frontmatter (superseded_by, repealed_by,
   * supersedes, repeals, affected_laws, related_laws), normalised by
   * src/lib/library/ownerLinks.ts; a file path is resolved against this run's
   * laws to the target's final slug. Seeded into library.laws.owner_links
   * (server-only, migration 20261118_10); the graph turns them into links.
   * null when the file states none.
   */
  owner_links?: OwnerLink[] | null;
  /** Structured per-status article counts, e.g. {"active":40,"repealed":3}. DB column is jsonb. */
  article_status_summary: Record<string, unknown> | null;
  law_guid: string;
  /** Stable library-registry identity. Distinct from the official BOE law_guid. */
  instrument_id: string;
  parent_law_id: string;
  parent_law: string;
  enabling_article: string;
  /**
   * Owner file 18, item 4 (readLawSummaries): the frontmatter summaries.
   * Seeded into library.laws.summary / summary_card / summary_status /
   * summary_reviewed_at (migration 20261129_70). null when absent.
   */
  summary: string | null;
  summary_brief: string | null;
  summary_status: "draft" | "reviewed" | null;
  summary_reviewed_at: string | null;
  variant: "boe" | "qadha";
  chapters: ParsedChapter[];
  metadata: Record<string, unknown>;
  /**
   * ب-133: raw `status: superseded_duplicate` flag, read independently of
   * `law_status` (which runs the value through the LEGAL-status enum and
   * would already have rejected/defaulted it). Internal to this parser run —
   * used to verify-then-exclude in the main loop below, never written to
   * laws.json (stripped before the final array is returned).
   */
  isSupersededDuplicate: boolean;
  /**
   * ب-133: raw `superseded_by` frontmatter value, when present — a structured
   * pointer to the surviving document's `id`/`instrument_id`, distinct from
   * the slug-based verification path (some duplicates share a slug with their
   * survivor; others were fully absorbed into an unrelated document with its
   * own different slug, and can only be verified by this id pointer instead).
   * Internal-only, stripped before the final output — see isSupersededDuplicate.
   */
  supersededBy: string;
  /**
   * ب-139: mirrors the source .md frontmatter flag — see the migration
   * comment (20260822_needs_human_review_columns.sql) for why this is
   * seeded as a plain internal audit signal and does NOT exclude the file
   * or gate the exit code. 337 files carry this across the library; an
   * unknown fraction are stale (issue already fixed elsewhere without
   * clearing the flag), so treating it as a hard block risks removing
   * fine content, not just flagged content. Unlike isSupersededDuplicate/
   * supersededBy above, these two ARE part of the real output — the seeder
   * needs them.
   */
  needsHumanReview: boolean;
  reviewReason: string;
  /**
   * Set only for a document whose frontmatter says
   * `text_availability: official_text_unpublished` and that carries no
   * ARTICLE_START at all: its body is a notice («لم يُنشر النص الرسمي…»), not
   * an article, so it is kept here instead of being wrapped as «الصفحة 1».
   * seed-library.ts already writes `law.description` to library.laws.description
   * (an existing column), so no schema change is involved.
   */
  description?: string;
}

export interface LawsParserOutput {
  type: "laws";
  generated_at: string;
  total_files: number;
  total_articles: number;
  laws: ParsedLaw[];
  corpus_scope_decisions: CorpusScopeDecision[];
  /**
   * §2.3: present (true) only for a run with --regulation-sections. The seeder
   * refuses a laws.json whose marker disagrees with its own flag, both ways.
   */
  regulation_sections?: true;
}

// ══════════════════════════════════════════════════════════════════════════════
// Arabic → ASCII slug transliteration
// ══════════════════════════════════════════════════════════════════════════════

// The transliteration table and slug function moved to ./lib/slug.ts. They were
// duplicated verbatim across all four parsers, and `library.laws` is keyed BY
// SLUG — so any drift between copies could seed one document under two different
// primary keys. Re-exported so existing import sites keep working.
export const slugifyArabic = sharedSlugify;

// ══════════════════════════════════════════════════════════════════════════════
// YAML Frontmatter extraction (no external dependency)
// ══════════════════════════════════════════════════════════════════════════════

// Frontmatter is now parsed by js-yaml via ./lib/frontmatter.ts. The previous
// hand-rolled line matcher silently dropped every indented sub-key (nested
// blocks like article_status_summary and latest_update), stored raw quote
// characters from malformed scalars, and let broken YAML pass unnoticed.
// Warnings are accumulated per run and reported at the end — never swallowed.
function parseYamlFrontmatter(
  raw: string,
  sourcePath = "<unknown>",
): { meta: Record<string, unknown>; body: string } {
  const { meta, body, warnings } = parseFrontmatter(raw, sourcePath);
  if (warnings.length) frontmatterWarnings.push(...warnings);
  return { meta: filterMeta(meta), body };
}

// ══════════════════════════════════════════════════════════════════════════════
// Core parsing logic
// ══════════════════════════════════════════════════════════════════════════════

function safeJsonParse(str: string, context: string): Record<string, unknown> | null {
  try {
    return JSON.parse(str);
  } catch (err) {
    console.warn(`  ⚠ JSON parse error in ${context}: ${(err as Error).message}`);
    return null;
  }
}

// Arabic-Indic digits (٠-٩) → Latin (0-9), used so regNum values like "٢٢" or
// "٣/١٧٧" sort numerically instead of lexicographically.
function normalizeDigits(str: string): string {
  const map: Record<string, string> = {
    "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
    "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  };
  return str.replace(/[٠-٩]/g, (d) => map[d] || d);
}

// Builds a zero-padded, lexicographically-sortable key from a raw regNum string.
// Absolute numbering ("5", "17", "100") → "00005".
// Fractional X/Y numbering ("3/177") → sorted by the *system* article number Y
// first, then the regulation's own sub-number X: "00177-00003".
// Trailing "مكرر" (repeated-article) suffixes sort just after their base number.
function toSortKey(rawNum: string | undefined | null): string {
  if (!rawNum) return "99999";
  const normalized = normalizeDigits(String(rawNum)).trim();
  const mkrMatch = normalized.match(/^(.*?)\s*مكرر\s*(\d*)$/);
  const base = mkrMatch ? mkrMatch[1].trim() : normalized;
  const mkrSuffix = mkrMatch ? `-mkr${(mkrMatch[2] || "1").padStart(3, "0")}` : "";

  const fracMatch = base.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const [, sub, parent] = fracMatch;
    return `${parent.padStart(5, "0")}-${sub.padStart(5, "0")}${mkrSuffix}`;
  }
  const plain = base.match(/^\d+$/);
  if (plain) {
    return `${base.padStart(5, "0")}${mkrSuffix}`;
  }
  // Non-numeric regNum (shouldn't normally happen) — sort after all numeric ones.
  return `99999-${base}${mkrSuffix}`;
}

/**
 * Deterministic short prefix from a regulation's `ref` (its identifying
 * name/title, e.g. "اللائحة الاقتصادية للمطارات"), so sortKey groups each
 * merged regulation's own articles together instead of interleaving them by
 * bare regNum with every other regulation attached to the same article gap.
 * A simple string hash, not a lookup table — no shared state needed across
 * calls, and collisions are harmless (they only degrade back to interleaved
 * order for that pair, never lose or misattribute any row).
 */
function refSortPrefix(ref: string): string {
  let h = 0;
  for (let i = 0; i < ref.length; i++) {
    h = (h * 31 + ref.charCodeAt(i)) >>> 0;
  }
  return h.toString(36).padStart(7, "0");
}

function detectVariant(body: string, meta: Record<string, unknown>): "boe" | "qadha" {
  // Qadha format: has regulation block-quotes or explicit source field
  const source = String(meta.source || "").toLowerCase();
  if (source.includes("قضاء") || source.includes("qadha")) return "qadha";
  if (/<!-- REGULATION\s/i.test(body)) return "qadha";
  return "boe";
}

function extractPreamble(body: string): string {
  // Everything before the first chapter or article marker
  const firstMarker = body.search(/<!--\s*(ARTICLE_START|CHAPTER_START)\s/);
  if (firstMarker === -1) return "";
  return body.slice(0, firstMarker).trim();
}

// ══════════════════════════════════════════════════════════════════════════════
// Two-level chapters (owner-approved 2026-10-04)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * The `level` of a CHAPTER_START marker. Absent/null/"" → 1 (every file written
 * before the field existed). A number or numeric string is truncated and
 * clamped to 1..2; anything else (text, boolean, object) is ignored → 1. A
 * value that had to be clamped or ignored comes back with `problem` set so the
 * caller can report it.
 */
export function resolveChapterLevel(raw: unknown): { level: ChapterLevel; problem?: string } {
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) {
    return { level: 1 };
  }
  const n = typeof raw === "number"
    ? raw
    : typeof raw === "string" && /^\s*[0-9٠-٩]+(\.[0-9]+)?\s*$/.test(raw)
      ? Number(normalizeDigits(raw.trim()))
      : NaN;
  if (!Number.isFinite(n)) {
    return { level: 1, problem: `level ${JSON.stringify(raw)} is not a number — read as 1` };
  }
  const whole = Math.trunc(n);
  if (whole <= 1) {
    return whole === 1 && n === 1 ? { level: 1 } : { level: 1, problem: `level ${JSON.stringify(raw)} clamped to 1` };
  }
  if (whole >= 2) {
    return whole === 2 && n === 2 ? { level: 2 } : { level: 2, problem: `level ${JSON.stringify(raw)} clamped to 2` };
  }
  return { level: 1 };
}

/**
 * Offsets of the part boundaries inside a law file: every
 * `<!-- ATTACHED_REGULATION {…} -->` and `<!-- ATTACHED_REGULATION_END -->`.
 *
 * Measured on the owner corpus (2026-10-04): there is no REGULATION_START or
 * PART marker anywhere. A regulation that carries its own chapter series is
 * wrapped in ATTACHED_REGULATION … ATTACHED_REGULATION_END (36 blocks; e.g.
 * نظام القضاء holds «لائحة التفتيش القضائي» and «اللائحة المنظمة لأعمال أعوان
 * القضاء», each with its own «الباب الأول/الفصل الأول» series). The inline
 * `<!-- REGULATION {…} -->` … `<!-- REGULATION_END -->` pairs only wrap
 * regulation text inside an article and never contain chapters, so they are
 * not boundaries.
 */
export function findChapterPartBoundaries(body: string): number[] {
  const offsets: number[] = [];
  // `\b` after REGULATION does not match before `_END` (`_` is a word char),
  // so the first alternative is the opening marker only.
  const re = /<!--\s*ATTACHED_REGULATION(?:\b|_END\b)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) offsets.push(m.index);
  return offsets;
}

/** One `<!-- ATTACHED_REGULATION {…} -->` … `<!-- ATTACHED_REGULATION_END -->` block. */
export interface AttachedRegulationBlock {
  /** Offset of the opening marker. */
  start: number;
  /** Offset of the closing marker, or the body's length when the block is unclosed. */
  end: number;
  /** The marker JSON's `title` (or `name`), whitespace collapsed; null when unreadable. */
  name: string | null;
  problem?: string;
}

/**
 * The merged-regulation blocks of a law file and the name each one carries
 * (owner file 19 Nov §1.9: «علاقات المواد تُعرَّف بـregulation_ref مطابق حرفياً
 * لاسم اللائحة»). The name is read from the opening marker's JSON — `title`,
 * the key the library writes, or `name`.
 */
export function findAttachedRegulationBlocks(body: string): AttachedRegulationBlock[] {
  const blocks: AttachedRegulationBlock[] = [];
  const openRe = /<!--\s*ATTACHED_REGULATION(?!_END)\b([\s\S]*?)-->/g;
  const endRe = /<!--\s*ATTACHED_REGULATION_END\s*-->/g;
  const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(body)) !== null) {
    endRe.lastIndex = openRe.lastIndex;
    const close = endRe.exec(body);
    const block: AttachedRegulationBlock = { start: m.index, end: close ? close.index : body.length, name: null };
    const raw = m[1].trim();
    let meta: unknown = null;
    try {
      meta = raw ? JSON.parse(raw) : null;
    } catch {
      meta = null;
    }
    const o = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
    block.name = text(o.title) || text(o.name) || null;
    const problems: string[] = [];
    if (!block.name) {
      problems.push(
        `ATTACHED_REGULATION block has no readable title/name (${raw ? "marker JSON unreadable or without title" : "no JSON"}) — its articles get no regulation_ref`,
      );
    }
    if (!close) {
      problems.push(`ATTACHED_REGULATION block${block.name ? ` «${block.name}»` : ""} has no ATTACHED_REGULATION_END — taken to the end of the file`);
    }
    if (problems.length) block.problem = problems.join("; ");
    blocks.push(block);
    if (close) openRe.lastIndex = endRe.lastIndex;
  }
  return blocks;
}

/**
 * Stamp `regulation_ref` on every chapter and article whose marker sits inside
 * an ATTACHED_REGULATION block, and list the problems: an unreadable title, an
 * unclosed block, a title not found verbatim among `mergedNames` (the file's
 * merged_regulation_details[].name, as mergedRegulationDetailsOf reads them).
 * A merged name with no block is NOT a problem: a regulation may be written as
 * an inline REGULATION series instead. Items without a source position, and
 * the orphan chapter (its offsets are relative to a stripped body), are never
 * stamped. Nothing else changes: the key is only set inside a block.
 */
export function stampRegulationRefs(
  chapters: ParsedChapter[],
  blocks: readonly AttachedRegulationBlock[],
  mergedNames: readonly string[],
): string[] {
  const problems: string[] = [];
  const known = new Set(mergedNames);
  for (const block of blocks) {
    if (block.problem) problems.push(block.problem);
    if (block.name && !known.has(block.name)) {
      problems.push(`ATTACHED_REGULATION title «${block.name}» is not found verbatim in merged_regulation_details[].name`);
    }
  }
  const nameAt = (index: number | undefined): string | null => {
    if (typeof index !== "number") return null;
    for (const block of blocks) if (index > block.start && index < block.end) return block.name;
    return null;
  };
  for (const chapter of chapters) {
    if (chapter.title === "__orphan__") continue;
    const chapterRef = nameAt(chapter.source_index);
    if (chapterRef) chapter.regulation_ref = chapterRef;
    for (const article of chapter.articles) {
      const ref = nameAt(article.source_index);
      if (ref) article.regulation_ref = ref;
    }
  }
  return problems;
}

/**
 * The level-1 parent of every level-2 chapter, by source position.
 *
 * A level-2 chapter's parent is the last level-1 chapter before it in the SAME
 * part: a part ends at every ATTACHED_REGULATION boundary (opening or closing),
 * so a chapter inside a merged regulation never attaches to a heading of the
 * main law, and the main law after a regulation block never attaches to a
 * heading inside it. `number` is never used for identity (it is 0 on thousands
 * of chapters). A level-2 chapter with no level-1 chapter before it in its
 * part gets no parent and a `problem` — the caller reports it.
 *
 * @param chapters in source order, each with its marker offset
 * @param boundaries from findChapterPartBoundaries
 */
export function resolveChapterParents(
  chapters: ReadonlyArray<{ source_index?: number; level: ChapterLevel; title: string }>,
  boundaries: readonly number[],
): Array<{ parent_source_index?: number; problem?: string }> {
  const partOf = (index: number) => {
    let part = 0;
    for (const b of boundaries) if (b < index) part++;
    return part;
  };
  let lastLevel1: { part: number; source_index: number } | null = null;
  return chapters.map((chapter) => {
    if (typeof chapter.source_index !== "number") {
      return chapter.level === 2
        ? { problem: `level-2 chapter "${chapter.title}" has no source position — no parent recorded` }
        : {};
    }
    const part = partOf(chapter.source_index);
    if (chapter.level === 1) {
      lastLevel1 = { part, source_index: chapter.source_index };
      return {};
    }
    if (lastLevel1 && lastLevel1.part === part && lastLevel1.source_index < chapter.source_index) {
      return { parent_source_index: lastLevel1.source_index };
    }
    return {
      problem: `level-2 chapter "${chapter.title}" has no level-1 chapter before it in the same part ` +
        `(${part === 0 ? "main text" : `part ${part} — an ATTACHED_REGULATION boundary precedes it`}) — kept without a parent`,
    };
  });
}

/**
 * `text_availability: official_text_unpublished` plus no positive
 * `total_articles`: the document says its official text is not published, so
 * its body is a notice. Only consulted for a body with NO article anchors at
 * all (ب-138: a frontmatter count alone once deleted real text — the absence of
 * any ARTICLE_START is what makes this safe).
 */
export function declaresUnpublishedOfficialText(meta: Record<string, unknown>): boolean {
  if (String(meta.text_availability ?? "").trim() !== "official_text_unpublished") return false;
  const declared = meta.total_articles;
  if (declared === undefined || declared === null || String(declared).trim() === "") return true;
  return Number(declared) === 0;
}

/** The notice text of an unpublished-text document: comments, blockquote marks and the identity card removed. */
export function unpublishedNoticeText(body: string): string {
  const cleaned = body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^>\s?/gm, "");
  return stripIdentityCardBoilerplate(cleaned).trim();
}

function parseSingleLaw(filePath: string): ParsedLaw | null {
  // Normalise line endings at read time. 1,331 of 1,533 delivered files use
  // CRLF, and JS regex treats \r as a line terminator that `.` will not match —
  // so `/^###?\s+.*\n/m` never fired on them and the article's heading was left
  // embedded in its text. Normalising once here fixes every downstream pattern.
  const sourceText = fs.readFileSync(filePath, "utf-8");
  const raw = sourceText.replace(/\r\n/g, "\n");
  const { meta, body: writtenBody } = parseYamlFrontmatter(raw, filePath);
  const scopeDecision = resolveCorpusScope(meta, filePath, sourceText);
  corpusScopeDecisions.push(scopeDecision);
  if (scopeDecision.corpus_scope !== "public_corpus") return null;

  // ب-134: `gate_zero_status: "مستبعد — غير تشريعي"` is an established,
  // already-used convention (first seen on LAW-20-0237, "الدليل التنظيمي
  // للوزارة" — an internal ministry org chart, not binding legislation) for
  // marking a file that a prior review determined is not a legal/regulatory
  // text at all, WITHOUT deleting or moving it. But grep across scripts/
  // confirmed 2026-08-22 that NO parser ever read this field — the flag was
  // pure documentation, and the file kept being parsed and seeded as a "law"
  // exactly like a real one regardless. (LAW-20-0237 only stopped appearing
  // because it was LATER physically moved out of the content tree entirely —
  // a heavier, separately-authorized step; flagging alone never worked.)
  // Applying the same fix philosophy as ب-133: teach the pipeline to act on
  // a decision that was already made and already recorded, so the next file
  // someone flags this way (2 more found immediately: SOCPA's "سياسة الجودة"
  // and "معايير واستفسارات تحت الدراسة" — an internal ISO quality policy and
  // a description of an internal consultation process) doesn't require a
  // physical file move just to actually be excluded.
  const gateZeroStatus = String(meta.gate_zero_status ?? "").trim();
  if (gateZeroStatus) {
    gateZeroExcluded.push(`${path.basename(filePath)} :: gate_zero_status="${gateZeroStatus}"`);
    return null;
  }

  // The anchor gate (owner package 19 Nov, item 1.4): every anchor whose JSON
  // spans lines, or holds «-->» inside a value, goes on one line first, so
  // every regex below sees it. Any other byte of the body is unchanged.
  const anchors = prepareAnchors(writtenBody, LAW_ANCHOR_KINDS);
  // §2.3 (flag only): every REGULATION_SECTION span is cut out of the body
  // before chapters and articles are read, so its items hang on no article.
  const sectionCut = regulationSectionsMode ? cutRegulationSections(anchors.body) : null;
  const body = sectionCut ? sectionCut.body : anchors.body;
  latentArticlesSuppressed = 0;
  amendmentAnchorsRead = 0;
  // §2.3: the «لائحة عامة» items, read with the same code as an article's.
  const documentRegulations: ExecutiveRegulation[] = [];
  let regulationSecondaryCopies = 0;
  if (sectionCut) {
    const where = path.basename(filePath);
    for (const problem of sectionCut.problems) regulationSectionProblems.push(`${where} :: ${problem}`);
    for (const inner of sectionCut.sections) {
      const lost = textBeforeFirstItem(inner);
      if (lost) {
        regulationSectionLostText.push(`${where} :: «${lost.slice(0, 60)}» — text inside a REGULATION_SECTION before its first item is not shown`);
      }
      // An item's own «📜 الإصدارات السابقة» stays in its text (as in an article).
      const items = extractRegulationItems(maskAnchorsInDetails(inner), where);
      amendmentAnchorsRead += countAmendmentAnchors(inner);
      for (const item of items) {
        if (!item.text.trim()) {
          emptyRegulationBlocks.push(`${where} :: «لائحة عامة» — REGULATION ${JSON.stringify(item.ref || item.regNum || "")} has no text`);
        }
      }
      documentRegulations.push(...items);
    }
  }
  let syntheticArticleUsed = false;
  let chapterAnchorsRead = 0;

  // ب-133: read independently of validateEnum, which would reject this value
  // (correctly — it is not a legal status) and default it away before we could
  // see it. Council review (Codex, 2026-08-22): a lone unverified tag must NOT
  // cause a silent full parse-and-drop — the file is still parsed normally
  // here, and the actual exclusion (with proof a real survivor exists) happens
  // in the main loop after every file's slug is known. See that block for why.
  // ب-133-b: "merged" is the same library-bookkeeping concept under a
  // different word — found 2026-08-22 on LAW-13-0979 (an amendment decree
  // whose text was absorbed into a newly-reconstructed base regulation file,
  // already carefully documented in 2026-08-14's review_reason). Its
  // superseded_by is a repo-relative FILE PATH, not an id — a second,
  // pre-existing convention alongside ب-133's id-based one. Both are honored
  // by the same verified-exclusion logic below (see the path-matching branch).
  const rawStatusForDup = String(meta.status ?? meta.law_status ?? "").trim();
  const isSupersededDuplicate = rawStatusForDup === "superseded_duplicate" || rawStatusForDup === "merged";
  const supersededBy = String(meta.superseded_by ?? "").trim();

  // ب-139: read independently of anything else — this flag/reason has never
  // been read anywhere in the pipeline before today (confirmed by grep across
  // the whole repo). Seeded as plain metadata; see ParsedLaw's doc comment
  // for why this does not exclude the file or gate the exit code.
  const needsHumanReview = meta.needs_human_review === true || String(meta.needs_human_review ?? "").trim() === "true";
  const sourceReviewReason = typeof meta.review_reason === "string" ? meta.review_reason.trim() : "";
  const typeReviewReason = typeof meta.type_review_reason === "string" ? meta.type_review_reason.trim() : "";
  // Keep an existing content/OCR review reason and the independent type
  // classification reason in the internal seed report. If the source's only
  // review reason is the type reason, do not repeat the same sentence twice.
  const reviewReason = [sourceReviewReason, typeReviewReason]
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .join("\n\n");

  const schemaVersionKey = String(meta.schema_version ?? "").trim() || "(missing)";
  schemaVersionCounts[schemaVersionKey] = (schemaVersionCounts[schemaVersionKey] || 0) + 1;
  const variant = detectVariant(body, meta);

  const fileBaseName = nameForId(path.basename(filePath, ".md"));
  const rawSlug = (meta.slug as string) || fileBaseName;
  // Normalize slugs: if slug contains spaces or Arabic chars, run it through slugifyArabic
  // to produce a URL-safe slug. PostgREST breaks with spaces in PK values.
  const slug = /[\s\u0600-\u06FF]/.test(rawSlug) ? slugifyArabic(rawSlug) : rawSlug;
  const title = (meta.title as string) || fileBaseName;

  console.log(`  📜 Parsing law: ${title} (${variant} variant)`);

  // ── Parse chapters ─────────────────────────────────────────────────────
  const chapters: ParsedChapter[] = [];
  const chapterRe = /<!--\s*CHAPTER_START\s+(.*?)\s*-->([\s\S]*?)<!--\s*CHAPTER_END\s*-->/g;
  let chapterMatch: RegExpExecArray | null;

  // If there are no CHAPTER markers, treat the whole body as one chapter
  const hasChapters = chapterRe.test(body);
  chapterRe.lastIndex = 0;

  // Set only for an unpublished-text notice (see declaresUnpublishedOfficialText).
  let unpublishedNotice = "";
  let unpublishedHandled = false;

  if (!hasChapters) {
    let articles = parseArticlesInBlock(body, "", 0, path.basename(filePath));
    let keepEmptyChapter = true;
    if (articles.length === 0) {
      const hasArticleStart = /<!--\s*ARTICLE_START\b/.test(body);
      const hasArticleEnd = /<!--\s*ARTICLE_END\s*-->/.test(body);
      // note_type: redirect marks a stub whose real content was deliberately
      // merged into a different file (verified 2026-08-21: ملاحظة_نقل.md —
      // its own frontmatter documents the merge and points to the file that
      // now holds the actual text). Synthesising an article here would
      // duplicate that content under a second identity instead of leaving
      // the redirect as the pointer it was designed to be.
      const isRedirectStub = meta.note_type === "redirect";
      if (!hasArticleStart && !hasArticleEnd && !isRedirectStub && declaresUnpublishedOfficialText(meta)) {
        // The document states its official text is not published and holds no
        // article anchor: the body is a notice, not «الصفحة 1». Kept as the
        // law's description; no article, no empty untitled chapter row.
        unpublishedNotice = unpublishedNoticeText(body);
        unpublishedHandled = true;
        keepEmptyChapter = false;
        unpublishedTextNotices.push(
          `${path.basename(filePath)} :: official_text_unpublished — notice kept as description ` +
            `(${unpublishedNotice.length} chars), no article emitted`,
        );
      } else if (!hasArticleStart && !hasArticleEnd && !isRedirectStub) {
        const wrapped = wrapAsWholeDocumentArticle(body, meta);
        const synthetic = parseArticlesInBlock(wrapped, "", 0, path.basename(filePath));
        if (synthetic.length === 1 && hasMeaningfulContent(synthetic[0].text)) {
          articles = synthetic;
          syntheticArticleUsed = true;
          syntheticWholeDocumentArticles.push(path.basename(filePath));
        }
      } else if (hasArticleStart !== hasArticleEnd) {
        malformedAnchorFiles.push(path.basename(filePath));
      }
    }
    if (keepEmptyChapter) chapters.push({ source_index: 0, number: 0, title: "", level: 1, articles });
  } else {
    while ((chapterMatch = chapterRe.exec(body)) !== null) {
      chapterAnchorsRead++;
      const chapterMeta = safeJsonParse(chapterMatch[1], `chapter in ${slug}`);
      const chapterBody = chapterMatch[2];
      const chapterNum = Number(chapterMeta?.number || chapters.length + 1);
      const chapterTitle = String(chapterMeta?.title || `الباب ${chapterNum}`);
      const { level, problem } = resolveChapterLevel(chapterMeta?.level);
      if (problem) {
        chapterLevelDiagnostics.push(`${path.basename(filePath)} :: chapter "${chapterTitle}" — ${problem}`);
      }

      const chapterBodyOffset = chapterMatch.index + chapterMatch[0].indexOf("-->") + 3;
      const articles = parseArticlesInBlock(
        chapterBody, chapterTitle, chapterNum, path.basename(filePath), chapterBodyOffset,
      );
      chapters.push({ source_index: chapterMatch.index, number: chapterNum, title: chapterTitle, level, articles });
    }

    // Level-2 → level-1 links, by source position within one part of the file.
    // A level-1 chapter with no articles (a pure container heading) is still
    // emitted above — it is what its level-2 chapters point at.
    const parents = resolveChapterParents(chapters, findChapterPartBoundaries(body));
    parents.forEach((link, ci) => {
      if (link.parent_source_index !== undefined) chapters[ci].parent_source_index = link.parent_source_index;
      if (link.problem) chapterLevelDiagnostics.push(`${path.basename(filePath)} :: ${link.problem}`);
    });
  }

  // Also parse articles outside chapters (if some articles are outside chapter markers)
  if (hasChapters) {
    // Find articles NOT inside any CHAPTER_START/END block
    let outsideBody = body;
    const chapterBlockRe = /<!--\s*CHAPTER_START[\s\S]*?CHAPTER_END\s*-->/g;
    outsideBody = outsideBody.replace(chapterBlockRe, "");
    const orphanArticles = parseArticlesInBlock(outsideBody, "__orphan__", -1);
    if (orphanArticles.length > 0) {
      chapters.push({ number: -1, title: "__orphan__", level: 1, articles: orphanArticles });
    }
  }

  // Merged regulations (owner file 19 Nov §1.9): regulation_ref on everything
  // inside an ATTACHED_REGULATION block, and its title checked against the
  // frontmatter names.
  const attachedBlocks = findAttachedRegulationBlocks(body);
  if (attachedBlocks.length) {
    const mergedNames = (mergedRegulationDetailsOf(meta.merged_regulation_details) ?? []).map((d) => d.name);
    for (const problem of stampRegulationRefs(chapters, attachedBlocks, mergedNames)) {
      regulationRefProblems.push(`${path.basename(filePath)} :: ${problem}`);
    }
  }

  // §2.3 (flag only): an item naming its article in implements_article goes
  // there, whatever its position (plan §4 step 2); then the plan's gate.
  if (regulationSectionsMode) {
    const where = path.basename(filePath);
    const own = chapters.flatMap((ch) => ch.articles);
    const plan = applyImplementsArticle(own, documentRegulations, `${where} :: `);
    implementsArticleProblems.push(...plan.problems);
    regulationSecondaryCopies = plan.secondaryCopies;
    positionalRegulationOverloads.push(...positionalOverloads(own, `${where} :: `));
    if ((sectionCut?.sections.length ?? 0) > 0 || plan.moved > 0) {
      regulationSectionSummary.push(
        `${where} :: ${sectionCut?.sections.length ?? 0} section(s), ${documentRegulations.length} «لائحة عامة» item(s), ${plan.moved} item(s) moved to the article they name (${plan.secondaryCopies} extra display row(s))`,
      );
    }
  }

  const totalArticles = chapters.reduce((sum, ch) => sum + ch.articles.length, 0);

  // ── The anchor gate: what the body opens vs what was parsed ─────────────
  // An ARTICLE_START becomes one article, or (latent_recovered) the text of the
  // regulation before it; the whole-document article has no anchor at all.
  // Every AMENDMENT becomes a card record of its article, every REGULATION a
  // regulation of an emitted article (measured on the 10-03 corpus: 0 files
  // differ for either) — one outside any article is lost, so it is counted.
  {
    const where = path.basename(filePath);
    const lineOffset = bodyLineOffset(raw, writtenBody);
    anchorJoins.push(...formatAnchorJoins(where, anchors.joins, lineOffset));
    anchorProblems.push(...formatAnchorProblems(where, anchors.problems, lineOffset));
    const articleOpeners = anchors.counts.ARTICLE_START.openers;
    const articlesFromAnchors = totalArticles - (syntheticArticleUsed ? 1 : 0) + latentArticlesSuppressed;
    for (const line of [
      anchorShortfall(where, "ARTICLE_START", articleOpeners, articlesFromAnchors),
      anchorShortfall(where, "CHAPTER_START", anchors.counts.CHAPTER_START.openers, chapterAnchorsRead),
      anchorShortfall(where, "AMENDMENT", anchors.counts.AMENDMENT.openers, amendmentAnchorsRead),
      anchorShortfall(
        where,
        "REGULATION",
        anchors.counts.REGULATION.openers,
        chapters.reduce((n, ch) => n + ch.articles.reduce((m, a) => m + a.regulations.length, 0), 0) +
          // §2.3: the «لائحة عامة» items are read too; a display copy is no anchor.
          documentRegulations.length - regulationSecondaryCopies,
      ),
    ]) if (line) anchorProblems.push(line);
    const headerLine = totalArticlesMismatch(where, meta.total_articles, articleOpeners, totalArticles);
    if (headerLine) totalArticlesMismatches.push(headerLine);
  }

  // The unpublished flag on a file that is NOT a bare notice (it has article
  // anchors, chapters, or a positive total_articles) is left to a human: the
  // file is parsed exactly as before and the disagreement is listed.
  if (!unpublishedHandled && String(meta.text_availability ?? "").trim() === "official_text_unpublished") {
    unpublishedTextNotices.push(
      `${path.basename(filePath)} :: text_availability=official_text_unpublished but ${totalArticles} article(s) ` +
        `parsed (total_articles=${JSON.stringify(meta.total_articles ?? null)}) — parsed as before, flag needs review`,
    );
  }

  // ك-03 (2026-08-23): the preamble is the one per-FILE (not per-article) text
  // blob, and never went through either <details> pass — a live-annex block
  // (ب-114's 15-item allowlist) landing here would render as a collapsed
  // toggle instead of visible text. Unwrap only (no stripDetails): anything
  // outside the allowlist is left exactly as it was before this change.
  const preambleText = unwrapLiveAnnexes(extractPreamble(body));

  // ── Extract regulation preamble (Qadha) ─────────────────────────────────
  let regulationPreamble = "";
  const regPreambleMatch = body.match(
    /<!--\s*REGULATION_PREAMBLE\s*-->([\s\S]*?)<!--\s*REGULATION_PREAMBLE_END\s*-->/
  );
  if (regPreambleMatch) {
    regulationPreamble = regPreambleMatch[1].replace(/^>\s*/gm, "").trim();
  }

  console.log(`    ✓ ${chapters.length} chapters, ${totalArticles} articles`);

  // ── Field resolution (manifest v1.2 keys with legacy aliases) ────────────
  // The new content uses issue_date_hijri / boe_source_url / has_merged_regulation
  // / status; older files used issuance_date / boe_url / has_executive_reg / law_status.
  // A small NCAR-derived group uses date_issued_hijri/date_issued_gregorian.
  // Resolve populated canonical keys first, then the source aliases; never
  // invent a date if none was declared. Enforce enum/type rules separately.
  const issue_date_hijri = nullIfForbidden(meta.issue_date_hijri)
    || nullIfForbidden(meta.date_issued_hijri)
    || nullIfForbidden(meta.issuance_date)
    || "";
  const issue_date_gregorian = nullIfForbidden(meta.issue_date_gregorian)
    || nullIfForbidden(meta.date_issued_gregorian)
    || "";
  // ك-12: kept as genuine `null` (not `|| ""`) when absent — the manifest's own
  // schema for these four fields (schema_manifest.json:522-544) types them
  // `date_hijri|null`/`date|null`/`string|null` specifically so "not computed"
  // is distinguishable from "computed as an empty value", per rule ق-2.
  const publication_date_hijri = nullIfForbidden(meta.publication_date_hijri);
  const publication_date_gregorian = nullIfForbidden(meta.publication_date_gregorian);
  const effective_date_hijri = nullIfForbidden(meta.effective_date_hijri);
  const effective_date_gregorian = nullIfForbidden(meta.effective_date_gregorian);
  const effective_date_note = nullIfForbidden(meta.effective_date_note);
  const boe_source_url = nullIfForbidden(meta.boe_source_url ?? meta.boe_url) || "";
  const official_source_url = nullIfForbidden(meta.official_source_url) || "";
  const has_merged_regulation = Boolean(meta.has_merged_regulation ?? meta.has_executive_reg ?? (variant === "qadha"));
  // ب-114: this is a nested YAML object (jsonb column), not a string — nullIfForbidden
  // is string-only (`typeof value === "object"` → null) and was silently discarding it
  // on every file that actually carries one, sending an empty string downstream instead.
  const article_status_summary =
    meta.article_status_summary && typeof meta.article_status_summary === "object"
      ? (meta.article_status_summary as Record<string, unknown>)
      : null;
  // ب-127: parsed correctly by the YAML layer but never read into ParsedLaw before —
  // silently dropped for every file that carries it (amendment instrument/date, jsonb
  // column `laws.latest_update` already exists and was sitting unused).
  const latest_update =
    meta.latest_update && typeof meta.latest_update === "object"
      ? (meta.latest_update as Record<string, unknown>)
      : null;
  // BOE law_guid and the library registry id are different namespaces. The
  // old `law_guid ?? id` fallback copied LAW-* registry ids into the BOE
  // column whenever law_guid was absent, defeating that distinction. Keep
  // the official column empty unless the source actually supplies it; the
  // separate instrument_id below carries the stable registry identity.
  const law_guid = nullIfForbidden(meta.law_guid) || "";
  // The registry identity is a different namespace from BOE's UUID-like
  // law_guid. Parent links explicitly point to INSTRUMENTS_REGISTRY.json
  // instrument_id values. `document_id` is deliberately excluded: NCAR uses
  // it as a source-document/attachment identifier, so several distinct legal
  // documents may share one value (and legacy files use the placeholder
  // UPDATE__). Treating it as an entity identity caused 45 false collision
  // failures on the 2026-09-19 full-corpus probe.
  const instrument_id = nullIfForbidden(meta.instrument_id)
    || nullIfForbidden(meta.id)
    || nullIfForbidden(meta.system_id)
    || "";
  const sourceIdentity = law_guid || instrument_id || slug;
  const legacyMetadata = meta.metadata && typeof meta.metadata === "object"
    ? meta.metadata as Record<string, unknown>
    : {};
  const legacyRelationships = meta.relationships && typeof meta.relationships === "object"
    ? meta.relationships as Record<string, unknown>
    : {};
  const parent_law_id = nullIfForbidden(meta.parent_law_id)
    || nullIfForbidden(legacyMetadata.parent_law_id)
    || nullIfForbidden(legacyRelationships.parent_law_id)
    || "";
  const parent_law = nullIfForbidden(meta.parent_law)
    || nullIfForbidden(meta.parent_law_title)
    || nullIfForbidden(legacyMetadata.parent_law)
    || nullIfForbidden(legacyRelationships.parent_law)
    || "";
  const enabling_article = nullIfForbidden(meta.enabling_article)
    || nullIfForbidden(legacyMetadata.enabling_article)
    || nullIfForbidden(legacyRelationships.enabling_article)
    || "";
  // ب-133-c: fold known non-legal-status synonyms ("superseded", "amended")
  // to their real enum equivalent before validation — same idiom as
  // normalizeType below, mirrored for status. See normalizeStatus's doc
  // comment in manifest.ts for why each mapping is safe.
  // Absence or an unrecognised source assertion cannot prove legal effect.
  // Keep the internal sentinel in the row; validateEnum still records every
  // nonblank out-of-contract source value and blocks the live preflight.
  const statusRaw = normalizeStatus(nullIfForbidden(meta.status ?? meta.law_status));
  const sourceStatus = validateEnum("status", statusRaw, "status_undeclared", filePath);
  const typeCanonical = normalizeType(meta.type);
  // section_code in files is "00".."30" / "97".."99" (zero-padded). An unquoted
  // YAML `00` becomes int 0 → normalize back to a 2-digit string before validating.
  const scRaw = meta.section_code == null ? "" : String(meta.section_code).trim();
  const sectionCode = validateEnum(
    "section_code",
    /^\d+$/.test(scRaw) ? scRaw.padStart(2, "0") : scRaw,
    "غير_مصنف",
    filePath
  );

  const returned: ParsedLaw = {
    corpus_scope: "public_corpus",
    corpus_scope_provenance: scopeDecision,
    id: sourceIdentity,
    slug,
    title,
    title_en: (meta.title_en as string) || "",
    type: validateEnum("type", typeCanonical, "نظام", filePath),
    section_code: sectionCode,
    section_name: (meta.section_name as string) || "",
    issuing_body: (meta.issuing_body as string) || "",
    // ب-127: 3,707 files use the frontmatter key `issuing_instrument:`; only 1 uses the
    // legacy `issuance_decree:` — reading only the latter left the DB column blank for
    // virtually the whole library. Same "resolve both keys" idiom as the block above.
    issuance_decree: (meta.issuing_instrument as string) || (meta.issuance_decree as string) || "",
    issuance_date: issue_date_hijri, // seeder maps this → issue_date_hijri column
    total_articles: totalArticles,
    has_executive_reg: has_merged_regulation, // legacy alias kept for the seeder
    regulation_decree: (meta.regulation_decree as string) || "",
    preamble: preambleText,
    regulation_preamble: regulationPreamble,
    // Final DB-domain validation is intentionally deferred until after the
    // verified archival/duplicate exclusion passes. A source status can be
    // contract-valid yet illegal in the DB (superseded_duplicate or
    // merged_into_parent); validating only the surviving rows prevents both
    // silent DB corruption and false failures for correctly excluded files.
    law_status: sourceStatus,
    sourceStatus,
    source: (meta.source as string) || "",
    boe_url: boe_source_url, // legacy alias kept for the seeder
    issue_date_hijri,
    issue_date_gregorian,
    publication_date_hijri,
    publication_date_gregorian,
    effective_date_hijri,
    effective_date_gregorian,
    effective_date_note,
    boe_source_url,
    official_source_url,
    has_merged_regulation,
    merged_regulations: regulationSectionsMode
      ? withInstrumentLinks(mergedRegulationDetailsOf(meta.merged_regulation_details), mergedInstrumentLinksOf(meta.merged_regulation_details))
      : mergedRegulationDetailsOf(meta.merged_regulation_details),
    ...(regulationSectionsMode ? { document_regulations: documentRegulations } : {}),
    article_status_summary,
    latest_update,
    law_guid,
    instrument_id,
    parent_law_id,
    parent_law,
    enabling_article,
    ...readLawSummaries(meta, path.basename(filePath)),
    variant,
    chapters,
    metadata: meta,
    isSupersededDuplicate,
    supersededBy,
    needsHumanReview,
    reviewReason,
    ...(unpublishedNotice ? { description: unpublishedNotice } : {}),
  };

  // ب-135: measure coverage against the SAME `chapters` this function is
  // about to return — not a re-parse, so it can't drift from what actually
  // got extracted. Thresholds chosen from the ب-120 investigation: below
  // 20,000 chars a normal preamble/chapter-heading overhead alone can
  // plausibly explain a lower ratio (confirmed repeatedly against small
  // real files that turned out fine), so only larger documents are checked;
  // 70% (not e.g. 85%) because several legitimately-fine large multi-chapter
  // codes measured 70-85% in the same investigation.
  // Measured against the body as written (before any anchor join), so a joined
  // anchor never moves a file across the threshold.
  if (writtenBody.length > 20000) {
    const captured = preambleText.length + regulationPreamble.length + sumCapturedChars(returned.chapters);
    const coveragePct = (captured / writtenBody.length) * 100;
    if (coveragePct < 70) {
      lowCoverageFiles.push({
        file: path.basename(filePath),
        bodyLen: writtenBody.length,
        capturedLen: captured,
        coveragePct: Math.round(coveragePct * 10) / 10,
      });
    }
  }

  return returned;
}

/**
 * Wraps a whole anchor-less document body in a synthetic `ARTICLE_START` /
 * `ARTICLE_END` pair so it can run through the exact same extraction pipeline
 * as a normal article — regulation extraction, history/live-annex/bilingual
 * recovery, the heading/blockquote cleaning chain — instead of duplicating
 * that logic. `number_text: "الصفحة 1"` deliberately reuses the convention
 * already used by ~680 manually-anchored single-page circulars in this same
 * corpus (e.g. تعميم ساما رقم 20727), not "المادة الأولى" — this is never
 * claimed to be an actual first article, only the document as one page
 * (council review: Codex explicitly required the synthetic unit not be
 * mislabelled as a real article).
 */
function wrapAsWholeDocumentArticle(body: string, meta: Record<string, unknown>): string {
  // Before 57 this synthetic ARTICLE_START borrowed the parent status solely
  // because the old identity builder needed a token. Keep that token as hidden
  // provenance for ID continuity, but do not use it as the article's status.
  const parentLegacy = String(meta.status ?? meta.law_status ?? "active").trim();
  const legacyIdentity = KNOWN_ARTICLE_STATUSES.includes(parentLegacy) ? parentLegacy : "active";
  const anchorMeta: Record<string, unknown> = {
    number: "1",
    number_text: "الصفحة 1",
    title: String(meta.title || ""),
    // A whole-document synthetic article has no article-level lifecycle
    // anchor. Do not borrow the parent law status as evidence for it.
    status: "status_undeclared",
    __parser_status_provenance: "synthetic_parent_legacy",
    __parser_legacy_status_identity: legacyIdentity,
    free: meta.free !== false,
  };
  if (meta.instrument) anchorMeta.instrument = String(meta.instrument);
  if (meta.title_en) anchorMeta.title_en = String(meta.title_en);
  return `<!-- ARTICLE_START ${JSON.stringify(anchorMeta)} -->\n${body}\n<!-- ARTICLE_END -->`;
}

/**
 * Strips the mechanically-generated "identity card" block (card-v2 SEO
 * pipeline) that precedes the real body on most files: the "📊 بطاقة تعريف"
 * table, an optional nested "➕ المزيد من بيانات" <details> sub-table, the
 * bare "# <title>" heading, and an immediately-following repeal/status
 * banner or section separator. None of this is ever legal text — it is
 * template furniture identical in shape whether the file behind it has real
 * articles or nothing at all, which is exactly why measuring the RAW body
 * length (the previous check) could not tell a stub from real content: an
 * identity table alone is easily >30 Arabic letters.
 *
 * Line-based rather than one regex on purpose — each step is independently
 * checkable against a real file, which is how this was verified: it
 * correctly reduces LAW-04-0208 (a genuine stub — 0 articles, the body is
 * only this boilerplate) down to an empty remainder, while leaving
 * جدول-المخالفات-والجزاءات-للأندية-الرياضية-الخاصة (the ب-138 regression
 * file — real penalty tables, just never wrapped in ARTICLE_START) with its
 * entire substantive <details> block intact.
 */
function stripIdentityCardBoilerplate(text: string): string {
  const lines = text.split("\n");
  let i = 0;
  const skipBlank = () => {
    while (i < lines.length && lines[i].trim() === "") i++;
  };

  skipBlank();
  if (i < lines.length && /^###\s*📊/.test(lines[i])) {
    i++;
    skipBlank();
    while (i < lines.length && lines[i].trim().startsWith("|")) i++;
    skipBlank();
    if (i < lines.length && lines[i].trim() === "<details>") {
      while (i < lines.length && lines[i].trim() !== "</details>") i++;
      i++; // consume "</details>" itself
    }
  }

  skipBlank();
  if (i < lines.length && /^#\s+\S/.test(lines[i]) && !lines[i].startsWith("##")) i++;

  // A one-line repeal/status banner or a "***"/"---" separator right after
  // the title — but never a "##" subheading, which is where real (if
  // unanchored) content like ديباجة النظام starts.
  //
  // The banner's own "> " blockquote marker is already gone by the time this
  // runs: parseArticlesInBlock's cleaning chain strips "^>\s*" from EVERY
  // line (/gm) as its final step, unconditionally, before this function ever
  // sees the text (verified directly: cleanText for LAW-04-0208 arrives as
  // "🚫 **[ملغى…]**", no leading ">"). So this matches the banner by its
  // actual remaining shape: an optional leading pictograph, then a
  // bold-bracketed status tag "**[…]**".
  //
  // council review (2026-08-22, audit requested by the judge after ب-132):
  // an earlier version also matched a bare "^>\s" line here as a fail-safe —
  // Codex correctly flagged that as unbounded (a real article whose whole
  // body happens to be blockquoted right after its title could be consumed
  // entirely, returning empty and misclassifying real content as a stub).
  // Since ">" can never actually reach this point per the paragraph above,
  // that branch was dead code masquerading as a safety net — removed rather
  // than capped, since a cap would still be guarding against something that
  // cannot happen while adding an arbitrary magic number.
  const bannerRe = /^\p{Extended_Pictographic}\s*\*\*\[[^\]]+\]\*\*/u;
  while (
    i < lines.length &&
    (lines[i].trim() === "" ||
      /^(\*{3,}|-{3,})$/.test(lines[i].trim()) ||
      bannerRe.test(lines[i].trim()) ||
      /^`\[[^\]]+\]`$/.test(lines[i].trim()))
  ) {
    i++;
  }

  return lines.slice(i).join("\n").trim();
}

/**
 * Every `<!-- REGULATION {…} -->` item of `text`, in source order: its text
 * runs to the next structural anchor this parser recognizes (ب-142), its
 * other comments and quote marks stripped. Lifted unchanged out of
 * parseArticlesInBlock (l21 §2.3), so a «لائحة عامة» section reads its items
 * with the same code.
 */
function extractRegulationItems(text: string, sourceLabel: string): ExecutiveRegulation[] {
  const regAnchorRe =
    /<!--\s*REGULATION\s+(.*?)\s*-->([\s\S]*?)(?=<!--\s*(?:REGULATION_PREAMBLE(?:_END)?|REGULATION|ARTICLE_START|ARTICLE_END|CHAPTER_START|CHAPTER_END|AMENDMENT)\b|$)/g;
  const found: ExecutiveRegulation[] = [];
  regAnchorRe.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = regAnchorRe.exec(text)) !== null) {
    const regMeta = safeJsonParse(m[1], "regulation");
    const regText = m[2]
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/^>\s*/gm, "")
      .trim();
    const regNum = regMeta?.regNum != null ? String(regMeta.regNum) : undefined;
    const ref = String(regMeta?.ref || "");
    const status = regulationStatusOf(regMeta?.status);
    if (status === null) {
      unknownRegulationStatuses.push(
        `${sourceLabel} :: REGULATION ${JSON.stringify(ref || regNum || "")} — status ${JSON.stringify(String(regMeta?.status))} is not an article status token; stored as undeclared`,
      );
    }
    found.push({
      instrument: String(regMeta?.instrument || "لائحة تنفيذية"),
      ref,
      text: regText,
      ...(status ? { status } : {}),
      regNum,
      // ب-132 (2026-08-22, council review: Codex): toSortKey(regNum) alone
      // collides whenever two DIFFERENT merged regulations attached to the
      // same law-article gap each restart their own numbering at 1 — real
      // case, نظام الطيران المدني attaches 3 separate regulations to one
      // article. regNum itself must stay untouched (it's the regulation's
      // own true article number, shown to readers), so the ref-derived
      // prefix goes only into sortKey, which exists purely for ordering.
      sortKey: `${refSortPrefix(ref)}-${toSortKey(regNum)}`,
      isSecondaryDisplay: regMeta?.is_secondary_display === true,
      // Delivery 30-Nov §2.3: only under --regulation-sections, so the
      // output without the flag carries no new key at all.
      ...(regulationSectionsMode
        ? regulationLinkFieldsOf(regMeta, `${sourceLabel} :: REGULATION ${JSON.stringify(ref || regNum || "")}`)
        : {}),
    });
  }
  return found;
}

/**
 * Rejects near-empty stubs (an index page, a bare redirect, a metadata-only
 * card) from the whole-document fallback above — a minimum length alone
 * would accept a page that is mostly table borders/punctuation, so this also
 * requires a minimum count of actual letters (council review: both members
 * required a content check, not length alone).
 *
 * ب-121/ب-138 (2026-08-22, design: council/Antigravity): the length+letter
 * check alone still passed a pure SEO-identity-card stub (LAW-04-0208) as
 * "meaningful", synthesising a fake "Article 1" out of nothing but that
 * card. An earlier attempt to fix this via a separate frontmatter field
 * (`total_articles: 0`) was reverted after it deleted real content from a
 * file whose count was simply stale (ب-138). This measures the BODY itself
 * after stripping the identity-card boilerplate — never a separate field
 * that can go stale independently of the text it claims to describe.
 */
function hasMeaningfulContent(text: string): boolean {
  const substantive = stripIdentityCardBoilerplate(text);
  if (substantive.length < 50) return false;
  const letters = substantive.match(/[A-Za-z؀-ۿ]/g);
  return (letters?.length ?? 0) >= 30;
}

function parseArticlesInBlock(
  block: string,
  chapterTitle: string,
  chapterNumber: number,
  /** Source file, used only to make diagnostics actionable. */
  sourceLabel = "<unknown>",
  /** Absolute offset of this block inside the parsed body, used only for ordering. */
  blockOffset = 0,
): ParsedArticle[] {
  const articles: ParsedArticle[] = [];
  // `latent_recovered` is source metadata for a recovery boundary, not part of
  // ParsedArticle's public/seed contract. Keep it out of emitted JSON while
  // retaining exactly the local evidence needed below.
  const latentRecoveredArticles = new WeakSet<ParsedArticle>();
  const articleRe =
    /<!--\s*ARTICLE_START\s+(.*?)\s*-->([\s\S]*?)<!--\s*ARTICLE_END\s*-->/g;
  let match: RegExpExecArray | null;

  // ── ب-115: REGULATION anchors placed just after ARTICLE_END, not inside it ──
  // Confirmed 2026-08-21 across every affected file checked (نظام الاستثمار
  // التعديني: 170 anchors; النظام الموحد لنفايات الرعاية الصحية: 23 anchors):
  // the anchor always sits between one article's ARTICLE_END and the next
  // ARTICLE_START, numbered sequentially to the article that just closed. The
  // regex above only ever searched inside `articleBody`, so these were parsed
  // into nothing — not misfiled, never read at all. Council-reviewed (Codex +
  // Antigravity) before implementing: a REGULATION anchor in this gap is
  // captured and appended to the article whose ARTICLE_END immediately
  // precedes it. A REGULATION anchor found before ANY article has opened in
  // this block has no article to attach to — fail loud rather than invent a
  // sink no reader would ever see, matching this file's existing convention
  // for structurally invalid input (see the unknown-status throw below).
  // ب-142 (2026-08-23): the old lookahead `(?=<!--|$)` ended a regulation's
  // captured text at ANY comment — but دار الوثائق extractions carry hundreds
  // of inline `<!-- PDF_PAGE_BREAK -->` markers, so 280 regulation bodies
  // across 28 files silently lost 274,287 chars (worst: a 42,706-char
  // penalties table in نظام النقل البري). Capture now ends only at the
  // structural anchors this parser actually recognizes; residual
  // non-structural comments inside the captured span are stripped below.
  // Terminator set = the anchors this parser actually recognizes (Codex review,
  // narrow question 5): REGULATION_PREAMBLE/_END must be listed explicitly —
  // `REGULATION\b` cannot match them because `_` is a word character.
  function extractRegulationsFrom(text: string): ExecutiveRegulation[] {
    return extractRegulationItems(text, sourceLabel);
  }

  {
    const firstArticleStart = block.search(/<!--\s*ARTICLE_START\s/);
    const preface = firstArticleStart === -1 ? block : block.slice(0, firstArticleStart);
    if (/<!--\s*REGULATION\s/.test(preface)) {
      orphanRegulationAnchors.push(
        `${sourceLabel} :: chapter "${chapterTitle}" — REGULATION anchor before any article opened`,
      );
    }
  }

  while ((match = articleRe.exec(block)) !== null) {
    const artMeta = safeJsonParse(match[1], "article");
    if (!artMeta) continue;

    let articleBody = match[2];

    // ── Extract regulation blocks ──────────────────────────────────────────
    // On the masked body: a regulation keeps its own «📜 الإصدارات السابقة»
    // block (and any text after it) instead of ending at the AMENDMENT anchor
    // inside it (2026-11-20; see maskAnchorsInDetails).
    const regulations: ExecutiveRegulation[] = extractRegulationsFrom(maskAnchorsInDetails(articleBody));

    // Trailing REGULATION anchors: the gap between this article's END and the
    // next ARTICLE_START (or the end of the block/chapter, for the last article).
    const gapStart = articleRe.lastIndex;
    const nextStartRe = /<!--\s*ARTICLE_START\s/g;
    nextStartRe.lastIndex = gapStart;
    const nextStartMatch = nextStartRe.exec(block);
    const gapEnd = nextStartMatch ? nextStartMatch.index : block.length;
    regulations.push(...extractRegulationsFrom(maskAnchorsInDetails(block.slice(gapStart, gapEnd))));

    const numberRead = readArticleNumber(artMeta.number, artMeta.number_text);
    const number = numberRead.number;
    const numberText = String(artMeta.number_text || artMeta.number || "");
    if (numberRead.problem) {
      mukarrarNumberProblems.push(`${sourceLabel} :: article ${JSON.stringify(artMeta.number ?? null)} «${numberText}» — ${numberRead.problem}`);
    }
    const artTitle = String(artMeta.title || "");

    let status: ArticleStatus;
    try {
      status = resolveArticleStatus(artMeta.status);
    } catch (error) {
      throw new Error(`${(error as Error).message} (article ${numberText || number}).`);
    }
    const rawArticleStatus = artMeta.status == null ? "" : String(artMeta.status).trim();
    const syntheticLegacy = artMeta.__parser_legacy_status_identity;
    const isSynthetic = artMeta.__parser_status_provenance === "synthetic_parent_legacy";
    const statusProvenance: ArticleStatusProvenance = isSynthetic
      ? "synthetic_parent_legacy"
      : rawArticleStatus === "" ? "missing" : "explicit";
    const legacyStatusIdentity = isSynthetic
      ? resolveArticleStatus(syntheticLegacy)
      : statusProvenance === "missing" ? "active" : status;

    // ── Recover historical text BEFORE anything is stripped ───────────────
    // The superseded wording lives inside <details>. It must be pulled out
    // first, then removed from the live text — previously it was never read and
    // never stripped, so it ended up concatenated into `text`.
    //
    // Delivery 30-Nov §2.1 bug 1 (الإجراءات الجزائية م101 showed the prior
    // text of regulation م71): a regulation block keeps its own «📜 الإصدارات
    // السابقة» inside its text (the reader folds it there), so the article's
    // history is read from the body WITHOUT the regulation blocks — cut exactly
    // as the live text cuts them below. Their AMENDMENT anchors stay with the
    // regulation and are counted as read for the anchor gate.
    const historyBody = withoutRegulationBlocks(articleBody);
    const history = extractArticleHistory(historyBody, status);
    amendmentAnchorsRead += history.records.filter((r) => r.anchor || r.anchorUnreadable).length;
    amendmentAnchorsRead += countAmendmentAnchors(articleBody) - countAmendmentAnchors(historyBody);
    if (history.unparsed.length > 0) {
      quarantinedDetailsBlocks.push(
        `${sourceLabel} :: article ${numberText || number} — ${history.unparsed.length} <details> block(s) kept as unparsed_details («حواشٍ» for subscribers)`,
      );
    }
    for (const t of history.labelOnlyTexts) {
      labelOnlyHistoryTexts.push(`${sourceLabel} :: article ${numberText || number} — prior text is only «${t.slice(0, 60)}»`);
    }
    // ── One amendment = one card (owner file 18, item 3; «خامساً» 1) ───────
    // Each AMENDMENT anchor comes paired with the text after it; a before-text
    // with no anchor (the older files) is a card of its own, as before.
    const amendments: AmendmentEntry[] = history.records.map((record) =>
      amendmentFromRecord(record, `${sourceLabel} :: article ${numberText || number}`),
    );
    // The primary prior wording: prefer a repeal over an amendment, since for a
    // repealed article it IS the article's substantive content.
    const primaryHistory =
      history.entries.find((h) => h.kind === "repealed")?.original_text ??
      history.entries[0]?.original_text;

    // ── Clean article text ──────────────────────────────────────────────
    let cleanText = articleBody;
    // 1. Regulation blocks (already captured above). ب-142: terminator must
    //    mirror regAnchorRe exactly — with the old `(?=<!--|$)` here, the text
    //    after an inline PDF_PAGE_BREAK stayed in the ARTICLE body while the
    //    fixed capture above now also claims it for the regulation → the same
    //    tail would render twice (once unlabeled in the article, once in the
    //    regulation panel).
    //    1a. Preamble blocks first, as a balanced pair (3 files carry one
    //    inside an article span — measured 2026-08-23). The old bare
    //    `REGULATION` leading matched these too, but its _END match then
    //    over-removed up to the next comment; the pair form has no overreach.
    cleanText = cleanText.replace(
      /<!--\s*REGULATION_PREAMBLE\s*-->[\s\S]*?<!--\s*REGULATION_PREAMBLE_END\s*-->/g,
      "",
    );
    //    1b. Data-bearing regulation blocks — leading `REGULATION\s` so the
    //    preamble anchors (already handled above) are never re-matched here.
    //    On the masked body (maskAnchorsInDetails): an AMENDMENT anchor inside
    //    a regulation's own «📜 الإصدارات السابقة» no longer ends the
    //    regulation here, so that block's notes and prior texts never stay
    //    behind in the article's LIVE text (2026-11-20).
    cleanText = maskAnchorsInDetails(cleanText).replace(
      /<!--\s*REGULATION\s[\s\S]*?(?=<!--\s*(?:REGULATION_PREAMBLE(?:_END)?|REGULATION|ARTICLE_START|ARTICLE_END|CHAPTER_START|CHAPTER_END|AMENDMENT)\b|$)/g,
      "",
    );
    // 2a. ب-114: unwrap allowlisted live-annex <details> blocks (current
    //     reference content, e.g. narcotics schedules) BEFORE the blanket
    //     strip below, so their content survives as visible article text.
    cleanText = unwrapLiveAnnexes(cleanText);
    // 2b. <details> — the superseded text, now safely extracted.
    cleanText = stripDetails(cleanText);
    // 3. ALL HTML comments. The old pattern required whitespace after the word
    //    AMENDMENT, so it matched neither `<!-- AMENDMENTS -->` (135 in the
    //    corpus) nor `<!-- END_AMENDMENT -->` (190), leaving both as literal
    //    text in the article.
    cleanText = cleanText.replace(/<!--[\s\S]*?-->/g, "");
    // 4. Heading LABEL only — never the whole line. A large part of the corpus
    //    writes the article's entire text on the heading line, and deleting the
    //    line would delete the law (measured: 6,700 articles).
    const cleanTextBeforeHeadingStrip = cleanText.replace(/^>\s*/gm, "").trim();
    cleanText = stripArticleHeading(cleanText, numberText);
    // 5. Block-quote markers.
    cleanText = cleanText.replace(/^>\s*/gm, "").trim();

    // ── Invariant: the heading strip must only ever remove the LABEL ────────
    // This is the check that actually protects statutory text. A naive "delete
    // the heading line" empties 6,700 articles in this corpus because so many
    // carry their whole text on that line. stripArticleHeading removes a matched
    // label prefix and nothing else; assert that, so a future edit loosening it
    // fails loudly here instead of quietly deleting law.
    const preHeading = cleanTextBeforeHeadingStrip
      .split("\n")
      .filter((l) => l.trim() && !/^\s*#{1,6}\s/.test(l)).length;
    const postHeading = cleanText.split("\n").filter((l) => l.trim()).length;
    if (postHeading < preHeading) {
      throw new Error(
        `heading strip removed ${preHeading - postHeading} non-heading line(s) from article ` +
          `${numberText || number} — it must only remove the label. This is a parser bug.`,
      );
    }

    // An article with neither live text nor recovered history is a real
    // observation about the SOURCE (e.g. a bare page marker), not a cleaning
    // failure — the invariant above already rules that out. Counted and
    // reported rather than fatal, so one thin article cannot block 1,500 good
    // files, but it can never pass unnoticed either.
    //
    // أولوية 3 (2026-08-23): a handful of these are not open questions at all —
    // a prior session already downloaded the live official PDF, visually
    // confirmed the page is a genuinely blank back cover, and left an inline
    // note saying so ("ليست عيب استخراج", ب-116 نمط أ). Re-flagging those every
    // run wastes a future session re-discovering what's already settled.
    // Matched on that exact confirmation phrase, not the mere presence of a
    // comment — measured corpus-wide: 46 articles carry a verification comment
    // of some kind, but only these say emptiness itself was confirmed, and
    // only when the article really is empty (this branch already established
    // that).
    if (!cleanText && !primaryHistory && history.unparsed.length === 0) {
      if (/ليست عيب استخراج/.test(articleBody)) {
        verifiedEmptyArticles.push(
          `${sourceLabel} :: article ${numberText || number} (status "${status}") — confirmed empty against the live official source, see inline note`,
        );
      } else {
        emptyArticles.push(
          `${sourceLabel} :: article ${numberText || number} (status "${status}")`,
        );
      }
    }

    const parsedArticle: ParsedArticle = {
      source_index: blockOffset + match.index,
      number,
      ...(numberRead.number_label ? { number_label: numberRead.number_label } : {}),
      number_text: numberText,
      title: artTitle,
      status,
      status_provenance: statusProvenance,
      status_legacy_identity: legacyStatusIdentity,
      text: cleanText,
      original_text: primaryHistory,
      unparsed_details: history.unparsed.length ? history.unparsed.join("\n\n") : undefined,
      historic_regulation_text: history.regulationBlocks.length
        ? history.regulationBlocks.join("\n\n")
        : undefined,
      title_en: artMeta.title_en ? String(artMeta.title_en) : undefined,
      text_en: history.englishText,
      english_text_status: history.englishText ? "unverified" : undefined,
      chapter_title: String(artMeta.chapter || chapterTitle),
      chapter_number: chapterNumber >= 0 ? chapterNumber : undefined,
      regulations,
      amendments,
      free: artMeta.free !== false,
      instrument: artMeta.instrument ? String(artMeta.instrument) : undefined,
    };
    if (artMeta.latent_recovered === true) latentRecoveredArticles.add(parsedArticle);
    articles.push(parsedArticle);
  }

  // A narrow source convention used by the five families audited in 15/26:
  // an empty REGULATION anchor ends an ordinary article, followed immediately
  // by a same-numbered ARTICLE_START explicitly marked `latent_recovered`.
  // The following body is the secondary instrument's text, not a second system
  // article. Without this transfer the parser emits an empty regulation row
  // and wrongly exposes the latent body as a نظام/null article.
  //
  // Do not infer this from matching numbers alone. Recovery requires all of:
  // (1) an empty regulation body, (2) the immediate next article carrying the
  // source's literal `latent_recovered: true`, and (3) an exactly matching
  // normalized number. The next article is suppressed only after one and only
  // one such regulation accepts its nonempty text. Thus ordinary independent
  // regulation articles (including the 83 audited nonempty cases) and every
  // regulation preamble remain untouched.
  const suppressedLatentArticles = new Set<ParsedArticle>();
  const regulationOwners = new Map<ParsedArticle, ParsedArticle>();
  for (let i = 0; i + 1 < articles.length; i++) {
    const parent = articles[i];
    const owner = regulationOwners.get(parent) ?? parent;
    const latent = articles[i + 1];
    if (!latentRecoveredArticles.has(latent) || !latent.text.trim()) continue;

    const latentNumber = latent.number_label ?? normalizeDigits(String(latent.number)).trim();
    const matchingEmptyRegulations = owner.regulations.filter((regulation) =>
      !regulation.text.trim() &&
      normalizeDigits(String(regulation.regNum ?? "")).trim() === latentNumber,
    );
    if (matchingEmptyRegulations.length !== 1) continue;

    matchingEmptyRegulations[0].text = latent.text;
    suppressedLatentArticles.add(latent);
    // A sequence can contain another empty REGULATION anchor inside the latent
    // article (15 → 16, for example). Its relationship belongs to the same
    // last real system article, so promote it before the next loop iteration.
    // The shared objects are emitted once because the latent article itself is
    // suppressed at return.
    owner.regulations.push(...latent.regulations);
    regulationOwners.set(latent, owner);
  }

  const emitted = articles.filter((article) => !suppressedLatentArticles.has(article));
  latentArticlesSuppressed += suppressedLatentArticles.size;
  for (const article of emitted) {
    for (const regulation of article.regulations) {
      if (!regulation.text.trim()) {
        emptyRegulationBlocks.push(
          `${sourceLabel} :: article ${article.number_text || article.number} — REGULATION ${JSON.stringify(regulation.ref || regulation.regNum || "")} has no text`,
        );
      }
    }
  }
  return emitted;
}

// ══════════════════════════════════════════════════════════════════════════════
// Public API
// ══════════════════════════════════════════════════════════════════════════════

export function parseLaws(
  inputPath: string,
  reportDir?: string,
  /** §2.3: regulationSections — REGULATION_SECTION, implements_article, link_basis (default off: the old parse). */
  options: { regulationSections?: boolean } = {},
): LawsParserOutput {
  regulationSectionsMode = options.regulationSections === true;
  for (const bucket of [
    regulationSectionProblems, positionalRegulationOverloads, implementsArticleProblems,
    regulationSectionLostText, regulationSectionSummary,
  ]) bucket.length = 0;
  // Load and validate the seed contract ONCE, before any file is touched and
  // OUTSIDE the per-file try/catch below. Previously getManifest() threw lazily
  // inside the loop, the catch swallowed it per file, and the run printed
  // "Parsed 0 laws" and exited 0 — a total failure that looked like success.
  assertManifestLoadable();
  assertCorpusScopeContract();
  clearRejectedEnumValues();
  corpusScopeDecisions.length = 0;
  // Diagnostics were historically module-level collectors. Without resetting
  // them, a later call in the same process inherits earlier warnings and can
  // fail (or report inflated counts) for an unrelated input.
  for (const bucket of [
    frontmatterWarnings, emptyArticles, verifiedEmptyArticles,
    orphanRegulationAnchors, unknownRegulationStatuses, emptyRegulationBlocks, supersededDuplicateSkipped, gateZeroExcluded,
    lowCoverageFiles, syntheticWholeDocumentArticles, malformedAnchorFiles,
    chapterLevelDiagnostics, regulationRefProblems, unpublishedTextNotices,
    mukarrarNumberProblems, amendmentTextUnavailable, amendmentAnchorProblems, lawSummaryProblems,
    parentLinkProblems, anchorJoins, anchorProblems, totalArticlesMismatches, ownerLinkCuts,
    labelOnlyHistoryTexts, quarantinedDetailsBlocks,
  ]) bucket.length = 0;
  for (const version of Object.keys(schemaVersionCounts)) delete schemaVersionCounts[version];

  const stats = fs.statSync(inputPath);
  const files: string[] = [];

  if (stats.isDirectory()) {
    const entries = fs.readdirSync(inputPath, { recursive: true }) as string[];
    for (const entry of entries) {
      const full = path.join(inputPath, entry);
      if (full.endsWith(".md") && fs.statSync(full).isFile()) {
        files.push(full);
      }
    }
  } else {
    files.push(inputPath);
  }

  // Drop non-content artefacts (maintainer backups, extraction reports, the
  // explicitly non-legislative folder) before parsing. Reported, never silent.
  const { kept: contentFiles, countsByRule, excluded: excludedList } = applyExclusions(files);
  const excludedCount = files.length - contentFiles.length;

  console.log(`\n🏛️  Law Parser — ${files.length} file(s) found\n`);
  if (excludedCount > 0) {
    console.log(`   ⊘ ${excludedCount} non-content file(s) excluded:`);
    for (const line of formatExclusionSummary(countsByRule)) console.log(`      • ${line}`);
    console.log(`   → ${contentFiles.length} legal document(s) to parse\n`);
  }
  files.length = 0;
  files.push(...contentFiles);

  const laws: ParsedLaw[] = [];
  let totalArticles = 0;

  const failed: Array<{ file: string; error: string }> = [];
  const slugSources: Array<{ slug: string; source: string }> = [];
  // Object-identity map, not string matching: multiple ParsedLaw objects can
  // share a slug (that is the whole collision case), so looking up "the source
  // file for slug X" ambiguously by slug alone would silently pick the wrong
  // one. This is keyed by the actual object reference instead.
  const lawSourceFile = new Map<ParsedLaw, string>();

  for (const file of files) {
    try {
      const law = parseSingleLaw(file);
      if (law) {
        laws.push(law);
        totalArticles += law.total_articles;
        slugSources.push({ slug: law.slug, source: file });
        lawSourceFile.set(law, file);
      }
    } catch (err) {
      // Recorded, not swallowed. A file that fails to parse is a legal document
      // missing from the library; the run must not report success (see below).
      console.error(`  ✗ Failed to parse ${file}: ${(err as Error).message}`);
      failed.push({ file, error: (err as Error).message });
    }
  }

  console.log(`\n✅ Parsed ${laws.length} laws with ${totalArticles} total articles\n`);

  // ── Verified superseded_duplicate exclusion (ب-133) ─────────────────────────
  // Council review (Codex, 2026-08-22) on the first version of this fix, which
  // excluded any `status: superseded_duplicate` file the moment its tag was
  // read: "a lone unverified tag becomes a silent full deletion — worse than
  // the collision it was meant to fix. Verify a real survivor exists before
  // trusting it." That critique was confirmed empirically: LAW-17-0084 (the
  // Basic Law of Governance duplicate) carries only a free-text `status_note`
  // naming its survivor in prose, not a structured, checkable reference — a
  // `superseded_by:` field exists on some tagged files (e.g. the NCAR decree
  // case) but not this one, so requiring that field was not an option either.
  //
  // What CAN be verified with zero external dependency: every law's `slug` is
  // already computed right here, and `library.laws` is keyed by that exact
  // slug. So the primary check is grounded in the same identity the
  // collision-detector below already uses — group by slug, and only exclude a
  // tagged file when a real, untagged, single survivor for that same slug is
  // actually present in this same parse run:
  //   - exactly one untagged member + ≥1 tagged member  → verified: drop the
  //     tagged member(s), keep the untagged survivor.
  //   - 0 untagged members, or ≥2 untagged members         → still ambiguous
  //     even after tagging; left for the id-based fallback below, and if that
  //     doesn't resolve it either, findSlugCollisions still catches it
  //     (existing safety net, unchanged).
  //
  // A same-slug survivor is not the only real shape a duplicate takes, though:
  // measured 2026-08-22, running this on the actual library found 4 tagged
  // files with no same-slug sibling at all — not stale tags, but a genuinely
  // DIFFERENT kind of duplicate, where the content was fully absorbed into an
  // unrelated document under its own different slug (e.g. a ministerial
  // decision's text merged as REGULATION blocks into a law it amends). 3 of
  // those 4 carry a structured `superseded_by: LAW-XX-XXXX` pointer — verified
  // here as a second, independent check: does that id match a real, untagged
  // law actually present in this run? If yes, exclusion is just as provable as
  // the slug case, only via a different identity. The 4th had no structured
  // field at all (survivor named only in prose) and is deliberately left
  // unresolved — see its entry in unverifiedSupersededTags below.
  const bySlug = new Map<string, ParsedLaw[]>();
  for (const law of laws) {
    const list = bySlug.get(law.slug);
    if (list) list.push(law);
    else bySlug.set(law.slug, [law]);
  }
  const toDrop = new Set<ParsedLaw>();
  const stillUnresolved: ParsedLaw[] = [];
  for (const group of bySlug.values()) {
    const tagged = group.filter((l) => l.isSupersededDuplicate);
    if (tagged.length === 0) continue;
    const untagged = group.filter((l) => !l.isSupersededDuplicate);
    if (untagged.length === 1) {
      for (const t of tagged) toDrop.add(t);
    } else {
      stillUnresolved.push(...tagged);
    }
  }

  // Second pass — id-based fallback, only for tags the slug pass could not
  // resolve. Matched against `id` (not slug): this is a DIFFERENT identity
  // than the primary key, deliberately, because these are documents that were
  // absorbed into an unrelated survivor rather than sharing its slug.
  //
  // ب-133-b: some files (e.g. LAW-13-0979, "merged" status) write a
  // repo-relative FILE PATH into superseded_by instead of an id — a second,
  // independently-evolved convention for the same underlying fact. Both are
  // tried; whichever resolves to a real, un-tagged survivor verifies the drop.
  const byId = new Map<string, ParsedLaw>();
  const byPath = new Map<string, ParsedLaw>();
  for (const law of laws) {
    if (toDrop.has(law)) continue;
    byId.set(law.id, law);
    const src = lawSourceFile.get(law);
    if (src) byPath.set(src.replace(/\\/g, "/"), law);
  }
  const resolveSupersededTarget = (ref: string): ParsedLaw | undefined => {
    if (byId.has(ref)) return byId.get(ref);
    const normalized = ref.replace(/\\/g, "/");
    // Path references are written repo-relative from various depths; match by
    // suffix so "01_المكتبة_القانونية/أنظمة ولوائح/…/file.md" still resolves
    // against an absolute lawSourceFile path without requiring an exact root.
    for (const [srcPath, law] of byPath) {
      if (srcPath.endsWith(normalized) || normalized.endsWith(srcPath)) return law;
    }
    return undefined;
  };
  // أولوية 2 (EntityPreScanner, 2026-08-23): mirror of the decrees-side wiring
  // — a law tagged superseded_duplicate could equally point to a DECREE
  // survivor (no live case confirmed yet, unlike the decree→law direction,
  // but the design is symmetric and cheap to keep that way). Built only if
  // there is an unresolved tag left to check.
  const entityIndex = stillUnresolved.length > 0 ? buildEntityIndexFromCategoryInput(inputPath) : new Map();
  // superseded_by written as the survivor's SLUG (owner export 2026-10-03, see
  // entity-prescan.ts). In-domain first, against this run's PARSED laws: only a
  // law that is really in the output (public, untagged, not dropped) verifies a
  // drop — this also covers slugs derived from a file name. A slug two parsed
  // laws share is left alone: the collision gate below stops the run anyway.
  const bySlugSurvivor = new Map<string, ParsedLaw | null>();
  for (const law of laws) {
    if (toDrop.has(law) || law.isSupersededDuplicate) continue;
    bySlugSurvivor.set(law.slug, bySlugSurvivor.has(law.slug) ? null : law);
  }
  const slugIndex = stillUnresolved.length > 0 ? buildSlugIndexFromCategoryInput(inputPath) : new Map();

  const unverifiedSupersededTags: string[] = [];
  const crossDomainVerifiedSuperseded: string[] = [];
  for (const law of stillUnresolved) {
    const target = law.supersededBy ? resolveSupersededTarget(law.supersededBy) : undefined;
    if (target && target !== law && !target.isSupersededDuplicate) {
      toDrop.add(law);
      continue;
    }
    if (!law.supersededBy) {
      unverifiedSupersededTags.push(
        `${path.basename(lawSourceFile.get(law) || law.slug)} :: tagged superseded_duplicate/merged, no ` +
          `same-slug sibling and no superseded_by pointer — nothing to verify against`,
      );
      continue;
    }
    const slugSurvivor = bySlugSurvivor.get(law.supersededBy);
    if (slugSurvivor && slugSurvivor !== law) {
      toDrop.add(law);
      continue;
    }
    const crossHit = resolveCrossDomain(entityIndex, law.supersededBy, "law");
    if (crossHit) {
      toDrop.add(law);
      crossDomainVerifiedSuperseded.push(
        `${path.basename(lawSourceFile.get(law) || law.slug)} :: superseded_by="${law.supersededBy}" verified ` +
          `as a real, untagged ${crossHit.kind} (${path.basename(crossHit.path)}) — resolved cross-domain (أولوية 2)`,
      );
      continue;
    }
    // A decree survivor named by its slug or its file path (a law survivor
    // would have matched the parsed laws above, so a law hit here is one that
    // is not published).
    const slugCrossHit =
      resolveSlugSurvivor(slugIndex, law.supersededBy, ["decree"], lawSourceFile.get(law)) ??
      resolvePathSurvivor(inputPath, law.supersededBy, ["decree"], lawSourceFile.get(law));
    if (slugCrossHit) {
      toDrop.add(law);
      crossDomainVerifiedSuperseded.push(
        `${path.basename(lawSourceFile.get(law) || law.slug)} :: superseded_by="${law.supersededBy}" verified ` +
          `by slug/path as a real, untagged ${slugCrossHit.kind} (${path.basename(slugCrossHit.path)}) — resolved cross-domain`,
      );
      continue;
    }
    unverifiedSupersededTags.push(
      `${path.basename(lawSourceFile.get(law) || law.slug)} :: superseded_by="${law.supersededBy}" ` +
        `does not resolve to a real, untagged law or decree in this run — cannot verify`,
    );
  }
  if (toDrop.size > 0) {
    for (const law of toDrop) {
      supersededDuplicateSkipped.push(path.basename(lawSourceFile.get(law) || law.slug));
    }
    // laws[] and slugSources[] are built in lockstep (one push each, same
    // iteration) so index i always refers to the same file in both — safe to
    // splice by index from the same loop.
    for (let i = laws.length - 1; i >= 0; i--) {
      if (toDrop.has(laws[i])) {
        totalArticles -= laws[i].total_articles;
        laws.splice(i, 1);
        slugSources.splice(i, 1);
      }
    }
    console.log(
      `\nℹ️  ${toDrop.size} file(s) excluded — verified superseded_duplicate/merged (ب-133): ` +
        `real untagged survivor confirmed for each` +
        (crossDomainVerifiedSuperseded.length > 0
          ? ` (${crossDomainVerifiedSuperseded.length} cross-domain, أولوية 2).`
          : `.`),
    );
    if (crossDomainVerifiedSuperseded.length > 0) {
      for (const line of crossDomainVerifiedSuperseded) console.log(`   • ${line}`);
    }
  }
  if (unverifiedSupersededTags.length > 0) {
    console.error(
      `\n🛑 ${unverifiedSupersededTags.length} UNVERIFIED superseded_duplicate/merged tag(s) — ` +
        `cannot confirm a real survivor, refusing to silently exclude:`,
    );
    for (const line of unverifiedSupersededTags) console.error(`   • ${line}`);
  }

  // ── Slug collisions ─────────────────────────────────────────────────────────
  // `library.laws` is keyed by slug and upserted with merge-duplicates, so two
  // documents sharing a slug means one is SILENTLY discarded at seed time. This
  // must stop the pipeline before anything is written. Never auto-disambiguate:
  // a machine-invented slug becomes a fabricated citation URL for a real law.
  const collisions = findSlugCollisions(slugSources);
  if (collisions.length > 0) {
    console.error(`\n🛑 ${collisions.length} SLUG COLLISION(S) — distinct documents mapping to one primary key:`);
    for (const c of collisions) {
      console.error(`   "${c.slug}"`);
      for (const s of c.sources) console.error(`      ← ${s}`);
    }
    console.error(
      `\n   Seeding would keep only ONE of each group and discard the rest.\n` +
        `   Fix the source files (give them distinct \`slug:\` frontmatter) and re-run.`,
    );
  }

  // ── Entity (law_guid/id) collisions across DIFFERENT slugs ──────────────────
  // findSlugCollisions above only catches two documents sharing the same slug.
  // It structurally cannot catch two documents that got DIFFERENT slugs but
  // are the same real-world instrument — proven live 2026-08-22 (ب-140): the
  // Chemical Substances Management Law existed as two files with completely
  // different slugs, both carrying the SAME real boe.gov.sa law_guid, and
  // survived every prior seeding run undetected. Note this is duplicate
  // PUBLICATION, not silent overwrite: seed-library.ts's onConflict for
  // "laws" is "slug", not "id" — two different slugs become two different
  // rows, each a full copy of the same law under a different URL.
  //
  // `law.id` resolves to law_guid, then the source document id when an
  // explicit empty GUID is present, then slug. A shared id under distinct
  // slugs is therefore an entity-collision candidate and must be checked,
  // not silently treated as proof of one real-world instrument.
  //
  // Deliberately a separate pass from the ب-133 block above, not merged into
  // it: a shared `id` here is a different kind of evidence than a shared
  // `slug`, and this file already carries hard lessons (ب-133-b, ب-138) about
  // what happens when two distinct signals get conflated into one loop.
  const byEffectiveId = new Map<string, ParsedLaw[]>();
  for (const law of laws) {
    const list = byEffectiveId.get(law.id);
    if (list) list.push(law);
    else byEffectiveId.set(law.id, [law]);
  }
  const entityToDrop = new Set<ParsedLaw>();
  const entityUnresolved: ParsedLaw[] = [];
  for (const group of byEffectiveId.values()) {
    const distinctSlugs = new Set(group.map((l) => l.slug));
    if (distinctSlugs.size < 2) continue; // same slug ⇒ already handled above
    const tagged = group.filter((l) => l.isSupersededDuplicate);
    const untagged = group.filter((l) => !l.isSupersededDuplicate);
    if (tagged.length > 0 && untagged.length === 1) {
      for (const t of tagged) entityToDrop.add(t);
    } else {
      entityUnresolved.push(...group);
    }
  }
  const unverifiedEntityCollisions: string[] = [];
  if (entityUnresolved.length > 0) {
    const stillById = new Map<string, ParsedLaw>();
    const stillByPath = new Map<string, ParsedLaw>();
    for (const law of laws) {
      if (entityToDrop.has(law)) continue;
      stillById.set(law.id, law);
      const src = lawSourceFile.get(law);
      if (src) stillByPath.set(src.replace(/\\/g, "/"), law);
    }
    const resolveEntityTarget = (ref: string): ParsedLaw | undefined => {
      if (stillById.has(ref)) return stillById.get(ref);
      const normalized = ref.replace(/\\/g, "/");
      for (const [srcPath, law] of stillByPath) {
        if (srcPath.endsWith(normalized) || normalized.endsWith(srcPath)) return law;
      }
      return undefined;
    };
    for (const law of entityUnresolved) {
      if (entityToDrop.has(law)) continue;
      const target =
        law.isSupersededDuplicate && law.supersededBy ? resolveEntityTarget(law.supersededBy) : undefined;
      if (target && target !== law && !target.isSupersededDuplicate && target.id === law.id) {
        entityToDrop.add(law);
        continue;
      }
      unverifiedEntityCollisions.push(
        `"${law.id}" :: ${path.basename(lawSourceFile.get(law) || law.slug)} (slug="${law.slug}") — ` +
          `shares this id with another file under a different slug; not verifiably resolved`,
      );
    }
  }
  if (entityToDrop.size > 0) {
    for (const law of entityToDrop) {
      supersededDuplicateSkipped.push(path.basename(lawSourceFile.get(law) || law.slug));
    }
    for (let i = laws.length - 1; i >= 0; i--) {
      if (entityToDrop.has(laws[i])) {
        totalArticles -= laws[i].total_articles;
        laws.splice(i, 1);
        slugSources.splice(i, 1);
      }
    }
    console.log(
      `\nℹ️  ${entityToDrop.size} file(s) excluded — verified same-entity duplicate under a different slug: ` +
        `real untagged survivor confirmed for each.`,
    );
  }
  if (unverifiedEntityCollisions.length > 0) {
    console.error(
      `\n🛑 ${unverifiedEntityCollisions.length} UNVERIFIED entity (law_guid/id) collision(s) across ` +
        `different slugs — cannot confirm which is canonical, refusing to silently publish both:`,
    );
    for (const line of unverifiedEntityCollisions) console.error(`   • ${line}`);
  }

  // ── Source status → DB status boundary ─────────────────────────────────────
  // The source contract deliberately includes archival bookkeeping states,
  // while `library.laws.status` has a narrower CHECK. Validate only the rows
  // that survived the verified exclusion passes above; any archival state that
  // remains is an unresolved publishing error and must fail closed.
  for (const law of laws) {
    law.law_status = validateEnum(
      "db_law_status",
      law.sourceStatus,
      "status_undeclared",
      lawSourceFile.get(law),
    );
  }

  // ── Rejected enum values (ب-112) ────────────────────────────────────────────
  // A rejection here means some file's raw `type`/`status`/`section_code` isn't
  // in the manifest's enum and silently fell back (e.g. every "أمر سامي"/"قرار"
  // becomes "نظام"). Printed loudly instead of only being derivable by re-running
  // a manual audit, which is exactly how ب-112 went unnoticed for weeks.
  const rejectedEnumSummary = getRejectedEnumValues().map(
    (r) => `${path.basename(r.file || "?")} :: ${r.enumName}=${JSON.stringify(r.value)}`,
  );
  printCapped("⚠️  rejected enum value(s) — fell back to default (ب-112)", rejectedEnumSummary);

  // ── schema_version distribution ─────────────────────────────────────────────
  // No parser branches on this field (verified by grep across scripts/) so its
  // fragmentation is not a functional bug — but it was invisible, which is how
  // it went undocumented. Surfaced here, not auto-normalised: collapsing "3.1"
  // vs "4.0" vs "(missing)" into one value needs a real decision about what
  // changed between template vintages, not a blind rewrite.
  const schemaVersionSummary = Object.entries(schemaVersionCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([v, n]) => `${v}: ${n}`);
  printCapped("ℹ️  schema_version distribution", schemaVersionSummary);

  // ── superseded_duplicate skips (ب-133) ──────────────────────────────────────
  printCapped(
    "ℹ️  file(s) skipped — status: superseded_duplicate/merged (ب-133, already adjudicated)",
    supersededDuplicateSkipped,
  );

  // ── gate_zero_status exclusions (ب-134) ─────────────────────────────────────
  printCapped(
    "ℹ️  file(s) excluded — gate_zero_status set (ب-134, already reviewed as non-legislative)",
    gateZeroExcluded,
  );

  // ── low extraction coverage (ب-135) ─────────────────────────────────────────
  // Informational only — does NOT gate the exit code. This surfaces candidates
  // for manual investigation (per the ب-120/GACAR findings); it is not itself
  // proof of a defect; every candidate needs direct reading before conclusions.
  const lowCoverageSummary = lowCoverageFiles
    .sort((a, b) => a.coveragePct - b.coveragePct)
    .map((f) => `${f.file} :: ${f.coveragePct}% (${f.capturedLen}/${f.bodyLen} chars)`);
  printCapped(
    "⚠️  low extraction coverage <70% on files >20K chars (ب-135, candidates only — verify before acting)",
    lowCoverageSummary,
    25,
  );

  // ── Frontmatter warnings ────────────────────────────────────────────────────
  printCapped("⚠️  frontmatter warning(s)", frontmatterWarnings);
  printCapped(
    "⚠️  article(s) with neither live text nor recovered history",
    emptyArticles,
  );
  printCapped(
    "ℹ️  article(s) confirmed empty against the live official source (أولوية 3, not a defect)",
    verifiedEmptyArticles,
  );
  printCapped(
    "🛑 orphan REGULATION anchor(s) — no preceding article to attach to (ب-115)",
    orphanRegulationAnchors,
  );
  printCapped(
    "⚠️  REGULATION anchor status outside the article status tokens — stored as undeclared (owner items 5/16)",
    unknownRegulationStatuses,
  );
  printCapped(
    "ℹ️  REGULATION block(s) with no text in the source — kept, the reader must not draw them (owner item 26)",
    emptyRegulationBlocks,
  );
  printCapped(
    "ℹ️  whole-document synthetic article (no ARTICLE_START in source)",
    syntheticWholeDocumentArticles,
  );
  printCapped(
    "🛑 malformed ARTICLE_START/END (unmatched — not a genuine zero-anchor document)",
    malformedAnchorFiles,
  );
  printCapped(
    "⚠️  chapter level problem(s) — level clamped/ignored, or a level-2 chapter with no level-1 heading before it (kept, no parent)",
    chapterLevelDiagnostics,
  );
  printCapped(
    "⚠️  merged regulation block(s) — title unreadable, block unclosed, or title not in merged_regulation_details[].name",
    regulationRefProblems,
  );
  printCapped(
    "ℹ️  official_text_unpublished document(s) — notice kept as description, or flag disagreeing with the file",
    unpublishedTextNotices,
  );
  printCapped(
    "⚠️  «مكرر» article number(s) not in the one format «23 مكرر» / «9 مكرر 2» — parsed as before (file 18, م4)",
    mukarrarNumberProblems,
  );
  printCapped(
    "ℹ️  amendment card(s) marked text_status unavailable (file 18, item 3)",
    amendmentTextUnavailable,
  );
  printCapped(
    "⚠️  AMENDMENT anchor problem(s) — loaded as read (file 18, item 3)",
    amendmentAnchorProblems,
  );
  printCapped(
    "⚠️  frontmatter summary problem(s) — text loaded as written, bad status/date as null (file 18, item 4)",
    lawSummaryProblems,
  );
  printCapped(
    "ℹ️  anchor(s) rewritten to one line before parsing — JSON over several lines, or «-->» inside a value (item 1.4)",
    anchorJoins,
  );
  printCapped(
    "🛑 anchor problem(s) — an anchor the parser cannot read, or fewer/more articles, chapters, amendment cards or regulations parsed than the file opens (item 1.4)",
    anchorProblems,
  );
  printCapped(
    "🛑 prior text that is only a heading line — the card would say nothing (delivery 30-Nov §2.1 bug 2)",
    labelOnlyHistoryTexts,
  );
  printCapped(
    "ℹ️  <details> block(s) the parser could not classify — kept in unparsed_details, shown to subscribers as «حواشٍ» unless they hold an internal note (delivery 30-Nov §2.2م)",
    quarantinedDetailsBlocks,
  );
  printCapped(
    "ℹ️  total_articles in the frontmatter ≠ the parsed count — the site shows the parsed count (item 4.3)",
    totalArticlesMismatches,
  );
  if (regulationSectionsMode) {
    printCapped("ℹ️  regulation sections (--regulation-sections, delivery 30-Nov §2.3)", regulationSectionSummary);
    printCapped("🛑 REGULATION_SECTION problem(s) — unbalanced, nested, or holding an article/chapter anchor (§2.3)", regulationSectionProblems);
    printCapped("🛑 article(s) with more than 5 regulation items and no link_basis (plan §4 step 3)", positionalRegulationOverloads);
    printCapped("⚠️  implements_article / link_basis problem(s) — item kept in its place, or basis stored as none (§2.3)", implementsArticleProblems);
    printCapped("⚠️  text inside a REGULATION_SECTION before its first item — not shown (§2.3)", regulationSectionLostText);
  }

  // The owner's own links (20261118_10). Read after every drop, so a path
  // resolves to a law that is really in this output, by its final slug.
  const lawByPath = new Map<string, ParsedLaw>();
  for (const law of laws) {
    const src = lawSourceFile.get(law);
    if (src) lawByPath.set(src.replace(/\\/g, "/").normalize("NFC"), law);
  }
  const lawOfPath = (ref: string) => {
    const want = ref.replace(/\\/g, "/").normalize("NFC");
    for (const [src, law] of lawByPath) {
      if (src.endsWith(want) || src.endsWith(want.replace(/^01_المكتبة_القانونية\//, ""))) return { slug: law.slug, id: law.instrument_id || law.id };
    }
    return undefined;
  };
  for (const law of laws) {
    const where = path.basename(lawSourceFile.get(law) || law.slug);
    const links = extractOwnerLinks(law.metadata ?? {}, lawOfPath, (cut) =>
      ownerLinkCuts.push(`${where} :: ${describeOwnerLinkCut(cut)}`),
    );
    law.owner_links = links.length > 0 ? links : null;
  }
  printCapped("ℹ️  owner links cut — beyond the caps of ownerLinks.ts, not loaded (item 1.3)", ownerLinkCuts);
  // Owner file 18, item 5: parent links as the children state them.
  const lawIds = new Set(laws.map((law) => law.instrument_id).filter(Boolean));
  for (const law of laws) {
    if (!law.parent_law_id) continue;
    const where = path.basename(lawSourceFile.get(law) || law.slug);
    if (law.type === "نظام") parentLinkProblems.push(`${where} :: parent_law_id "${law.parent_law_id}" on a type: نظام file`);
    if (law.parent_law_id === law.instrument_id) parentLinkProblems.push(`${where} :: parent_law_id points at the file itself`);
    else if (!lawIds.has(law.parent_law_id)) parentLinkProblems.push(`${where} :: parent_law_id "${law.parent_law_id}" names no law of this run — no link (orphan list; on a partial run, e.g. a 3-file trial, the parent may simply not be in the input)`);
  }
  printCapped(
    `ℹ️  parent_law_id problem(s) — kept as written (file 18, item 5)${laws.length < 50 ? " — a small run: a parent outside the input is listed too" : ""}`,
    parentLinkProblems,
  );

  const ownerTally = tallyOwnerLinks(laws);
  console.log(`\nℹ️  ${ownerTally.summary}`);
  printCapped("ℹ️  owner links that name no single library law (kept, no graph link)", ownerTally.unresolved);

  if (failed.length > 0) {
    console.error(`\n🛑 ${failed.length} file(s) failed to parse and are MISSING from the output.`);
  }
  if (rejectedEnumSummary.length > 0) {
    console.error(
      `\n🛑 ${rejectedEnumSummary.length} rejected enum value(s): the fallback type/status in the diagnostic output is not a legal classification.`,
    );
  }

  // Complete, uncapped record — the console preview above is truncated on purpose.
  if (reportDir) {
    const p = writeParseReport(reportDir, {
      type: "laws",
      generated_at: new Date().toISOString(),
      input: inputPath,
      counts: {
        laws: laws.length,
        articles: totalArticles,
        excluded: excludedCount,
        frontmatterWarnings: frontmatterWarnings.length,
        rejectedEnumValues: rejectedEnumSummary.length,
        schemaVersionVariants: Object.keys(schemaVersionCounts).length,
        slugCollisions: collisions.length,
        failed: failed.length,
        emptyArticles: emptyArticles.length,
        verifiedEmptyArticles: verifiedEmptyArticles.length,
        orphanRegulationAnchors: orphanRegulationAnchors.length,
        unknownRegulationStatuses: unknownRegulationStatuses.length,
        emptyRegulationBlocks: emptyRegulationBlocks.length,
        syntheticWholeDocumentArticles: syntheticWholeDocumentArticles.length,
        malformedAnchorFiles: malformedAnchorFiles.length,
        supersededDuplicateSkipped: supersededDuplicateSkipped.length,
        crossDomainVerifiedSuperseded: crossDomainVerifiedSuperseded.length,
        unverifiedSupersededTags: unverifiedSupersededTags.length,
        entityCollisionsExcluded: entityToDrop.size,
        unverifiedEntityCollisions: unverifiedEntityCollisions.length,
        gateZeroExcluded: gateZeroExcluded.length,
        corpusScopeBlocked: corpusScopeDecisions.filter(d => d.corpus_scope === "pending_review" || d.corpus_scope === "mixed_requires_separation").length,
        corpusScopeInstitutional: corpusScopeDecisions.filter(d => d.corpus_scope === "institutional_reference").length,
        lowCoverageFiles: lowCoverageFiles.length,
        chapterLevelDiagnostics: chapterLevelDiagnostics.length,
        regulationRefProblems: regulationRefProblems.length,
        unpublishedTextNotices: unpublishedTextNotices.length,
        mukarrarNumberProblems: mukarrarNumberProblems.length,
        amendmentTextUnavailable: amendmentTextUnavailable.length,
        amendmentAnchorProblems: amendmentAnchorProblems.length,
        lawSummaryProblems: lawSummaryProblems.length,
        parentLinkProblems: parentLinkProblems.length,
        anchorJoins: anchorJoins.length,
        anchorProblems: anchorProblems.length,
        labelOnlyHistoryTexts: labelOnlyHistoryTexts.length,
        quarantinedDetailsBlocks: quarantinedDetailsBlocks.length,
        totalArticlesMismatches: totalArticlesMismatches.length,
        ownerLinkCuts: ownerLinkCuts.length,
        ownerLinks: ownerTally.links,
        ownerLinksResolved: ownerTally.resolved,
        ownerLinksUnresolved: ownerTally.unresolved.length,
      },
      ...(regulationSectionsMode
        ? {
            regulationSections: {
              sections: regulationSectionSummary,
              problems: regulationSectionProblems,
              positionalOverloads: positionalRegulationOverloads,
              implementsArticleProblems,
              lostText: regulationSectionLostText,
            },
          }
        : {}),
      excluded: excludedList,
      frontmatterWarnings,
      rejectedEnumValues: rejectedEnumSummary,
      schemaVersionCounts,
      notes: {
        corpusScopeDecisions,
        emptyArticles,
        verifiedEmptyArticles,
        orphanRegulationAnchors,
        unknownRegulationStatuses,
        emptyRegulationBlocks,
        syntheticWholeDocumentArticles,
        malformedAnchorFiles,
        supersededDuplicateSkipped,
        crossDomainVerifiedSuperseded,
        gateZeroExcluded,
        lowCoverageFiles,
        unverifiedSupersededTags,
        unverifiedEntityCollisions,
        chapterLevelDiagnostics,
        regulationRefProblems,
        unpublishedTextNotices,
        mukarrarNumberProblems,
        amendmentTextUnavailable,
        amendmentAnchorProblems,
        lawSummaryProblems,
        parentLinkProblems,
        anchorJoins,
        anchorProblems,
        labelOnlyHistoryTexts,
        quarantinedDetailsBlocks,
        totalArticlesMismatches,
        ownerLinkCuts,
      },
      identityCollisions: collisions.map((c) => ({ key: c.slug, members: c.sources })),
      failed: failed.map((f) => `${f.file}: ${f.error}`),
    });
    if (p) console.log(`\n📄 Full parse report: ${p}`);
  }

  // Rule ق-3: a run that lost documents or would corrupt identity must not exit 0.
  // syntheticWholeDocumentArticles is NOT part of this gate — it is a recovery
  // (0 articles → 1), not a problem; malformedAnchorFiles is, since an
  // unmatched anchor is exactly the corruption case the fallback must not mask.
  if (
    corpusScopeDecisions.some(d => d.corpus_scope === "pending_review" || d.corpus_scope === "mixed_requires_separation") ||
    collisions.length > 0 ||
    failed.length > 0 ||
    rejectedEnumSummary.length > 0 ||
    orphanRegulationAnchors.length > 0 ||
    malformedAnchorFiles.length > 0 ||
    anchorProblems.length > 0 ||
    labelOnlyHistoryTexts.length > 0 ||
    regulationSectionProblems.length > 0 ||
    positionalRegulationOverloads.length > 0 ||
    unverifiedSupersededTags.length > 0 ||
    unverifiedEntityCollisions.length > 0
  ) {
    console.error(
      `\n✗ Parse completed with unrecoverable problems ` +
        `(${corpusScopeDecisions.filter(d => d.corpus_scope === "pending_review" || d.corpus_scope === "mixed_requires_separation").length} unresolved corpus_scope decision(s), ` +
        `${collisions.length} collision(s), ${failed.length} failed file(s), ` +
        `${rejectedEnumSummary.length} rejected enum value(s), ` +
        `${orphanRegulationAnchors.length} orphan REGULATION anchor(s), ` +
        `${malformedAnchorFiles.length} malformed anchor file(s), ` +
        `${anchorProblems.length} anchor problem(s), ` +
        `${labelOnlyHistoryTexts.length} heading-only prior text(s), ` +
        `${unverifiedSupersededTags.length} unverified superseded_duplicate tag(s), ` +
        `${unverifiedEntityCollisions.length} unverified entity collision(s)` +
        (regulationSectionsMode
          ? `, ${regulationSectionProblems.length} regulation-section problem(s), ${positionalRegulationOverloads.length} article(s) over the 5-item gate`
          : "") +
        `). ` +
        `Refusing to report success.`,
    );
    process.exitCode = 1;
    // The exported parser is also called directly by tools/tests. Returning a
    // partial object with fallback classifications would let such callers
    // bypass the CLI's laws.json gate and feed the seeder corrupted rows.
    throw new Error("Law parse rejected: inspect parse-report-laws.json before any seed.");
  }

  // isSupersededDuplicate is bookkeeping for the exclusion logic above, not a
  // documented output field — strip it so laws.json/the seeder contract stay
  // exactly as documented (no undeclared field for a future reader to wonder
  // about).
  const cleanedLaws = laws.map(({
    isSupersededDuplicate: _unused,
    sourceStatus: _sourceStatus,
    ...rest
  }) => rest);

  return {
    type: "laws",
    generated_at: new Date().toISOString(),
    total_files: files.length,
    total_articles: totalArticles,
    laws: cleanedLaws as ParsedLaw[],
    corpus_scope_decisions: corpusScopeDecisions.slice(),
    ...(regulationSectionsMode ? { regulation_sections: true as const } : {}),
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// CLI entry point
// ══════════════════════════════════════════════════════════════════════════════

if (require.main === module) {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf("--input");
  const outputIdx = args.indexOf("--output");

  const inputPath = inputIdx >= 0 ? args[inputIdx + 1] : args[0];
  const outputDir = outputIdx >= 0 ? args[outputIdx + 1] : "./output";

  if (!inputPath) {
    console.error("Usage: npx ts-node parse-laws.ts --input <path> [--output <dir>]");
    process.exit(1);
  }

  let result: LawsParserOutput | undefined;
  try {
    result = parseLaws(path.resolve(inputPath), outputDir, {
      // §2.3: opt-in until the full library reload (INERT otherwise).
      regulationSections: args.includes("--regulation-sections"),
    });
  } catch (error) {
    console.error(`🛑 ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }

  const outFile = path.join(path.resolve(outputDir), "laws.json");
  if (!result || process.exitCode) {
    // A diagnostic result can contain fallback `type: نظام` for a rejected
    // source enum. Do not materialize it as a seedable laws.json after a
    // failed run. The parse report above preserves the trace for triage.
    console.error(`🛑 Refusing to write laws.json after failed parse. Ignore any pre-existing output at: ${outFile}`);
  } else {
    fs.mkdirSync(path.resolve(outputDir), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2), "utf-8");
    bindParseReportToOutput(outputDir, "laws", outFile);
    console.log(`📁 Output written to: ${outFile}`);
  }
}
