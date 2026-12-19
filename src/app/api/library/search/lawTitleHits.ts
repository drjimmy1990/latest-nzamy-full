import { mergedTitlesForSearch } from '@/lib/library/mergedRegulationNames';
import { separateDocumentNamed, separateDocumentsOf } from '@/lib/library/separateDocuments';
import { separateDocumentsInLibrary } from '@/lib/library/separateDocumentsServer';
import type { createClient, createServiceClient } from '@/lib/supabase/server';
import { LIBRARY_FTS_CONFIG } from '@/utils/normalizeArabic';
import {
  nizamTitleFor,
  queryTermWords,
  queryWantsTitleHits,
  rankLawTitleCandidates,
  titleDigitVariantQueries,
  titlePhrasePattern,
  titlePrefixPattern,
  titleStemPatterns,
  type LawTitleCandidate,
} from './searchPlan';

/**
 * The REQUEST client. Every column selected or filtered here (fts included) is
 * on the anon allow-list of migration 20261004_01, so these public lookups
 * stay under anon's statement_timeout.
 */
type LibraryClient = Awaited<ReturnType<typeof createClient>>;
type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

const CANDIDATES_PER_QUERY = 25;
const LAW_TITLE_COLUMNS = 'slug, title, type, description, section_code, status';

export interface LawTitleHitOptions {
  /** The string handed to textSearch (a tsquery for search, raw words for autocomplete). */
  ftsQuery: string;
  mergedClient?: ServiceClient;
  hasFullAccess?: boolean;
  /** 'plain' → plainto_tsquery (autocomplete); undefined → raw tsquery (search). */
  ftsType?: 'plain';
  rawQuery: string;
  /** The whole text typed, for scoring only, when `rawQuery` holds just its first words (autocomplete). */
  phrase?: string;
  terms: readonly string[];
  max: number;
  /** Bare section code ('06'), already normalised. */
  sectionCode?: string;
  lawType?: string;
  signal?: AbortSignal;
  /**
   * Search only: a single-word query whose word is in more than this many law
   * titles gets no title hits (searchPlan.SINGLE_TERM_TITLE_MAX). Also skips
   * single document-type words («نظام») without a query. Autocomplete leaves
   * it unset, so «العمل» still suggests «نظام العمل».
   */
  broadSingleTermMax?: number;
}

type TitleHit = LawTitleCandidate & { parentType?: string | null };

// Search and autocomplete run together on each keystroke. Cache only the
// reduced name catalogue, separately per access tier, never raw references.
const catalogue = new Map<boolean, { expires: number; pending: Promise<TitleHit[]> }>();

export interface LawTitleHitsResult {
  hits: TitleHit[];
  /**
   * false when a lookup failed or the broad-word count is unknown: `hits` may
   * then differ from what the same request returns next time. section=laws
   * pages 2+ need the same hit count as page 1, so they fail on this.
   */
  complete: boolean;
}

// Same viewer-safe catalogue metadata as /init. Read only merged parents,
// in stable pages, never the article bodies.
async function mergedTitles(client: ServiceClient, opts: LawTitleHitOptions): Promise<TitleHit[]> {
  const subscriber = opts.hasFullAccess === true;
  let entry = catalogue.get(subscriber);
  if (!entry || entry.expires <= Date.now()) {
    const pending = loadMergedNames(client, subscriber);
    entry = { expires: Date.now() + 60_000, pending };
    catalogue.set(subscriber, entry);
    pending.catch(() => {
      if (catalogue.get(subscriber)?.pending === pending) catalogue.delete(subscriber);
    });
  }
  const matches: TitleHit[] = [];
  for (const hit of await entry.pending) {
    if (opts.sectionCode && hit.section_code !== opts.sectionCode) continue;
    if (opts.lawType && opts.lawType !== hit.type && opts.lawType !== hit.parentType) continue;
    matches.push(hit);
  }
  return matches;
}

async function loadMergedNames(client: ServiceClient, subscriber: boolean): Promise<TitleHit[]> {
  const hits: TitleHit[] = [];
  // A cancelled autocomplete request must not cancel the search it shares with the results page.
  const signal = AbortSignal.timeout(3000);
  const files = await separateDocumentsInLibrary(client);
  for (let offset = 0; ; offset += 250) {
    const { data, error } = await client.schema('library').from('laws')
      .select('slug,title,type,status,section_code,merged_regulations,merged_regulation_names')
      .eq('has_merged_regulation', true)
      .order('slug').range(offset, offset + 249).abortSignal(signal);
    if (error || !data) throw error ?? new Error('Missing merged titles');
    for (const row of data) {
      const separate = separateDocumentsOf(row.slug, files);
      for (const title of mergedTitlesForSearch(row.merged_regulations, row.merged_regulation_names, subscriber)) {
        // Owner v10 (R29 Q5, 19 Dec 2026): the name of a file of its own finds that file, not the law's tab.
        const file = files.get(separateDocumentNamed(separate, title)?.slug ?? '');
        if (file) {
          hits.push({ ...file, title, listedName: true });
          continue;
        }
        hits.push({ slug: row.slug, title, parentTitle: row.title, parentType: row.type, type: 'لائحة تنفيذية',
          section_code: row.section_code, status: row.status });
      }
    }
    if (data.length < 250) return hits;
  }
}

/**
 * Laws whose TITLE carries the query, best first (LIB-11), and whether every
 * lookup answered.
 *
 * library.laws is small (5,901 rows), so a few cheap lookups gather
 * candidates: full-text matches of type «نظام», full-text matches of any
 * type, a title-phrase ILIKE (which also catches «لنظام العمل», a token the
 * `simple` config does not split), titles that start with the phrase, the
 * exact title «نظام <phrase>», and titles holding every query word without
 * its «ال» («الجرائم المعلوماتية» → «نظام مكافحة جرائم المعلوماتية»).
 * When `rawQuery` carries numerals, alternate Arabic-Indic / Western digit
 * title lookups run alongside so «١٤٤٣» matches «1443» titles and vice versa.
 */
export async function fetchLawTitleHitsChecked(
  supabase: LibraryClient,
  opts: LawTitleHitOptions,
): Promise<LawTitleHitsResult> {
  if (opts.max <= 0) return { hits: [], complete: true };

  const singleTerm = queryTermWords(opts.terms).length === 1;
  const guardBroad = opts.broadSingleTermMax !== undefined && singleTerm;
  if (guardBroad && !queryWantsTitleHits(opts.terms)) return { hits: [], complete: true };

  const base = (withCount = false) => {
    let q = supabase
      .schema('library')
      .from('laws')
      .select(LAW_TITLE_COLUMNS, withCount ? { count: 'exact' } : undefined);
    if (opts.sectionCode) q = q.eq('section_code', opts.sectionCode);
    if (opts.lawType) q = q.eq('type', opts.lawType);
    if (opts.signal) q = q.abortSignal(opts.signal);
    return q;
  };
  const tsOpts = opts.ftsType
    ? { config: LIBRARY_FTS_CONFIG, type: opts.ftsType }
    : { config: LIBRARY_FTS_CONFIG };

  const contains = titlePhrasePattern(opts.rawQuery);
  const prefix = titlePrefixPattern(opts.rawQuery);
  const nizamTitle = nizamTitleFor(opts.rawQuery);
  const stems = titleStemPatterns(opts.rawQuery);
  // The broad-word check needs a title count; without a safe ILIKE pattern
  // there is none, so a guarded single-word query gets no title hits.
  if (guardBroad && !contains) return { hits: [], complete: true };

  const lookups = [
    base().textSearch('fts', opts.ftsQuery, tsOpts).eq('type', 'نظام').order('slug').limit(CANDIDATES_PER_QUERY),
    base().textSearch('fts', opts.ftsQuery, tsOpts).order('slug').limit(CANDIDATES_PER_QUERY),
  ];
  const countedIndices: number[] = [];
  if (contains) {
    if (guardBroad) countedIndices.push(lookups.length);
    lookups.push(base(guardBroad).ilike('title', contains).order('title').order('slug').limit(CANDIDATES_PER_QUERY));
  }
  if (prefix) lookups.push(base().ilike('title', prefix).order('title').order('slug').limit(CANDIDATES_PER_QUERY));
  if (nizamTitle) lookups.push(base().eq('title', nizamTitle).order('slug').limit(CANDIDATES_PER_QUERY));
  if (stems) {
    let q = base();
    for (const p of stems) q = q.ilike('title', p);
    lookups.push(q.order('title').order('slug').limit(CANDIDATES_PER_QUERY));
  }

  // Round trips: the lookups above are ≤ 6; each extra numeral form adds ≤ 4,
  // and titleDigitVariantQueries returns ≤ MAX_TITLE_DIGIT_VARIANTS (3) forms,
  // so ≤ 14 lookups in all — one parallel round (Promise.allSettled below).
  for (const altRaw of titleDigitVariantQueries(opts.rawQuery).slice(1)) {
    const altContains = titlePhrasePattern(altRaw);
    const altPrefix = titlePrefixPattern(altRaw);
    const altNizam = nizamTitleFor(altRaw);
    const altStems = titleStemPatterns(altRaw);
    if (altContains) {
      if (guardBroad) countedIndices.push(lookups.length);
      lookups.push(base(guardBroad).ilike('title', altContains).order('title').order('slug').limit(CANDIDATES_PER_QUERY));
    }
    if (altPrefix) lookups.push(base().ilike('title', altPrefix).order('title').order('slug').limit(CANDIDATES_PER_QUERY));
    if (altNizam) lookups.push(base().eq('title', altNizam).order('slug').limit(CANDIDATES_PER_QUERY));
    if (altStems) {
      let q = base();
      for (const p of altStems) q = q.ilike('title', p);
      lookups.push(q.order('title').order('slug').limit(CANDIDATES_PER_QUERY));
    }
  }

  const [settled, merged] = await Promise.all([
    Promise.allSettled(lookups),
    opts.mergedClient ? mergedTitles(opts.mergedClient, opts).catch(() => null) : [],
  ]);

  if (guardBroad) {
    let totalTitleCount = 0;
    for (const idx of countedIndices) {
      const counted = settled[idx];
      const c = counted?.status === 'fulfilled' && !counted.value.error ? counted.value.count : null;
      if (typeof c !== 'number') return { hits: [], complete: false };
      totalTitleCount += c;
    }
    if (totalTitleCount > (opts.broadSingleTermMax as number)) return { hits: [], complete: true };
  }

  let complete = true;
  const candidates: LawTitleCandidate[] = [];
  for (const s of settled) {
    if (s.status === 'rejected') {
      console.warn('[Search] law title lookup threw:', s.reason);
      complete = false;
      continue;
    }
    if (s.value.error) {
      console.warn('[Search] law title lookup failed:', s.value.error);
      complete = false;
      continue;
    }
    if (Array.isArray(s.value.data)) candidates.push(...(s.value.data as unknown as LawTitleCandidate[]));
  }
  const hits = rankLawTitleCandidates([...candidates, ...(merged ?? [])], opts.phrase ?? opts.rawQuery, opts.terms, opts.max);
  return { hits, complete: complete && merged !== null };
}

/**
 * Title hits only (autocomplete). This is a boost, never a requirement: a
 * failed lookup is logged and yields fewer or no hits instead of failing.
 */
export async function fetchLawTitleHits(
  supabase: LibraryClient,
  opts: LawTitleHitOptions,
): Promise<LawTitleCandidate[]> {
  return (await fetchLawTitleHitsChecked(supabase, opts)).hits;
}
