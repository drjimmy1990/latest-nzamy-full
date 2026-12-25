/**
 * retrieval.ts — the library texts a wave-2 tool answers from (plan §2.2
 * `sources`, §5 wave 2). The app, not n8n, picks them:
 *
 *   the user's question
 *     → n8n «lib-queries» turns it into 2–4 short searches (a whole question
 *       ANDed matches almost nothing, and ORed matches thousands, which the
 *       relevance functions stop ranking above 5,000 — measured on prod
 *       2026-10-28)
 *     → each search runs through the 20261026_52 relevance functions, articles
 *       and principles at once, inside one time budget
 *     → the hits are interleaved by rank across the searches, deduped and cut
 *       to the tool's counts
 *     → short ids S1…Sn: the texts go to n8n in the package, the map from id
 *       to library item is stored on the run, and settleRunWith keeps only the
 *       citations that name an id the app sent.
 *
 * What the question names outright comes first (questionRefs.ts, owner's live
 * test 29 Oct): an article named with its law («المادة الأولى من نظام
 * العمل») is read directly, and a named law — or the law page the reader is
 * on — is searched before the whole library.
 *
 * The relevance functions are service-role only (they return server-only
 * text), so `admin` is typed as the service-role client (ServiceClient, the
 * alias library-column-lock.test.ts recognises).
 *
 * Pure: relative imports only (type-only for Supabase), so `node --test` runs it.
 */
import type { createServiceClient } from "../supabase/server.ts";
import { parseSearchQuery, stripTashkeel } from "../../utils/normalizeArabic.ts";
import { articleDisplayLabel } from "../../app/api/library/laws/[slug]/_article-label.ts";
import { apiSlug } from "../../utils/apiSlug.ts";
import { libraryIntent, orderLibrarySources } from "./libraryIntent.ts";
import { libraryDocPath } from "../library/libraryMetadata.ts";
import { stripArticleAuditNotes } from "../library/lawPreambleBlocks.ts";
import { parseArabicArticleNumber } from "../library/articleMentions.ts";
import { articleBodyFromGraphText, articleRowBody, lawOwnText } from "./graphBuilder.ts";
import { coreTitle, lawNamePattern, rankLaws } from "./citationCheck.ts";
import { citedStatus, type CitedStatus } from "./citationStatus.ts";
import { notYetInForceNote, startsLater } from "./lawInForce.ts";
import { articleRefs, bareArticleNumbers, isGenericLawName, isLawInGeneral, lawNames, stripFraming } from "./questionRefs.ts";
import { dropPastVersions, regulationItems, withBylaws, withRegulations } from "./mergedRegulations.ts";
import { regulationRefForViewer } from "../../app/api/library/laws/[slug]/_regulation-heading.ts";
import {
  anyQuery,
  anyTwoQuery,
  CIVIL_LAW,
  cleanSourceText,
  concepts,
  coverage,
  decreeAsked,
  enough,
  enoughElsewhere,
  isPrivateContract,
  issueConcepts,
  titleIsAsked,
  isStatuteTitle,
  isWholeDocument,
  looksLegal,
  principleNumberAsked,
  subjectLaws,
  subjectTerms,
  principleConcepts,
  type Concept,
} from "./questionSearch.ts";

/** The service-role client: the relevance functions and the article text are service-role only. */
type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

export type SourceKind = "article" | "principle" | "decree" | "feqh";

export interface RetrievalLimits {
  /** Articles kept, at most. */
  laws: number;
  /** Principles kept, at most. */
  principles: number;
  /** Royal decrees / circulars kept when GraphRAG matches (optional). */
  decrees?: number;
  /** Fiqh jurisprudence blocks kept when GraphRAG matches (optional). */
  feqh?: number;
  /**
   * Articles of a regulation the question names, when the library keeps it inside its law's articles
   * (mergedRegulations.ts), on top of `laws`; none unless a tool asks.
   */
  regulations?: number;
}

export interface RetrieveGraphOptions {
  /** Enable Hybrid Legal GraphRAG (`public.graph_rag_retrieve`) with automatic fallback to FTS RPCs. */
  useGraph?: boolean;
  /** Normalized `halfvec` literal (`'[0.012,-0.034,...]'`) for semantic + 1-hop retrieval. */
  queryEmbedding?: string | null;
  /** Explicit model_id override; defaults to DB's active `is_default` model. */
  modelId?: string | null;
  /** Told which path answered and how long the graph took (scripts/graph-gold.mjs). Never throws into the caller. */
  onTrace?: (trace: RetrieveTrace) => void;
  /**
   * l26: copies of one article (number + body) take one place
   * (dedupeSourcesByText), and the graph is asked for room to refill them
   * (graphArticleFetch). On unless
   * false — false is for measurement only (scripts/ai-eval-l26.mjs «before»).
   */
  textDedupe?: boolean;
}

/** What one retrieval did — for measurement only; the answer never depends on it. */
export interface RetrieveTrace {
  /** "graph": the graph answered; "keyword": the keyword search did (switch off, or the graph missed). */
  path: "graph" | "keyword";
  /** The graph function called last, or null when the graph was not asked. */
  graphFn: string | null;
  /** The graph call(s), milliseconds; null when the graph was not asked. */
  graphMs: number | null;
  /** Why the graph did not answer: a PostgREST / Postgres code, "timeout", "not_ready", "no_hits"; null when it answered. */
  graphMiss: string | null;
  /** The node keys sent as seeds (the articles the question names). */
  seeds: string[];
  /** The graph's `routing` object, as returned. */
  routing: unknown;
  /** The arguments of the last graph call, so a measurement can replay them (the embedding included); null when the graph was not asked. */
  graphArgs: Record<string, unknown> | null;
}

/** At most this many seeds reach the graph (the SQL keeps four). */
export const GRAPH_SEEDS_MAX = 4;

/** How long the graph waits for the named-article lookup before going without seeds. */
export const SEED_LOOKUP_MS = 1500;

/** `p`'s value, or `fallback` when it rejects or takes longer than `ms`. */
export function withinMs<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), Math.max(0, ms));
  });
  return Promise.race([p.catch(() => fallback), late]).finally(() => clearTimeout(timer));
}

/** Graph node keys of looked-up articles, in order, once each (graphBuilder: `article:<id>`). */
export function graphSeedKeys(rows: ReadonlyArray<Record<string, unknown> | null | undefined>): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const id = r && typeof r.id === "string" ? r.id.trim() : "";
    const key = id ? `article:${id}` : "";
    if (key && !out.includes(key)) out.push(key);
    if (out.length >= GRAPH_SEEDS_MAX) break;
  }
  return out;
}

/** One library text as the model sees it. */
export interface PackageSource {
  sid: string;
  kind: SourceKind;
  title: string;
  text: string;
  /** The article the user has open (L5 «اشرح لي»): always S1, whatever the searches found. */
  pinned?: true;
}

/** What the answer must start from, read directly rather than found by a search. */
export interface RetrievalPin {
  /** The article the reader has open (L5 «اشرح لي»). */
  articleId?: string;
  /** One merged regulation item under `articleId` («اشرح لي» on its block; owner v9, OWN15-07 ب). Nothing without it. */
  regulationId?: string;
  /** The law page the reader is on (L5): searched before the whole library. */
  lawSlug?: string;
  /** The user's own words: the articles and laws they name. */
  question?: string;
  /** The words are a whole case (a memo's facts and defences): a law they mention is one of several, or one that does not apply. */
  wholeCase?: boolean;
}

/** The run's source map entry (runCore.SourceMap): what a citation resolves to. */
export interface SourceRef {
  kind: SourceKind;
  id: string;
  title: string;
  url: string;
  /** An article's own status when it is active / amended / repealed (the citation's pill, citationStatus.ts). */
  status?: CitedStatus;
}

export interface Retrieved {
  sources: PackageSource[];
  map: Record<string, SourceRef>;
}

/** The longest text sent per source; a fast tool's sources stay near 6,000 tokens. */
export const SOURCE_TEXT_MAX = 1500;
/** Each search: rows fetched per section before interleaving. */
const FETCH_PER_QUERY = { laws: 6, principles: 3 };
/** The whole retrieval, every search included: the graph's deadline, then 3.5 s for the keyword search (as before owner v11). */
export const RETRIEVAL_BUDGET_MS = 8000;
/** Searches longer than this are a sentence, not a search. */
const QUERY_MAX = 80;
const QUERIES_MAX = 4;

type Row = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** The model's searches, cleaned: 1–4 distinct short strings that parse. */
export function cleanQueries(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const q of raw) {
    if (typeof q !== "string") continue;
    // No operators from the model: quotes and slashes would change the query's
    // meaning in parseSearchQuery, so a search is plain words ANDed — and,
    // ANDed, a framing word («تعريف») the answering text never says loses it.
    const t = stripFraming(q.replace(/["/\\()+]/g, " ").replace(/\s+/g, " ").trim());
    if (t.length < 2 || t.length > QUERY_MAX || out.includes(t)) continue;
    try {
      if (!parseSearchQuery(t).tsquery) continue;
    } catch {
      continue;
    }
    out.push(t);
    if (out.length >= QUERIES_MAX) break;
  }
  return out;
}

/** Rank-order interleave: the first hit of every search, then the second… */
export function interleave(lists: Row[][], limit: number): Row[] {
  const seen = new Set<string>();
  const out: Row[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest && out.length < limit; i++) {
    for (const list of lists) {
      const row = list[i];
      const id = row ? str(row.id) : "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(row);
      if (out.length >= limit) break;
    }
  }
  return out;
}

const STATUS_NOTE: Record<string, string> = { repealed: "مادة ملغاة", amended: "مادة معدّلة" };

/** What the laws themselves say: the repealed ones, and those not yet in force → the day they start (lawFacts). */
interface LawStanding {
  repealed: ReadonlySet<string>;
  pending: ReadonlyMap<string, string>;
}
const NO_STANDING: LawStanding = { repealed: new Set(), pending: new Map() };

/** What the model reads beside an article's title: its own status, then its law's. The row of a repealed law, or of one not yet in force, may still read «active». */
function statusNotes(status: unknown, slug: string, laws: LawStanding): string[] {
  const starts = laws.pending.get(slug);
  const law = isRepealed(status) ? undefined : laws.repealed.has(slug) ? "من نظام ملغى" : starts !== undefined ? notYetInForceNote(starts) : undefined;
  return [STATUS_NOTE[str(status)], law].filter((x): x is string => Boolean(x));
}

/** The status a citation carries: its law's when that is repealed or not yet in force, else the row's own. */
const sourceStatus = (status: unknown, slug: string, laws: LawStanding): CitedStatus | undefined =>
  isRepealed(status) || laws.repealed.has(slug) ? "repealed" : laws.pending.has(slug) ? "pending" : citedStatus(status);

const clip = (raw: string) => {
  const s = cleanSourceText(raw);
  return s.length > SOURCE_TEXT_MAX ? `${s.slice(0, SOURCE_TEXT_MAX)}…` : s;
};

/** A graph article's text: the law's own words, then what the builder fused after them (the bylaw's articles, the amendment), each with its own room. */
const clipGraphArticle = (raw: string) => {
  const own = lawOwnText(raw);
  return [clip(own), clip(dropPastVersions(raw.slice(own.length)))].filter(Boolean).join("\n\n");
};

/** Rows and law titles → the package texts and the run's source map, S1… in order. */
export function buildSources(
  articles: Row[],
  principles: Row[],
  lawTitles: Map<string, string>,
  pinnedId: string | null = null,
  laws: LawStanding = NO_STANDING,
): Retrieved {
  const sources: PackageSource[] = [];
  const map: Record<string, SourceRef> = {};
  let n = 0;
  for (const a of articles) {
    // A repealed article keeps its wording in original_text. BUG-01 (owner
    // 6-Nov): the export's audit notes never reach the model or a citation.
    const text = stripArticleAuditNotes(a.text) || stripArticleAuditNotes(a.original_text);
    if (!text.trim()) continue;
    const slug = str(a.law_slug);
    const id = str(a.id);
    const law = lawTitles.get(slug) ?? "";
    const label = articleDisplayLabel(a.number_text as string | null, a.number as number | null);
    const title = [law, label].filter(Boolean).join(" — ") || id;
    // The model must know a repealed or amended text, or one of a law not in force, is not the law in force.
    const status = statusNotes(a.status, slug, laws).join(" · ");
    const sid = `S${++n}`;
    sources.push({
      sid,
      kind: "article",
      title: status ? `${title} (${status})` : title,
      text: clip(text),
      ...(pinnedId !== null && id === pinnedId ? { pinned: true as const } : {}),
    });
    const pill = sourceStatus(a.status, slug, laws);
    map[sid] = { kind: "article", id, title, url: `/laws/${apiSlug(slug)}#${encodeURIComponent(id)}`, ...(pill ? { status: pill } : {}) };
  }
  for (const p of principles) {
    const text = str(p.text);
    if (!text.trim()) continue;
    const id = str(p.id);
    const col = (p.judicial_collections ?? {}) as Row;
    const body = str(p.issuing_body) || str(col.court);
    const title = [`مبدأ رقم ${str(p.principle_number) || "—"}`, body, str(p.year_hijri) ? `${str(p.year_hijri)}هـ` : ""]
      .filter(Boolean)
      .join(" — ");
    const sid = `S${++n}`;
    sources.push({ sid, kind: "principle", title, text: clip(text) });
    map[sid] = { kind: "principle", id, title, url: `/precedents/${apiSlug(str(col.id))}#${encodeURIComponent(id)}` };
  }
  return { sources, map };
}

/** A repealed article (articles.status) or law (laws.status, «ملغى»). */
const isRepealed = (status: unknown): boolean => str(status).trim() === "repealed";

/**
 * Owner package 1–2 Dec, item ١٥: a repealed text never crowds out one in
 * force. The rows in force first, then the repealed ones — each group in its
 * own order, nothing dropped (a question with only repealed hits still gets
 * them, marked «مادة ملغاة» for the model). A row is repealed when the article
 * is, or its law is. The one exception: the law the reader is on, or names,
 * when that law is itself repealed — it is what they asked about.
 *
 * Release 37: an article of a law not yet in force (`pending`) comes between the two, unless that law is
 * the one asked about.
 *
 * Pure: also the graph's article hits (status + law_slug).
 */
export function inForceFirst<T extends { status?: unknown; law_slug?: unknown }>(
  rows: readonly T[],
  repealedLaws: ReadonlySet<string>,
  scopeSlug: string | null,
  pending: { has: (slug: string) => boolean } = new Set<string>(),
): T[] {
  const moved = (r: T) => {
    const slug = str(r.law_slug);
    if (scopeSlug && slug === scopeSlug && repealedLaws.has(slug)) return false;
    return isRepealed(r.status) || repealedLaws.has(slug);
  };
  const waits = (r: T) => str(r.law_slug) !== scopeSlug && pending.has(str(r.law_slug));
  const live = rows.filter((r) => !moved(r));
  return [...live.filter((r) => !waits(r)), ...live.filter(waits), ...rows.filter(moved)];
}

/** A family of laws: one statute with its bylaws, decisions and re-issues («المنافسات والمشتريات» in any title). */
function lawFamily(title: string): string {
  const core = coreTitle(title).replace(/ و /g, " و");
  return core.replace(/^.*?(?:^| )(?:ل|ال)?نظام /u, "").split(" ").slice(0, 2).join(" ");
}

/**
 * Release 37: the places of a private contract's question (questionSearch.ts isPrivateContract). The search
 * writer's wording decides what the graph finds: «فسخ عقد التوريد» brought airlines, buses and military
 * supply, each once, and not one article of the civil law that governs the dispute. `own` is what a search
 * by meaning inside that law found: it takes the first places when `found` is about nothing in particular.
 *
 * Three articles of one law, or of its family, are a subject when the question speaks of what that law is about
 * (titleIsAsked): they stay as they are. When it does not, they may still be the subject in other words
 * («سند لأمر»: نظام الأوراق التجارية), or only the search writer's wording («نظام الإثبات» over a suretyship,
 * accountants' questions over a loan). Nothing tells the two apart, so what was found leads and `own` takes
 * the last three places.
 *
 * Release 38: articles of the civil law itself in `found` are no reason to stop: over a suretyship they were
 * the prize, the public property and the legal person. What moves is not lost: it keeps the places after.
 *
 * `held` is how many of the law's articles already lead. Pure.
 */
export function withGoverningLaw<T extends { id: string; law_slug?: string | null }>(
  found: readonly T[],
  own: readonly T[],
  opts: { law: string; places: number; question: string; held?: number; title: (slug: string) => string },
): T[] {
  const enoughOfOne = Math.ceil((opts.places * 3) / 8);
  const shown = found.slice(0, opts.places);
  const families = new Map<string, { count: number; asked: boolean }>();
  for (const h of shown) {
    const slug = str(h.law_slug);
    const title = opts.title(slug);
    const family = slug === opts.law ? slug : lawFamily(title) || slug;
    const seen = families.get(family);
    families.set(family, { count: (seen?.count ?? 0) + 1, asked: Boolean(seen?.asked) || titleIsAsked(opts.question, title) });
  }
  const others = [...families].filter(([family, f]) => family !== opts.law && f.count >= enoughOfOne).map(([, f]) => f);
  if (own.length === 0 || others.some((f) => f.asked)) return [...found];
  const shared = others.length > 0;
  const most = Math.ceil((opts.places * 5) / 8);
  const room = (shared ? Math.min(most, Math.max(enoughOfOne, opts.places - found.length)) : most) - (opts.held ?? 0);
  const placed = own.slice(0, Math.max(0, room));
  const ids = new Set(placed.map((h) => h.id));
  const rest = found.filter((h) => !ids.has(h.id));
  const before = shared ? opts.places - placed.length : 0;
  return [...rest.slice(0, before), ...placed, ...rest.slice(before)];
}

/** A dispute with the administration, whatever debt or harm its story tells of. */
const PUBLIC_DISPUTE = /ديوان المظالم|المحاكم الإ?داري[ةه]|المحكم[ةه] الإ?داري[ةه]|القضاء الإ?داري|الخدم[ةه] المدني[ةه]|قرارا?ت? إ?داري/u;

/**
 * Whether a whole case turns on a private contract or debt (isPrivateContract, read of a long text): an
 * official's dismissal «في مستشفى المدينة» is not one, though «المدينة» is also a debtor (25 Dec 2026).
 */
export function isPrivateCase(text: string): boolean {
  return !PUBLIC_DISPUTE.test(text) && isPrivateContract(text.replace(/المدين[ةه]/gu, " "));
}

/** A hit before the cut: a keyword row or a graph hit — what the dedupe key reads. */
export interface RetrievedSource {
  text?: unknown;
  /** A repealed article keeps its wording here (buildSources reads it the same way). */
  original_text?: unknown;
  status?: unknown;
  law_slug?: unknown;
  /** A keyword row's article number. */
  number?: unknown;
  number_text?: unknown;
  /** A graph article hit's number (null on a page-numbered document) and its node title. */
  article_number?: unknown;
  title?: unknown;
}

/** Two bodies are one when their first this-many characters match (after the key's normalisation). */
export const TEXT_KEY_CHARS = 400;

const articleNumberOf = (v: unknown): number | null =>
  typeof v === "number" || typeof v === "string" ? parseArabicArticleNumber(v) : null;

/** `number|body`: the body without diacritics or tatweel, one space, the first 400 characters. Empty with no body — never a key on the number alone. */
function dedupeKey(num: number | null, body: string): string {
  const text = stripTashkeel(body).replace(/\s+/g, " ").trim().slice(0, TEXT_KEY_CHARS);
  return text ? `${num ?? ""}|${text}` : "";
}

/** A keyword row (an article, a principle, an open or named article): its article number when it has one + its body (graphBuilder's articleRowBody). */
export function rowDedupeKey(r: RetrievedSource | null | undefined): string {
  if (!r) return "";
  return dedupeKey(articleNumberOf(r.number) ?? articleNumberOf(r.number_text), articleRowBody(r));
}

/** A graph article hit: its node's article number + the body read back out of the node's text (graphBuilder's articleBodyFromGraphText). */
export function graphArticleDedupeKey(h: RetrievedSource | null | undefined): string {
  if (!h) return "";
  return dedupeKey(articleNumberOf(h.article_number), articleBodyFromGraphText(str(h.text), str(h.title)));
}

export interface DedupeOptions<T> {
  /** A hit's key: a keyword row's (rowDedupeKey) unless given — the graph's article hits take graphArticleDedupeKey. `sent` rows are keyword rows. */
  keyOf?: (r: T) => string;
  /**
   * Laws repealed as a whole: a `sent` copy in one counts as repealed whatever
   * its article's own status says, and a hit kept as the in-force twin of a
   * repealed sent copy must be in force by its article and its law. Among the
   * hits themselves only the article's status counts — inForceFirst has
   * already put a repealed law's hits behind the ones in force, except the law
   * the reader is on, which keeps its place (item ١٥).
   */
  repealedLaws?: ReadonlySet<string>;
}

/**
 * l26 (owner package 4 Dec, AI tools): the library holds some laws twice
 * («نظام العمل لعام 1426ه» and «نظام العمل», a «qadha» edition and the
 * original), and one search sent the same article text twice — the copies
 * took the tool's article places. Hits with one key (the article number when
 * known + the body) take one place: the copy whose article is in force, else
 * the first — the higher-ranked (run it after inForceFirst). The kept rows stay
 * in their order; a hit with no body is never collapsed. A hit that repeats a
 * `sent` row (the open and named articles, which lead and are never dropped)
 * is dropped — unless that sent copy is repealed (its article or its law) and
 * the hit is in force: the in-force twin is kept. `sent` itself is not
 * returned. Run it before the cut, so a freed place goes to the next text.
 */
export function dedupeSourcesByText<T extends RetrievedSource>(
  sources: readonly T[],
  sent: readonly RetrievedSource[] = [],
  options: DedupeOptions<T> = {},
): T[] {
  const keyOf = options.keyOf ?? rowDedupeKey;
  // Against a sent copy: repealed by its article or its law. Among the hits: by the article only (see repealedLaws).
  const outOfForce = (r: RetrievedSource | null | undefined) =>
    isRepealed(r?.status) || Boolean(options.repealedLaws?.has(str(r?.law_slug)));
  const sentInForce = new Set<string>();
  const sentRepealed = new Set<string>();
  for (const r of sent) {
    const key = rowDedupeKey(r);
    if (key) (outOfForce(r) ? sentRepealed : sentInForce).add(key);
  }
  const keys = sources.map((r) => keyOf(r));
  const keep = new Map<string, number>();
  sources.forEach((r, i) => {
    const key = keys[i];
    if (!key || sentInForce.has(key) || (sentRepealed.has(key) && outOfForce(r))) return;
    const held = keep.get(key);
    if (held === undefined || (isRepealed(sources[held]?.status) && !isRepealed(r?.status))) keep.set(key, i);
  });
  const kept = new Set(keep.values());
  return sources.filter((_, i) => kept.has(i) || !keys[i]);
}

/**
 * The articles the graph is asked for: the tool's count and room to refill
 * the places copies would have taken (every hit may have a twin) — never
 * less than the +2 asked before l26.
 */
export function graphArticleFetch(laws: number): number {
  return laws + Math.max(2, laws);
}

/** The laws' titles, which of them are repealed, and which are not yet in force (→ the day they start) — one query. A failure costs only these. */
async function lawFacts(
  admin: ServiceClient,
  slugs: readonly string[],
): Promise<{ titles: Map<string, string>; repealed: Set<string>; pending: Map<string, string> }> {
  const titles = new Map<string, string>();
  const repealed = new Set<string>();
  const pending = new Map<string, string>();
  if (slugs.length === 0) return { titles, repealed, pending };
  const { data, error } = await admin.schema("library").from("laws").select("slug, title, status, effective_date_hijri").in("slug", [...slugs]);
  if (error) console.warn("[ai/retrieval] law titles", error.code, error.message);
  for (const l of (data ?? []) as Row[]) {
    titles.set(str(l.slug), str(l.title));
    if (isRepealed(l.status)) repealed.add(str(l.slug));
    const starts = startsLater(l);
    if (starts !== null) pending.set(str(l.slug), starts);
  }
  return { titles, repealed, pending };
}

type RpcRows = { rows: Row[]; ranked: boolean };

async function rankedRows(
  admin: ServiceClient,
  fn: string,
  tsquery: string,
  fetch: number,
  signal: AbortSignal,
): Promise<Row[]> {
  const { data, error } = await admin
    .schema("library")
    .rpc(fn, { p_tsquery: tsquery, p_offset: 0, p_fetch: fetch })
    .abortSignal(signal);
  if (error) {
    // One failed search (a timeout, a cancelled budget) costs only its hits.
    if (!signal.aborted) console.warn("[ai/retrieval]", fn, error.code, error.message);
    return [];
  }
  const page = (data ?? {}) as Partial<RpcRows>;
  // Above 5,000 matches the function orders by id, not relevance: those rows
  // are the alphabet's first laws, not answers, so they are dropped.
  if (page.ranked === false || !Array.isArray(page.rows)) return [];
  return page.rows;
}

/**
 * The searches → the library texts. An empty result means nothing in the
 * library matched; the caller refunds rather than let the model answer from
 * memory.
 */
const ARTICLE_COLUMNS = "id, number, number_text, status, text, original_text, law_slug";

/** Articles a named reference resolves to, at most this many («المواد من 80 إلى 83»). */
const DIRECT_REFS_MAX = 10;

type NamedLaw = { slug: string; title: string; status: string | null; issue_date_hijri?: string | null };

/** «الجرائم المعلوماتية» finds «جرائم المعلوماتية»: each word without «ال», its alef / ta / ya spellings open. */
function loosePattern(name: string): string {
  const parts = name.split(/\s+/).map((w) => w.replace(/^ال/, "").replace(/[%_\\]/g, "").replace(/[أإآاةهىي]/g, "_"));
  return `%${parts.filter(Boolean).join("%")}%`;
}

/**
 * Whether a loosely spelled name stands in a title word by word. The database's pattern also matches inside
 * a word: «النظام يقرر أنه» in a memo was found in «تنظيم تطبيق العقوبات المقررة …», and a loan's memo was
 * written from the arms-smuggling rules alone (23 Dec 2026).
 */
export function looselyNames(name: string, title: string): boolean {
  // A word with and without the particle joined to it («للموارد», «ولائحته»), its alef / ta / ya spellings open: the same for both.
  const spellings = (text: string) =>
    text.replace(/[\u064B-\u0652\u0670\u0640]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) =>
      [w, w.replace(/^[وبفك]?(?:ال|لل)/, ""), w.replace(/^[وبلفك]/, ""), w.replace(/^[وبلفك]{1,2}(?:ال)?/, "")].map((s) => s.replace(/[أإآاةهىي]/g, "_")).filter(Boolean));
  const said = spellings(title);
  let at = 0;
  for (const word of spellings(name)) {
    while (at < said.length && !word.slice(0, 2).some((n) => said[at].some((t) => t.startsWith(n)))) at++;
    if (at++ >= said.length) return false;
  }
  return true;
}

/**
 * The law to read among those matching a name. A year asked for («لعام 1437»)
 * wins. Otherwise the one in force: among equally good titles (owner item ١٥),
 * and also «… ولائحته التنفيذية» in force over the bare title that is repealed
 * (backtest 14-Dec: «المرافعات الشرعية» read the 1421 law).
 */
function pickLaw(candidate: string, ranked: NamedLaw[], year: number | undefined): NamedLaw {
  const want = coreTitle(candidate);
  const tier = (l: NamedLaw) => {
    const t = coreTitle(l.title);
    return t === want ? 0 : t.startsWith(want) ? 1 : 2;
  };
  if (year) {
    const y = String(year);
    const dated = ranked.find((l) => tier(l) < 2 && (l.title.includes(y) || String(l.issue_date_hijri ?? "").startsWith(y)));
    if (dated) return dated;
  }
  const sameTier = ranked.find((l) => tier(l) === tier(ranked[0]) && !isRepealed(l.status));
  if (sameTier) return sameTier;
  const merged = ranked.find((l) => !isRepealed(l.status) && /^\s*(ولائح|وللائح)/.test(coreTitle(l.title).slice(want.length)) && tier(l) === 1);
  return merged ?? ranked[0];
}

/**
 * A law's slug from its name in a question, longest name first («نظام العمل والعمال» → «نظام العمل»), or null.
 * Never shortened to a name of no law in particular: «اللائحة التنفيذية للموارد البشرية» was read as the
 * white-land fees' regulation, whose articles then led the sources (20 Dec 2026). Nor to the law of the land:
 * a contract «يخضع للنظام السعودي» was searched in one arbitration centre's statute only (21 Dec 2026).
 */
async function lawSlugByName(admin: ServiceClient, name: string, signal: AbortSignal, year?: number): Promise<string | null> {
  const ws = name.split(/\s+/);
  const read = async (pattern: string): Promise<NamedLaw[] | null> => {
    const { data, error } = await admin
      .schema("library")
      .from("laws")
      .select("slug, title, status, issue_date_hijri")
      .ilike("title", pattern)
      .abortSignal(signal)
      .limit(25);
    if (error) {
      if (!signal.aborted) console.warn("[ai/retrieval] law by name", error.code, error.message);
      return null;
    }
    return (data ?? []) as NamedLaw[];
  };
  for (const loose of [false, true]) {
    for (let n = ws.length; n >= 2; n--) {
      const candidate = ws.slice(0, n).join(" ");
      if (isGenericLawName(candidate) || isLawInGeneral(candidate)) break;
      // The looser spelling only for the whole name: a shortened one would match anything.
      if (loose && n < Math.min(ws.length, 3)) break;
      const data = await read(loose ? loosePattern(candidate) : lawNamePattern(candidate));
      if (data === null) return null;
      const ranked = loose ? data.filter((l) => looselyNames(candidate, l.title)).sort((a, b) => a.title.length - b.title.length) : rankLaws(candidate, data);
      if (ranked.length > 0) return pickLaw(candidate, ranked, year).slug;
    }
  }
  return null;
}

const VERSION_RANK: Record<string, number> = { active: 0, amended: 1, repealed: 2 };

/** One article by law and number, the version in force first; null when there is none. */
async function articleByNumber(admin: ServiceClient, slug: string, number: number, signal: AbortSignal): Promise<Row | null> {
  const { data, error } = await admin
    .schema("library")
    .from("articles")
    .select(ARTICLE_COLUMNS)
    .eq("law_slug", slug)
    .eq("number", number)
    .abortSignal(signal)
    .limit(5);
  if (error) {
    if (!signal.aborted) console.warn("[ai/retrieval] article by number", error.code, error.message);
    return null;
  }
  const rows = [...((data ?? []) as Row[])].sort((a, b) => (VERSION_RANK[str(a.status)] ?? 0) - (VERSION_RANK[str(b.status)] ?? 0));
  return rows[0] ?? null;
}

/** One search inside one law: its matching articles in the law's own order (definitions first), no ranking needed inside one law. */
async function lawScopedRows(admin: ServiceClient, slug: string, tsquery: string, fetch: number, signal: AbortSignal, offset?: number): Promise<Row[]> {
  const query = admin
    .schema("library")
    .from("articles")
    .select(ARTICLE_COLUMNS)
    .eq("law_slug", slug)
    .textSearch("fts", tsquery, { config: "simple" })
    .order("number", { ascending: true })
    .abortSignal(signal);
  const { data, error } = await (offset === undefined
    ? query.limit(fetch)
    : query.order("id").range(offset, offset + fetch - 1));
  if (error) {
    if (!signal.aborted) console.warn("[ai/retrieval] law-scoped search", error.code, error.message);
    return [];
  }
  return (data ?? []) as Row[];
}

/**
 * One article by id, or null (missing, unreadable, or over the budget). Also
 * the explorer lab's open article. With `regulationId`: that merged regulation
 * item — read only under this article, whose lock the caller has checked — is
 * put first in the article's text, so S1 is the block the reader pressed
 * «اشرح لي» on (a source is cut at SOURCE_TEXT_MAX). Unreadable: the article alone.
 */
export async function pinnedArticle(admin: ServiceClient, id: string, signal: AbortSignal, regulationId?: string): Promise<Row | null> {
  const { data, error } = await admin
    .schema("library")
    .from("articles")
    .select(ARTICLE_COLUMNS)
    .eq("id", id)
    .abortSignal(signal)
    .maybeSingle();
  if (error && !signal.aborted) console.warn("[ai/retrieval] pinned article", error.code, error.message);
  const article = (data as Row | null) ?? null;
  if (!article || !regulationId) return article;
  const reg = await admin
    .schema("library")
    .from("article_regulations")
    .select("ref, reg_num, text, status")
    .eq("id", regulationId)
    .eq("article_id", id)
    .abortSignal(signal)
    .maybeSingle();
  if (reg.error && !signal.aborted) console.warn("[ai/retrieval] pinned regulation", reg.error.code, reg.error.message);
  const row = (reg.data as Row | null) ?? null;
  const text = stripArticleAuditNotes(row?.text).trim();
  if (!row || !text) return article;
  const num = str(row.reg_num).trim();
  // The instrument's number and date stay out of the name: they are a subscriber's (T28-22).
  const name = regulationRefForViewer(row.ref, true);
  const head = ["النص المطلوب شرحه:", num ? `رقم ${num}` : "", name ? `${num ? "من " : ""}«${name}»` : "", isRepealed(row.status) ? "(ملغى)" : ""].filter(Boolean).join(" ");
  const own = (stripArticleAuditNotes(article.text) || stripArticleAuditNotes(article.original_text)).trim();
  return { ...article, text: [`${head}\n${text}`, own && `نص المادة النظامية التي يتبعها:\n${own}`].filter(Boolean).join("\n\n") };
}

/** The articles a question names, and the law to search first. */
export interface QuestionRefLookups {
  /** «المادة ٧٧ من نظام العمل» (and, on a law page, «المادة ٧٧» alone): the version in force first; null where none. */
  direct: Promise<Array<Row | null>>;
  /** The law to search first: the page the reader is on, else the first law the question names; null when none. */
  scopeSlug: () => Promise<string | null>;
  /** Whether the question names any article (so `direct` is worth awaiting). */
  namesArticles: boolean;
}

/**
 * The lookups for what a question names outright, shared by the AI's retrieval
 * and the admin retrieval lab so the lab shows what a run would get. Each named
 * law is looked up once, however many refs name it.
 */
export function questionRefLookups(
  admin: ServiceClient,
  question: string,
  lawSlug: string | undefined,
  wantArticles: boolean,
  signal: AbortSignal,
  wholeCase = false,
): QuestionRefLookups {
  const refs = wantArticles ? articleRefs(question, DIRECT_REFS_MAX) : [];
  // «المادة الأولى» with no law named, asked on a law page: that law's article.
  const onPage = wantArticles && lawSlug ? bareArticleNumbers(question, DIRECT_REFS_MAX) : [];
  const slugs = new Map<string, Promise<string | null>>();
  const slugOf = (name: string, year?: number) => {
    const key = year ? `${name}|${year}` : name;
    if (!slugs.has(key)) slugs.set(key, lawSlugByName(admin, name, signal, year));
    return slugs.get(key) as Promise<string | null>;
  };
  const scopeName = lawSlug || wholeCase ? null : (refs[0]?.law ?? lawNames(question, 1)[0] ?? null);
  const direct = Promise.all([
    ...refs.map(async (r) => {
      const slug = await slugOf(r.law, r.year);
      return slug ? articleByNumber(admin, slug, r.article, signal) : null;
    }),
    ...onPage.map((n) => articleByNumber(admin, lawSlug as string, n, signal)),
  ]);
  let scope: Promise<string | null> | null = null;
  return {
    direct,
    namesArticles: refs.length + onPage.length > 0,
    scopeSlug: () => (scope ??= lawSlug ? Promise.resolve(lawSlug) : scopeName ? slugOf(scopeName, refs[0]?.year) : Promise.resolve(null)),
  };
}

const EDGE_PROVENANCE_AR: Record<string, string> = {
  EXEMPTS_FROM: "استثناء نظامي مرتبط",
  AMENDS_ARTICLE: "تعديل نظامي مرتبط",
  // H8 (owner decision 17): his category name; the key is unchanged.
  INTERPRETS_ARTICLE: "مبدأ قضائي يستند لمادة",
  PARENT_LAW: "النظام الأساسي المرتبط",
  CITES_ARTICLE: "مادة يحيل إليها النص أو تحيل إليه (يحيل إلى مادة)",
  ESTABLISHES_RULE: "قاعدة نظامية مرتبطة",
  NEXT_ARTICLE: "مادة مجاورة في النظام نفسه",
  SUBJECT_TO: "قيد نظامي مرتبط (مع مراعاة)",
  PENALIZES: "عقوبة المخالفة في النظام نفسه",
  REPLACED_BY: "المادة السارية المقابلة للمادة الملغاة",
  DEFINES_TERM: "تعريف المصطلح في النظام",
  SIMILAR_TO: "نص متقارب في المعنى من نظام آخر",
  IMPLEMENTED_BY: "المادة المقابلة في اللائحة التنفيذية أو في نظامها",
};

interface GraphRpcHit {
  kind: SourceKind;
  id: string;
  law_slug?: string | null;
  collection_id?: string | null;
  /** An article node's number (null on a page-numbered document): half of the dedupe key. */
  article_number?: number | null;
  status?: string | null;
  title: string;
  url: string;
  text: string;
  via_edge_type?: string | null;
  via_from_title?: string | null;
}

interface GraphRpcResult {
  ready?: boolean;
  dirty?: boolean;
  routing?: unknown;
  articles?: GraphRpcHit[];
  principles?: GraphRpcHit[];
  decrees?: GraphRpcHit[];
  feqh?: GraphRpcHit[];
}

/**
 * The graph call's own deadline: past it the keyword search still has its time.
 * Owner v11 (20 Dec 2026), GRAPH-05: 2.5 s cut calls that answered a few
 * milliseconds later (4 of 47 live calls in 14 days, all at 2,503–2,515 ms); the
 * function's own statement_timeout is 4 s.
 */
export const GRAPH_BUDGET_MS = 4500;

/** Requested source kinds with text: zero means the graph found nothing usable. */
function graphHitCount(r: GraphRpcResult, limits: RetrievalLimits): number {
  const usable = (hits: GraphRpcHit[] | undefined) => (hits ?? []).filter((h) => h && h.id && h.text?.trim()).length;
  return (limits.laws ? usable(r.articles) : 0) + (limits.principles ? usable(r.principles) : 0)
    + (limits.decrees ? usable(r.decrees) : 0) + (limits.feqh ? usable(r.feqh) : 0);
}

/** A graph call's outcome: the answer, or why there is none (a PostgREST / Postgres code, "timeout", "error"). */
interface GraphCall {
  result: GraphRpcResult | null;
  miss: string | null;
}

/** The function is not there (or not with these arguments): PostgREST PGRST202, Postgres 42883. */
export function graphFunctionMissing(code: string | null | undefined): boolean {
  return code === "PGRST202" || code === "42883";
}

/**
 * One graph function call, cancelled at `deadlineMs` or when the whole
 * retrieval is cancelled. Never throws: a miss carries its reason and the
 * caller falls back.
 */
async function callGraphRpc(
  admin: ServiceClient,
  fn: string,
  args: Record<string, unknown>,
  parent: AbortSignal,
  deadlineMs: number,
): Promise<GraphCall> {
  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort();
  if (parent.aborted || deadlineMs <= 0) return { result: null, miss: "timeout" };
  parent.addEventListener("abort", onParentAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    type RpcBuilder = PromiseLike<{ data: unknown; error: unknown }> & { abortSignal?: (s: AbortSignal) => unknown };
    const rpc = (admin as unknown as { rpc: (fn: string, a: Record<string, unknown>) => RpcBuilder }).rpc;
    const built = rpc.call(admin, fn, args);
    const call = (typeof built.abortSignal === "function" ? built.abortSignal(ctrl.signal) : built) as RpcBuilder;
    const deadline = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => {
        ctrl.abort();
        resolve("timeout");
      }, deadlineMs);
    });
    const outcome = await Promise.race([Promise.resolve(call).catch(() => null), deadline]);
    if (outcome === "timeout") return { result: null, miss: "timeout" };
    if (!outcome) return { result: null, miss: parent.aborted ? "timeout" : "error" };
    if (outcome.error) {
      const code = (outcome.error as { code?: unknown }).code;
      return { result: null, miss: typeof code === "string" && code ? code : "error" };
    }
    if (!outcome.data || typeof outcome.data !== "object") return { result: null, miss: "error" };
    return { result: outcome.data as GraphRpcResult, miss: null };
  } catch {
    return { result: null, miss: "error" };
  } finally {
    if (timer) clearTimeout(timer);
    parent.removeEventListener("abort", onParentAbort);
  }
}

/** «مبدأ رقم 48 الصادر من …»: the principles with that number, the issuer's words deciding among collections. */
async function principlesByNumber(admin: ServiceClient, question: string, limit: number, signal: AbortSignal): Promise<Row[]> {
  const number = principleNumberAsked(question);
  if (!number || limit <= 0) return [];
  const { data, error } = await admin
    .schema("library")
    .from("principles")
    .select("id, principle_number, issuing_body, year_hijri, text, judicial_collections(id, court)")
    .eq("principle_number", number)
    .abortSignal(signal)
    .limit(100);
  if (error) {
    if (!signal.aborted) console.warn("[ai/retrieval] principle by number", error.code, error.message);
    return [];
  }
  const asked = concepts(question);
  const scored = ((data ?? []) as Row[]).map((r) => {
    const col = (r.judicial_collections ?? {}) as Row;
    return { r, score: coverage(`${str(r.issuing_body)} ${str(col.court)}`, asked).words };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.r);
}

/**
 * Royal decrees and circulars asked for by number, or as «the decree that
 * issued نظام …» (read from the law's own issuing_instrument). The keyword
 * search never returned any (backtest 14-Dec).
 */
async function decreesAsked(admin: ServiceClient, question: string, lawSlug: Promise<string | null>, limit: number, signal: AbortSignal): Promise<Row[]> {
  const ask = decreeAsked(question);
  if (!ask || limit <= 0) return [];
  let ref = ask.ref;
  let date = "";
  const slug = await lawSlug;
  if (!ref && ask.issuing && slug) {
    const { data } = await admin.schema("library").from("laws").select("issuing_instrument").eq("slug", slug).abortSignal(signal).limit(1);
    const written = str(((data ?? []) as Row[])[0]?.issuing_instrument);
    ref = /\(?\s*(م\s*\/\s*\d+|\d+)\s*\)?/.exec(written)?.[1]?.replace(/\s+/g, "") ?? null;
    date = /(1[34]\d\d)/.exec(written)?.[1] ?? "";
  }
  if (!ref) return [];
  const { data, error } = await admin
    .schema("library")
    .from("decrees_circulars")
    .select("id, title, type, issuer, ref, date, summary, summary_brief, preamble, instrument_ar")
    .eq("ref", ref)
    .abortSignal(signal)
    .limit(50);
  if (error) {
    if (!signal.aborted) console.warn("[ai/retrieval] decree by number", error.code, error.message);
    return [];
  }
  const asked = concepts(question);
  const score = (d: Row) => coverage(str(d.title), asked).words * 10 + (date && str(d.date).startsWith(date) ? 25 : 0);
  return ((data ?? []) as Row[]).sort((a, b) => score(b) - score(a)).slice(0, limit);
}

/** Appends decrees to the built sources. */
function addDecrees(out: Retrieved, decrees: Row[]): Retrieved {
  let n = out.sources.length;
  for (const d of decrees) {
    const id = str(d.id);
    const title = str(d.title) || id;
    const body = [title, str(d.issuer), str(d.date), str(d.summary) || str(d.summary_brief) || str(d.preamble)].filter(Boolean).join("\n");
    const sid = `S${++n}`;
    out.sources.push({ sid, kind: "decree", title, text: clip(body) });
    out.map[sid] = { kind: "decree", id, title, url: libraryDocPath("order", id) };
  }
  return out;
}

function addBooks(out: Retrieved, blocks: Row[], type: string | null, limit: number): Retrieved {
  let added = 0;
  for (const block of blocks) {
    if (added >= limit) break;
    const chapter = (block.feqh_sections as Row)?.feqh_chapters as Row;
    const book = chapter?.feqh_books as Row;
    const id = str(block.id);
    const bookId = str(book?.id);
    const text = [str(block.matn), str(block.sharh)].filter(Boolean).join("\n");
    if (!id || !bookId || !text.trim() || (type && book.type !== type)) continue;
    const title = [str(book.title), str(block.topic)].filter(Boolean).join(" — ");
    const sid = `S${out.sources.length + 1}`;
    const label = book.type === "sharia" ? "فقه شرعي" : book.type === "wadi" ? "فقه وضعي" : "فقه";
    out.sources.push({ sid, kind: "feqh", title: `${label} · ${title}`, text: clip(text) });
    out.map[sid] = { kind: "feqh", id, title, url: `${libraryDocPath("book", bookId)}#${encodeURIComponent(id)}` };
    added++;
  }
  return out;
}

function lawsFirst(result: Retrieved): Retrieved {
  const ordered = orderLibrarySources(result.sources, "");
  if (ordered.every((s, i) => s === result.sources[i])) return result;
  const map: Retrieved["map"] = {};
  const sources = ordered.map((s, i) => {
    const sid = `S${i + 1}`;
    map[sid] = result.map[s.sid];
    return { ...s, sid };
  });
  return { sources, map };
}

/** Candidates read for a sentence question, beside the strict searches. */
const WIDE_FETCH = { library: 30, law: 400, principles: 20 };
/** The library-wide any-two search: its deadline, and how many of the question's words it pairs. */
const LIBRARY_WIDE_MS = 1800;
const LIBRARY_WORDS = 4;

/**
 * The wider candidates. First inside the laws the question is about (fast; the
 * filter goes in the URL, so it is the short «a | b | c», never the pairs).
 * Only when they do not hold enough is the whole library asked, for any two of
 * the first words, under its own short deadline: that ranking is the slow part
 * (2–4 s with many pairs, measured 14-Dec).
 */
async function widerArticles(
  admin: ServiceClient,
  list: readonly Concept[],
  laws: readonly string[],
  wanted: number,
  signal: AbortSignal,
): Promise<{ inLaws: Row[]; library: Row[] }> {
  const scopedQuery = anyQuery(list);
  // Discard weak matches page by page, using the same threshold and original
  // wording as orderByAnswer. Keep the library fallback's text-only count.
  const min = enough(list);
  const pageSize = 100;
  const batches = await Promise.all(laws.map(async (slug) => {
    const rows: Row[] = [];
    let good = 0;
    for (let start = 0; start < WIDE_FETCH.law && !signal.aborted; start += pageSize) {
      const size = Math.min(pageSize, WIDE_FETCH.law - start);
      const page = await lawScopedRows(admin, slug, scopedQuery, size, signal, start).catch(() => []);
      for (const row of page) {
        const words = coverage(str(row.text), list).words;
        if (words >= min) good++;
        if (words >= Math.max(1, min - 1) || str(row.original_text)) rows.push(row);
      }
      if (page.length < size) break;
    }
    return { rows, good };
  }));
  const inLaws = batches.flatMap((b) => b.rows);
  const good = batches.reduce((sum, b) => sum + b.good, 0);
  const pairs = anyTwoQuery(list.slice(0, LIBRARY_WORDS));
  if (good >= wanted || !pairs) return { inLaws, library: [] };
  const library = await rankedRows(
    admin,
    "search_law_articles_relevance",
    pairs,
    WIDE_FETCH.library,
    AbortSignal.any([signal, AbortSignal.timeout(LIBRARY_WIDE_MS)]),
  );
  return { inLaws, library };
}

/**
 * The strict hits and the wider candidates in one order: the words a text
 * holds, how close together, a statute before a form or a guide, the law the
 * question is about, a whole document last. A wider candidate must hold most
 * of the words; a strict hit is always kept. Ties keep the order they had.
 */
function orderByAnswer(
  strict: readonly Row[],
  wider: { inLaws: Row[]; library: Row[] },
  list: readonly Concept[],
  laws: ReadonlySet<string>,
  titles: ReadonlyMap<string, string>,
): Row[] {
  const min = enough(list);
  const seen = new Set<string>();
  const scored: Array<{ row: Row; score: number }> = [];
  const add = (rows: readonly Row[], isStrict: boolean) => {
    for (const row of rows) {
      const id = str(row.id);
      if (!id || seen.has(id)) continue;
      const slug = str(row.law_slug);
      const title = titles.get(slug) ?? "";
      const c = coverage(`${str(row.text)} ${str(row.original_text)}`, list);
      const about = laws.has(slug);
      // «of most of the words»: fewer are asked of the law the question is about.
      if (!isStrict && c.words < (about ? Math.max(1, min - 1) : enoughElsewhere(list))) continue;
      seen.add(id);
      const score =
        c.words * 10 + c.near * 8 + (about ? 14 : 0) + (isStatuteTitle(title) ? 8 : 0) + (isStrict ? 6 : 0) - (isWholeDocument(row.number_text) ? 25 : 0);
      scored.push({ row, score });
    }
  };
  add(strict, true);
  add(wider.inLaws, false);
  add(wider.library, false);
  return scored.sort((a, b) => b.score - a.score).map((x) => x.row);
}

export async function retrieveLibrary(
  admin: ServiceClient,
  queries: string[],
  limits: RetrievalLimits,
  pin: RetrievalPin = {},
  budgetMs = RETRIEVAL_BUDGET_MS,
  options?: RetrieveGraphOptions,
): Promise<Retrieved> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), budgetMs);
  try {
    const parsed = queries
      .map((q) => {
        try {
          return parseSearchQuery(q).tsquery;
        } catch {
          return "";
        }
      })
      .filter(Boolean);
    const question = pin.question ?? "";
    // What the question is about: its own words, or the searches when only they were sent.
    const sentence = question || queries.join(" ");
    const textDedupe = options?.textDedupe !== false;
    const named = questionRefLookups(admin, question, pin.lawSlug, limits.laws > 0, ctrl.signal, pin.wholeCase === true);
    const direct = named.direct;

    const numberedP = principlesByNumber(admin, sentence, limits.principles, ctrl.signal);
    const regulationsP = limits.regulations
      ? regulationItems(admin, question, queries.length > 0 ? queries : [question], limits.regulations, ctrl.signal).catch(() => [])
      : Promise.resolve([]);

    // Fetched once, shared by both paths.
    const pinnedP: Promise<Row | null> = limits.laws > 0 && pin.articleId ? pinnedArticle(admin, pin.articleId, ctrl.signal, pin.regulationId) : Promise.resolve(null);

    const trace = (t: RetrieveTrace) => {
      try {
        options?.onTrace?.(t);
      } catch {
        /* measurement only */
      }
    };
    let graphTrace: Omit<RetrieveTrace, "path"> = { graphFn: null, graphMs: null, graphMiss: null, seeds: [], routing: null, graphArgs: null };

    // ── Path A: Hybrid Legal GraphRAG ──
    // Only when the caller asked for it (the NZAMY_GRAPH_RAG switch, read by
    // the route). The graph gets its own short deadline so Path B keeps most
    // of the budget, and any miss — error, timeout, graph not ready, or no
    // usable hit in a requested section — falls through to Path B.
    const intent = libraryIntent(sentence);
    // The graph projection has no book type or instrument type. For a
    // subtype request use the joined RPC rows, never guess from similarity.
    const typedBooks = Boolean(limits.feqh && intent.bookType);
    const circularsOnly = Boolean(limits.decrees && intent.circular);
    const canCallGraphRpc = !typedBooks && !circularsOnly &&
      Boolean(options?.useGraph) && typeof (admin as unknown as { rpc?: unknown }).rpc === "function";

    let refreshed: Row[] = [];
    if (canCallGraphRpc) {
      const resolvedScopeSlug = await named.scopeSlug();
      // The articles the question names (and the open article) seed the graph
      // (20261117_10): they lead its answer and their legal links follow them.
      // Small indexed lookups, needed by either path anyway. Capped: on a slow
      // database the graph goes without seeds rather than losing its window.
      const seeds =
        named.namesArticles || pin.articleId
          ? await withinMs(
              Promise.all([pinnedP, direct]).then(([p, d]) => graphSeedKeys([p, ...d])),
              SEED_LOOKUP_MS,
              [] as string[],
            )
          : [];
      // Decrees and fiqh blocks only when a caller asks for them.
      const decreeLimit = Math.max(0, limits.decrees ?? 0);
      const feqhLimit = Math.max(0, limits.feqh ?? 0);
      const baseArgs = {
        p_tsqueries: parsed,
        p_query_embedding: options?.queryEmbedding ?? null,
        p_model_id: options?.modelId ?? null,
        p_law_slug: resolvedScopeSlug,
        p_limit_laws: !limits.laws ? 0 : textDedupe ? graphArticleFetch(limits.laws) : limits.laws + 2,
        p_limit_principles: limits.principles,
        p_limit_decrees: decreeLimit,
        p_limit_feqh: feqhLimit,
        p_enable_graph_hop: true,
      };
      const graphStarted = Date.now();
      const deadlineAt = graphStarted + Math.min(GRAPH_BUDGET_MS, budgetMs);
      // With seeds: the scoped function; before 20261117_10 it does not take
      // them (PGRST202), so the nine-argument one answers within the same deadline.
      let graphFn = seeds.length > 0 ? "graph_rag_retrieve_scoped" : "graph_rag_retrieve";
      let graphArgs: Record<string, unknown> = seeds.length > 0 ? { ...baseArgs, p_scope: "auto", p_seed_keys: seeds } : baseArgs;
      // Release 37: beside it, a search by meaning inside the civil law for a private contract's question
      // that names no law and no article. Only the vector decides, so the same facts always bring the same articles.
      // A whole case names articles in passing («المحرر العادي من المادة 29»): the law of its contract is still looked for.
      const governing = limits.laws > 0 && question && !resolvedScopeSlug && (pin.wholeCase || !named.namesArticles) && !pin.articleId &&
        options?.queryEmbedding && (pin.wholeCase ? isPrivateCase(question) : isPrivateContract(question)) ? CIVIL_LAW : null;
      const ownP: Promise<GraphCall> = governing
        ? callGraphRpc(admin, "graph_rag_retrieve", {
            ...baseArgs, p_tsqueries: [], p_law_slug: governing, p_limit_laws: limits.laws, p_limit_principles: 0, p_limit_decrees: 0, p_limit_feqh: 0,
            p_enable_graph_hop: false,
          }, ctrl.signal, deadlineAt - Date.now())
        : Promise.resolve({ result: null, miss: null });
      let call = await callGraphRpc(admin, graphFn, graphArgs, ctrl.signal, deadlineAt - Date.now());
      if (seeds.length > 0 && graphFunctionMissing(call.miss)) {
        graphFn = "graph_rag_retrieve";
        graphArgs = baseArgs;
        call = await callGraphRpc(admin, graphFn, graphArgs, ctrl.signal, deadlineAt - Date.now());
      }
      const graphOutcome = call.result;
      const graphUsable = Boolean(graphOutcome && graphOutcome.ready === true && graphHitCount(graphOutcome, limits) > 0);
      graphTrace = {
        graphFn,
        graphMs: Date.now() - graphStarted,
        graphMiss: call.miss ?? (graphOutcome?.ready !== true ? "not_ready" : graphUsable ? null : "no_hits"),
        seeds,
        routing: graphOutcome?.routing ?? null,
        graphArgs,
      };

      if (graphOutcome?.dirty) {
        // A live sync writes nodes in place. Use only its ranking, never
        // cached text, titles, links or statuses. Fill gaps with live FTS.
        const ids = graphOutcome.ready && limits.laws > 0
          ? [...new Set((graphOutcome.articles ?? []).map((h) => h?.id).filter(Boolean))].slice(0, graphArticleFetch(limits.laws))
          : [];
        if (ids.length) {
          const { data, error } = await admin.schema("library").from("articles")
            .select(ARTICLE_COLUMNS).in("id", ids).abortSignal(ctrl.signal);
          if (!error && data) {
            const byId = new Map((data as Row[]).map((row) => [str(row.id), row]));
            for (const id of ids) {
              const row = byId.get(id);
              if (row) refreshed.push(row);
            }
          }
        }
        graphTrace.graphMiss = refreshed.length ? null : "no_hits";
      } else if (graphOutcome && graphUsable) {
        const [pinned, directRows, own] = await Promise.all([pinnedP, direct, ownP]);
        const ownHits = own.result?.ready === true && !own.result.dirty
          ? (own.result.articles ?? []).filter((h): h is GraphRpcHit => Boolean(h?.id) && h.law_slug === governing && !isRepealed(h.status))
          : [];
        const leadSeen = new Set<string>();
        const leadRows: Row[] = [];
        for (const r of [pinned, ...directRows]) {
          if (r && str(r.id) && !leadSeen.has(str(r.id))) {
            leadSeen.add(str(r.id));
            leadRows.push(r);
          }
        }

        const graphArticles = (graphOutcome.articles ?? []).filter((h): h is GraphRpcHit => Boolean(h));
        // A graph hit can be a form or a tangential link. For a recognised
        // subject, recover up to two strong matches in the relevant statute.
        // Never displace pinned or numbered articles, or issue a global RPC.
        const primary = limits.laws && !leadRows.length && !named.namesArticles && question
          ? resolvedScopeSlug ?? subjectLaws(sentence)[0] : null;
        const factSlugs = [...new Set([
          ...leadRows.map((a) => str(a.law_slug)), ...graphArticles.map((h) => str(h.law_slug)), str(primary), str(governing),
        ].filter(Boolean))];
        const facts = await lawFacts(admin, factSlugs);
        let supplemented = false;
        if (primary && !facts.repealed.has(primary) && (subjectTerms(sentence) || !graphArticles.some((h) => h.law_slug === primary))) {
          const terms = issueConcepts(sentence, queries);
          const relevant = (text: string) => coverage(text, terms).words >= Math.max(2, enough(terms));
          if (terms.length >= 2 && !graphArticles.slice(0, 3).some((h) => h.law_slug === primary && relevant(h.text))) {
            const local = await widerArticles(admin, terms, [primary], 0,
              AbortSignal.any([ctrl.signal, AbortSignal.timeout(LIBRARY_WIDE_MS)]));
            const ranked = orderByAnswer([], local, terms, new Set([primary]), facts.titles);
            for (const row of textDedupe ? dedupeSourcesByText(ranked) : ranked) {
              if (isRepealed(row.status) || str(row.law_slug) !== primary || !relevant(str(row.text))) continue;
              supplemented = true;
              leadRows.push(row);
              leadSeen.add(str(row.id));
              if (leadRows.length >= Math.min(2, limits.laws)) break;
            }
          }
        }
        const leadTitles = facts.titles;

        const builtLead = buildSources(leadRows, await numberedP, leadTitles, pinned ? str(pinned.id) : null, facts);
        const sources: PackageSource[] = [...builtLead.sources];
        const map: Record<string, SourceRef> = { ...builtLead.map };
        let n = sources.length;

        const maxArticlesTotal = limits.laws + (pinned ? 1 : 0);
        let articleCount = sources.filter((s) => s.kind === "article").length;

        const appendGraphHits = (hits: readonly GraphRpcHit[] | undefined, sectionCap: number) => {
          let added = 0;
          for (const h of hits ?? []) {
            if (!h || !h.id || !h.text?.trim()) continue;
            if (h.kind === "article") {
              if (leadSeen.has(h.id)) continue;
              if (articleCount >= maxArticlesTotal) continue;
            } else if (added >= sectionCap) {
              continue;
            }

            const cleanText = stripArticleAuditNotes(h.text).trim();
            if (!cleanText) continue;
            if (h.kind === "article") {
              leadSeen.add(h.id);
              articleCount++;
            }

            const plainTitle = (h.title ?? "").trim() || h.id;
            const standing = h.kind === "article" ? facts : NO_STANDING;
            const edgeNote = h.via_edge_type ? EDGE_PROVENANCE_AR[h.via_edge_type] : undefined;
            const annotations = [...statusNotes(h.status, str(h.law_slug), standing), edgeNote].filter(Boolean).join(" · ");
            const modelTitle = annotations ? `${plainTitle} (${annotations})` : plainTitle;

            const sid = `S${++n}`;
            sources.push({ sid, kind: h.kind, title: modelTitle, text: h.kind === "article" ? clipGraphArticle(cleanText) : clip(cleanText) });
            const pill = h.kind === "article" ? sourceStatus(h.status, str(h.law_slug), standing) : undefined;
            map[sid] = { kind: h.kind, id: h.id, title: plainTitle, url: h.url, ...(pill ? { status: pill } : {}) };
            added++;
          }
        };

        // Owner item ١٥: a repealed article never takes an in-force one's place.
        // l26: then one place per article (number + body, read back out of the node's text) — a copy of
        // a lead article or of a hit above it is dropped, unless the lead copy is repealed and this one in force.
        const graphInForce = inForceFirst(graphArticles, facts.repealed, resolvedScopeSlug, facts.pending);
        const kept = textDedupe
          ? dedupeSourcesByText(graphInForce, leadRows, { keyOf: graphArticleDedupeKey, repealedLaws: facts.repealed })
          : graphInForce;
        const placed = governing && !facts.repealed.has(governing)
          ? withGoverningLaw(kept, ownHits.filter((h) => !leadSeen.has(h.id)), {
              law: governing,
              places: limits.laws,
              // A case that mentions the evidence law did not ask for it alone.
              question: pin.wholeCase ? "" : question,
              held: leadRows.filter((r) => str(r.law_slug) === governing).length,
              title: (slug) => facts.titles.get(slug) ?? "",
            })
          : kept;
        // A law about to start stands behind those in force, and is not lost: when one of its articles was
        // among the three nearest texts, the nearest takes the last place, marked with the day it starts.
        const last = Math.max(0, limits.laws - articleCount + (pinned ? 1 : 0)) - 1;
        const coming = graphArticles.slice(0, 3).find((h) => facts.pending.has(str(h.law_slug)));
        const at = coming ? placed.findIndex((h) => h.id === coming.id) : -1;
        if (coming && last > 0 && at > last) placed.splice(last, 0, ...placed.splice(at, 1));
        appendGraphHits(placed, limits.laws);
        const principleIds = new Set(Object.values(map).filter((s) => s.kind === "principle").map((s) => s.id));
        const remaining = Math.max(0, limits.principles - principleIds.size);
        const graphPrinciples = (graphOutcome.principles ?? []).filter((h) => {
          if (!h?.id || !h.text?.trim() || principleIds.has(h.id)) return false;
          principleIds.add(h.id);
          return true;
        });
        appendGraphHits(textDedupe ? dedupeSourcesByText(graphPrinciples) : graphPrinciples, remaining);
        appendGraphHits(graphOutcome.decrees, decreeLimit);
        appendGraphHits(graphOutcome.feqh, feqhLimit);

        if (sources.length > builtLead.sources.length || (supplemented && sources.length > 0)) {
          trace({ path: "graph", ...graphTrace });
          const items = await regulationsP;
          return withRegulations(await withBylaws(admin, lawsFirst({ sources, map }), sentence, ctrl.signal, items), items);
        }
        // Only the named articles came back: the keyword search adds more.
        graphTrace = { ...graphTrace, graphMiss: "no_hits" };
      }
    }

    // ── Path B: the keyword search (switch off, graph not ready, or the graph found nothing) ──
    const scoped = (async (): Promise<Row[][]> => {
      if (limits.laws === 0 || parsed.length === 0) return [];
      const slug = await named.scopeSlug();
      return slug ? Promise.all(parsed.map((t) => lawScopedRows(admin, slug, t, FETCH_PER_QUERY.laws, ctrl.signal))) : [];
    })();
    const extraRows = (fn: string, limit: number, typed: boolean) =>
      limit > 0 ? Promise.all(parsed.map(t => rankedRows(admin, fn, t, typed ? 40 : limit, ctrl.signal))) : [];
    const [pinned, directRows, scopedLists, lawLists, principleLists, orders, books] = await Promise.all([
      pinnedP,
      direct,
      scoped,
      limits.laws > 0
        ? Promise.all(parsed.map((t) => rankedRows(admin, "search_law_articles_relevance", t, FETCH_PER_QUERY.laws, ctrl.signal)))
        : Promise.resolve([] as Row[][]),
      limits.principles > 0
        ? Promise.all(parsed.map((t) => rankedRows(admin, "search_principles_relevance", t, FETCH_PER_QUERY.principles, ctrl.signal)))
        : Promise.resolve([] as Row[][]),
      extraRows("search_decrees_relevance", limits.decrees ?? 0, circularsOnly),
      extraRows("search_feqh_relevance", limits.feqh ?? 0, typedBooks),
    ]);
    // The open article, then the articles the question names, then the law's
    // own hits, then the whole library's: each once (the law's hits all go
    // before the library's — interleaved, the library's noise took S2). The
    // open article is on top of the tool's count, as before.
    const seen = new Set<string>();
    const lead: Row[] = [];
    for (const r of [pinned, ...directRows]) {
      if (r && str(r.id) && !seen.has(str(r.id))) (seen.add(str(r.id)), lead.push(r));
    }
    // Owner item ١٥: every row the searches fetched (FETCH_PER_QUERY each) is
    // a candidate, so in-force hits further down take the places of repealed
    // ones (inForceFirst); with no repealed hit the cut is exactly what it was
    // (interleave keeps its prefix, and the law's own hits still go first).
    const every = (lists: Row[][]) => interleave(lists, lists.reduce((n, l) => n + l.length, 0));
    const searched = [...refreshed, ...every(scopedLists), ...every(lawLists)].filter(
      (a) => !seen.has(str(a.id)) && (seen.add(str(a.id)), true),
    );
    // A sentence («ما مدة الإجازة السنوية؟») rarely matches with every word
    // ANDed: any two of its words, in the law it is about and the whole library.
    const asked = limits.laws > 0 ? issueConcepts(sentence, queries) : [];
    const scopeSlug = searched.length > 0 || asked.length > 0 ? await named.scopeSlug() : null;
    const aboutLaws = scopeSlug ? [scopeSlug] : subjectLaws(sentence);
    // graphService supplies the user's sentence even for a queries-only request.
    // Keep generated tool searches on their original bounded RPC budget.
    // A subject the laws are known by («ساعات العمل») is a legal question without a legal word.
    const widen = asked.length > 0 && question !== "" && (looksLegal(question) || subjectLaws(question).length > 0);
    const wider = widen ? await widerArticles(admin, asked, aboutLaws, limits.laws, ctrl.signal) : { inLaws: [], library: [] };
    const facts = await lawFacts(
      admin,
      [...new Set([...lead, ...searched, ...wider.inLaws, ...wider.library].map((a) => str(a.law_slug)).filter(Boolean))],
    );
    const candidates = widen ? orderByAnswer(searched, wider, asked, new Set(aboutLaws), facts.titles).filter((a) => !seen.has(str(a.id)) || searched.includes(a)) : searched;
    // The named articles stay first (articleByNumber already takes the version in force).
    // l26: one place per article (number + body), before the cut — a copy of a
    // lead article or of a hit above it is dropped, and the next text takes its
    // place; a repealed lead article keeps its in-force twin.
    const ranked = inForceFirst(candidates, facts.repealed, scopeSlug, facts.pending);
    const articles = [...lead, ...(textDedupe ? dedupeSourcesByText(ranked, lead, { repealedLaws: facts.repealed }) : ranked)].slice(
      0,
      limits.laws + (pinned ? 1 : 0),
    );
    const strictPrinciples = textDedupe
      ? dedupeSourcesByText(every(principleLists)).slice(0, limits.principles)
      : interleave(principleLists, limits.principles);
    const wanted = principleConcepts(sentence);
    let widerPrinciples: Row[] = [];
    if (limits.principles > 0 && strictPrinciples.length < limits.principles && wanted.length > 0 && looksLegal(question)) {
      const rows = await rankedRows(
        admin,
        "search_principles_relevance",
        anyTwoQuery(wanted.slice(0, LIBRARY_WORDS)),
        WIDE_FETCH.principles,
        AbortSignal.any([ctrl.signal, AbortSignal.timeout(LIBRARY_WIDE_MS)]),
      );
      widerPrinciples = rows
        .map((row) => ({ row, c: coverage(str(row.text), wanted) }))
        .filter((x) => x.c.words >= enoughElsewhere(wanted))
        .sort((a, b) => b.c.words * 10 + b.c.near * 8 - (a.c.words * 10 + a.c.near * 8))
        .map((x) => x.row);
    }
    const principles = interleave([[...(await numberedP), ...strictPrinciples, ...widerPrinciples]], limits.principles);
    const decrees = await decreesAsked(admin, sentence, named.scopeSlug(), Math.max(0, limits.decrees ?? 0), ctrl.signal);

    const fromGraph = refreshed.some((r) => articles.includes(r));
    trace({ ...graphTrace, path: fromGraph ? "graph" : "keyword",
      graphMiss: !fromGraph && refreshed.length ? "no_hits" : graphTrace.graphMiss });
    const extra = interleave(orders, 120);
    const matches = [...decrees, ...extra].filter(row => !circularsOnly ||
      /تعميم|تعاميم/.test(str(row.type) + " " + str(row.title)));
    const out = buildSources(articles, principles, facts.titles, pinned ? str(pinned.id) : null, facts);
    addDecrees(out, interleave([matches], limits.decrees ?? 0));
    addBooks(out, interleave(books, 120), intent.bookType, limits.feqh ?? 0);
    const items = await regulationsP;
    return withRegulations(await withBylaws(admin, out, sentence, ctrl.signal, items), items);
  } finally {
    clearTimeout(timer);
  }
}
