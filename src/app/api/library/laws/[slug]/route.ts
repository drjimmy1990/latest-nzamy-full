import { articleStatusForDetail } from "./_article-status";
import { publicExcerpt } from '@/lib/library/publicGuard';
import { NextResponse } from 'next/server';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { checkLibraryAccess, hasFullLibraryAccess, libraryAccessMemo } from '@/lib/access-control';
import { enforceLibraryDevice } from '@/lib/library/deviceLimitServer';
import { spendLibraryDocument } from '@/lib/library/libraryDocQuota';
import { spendPublicView } from '@/lib/library/publicViewCapServer';
import { effectiveFreeLimit } from '@/lib/library/previewLimit';
import { libraryGate } from '@/lib/library-gate';
import { lawStatusForDetail } from '@/app/laws/law-status';
import { resolveParentLawLink, type ParentLawCandidate } from './_resolve-parent-law';
import { orderLawChapters } from './_order-chapters';
import { articleDisplayLabel, articleLocatorText, documentIsUnnumbered } from './_article-label';
import { lawOfficialLink, lawOfficialLinks, lawOfficialMeta, TIER_SHAPED_CACHE_CONTROL } from './_official-meta';
import { splitStoredPreamble } from '@/lib/library/splitPreamble';
import { latestUpdateDetail, lawReaderExtras, regulationReaderExtras } from '@/lib/library/lawSummaryVisibility';
import { latestLegislativeEvent, summaryForViewer } from '@/lib/library/legislativeEvent';
import { lawArticleCounts } from '@/lib/library/lawCardFields';
import { stripArticleAuditNotes, stripAuditNotes, stripPipelineNotes } from '@/lib/library/lawPreambleBlocks';
import { liftRegulationHeading, regulationRefForViewer } from './_regulation-heading';
import { isPreambleEmpty } from '@/app/laws/[slug]/_preamble';
import { withoutRepealNotice } from '@/app/laws/[slug]/_repealed-article';
import { buildRegulationIndex, compareRegulationSortKey, type RegulationIndexRow } from './_regulation-index';
import { lawGeneralRegulations } from './_general-regulations';
import { LAW_REVIEWED_SUMMARY_COLUMNS, readerSummaryFields } from './_reviewed-summary';
import { readSummariesReviewedOnly } from '@/lib/library/summaryReviewServer';
import { LAW_CHILDREN_MAX, lawChildKey, lawChildrenForViewer } from './_children';
import { readRelatedOwnerTargets, relatedLegislationFor } from './_related-legislation';
import { separateDocumentsFor } from '@/lib/library/separateDocumentsServer';
import { selectAllPages } from '@/lib/supabase/selectAllPages';
import { footnotesFromUnparsed } from '@/lib/library/articleFootnotes';

/**
 * Rows per articles window. Below the 1000-row max-rows on purpose: an
 * article row drags its amendments and regulations along. Measured on the
 * largest law (1,838 articles), under the anon role's ~3s statement_timeout
 * that these reads ran under before T28-21: a 1000-row window took ~2.1s end
 * to end, a 500-row window ~1.4s. Since T28-21 the windows run as the service
 * role (see the articles query below), which does not carry anon's 3s limit —
 * the smaller window still keeps each statement short.
 */
const ARTICLES_PAGE_SIZE = 500;

/** PostgREST error fields worth logging; selectAllPages types only `message`. */
type PgErrorParts = { code?: string; details?: string };

/**
 * The library.laws columns this route reads — never `*` (it shipped `fts`, and
 * after migration 20261004_01 a `*` select needs privileges on every column).
 * The official metadata and the preamble are in it: they are column-locked for
 * the anon key since 20261004_01, so this read runs as the service role and
 * lawOfficialMeta() below is the mask (T28-22). `latest_update` (locked jsonb)
 * never leaves as it is: every viewer gets its date alone through
 * `latest_legislative_update` (owner ٣١٨), a subscriber its cleaned
 * description too (`latestUpdate`, latestUpdateDetail).
 */
const LAW_DETAIL_COLUMNS =
  'slug, title, title_en, type, status, description, preamble, parent_law_id, parent_law, enabling_article, issuing_instrument, issue_date_hijri, boe_source_url, official_source_url, gazette_issue_number, gazette_publication_date, gazette_url, latest_update, has_merged_regulation, instrument_id';

/**
 * GET /api/library/laws/[slug]
 * Fetch a complete law with chapters, articles, regulations, and amendments.
 * Articles beyond the free limit are locked for non-Pro users.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const gate = await libraryGate();
  if (gate) return gate;

  try {
    const { slug } = await params;
    const supabase = await createClient();

    // ── Auth check (optional — guest users get free-tier access) ────────────
    let userId: string | null = null;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      userId = user?.id ?? null;
    } catch {
      // Guest user — continue with null userId
    }

    // Trusted server reads: the law's official metadata and preamble
    // (column-locked for the anon key, 20261004_01) and the article tables
    // (server-only, 20260929_01 / T28-21). The cookie client above still
    // decides who the caller is; this route's masking is the paywall.
    const serverOnly = await createServiceClient();

    // Fetch law metadata
    const { data: law, error: lawError } = await serverOnly
      .schema('library')
      .from('laws')
      .select(LAW_DETAIL_COLUMNS)
      .eq('slug', slug)
      .single();

    // PGRST116 = no row: a real 404. Anything else (a missing grant, a
    // missing service key) is a failed read, not "this law does not exist".
    if (lawError && lawError.code !== 'PGRST116') {
      console.error(`[Laws API] Law query failed for "${slug}":`, lawError.code ?? 'no-error-code', lawError.message);
      return NextResponse.json(
        { error: 'تعذّر تحميل هذا النظام' },
        { status: 500, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } }
      );
    }
    if (lawError || !law) {
      return NextResponse.json(
        { error: 'لم يُعثر على هذا النظام' },
        { status: 404, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } }
      );
    }

    // T28-23: the law that replaced this one, by the reverse link the newer law
    // carries (library.laws.supersedes_law_slug). Supplementary: a failed
    // lookup is logged and reads as "not known", never a 500. Started here and
    // awaited at the response build, so it overlaps the reads below.
    // Request client on purpose: slug, title and supersedes_law_slug stay on
    // the anon allow-list of 20261004_01 (the link itself is public).
    const replacedByLookup = (async (): Promise<{ slug: string; title: string } | null> => {
      const { data, error } = await supabase
        .schema('library')
        .from('laws')
        .select('slug,title')
        .eq('supersedes_law_slug', slug)
        .order('slug', { ascending: true })
        .limit(1);
      if (error) {
        console.warn('[Laws API] replacedBy lookup failed:', error.message);
        return null;
      }
      const row = (data as Array<{ slug?: unknown; title?: unknown }> | null)?.[0];
      return row && typeof row.slug === 'string' && row.slug && row.slug !== slug
        ? { slug: row.slug, title: typeof row.title === 'string' ? row.title : '' }
        : null;
    })().catch((e) => {
      console.warn('[Laws API] replacedBy lookup threw:', e);
      return null;
    });

    // parent_law_id is an INSTRUMENTS_REGISTRY instrument id, not a BOE
    // law_guid. Limit to two rows because the resolver needs only to prove
    // uniqueness; on ambiguity it deliberately returns no hyperlink. Every
    // column here (instrument_id included) is on the anon allow-list.
    let parentLawLink: { slug: string; title: string } | null = null;
    const parentInstrumentId = String(law.parent_law_id || '').trim();
    if (parentInstrumentId) {
      const { data: parentCandidates, error: parentError } = await supabase
        .schema('library')
        .from('laws')
        .select('slug,title,status,type,instrument_id')
        .eq('instrument_id', parentInstrumentId)
        .limit(2);
      if (parentError) {
        console.warn('[Laws API] Parent-law lookup failed closed:', parentError.message);
      } else {
        parentLawLink = resolveParentLawLink(
          slug,
          parentInstrumentId,
          parentCandidates as ParentLawCandidate[] | null,
        );
      }
    }

    // Library agent §1.8 (l10): this law's sub-legislation — the rows whose
    // parent_law_id names THIS law's instrument_id, the key the parser stores
    // for instrument_id || id (_children.ts; no slug fallback). Titles, types
    // and status are public like the catalogue; issue_date_hijri is locked
    // (T28-22), so the read is the service role's and the date leaves only for
    // a subscriber (lawChildrenForViewer at the response build). Supplementary:
    // a failed read is logged and sends no list, never a 500. Started here and
    // awaited at the response build, like replacedByLookup.
    const childKey = lawChildKey(law.instrument_id);
    const childrenLookup = (async (): Promise<unknown[]> => {
      if (!childKey) return [];
      const { data, error } = await serverOnly
        .schema('library')
        .from('laws')
        .select('slug,title,type,status,issue_date_hijri,parent_law_id')
        .eq('parent_law_id', childKey)
        .neq('slug', law.slug)
        .order('slug', { ascending: true })
        .limit(LAW_CHILDREN_MAX);
      if (error) {
        console.warn('[Laws API] children lookup failed:', error.message);
        return [];
      }
      return (data as unknown[] | null) ?? [];
    })().catch((e) => {
      console.warn('[Laws API] children lookup threw:', e);
      return [] as unknown[];
    });

    // l26 (task 10): the owner's related / affects / repeals links of this law
    // and the library rows they may name, for «تشريعات مرتبطة (N)». owner_links
    // is server-only and read on its own (never in LAW_DETAIL_COLUMNS: a
    // missing column would fail the law). Never throws; awaited at the
    // response build, like childrenLookup (_related-legislation.ts).
    const relatedLookup = readRelatedOwnerTargets(serverOnly as never, law.slug);
    // Owner v10 (R29 Q5): names in this law's list that are files of their own (never throws).
    const separateLookup = separateDocumentsFor(serverOnly, law.slug);

    // Fetch chapters.
    //
    // LIB-04 (2026-09-25): PostgREST answers an unranged select with at most
    // max-rows (1000) rows and no error, so both lists below are walked in
    // .range() windows by selectAllPages. The order ends on `id` because the
    // windows are only disjoint and gap-free under a total order, and nothing
    // constrains order_index to be unique within a law.
    const { data: chapters, error: chaptersError } = await selectAllPages<Record<string, unknown>>(
      (from, to) => supabase
        .schema('library')
        .from('chapters')
        .select('*')
        .eq('law_slug', slug)
        .order('order_index', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    );

    // A-04 (2026-09-22): exactly the failure class the articles guard below
    // exists to close, three lines earlier. A failed chapters query arrives as
    // `chapters === null`, `(chapters || [])` at the response build then yields
    // ZERO chapters, and the ungrouped-articles fallback does NOT rescue it —
    // that fallback only fires when the articles carry no chapter_id at all. So
    // the route would again answer 200 with a law that has no text in it.
    if (chaptersError || !Array.isArray(chapters)) {
      console.error(
        `[Laws API] Chapters query failed for "${slug}":`,
        (chaptersError as PgErrorParts | null)?.code ?? 'no-error-code',
        chaptersError?.message ?? 'null payload with no error',
        (chaptersError as PgErrorParts | null)?.details ?? '',
      );
      return NextResponse.json(
        { error: 'تعذّر تحميل أبواب هذا النظام' },
        { status: 500, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } }
      );
    }

    // Fetch articles with amendments — paged for the same reason as chapters:
    // the largest law in the corpus has 1,838 articles, and the unranged select
    // served the first 1,000 as the whole law (paywall.totalArticles = 1000).
    // The embedded arrays are per-row and are not subject to max-rows.
    //
    // T28-21 (owner decision, migration 20260929_01): articles,
    // article_regulations and article_amendments are SERVER-ONLY — the anon
    // key holds no privilege on them, so they are read with the service role
    // (serverOnly, above) and THIS route's masking below
    // (formatArticleWithPaywall, the flat regulation view) is the paywall.
    // Works the same before the migration.
    const { data: articles, error: articlesError } = await selectAllPages<Record<string, unknown>>(
      (from, to) => serverOnly
        .schema('library')
        .from('articles')
        // LIB-04c: '*' shipped `fts` (a ~2.3KB/row tsvector) on every paged
        // row. Explicit columns are what the formatter/grouping below read.
        .select(`
          id,
          chapter_id,
          order_index,
          number,
          number_text,
          title,
          text,
          original_text,
          status,
          instrument,
          historic_regulation_text,
          unparsed_details,
          executive_reg_text,
          executive_reg_ref,
          article_amendments (*),
          article_regulations (*)
        `)
        .eq('law_slug', slug)
        .order('order_index', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
      { pageSize: ARTICLES_PAGE_SIZE },
    );

    // A-04 (2026-09-22): `error` was never read here, and a failed embed does
    // not fail the request — it arrives as `articles === null`. PostgREST fails
    // the WHOLE embedded query when ANY embedded relation is unreadable, so a
    // single missing grant on article_regulations (42501) served every law in
    // the corpus as a 200 with `chapters: [...], articles: 0` for a full day.
    // The failure mode of a library route is an error, never an empty law:
    // a reader cannot tell "this law has no articles" from "we lost them".
    if (articlesError || !Array.isArray(articles)) {
      console.error(
        `[Laws API] Articles query failed for "${slug}":`,
        (articlesError as PgErrorParts | null)?.code ?? 'no-error-code',
        articlesError?.message ?? 'null payload with no error',
        (articlesError as PgErrorParts | null)?.details ?? '',
      );
      return NextResponse.json(
        { error: 'تعذّر تحميل مواد هذا النظام' },
        { status: 500, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } }
      );
    }

    // ── Paywall check ────────────────────────────────────────────────────────
    // Check access once (same result for all articles in a law), and read
    // the subscriber flag alongside it (T28-22 below).
    // O26 (batch l11): one memo, so the two calls share the tier / admin /
    // grant / points reads instead of each doing them.
    const accessMemo = libraryAccessMemo(userId);
    const [firstLockedCheck, isSubscriber] = await Promise.all([
      checkLibraryAccess(userId, slug, 0, 'laws', { memo: accessMemo }),
      hasFullLibraryAccess(userId, accessMemo),
    ]);
    const isWhitelisted = firstLockedCheck.isWhitelisted;
    // Owner answer ١٨٤: the preview is 5% of the law or 5 articles, whichever
    // is less, never below 3 (an admin per-law override still wins).
    const freeLimit = effectiveFreeLimit(firstLockedCheck, articles.length);
    // Full library access (owner ٢٠٥/٢٠٩: a Pro+ tier, an active library
    // grant, or an admin) or a whitelisted law. checkLibraryAccess opens the
    // text by the same rule (freeLimit -1); this flag is paywall.hasFullAccess.
    const hasFullAccess = isSubscriber || isWhitelisted;
    // Owner ٤٢٧: a subscriber's full text opens on at most N authorised
    // devices (src/lib/library/deviceLimitServer.ts; fails open).
    const deviceRefusal = await enforceLibraryDevice(userId, isSubscriber);
    if (deviceRefusal) return deviceRefusal;
    // Final review 2026-11-08 (3): the document is spent HERE, after the device
    // check — never in the proxy — so a read refused for its device spends
    // none of the account's quota and cannot open its lock.
    const quotaRefusal = await spendLibraryDocument(_request, userId, isSubscriber);
    if (quotaRefusal) return quotaRefusal;
    // Batch l11 (O18 / A16): the non-subscriber daily view cap — switched
    // off until the owner approves (publicViewCapServer.ts; a subscriber is
    // never counted here).
    const viewRefusal = await spendPublicView(_request, { userId, hasFullLibrary: isSubscriber });
    if (viewRefusal) return viewRefusal;

    // T28-22 (owner decision): the decree, its date, the official links and the
    // gazette reference are for SUBSCRIBERS — full library access as above,
    // never the whitelist (a whitelisted law opens its text, not its official
    // metadata), exactly as /api/library/init and /api/library/enactments do.
    // hasFullLibraryAccess reads the user's own tier, grant and role, so a
    // whitelisted law (answered by checkLibraryAccess before it reads the
    // tier) is keyed the same way as any other.
    const officialMeta = lawOfficialMeta(law, isSubscriber);

    // Tag each article with its global (document-order) index for the paywall
    // check. Grouping into chapters happens in orderLawChapters below.
    let articleGlobalIndex = 0;

    articles?.forEach((article: Record<string, unknown>) => {
      (article as Record<string, unknown>).__globalIndex = articleGlobalIndex++;
    });

    // The law's preamble and its regulation's preamble share one column. N1.2:
    // split on the REGULATION_PREAMBLE marker — the file template's own `***`
    // rules (موجز / identity card / H1) are not a regulation boundary, and
    // splitting on them labelled the card «اللائحة التنفيذية». Rows the old
    // seeder joined with `***` still split, by their exact shape
    // (src/lib/library/splitPreamble.ts).
    const { preamble, regulationPreamble } = splitStoredPreamble(law.preamble);
    // N2.1: the موجز and the identity card, lifted out of the law part of the
    // preamble for the reader's موجز box and sidebar card. Owner ٢٦٠ (أ):
    // LAW_SUMMARY_AUDIENCE = everyone; a non-subscriber's card loses its
    // T28-22 rows (cardForViewer — keyed on hasFullLibraryAccess, never the
    // whitelist). The preamble shown leaves them out, so the card is in the
    // side column only and the ديباجة in the middle column only
    // (src/lib/library/lawSummaryVisibility.ts).
    const readerExtras = lawReaderExtras(preamble, isSubscriber);
    // Owner note ٠١ item ٥: the regulation part's own card goes to the
    // sidebar's regulation group (cardForViewer per viewer); its ديباجة stays.
    const regulationExtras = regulationReaderExtras(regulationPreamble, isSubscriber);
    // File 16 §6 (l9; columns of l9-parser's 20261129_70): the frontmatter موجز,
    // shown only once reviewed. Its own read, so the columns not existing yet
    // (or any error) leave today's موجز as it is (_reviewed-summary.ts).
    // Q96 (batch l12): with library_summaries_reviewed_only on (the default),
    // the preamble's موجز is shown only when the law's summary_status is
    // reviewed; otherwise no موجز at all (readerSummaryFields).
    const [reviewedSummaryRow, summariesReviewedOnly] = await Promise.all([
      serverOnly
        .schema('library')
        .from('laws')
        .select(LAW_REVIEWED_SUMMARY_COLUMNS)
        .eq('slug', law.slug)
        .maybeSingle()
        .then(
          (r) => (r.error ? null : r.data),
          () => null,
        ),
      readSummariesReviewedOnly(),
    ]);

    // Owner ٣١٧ / ٣١٨: the ONE public date — the latest official legislative
    // event (the later of latest_update's date and the issue date; the key
    // the catalogue orders by), as the date ALONE, for every viewer. Read
    // from the unmasked service-role row; the instrument never rides along.
    const legislativeEvent = latestLegislativeEvent({
      latest_update: law.latest_update,
      issue_date_hijri: law.issue_date_hijri,
    });
    // Owner note ٠١ item ٢: «آخر تعديل» from latest_update, with what
    // happened — a SUBSCRIBER's (T28-22 / ٣١٨); '' for anyone else.
    const latestUpdate = latestUpdateDetail(law.latest_update, isSubscriber);
    // Owner note ٠١ item ٦ / note ١٢ item ٧: article totals per container,
    // counted from EVERY loaded article (locked ones too — a count is not
    // paid text), so a guest's card says the same numbers as a subscriber's.
    const articleCounts = lawArticleCounts(articles, stripPipelineNotes);

    // ── Build the flat "اللائحة وحدها" view — one sorted list per secondary
    // instrument (`ref`), spanning every نظام article, with dual-linked
    // duplicates (is_secondary_display) excluded so each article appears once.
    // See 00_عقل_القوانين/13_دليل_المبرمج/02_عقد_اللوائح_المدمجة_والبذر.md §1-3-د.
    const regulationsByRef = new Map<string, Record<string, unknown>[]>();
    // Number of regulation articles withheld from this view because the نظام
    // article they hang under is behind the paywall. The page needs the count,
    // not the rows: it renders the same lock/upgrade affordance the article
    // view renders, instead of an empty tab that reads as "no regulation".
    let regulationInstrumentsLocked = 0;
    // File 16 §2: every row of this view, locked or not, for the index (names and numbers only).
    const regulationIndexRows: RegulationIndexRow[] = [];
    articles?.forEach((article: Record<string, unknown>) => {
      const regRows = (article.article_regulations as Record<string, unknown>[]) || [];
      // F13: this view used to emit the FULL r.text of every regulation row for
      // every article, never consulting hasFullAccess/freeLimit, while
      // formatArticleWithPaywall omits the regulations block entirely for a
      // locked article. Same predicate, same outcome — omitted, not truncated,
      // because a truncated regulation is still paid text in the clear.
      const parentLocked = isArticleLocked(article, hasFullAccess, freeLimit);
      regRows.forEach((r) => {
        if (r.is_secondary_display === true) return;
        const ref = String(r.ref || '');
        if (!ref) return;
        // #26: a row with no text (once the audit notes are out) is no article of this view.
        if (!regulationRowText(r)) return;
        regulationIndexRows.push({ ref, regNum: r.reg_num, sortKey: r.sort_key, locked: parentLocked });
        // Counted after the exclusions above: a dual-linked duplicate, a
        // ref-less row and an empty one are not "withheld", they are not part of this view at all.
        if (parentLocked) {
          regulationInstrumentsLocked++;
          return;
        }
        if (!regulationsByRef.has(ref)) regulationsByRef.set(ref, []);
        regulationsByRef.get(ref)!.push(r);
      });
    });
    const regulationInstruments = Array.from(regulationsByRef.entries()).map(([ref, rows], i) => ({
      ref,
      // l9: the chip's name for this viewer — cleaned of decree numbers and
      // dates when official data is withheld (owner ٤٢٤), as the index's is.
      label: regulationRefForViewer(ref, officialMeta.officialMetaLocked) || `التشريع الفرعي (${i + 1})`,
      articles: [...rows]
        .sort((a, b) => compareRegulationSortKey(a.sort_key, b.sort_key))
        .map((r) => ({
          regNum: r.reg_num ?? null,
          text: regulationRowText(r),
          status: articleStatusForDetail(r.status),
          systemArticleNumber: r.system_article_number ?? null,
        })),
    }));
    // l26 (task 10): each per-article row names its instrument by its place in
    // this list — matched on the raw name here, because a guest's per-article
    // name is cleaned (owner ٤٢٤) and no longer equals this view's key.
    const instrumentIndexByRef = new Map(regulationInstruments.map((inst, i) => [inst.ref, i] as const));

    // File 16 §2: the sub-legislation index for every viewer — names (cleaned
    // like the per-article regulation names, owner ٤٢٤) and article numbers,
    // never text. Built from the same rows, in the same order, as above.
    const regulationIndex = buildRegulationIndex(regulationIndexRows, (ref) =>
      regulationRefForViewer(ref, officialMeta.officialMetaLocked),
    );

    // l21 regs (library delivery 30-Nov §2.3): the law's «لائحة عامة» (rows
    // with no article) and «آليات مرتبطة» (a mechanism of another law that
    // lists this one). Both are absent until the full library reload loads
    // such rows — the response then has neither key (_general-regulations.ts).
    // Locked like the regulation text of a locked article: names and counts only.
    const { generalRegulations, relatedMechanisms } = await lawGeneralRegulations(serverOnly as never, law, {
      locked: !hasFullAccess,
      labelOf: (ref) => regulationRefForViewer(ref, officialMeta.officialMetaLocked),
      textOf: regulationRowText,
      compareSortKey: compareRegulationSortKey,
      statusOf: (status) => articleStatusForDetail(status),
    });

    // Owner note ١١: a document whose rows never name an article or item
    // (a guide split by topical headings) gets no invented «المادة N».
    const unnumbered = documentIsUnnumbered(articles ?? []);

    // Library agent §1.8 (l10): {count, children} — the executive regulation
    // first, then the newest; dates for a subscriber only (_children.ts).
    // File 16 §7: a linked child that is one of the merged regulations (by
    // name, raw or cleaned) is left out — the reader lists those already.
    const mergedRegulationNames = regulationIndexRows.flatMap((r) => [r.ref, regulationRefForViewer(r.ref, true)]);
    const subLegislation = lawChildrenForViewer(
      await childrenLookup,
      law,
      !officialMeta.officialMetaLocked,
      mergedRegulationNames,
    );

    const separateDocuments = await separateLookup;

    // Build the response in the LawSystem format the frontend expects
    const lawSystem = {
      id: law.slug,
      slug: law.slug,
      title: law.title,
      titleEn: law.title_en || '',
      // The document's own kind ("نظام" / "لائحة تنفيذية" / "دليل إرشادي" …).
      // Only 526 of 1,532 documents in the corpus are a نظام, so the citation
      // builder needs the real value instead of assuming one.
      documentType: law.type || '',
      // T28-22: '' for a non-subscriber, with officialMetaLocked: true so the
      // page says «للمشتركين» instead of treating the value as unknown.
      issuanceDecree: officialMeta.issuanceDecree,
      issuanceDate: officialMeta.issuanceDate,
      source: officialMeta.source,
      officialSourceUrl: officialMeta.officialSourceUrl,
      // Owner ٣١٨ (28-Oct) REVERSES ٢٩٧: the law's official page beside
      // «الجهة المصدرة» is a SUBSCRIBER's (isSubscriber — never the
      // whitelist); '' for anyone else. official_source_url, else
      // boe_source_url (owner note ٠١ item ٣).
      officialLink: lawOfficialLink(law, isSubscriber),
      // Owner note ٠١ item ٣: every official link of the row, by Arabic name
      // (هيئة الخبراء / جريدة أم القرى / بوابة وزارة العدل / موقع الجهة
      // المختصة); [] for a non-subscriber (٣١٨).
      officialLinks: lawOfficialLinks(law, isSubscriber),
      // {issueNumber, publicationDate, url} from the gazette_* columns only;
      // null when they are all empty (every law, 2026-09-28) or when locked.
      gazette: officialMeta.gazette,
      officialMetaLocked: officialMeta.officialMetaLocked,
      // Owner ٣١٨: «آخر تحديث تشريعي» — «1448/01/08هـ», the date alone, for
      // EVERY viewer (the same contract as /api/library/init's law items).
      // Omitted when neither date reads.
      ...(legislativeEvent ? { latest_legislative_update: legislativeEvent.dateHijri } : {}),
      // Owner note ٠١ item ٢: «آخر تعديل» with its event, subscribers only; omitted otherwise.
      ...(latestUpdate ? { latestUpdate } : {}),
      // Note ٠١ item ٦ / note ١٢ item ٧: {law, regulations[], annexes} tallies.
      articleCounts,
      // Note ٠١ item ٥: the regulation group shows only for a merged file.
      hasMergedRegulation: law.has_merged_regulation === true,
      ...(regulationExtras.card ? { regulation_card: regulationExtras.card } : {}),
      // ك-02 (2026-08-23): library.laws.status is fetched (LAW_DETAIL_COLUMNS)
      // but was never copied into this response object, so the frontend's
      // "cancelled/active" badge always fell back to a hardcoded static map
      // (law-metadata-map.ts) that hand-lists "active" on every entry.
      law_status: lawStatusForDetail(law.status),
      // T28-23: the law that replaced this one ({slug, title}), or null when
      // no law in the library names this one in supersedes_law_slug.
      replacedBy: await replacedByLookup,
      parentLawId: parentInstrumentId,
      parentLaw: law.parent_law || '',
      enablingArticle: law.enabling_article || '',
      parentLawLink: parentLawLink
        ? { slug: parentLawLink.slug, title: parentLawLink.title }
        : null,
      // The children (built above) — the regulation tab's linked chips.
      subLegislation,
      // l26 (task 10): «تشريعات مرتبطة (N)» — the children, then the owner's
      // related / affects / repeals links that name one library law; slug,
      // title, type, status and relation only (_related-legislation.ts).
      relatedLegislation: relatedLegislationFor({
        self: law,
        children: subLegislation.children,
        ...(await relatedLookup),
        mergedNames: mergedRegulationNames,
      }),
      // T28-22: the preamble opens with the law's info card («أداة إصدار
      // التشريع | مرسوم ملكي رقم (م/51) وتاريخ …», «المصدر الرسمي») and then
      // the decree itself — measured on 5,477 laws, 2026-09-28. Sending it to
      // a non-subscriber would undo the masking above, so it goes with it.
      preamble: officialMeta.officialMetaLocked ? '' : readerExtras.preamble,
      // Owner ٢٥٩ (أ): the regulation's ديباجة with its card rows cleaned —
      // the card itself is lifted to `regulation_card` (note ٠١ item ٥).
      regulationPreamble: officialMeta.officialMetaLocked ? '' : regulationExtras.preamble,
      // Owner ٢٦٠: the card and the موجز are lifted out for every viewer now,
      // so a lock row is promised only for the ديباجة text left after them —
      // never for a preamble that was only the card and the law's title.
      // File 16 §5: no lock row over a preamble of headings and empty toggles
      // (the reader hides such a preamble for a subscriber too).
      preambleLocked: officialMeta.officialMetaLocked && !(isPreambleEmpty(readerExtras.preamble) && isPreambleEmpty(regulationExtras.preamble)),
      // N2.1: omitted (not empty) for a viewer the flag does not admit.
      ...readerSummaryFields(reviewedSummaryRow, isSubscriber, readerExtras, summariesReviewedOnly),
      ...(readerExtras.metadata_card ? { metadata_card: readerExtras.metadata_card } : {}),
      // Flat per-instrument view for the "اللائحة وحدها" tab — see build above.
      regulationInstruments,
      // > 0 when the paywall removed regulation articles from that flat view.
      // An instrument whose every article is locked never appears in
      // regulationInstruments at all, so this is the only signal the page has.
      regulationInstrumentsLocked,
      regulationIndex,
      // l21 regs (§2.3): only when the law has such rows / links (see above).
      ...(generalRegulations ? { generalRegulations } : {}),
      ...(relatedMechanisms.length ? { relatedMechanisms } : {}),
      ...(separateDocuments.length ? { separateDocuments } : {}),
      // Paywall metadata for frontend
      paywall: {
        isWhitelisted,
        freeLimit,
        hasFullAccess,
        // File 16 §2 (batch l9): the viewer's OWN library entitlement (admin,
        // Pro+ tier, an active library grant — the founder's included), apart
        // from a whitelisted law. The sidebar's «اشترك الآن» card keys on it,
        // never on the account type.
        isSubscriber,
        totalArticles: articles?.length ?? 0,
      },
      // LIB-04b (2026-09-25): chapters are ordered by where their articles
      // sit, not by chapters.order_index (a per-level ordinal on self-hosted);
      // the seeder's "__orphan__" chapter is relabelled «مواد خارج الأبواب»
      // and placed by its articles; empty headings are dropped when the law
      // has articles; articles with no matching chapter land in «أحكام عامة».
      // No article is dropped. See _order-chapters.ts for the measured cases.
      // Two-level chapters (20261004_02): id / level / parentChapterId only
      // when the row carries a level, so an older database sends today's shape.
      chapters: orderLawChapters(chapters, articles).map((chapter) => ({
        title: chapter.title,
        ...(chapter.id ? { id: chapter.id } : {}),
        ...(chapter.level ? { level: chapter.level } : {}),
        ...(chapter.level === 2 ? { parentChapterId: chapter.parentChapterId ?? null } : {}),
        articles: chapter.articles.map((a) => formatArticleWithPaywall(a, hasFullAccess, freeLimit, !officialMeta.officialMetaLocked, unnumbered, instrumentIndexByRef)),
      })),
      // A law whose official text is not published has no articles; the
      // parser keeps the library's notice in `description`. Shown without an
      // article number, and never routed through the (masked) preamble.
      notice: articles.length === 0 && typeof law.description === 'string'
        && law.description.trim() && law.description.trim() !== String(law.title ?? '').trim()
        ? law.description.trim()
        : '',
    };

    // Tier-shaped body (paywall + official metadata): never from a shared cache.
    return NextResponse.json(lawSystem, {
      headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL },
    });
  } catch (error) {
    console.error('[Laws API] Error:', error);
    return NextResponse.json(
      { error: 'تعذّر تحميل هذا النظام' },
      { status: 500, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } }
    );
  }
}

/** Preview length granted to a locked article's body text, in characters. */
const LOCKED_PREVIEW_CHARS = 100;

/**
 * Separate, looser cap for a locked article's TITLE.
 *
 * `library.articles.title` is unbounded `text`, and part of the corpus writes
 * statutory text into it rather than a heading — measured across 9,213 titled
 * articles: 56 exceed 120 characters, 6 exceed 300, and the longest is 531
 * characters of substantive text. Emitting it uncapped hands that text to a
 * locked reader regardless of the body preview. 120 leaves every genuine
 * heading intact (9,157 of 9,213 are shorter) while bounding the leak.
 */
const LOCKED_TITLE_CHARS = 120;

/**
 * The single truncation rule for every piece of statutory text a locked article
 * may return. It exists so `text` and `originalText` cannot drift apart: for a
 * repealed article `text` is empty and `originalText` carries the entire
 * substance, so truncating one but not the other would hand the full text of
 * 1,613 repealed articles to anonymous users.
 */
function preview(value: unknown, limit: number = LOCKED_PREVIEW_CHARS): string {
  const s = (value as string) || '';
  // Audit م-1 (batch l8-libguard): an article BODY shorter than the cap was
  // shipped whole to a locked reader. The body is now cut at a word and never
  // in full (publicExcerpt); a locked title keeps the plain cap.
  if (limit === LOCKED_PREVIEW_CHARS && s.trim() !== '') return publicExcerpt(s, limit) as string;
  return s.substring(0, limit) + (s.length > limit ? '...' : '');
}

/**
 * THE lock predicate for this route — one definition, two call sites.
 *
 * It was inline in formatArticleWithPaywall only, which is why the flat
 * "اللائحة وحدها" view (regulationInstruments, built in GET) shipped the full
 * text of every executive regulation to anonymous readers while the per-article
 * view withheld it (F13). Both views must lock on the same fact, so both call
 * this. `__globalIndex` is stamped on every article before either runs.
 */
function isArticleLocked(
  article: Record<string, unknown>,
  hasFullAccess: boolean,
  freeLimit: number,
): boolean {
  const globalIndex = (article.__globalIndex as number) ?? 0;
  // freeLimit === -1 means unlimited (whitelisted law)
  return !hasFullAccess && freeLimit !== -1 && globalIndex >= freeLimit;
}

/**
 * A regulation row's text without the corpus's audit notes (BUG-01), or ''
 * when nothing is left: such a row is no regulation block at all (#26, owner
 * package 6-Nov — 13 blocks in 5 laws drew a headed, empty «اللائحة التنفيذية»).
 */
function regulationRowText(r: Record<string, unknown>): string {
  const text = stripArticleAuditNotes(r.text);
  return text.trim() ? text : '';
}

function formatArticleWithPaywall(
  article: Record<string, unknown>,
  hasFullAccess: boolean,
  freeLimit: number,
  // T28-22: false for a non-subscriber — amending decrees and their dates
  // are official metadata, withheld like the issuing decree.
  showOfficialMeta = true,
  // Owner note ١١: the document has no numbered articles in its source
  // (documentIsUnnumbered) — never label a row «المادة N».
  unnumbered = false,
  // l26 (task 10): raw instrument name → its place in regulationInstruments,
  // so the reader can key colours and filters on the instrument, not on the
  // cleaned per-article name. Only a number, into a list the viewer already has.
  instrumentIndexByRef: ReadonlyMap<string, number> = new Map(),
) {
  const isLocked = isArticleLocked(article, hasFullAccess, freeLimit);

  const result: Record<string, unknown> = {
    id: article.id,
    // Heading marks stripped; an instrument name stored in place of the
    // number falls back to «المادة N» (owner test 2026-09-28, _article-label.ts)
    // — except in an unnumbered document (owner note ١١), where a topical
    // heading is shown as written and a repeated name as «(N)».
    num: articleDisplayLabel(article.number_text as string | null, article.number as number | null, { unnumbered }),
    // Raw locator parts, so a citation can be built from what the source
    // actually says instead of by regex-stripping the display label.
    // numberText is the cleaned source locator, or null when the stored text
    // is a title / instrument name rather than a locator (_article-label.ts);
    // the citation builder then falls back to `num`.
    number: article.number ?? null,
    numberText: articleLocatorText(article.number_text as string | null, article.number as number | null),
    // Capped when locked: part of the corpus writes statutory text into `title`
    // (longest measured: 531 chars), which would otherwise walk straight past
    // the body preview below.
    title: isLocked ? preview(stripArticleAuditNotes(article.title), LOCKED_TITLE_CHARS) : stripArticleAuditNotes(article.title),
    status: articleStatusForDetail(article.status),
    free: !isLocked,
    locked: isLocked,
    instrument: article.instrument || '',
  };

  // `original_text` is the article's superseded wording. For a REPEALED article
  // it is not supplementary — `text` is legitimately empty and this is the
  // article. It therefore goes through exactly the same paywall as `text`.
  //
  // BUG-01 (owner package 6-Nov): the corpus's own audit notes («تصحيح
  // 2026-08-14 (جولة تدقيق منهجي): … راجع سجل المشاكل ف1072») never reach the
  // browser from ANY text field — `text`, `original_text`, regulation text,
  // historic regulation text, the title. stripArticleAuditNotes takes audit
  // markers only; the pipeline-aside filter is not run on statutory text
  // (feee72fe). Stripped BEFORE the locked preview, so a preview never shows
  // the start of a note either.
  const originalText = stripArticleAuditNotes(article.original_text);

  // Owner 2026-11-07 (screenshot ٣): the line that introduces the regulation
  // («من اللائحة التنفيذية لنظام المرور (…):») closes the stored text of an
  // article with regulation rows. It leaves `text` — before the locked preview,
  // so its numbers never reach a locked reader — and, for an unlocked article,
  // becomes `regulationHeading` (instrument number/date withheld per T28-22).
  const regulationRows = (article.article_regulations as Record<string, unknown>[]) || [];
  const articleText = stripArticleAuditNotes(article.text);
  const lifted = regulationRows.length > 0
    ? liftRegulationHeading(articleText, !showOfficialMeta)
    : { text: articleText, heading: null };

  if (isLocked) {
    // Owner Q101 (batch l12): the repealing instrument and its date are a
    // subscriber's — «أُلغيت هذه المادة بموجب …» leaves the locked preview here,
    // not only on screen (withoutRepealNotice).
    result.text = preview(withoutRepealNotice(lifted.text));
    if (originalText) result.originalText = preview(originalText);
    result.lockedMessage = 'للاطلاع على النص الكامل، اشترك في باقة المكتبة القانونية';
  } else {
    result.text = lifted.text;
    if (originalText) result.originalText = originalText;
  }

  // `unparsed_details` (source blocks the parser could not classify) reaches
  // the reader since batch l21 (library delivery 30-Nov §2.2م) ONLY as the
  // «حواشٍ» section of an UNLOCKED article, through footnotesFromUnparsed —
  // fail-safe: a block with any mark of an internal note is dropped whole.
  if (!isLocked) {
    const footnotes = footnotesFromUnparsed(article.unparsed_details);
    if (footnotes.length > 0) result.footnotes = footnotes;
  }

  // Historic executive-regulation text — supplementary, so unlocked only.
  const historicRegulationText = isLocked ? '' : stripArticleAuditNotes(article.historic_regulation_text);
  if (historicRegulationText.trim()) {
    result.historicRegulationText = historicRegulationText;
  }

  // Add executive regulation if present (only for unlocked articles).
  //
  // `regulations` is the NEW array form (one entry per regulation article,
  // individually sortable by regNum, carrying isSecondaryDisplay for dedup) —
  // the frontend should migrate to this. Until it does, `executiveReg` is
  // ALWAYS also populated (merged ref/text, mirroring the old
  // join(", ")/join("\n\n") shape from executive_reg_text/executive_reg_ref)
  // so every existing render path keeps working unchanged. Do not remove
  // `executiveReg` until the frontend reads `regulations` everywhere it
  // currently reads `executiveReg` (see §1-3 of
  // 00_عقل_القوانين/13_دليل_المبرمج/02_عقد_اللوائح_المدمجة_والبذر.md).
  if (!isLocked) {
    // #26: only rows with text left are blocks. When none is, no regulation
    // block is sent at all — no heading over nothing (the introducing line is
    // still lifted off the article text above, so it does not dangle there).
    const regRows = regulationRows
      .map((r): Record<string, unknown> & { text: string } => ({ ...r, text: regulationRowText(r) }))
      .filter((r) => r.text);
    if (regRows.length > 0) {
      const sorted = [...regRows].sort((a, b) =>
        String(a.sort_key || '99999').localeCompare(String(b.sort_key || '99999'))
      );
      // Regulation names can carry the instrument's number and date: cleaned
      // for the viewers whose official metadata is withheld (owner ٤٢٤).
      const refFor = (ref: unknown) => regulationRefForViewer(ref, !showOfficialMeta);
      result.regulations = sorted.map((r) => ({
        id: r.id ?? null,
        ref: refFor(r.ref),
        regNum: r.reg_num ?? null,
        text: r.text,
        status: articleStatusForDetail(r.status),
        isSecondaryDisplay: r.is_secondary_display === true,
        instrumentIndex: instrumentIndexByRef.get(String(r.ref || '')) ?? null,
      }));
      const distinctRefs = Array.from(new Set(sorted.map((r) => refFor(r.ref)).filter(Boolean)));
      result.executiveReg = {
        ref: distinctRefs.join(', '),
        text: sorted.map((r) => String(r.text || '')).join('\n\n'),
      };
      if (lifted.heading) result.regulationHeading = lifted.heading;
    } else if (regulationRows.length === 0 && stripArticleAuditNotes(article.executive_reg_text).trim()) {
      result.executiveReg = {
        ref: regulationRefForViewer(article.executive_reg_ref, !showOfficialMeta),
        text: stripArticleAuditNotes(article.executive_reg_text),
      };
    }
  }

  // Add amendments if present (only for unlocked articles)
  if (!isLocked) {
    const amendments = article.article_amendments as Record<string, unknown>[];
    if (amendments && amendments.length > 0) {
      result.amendments = amendments.map((a) => {
        // l26 (library 2.7ب-3): article_amendments.unmerged (20261226_30) — an
        // amendment not merged into the text, for the «تعديلات المادة» fold.
        // `*` above reads it once the SQL has run; before, it is absent (false).
        const unmerged = a.unmerged === true;
        const fullText = stripAuditNotes(a.full_text as string | null, 'fullText');
        return {
          date: showOfficialMeta ? a.date : null,
          source: showOfficialMeta ? a.source : null,
          ...(showOfficialMeta ? {} : { sourceLocked: true }),
          type: a.type,
          // Owner 2026-11-07 (screenshot ٢): the corpus's own audit notes
          // («تصحيح 2026-08-14 (جولة تدقيق منهجي) … سجل المشاكل ف1072») never
          // reach the browser — nor the reader's in-page search.
          // l26 (library 2.10-2 / 2.7ب-1): a card's description names the
          // instrument («أُضيفت هذه المادة بموجب المرسوم … رقم … وتاريخ …»): for
          // a viewer the instrument is withheld from (T28-22, ٣١٩) it loses the
          // whole «بموجب … وتاريخ …» clause — so does an unmerged card's text,
          // which is the amending instrument's own («صدر القرار رقم … وتاريخ …»).
          summary: summaryForViewer(stripAuditNotes(a.summary as string | null, 'summary'), showOfficialMeta),
          fullText: unmerged ? summaryForViewer(fullText, showOfficialMeta) : fullText,
          ...(unmerged ? { unmerged: true } : {}),
          // l9-parser 20261129_70 (one amendment = one card): the card's place and
          // whether its prior text exists. `*` above reads them once the SQL has
          // run; before it they are absent and the reader keeps its own order.
          ...(typeof a.position === 'number' ? { position: a.position } : {}),
          ...(a.text_status === 'available' || a.text_status === 'unavailable' ? { textStatus: a.text_status } : {}),
          // File 03 L5 (batch l12): the amending decree's library id, for the
          // «عُدّلت بموجب …» link — a subscriber's, like `source` (T28-22).
          ...(showOfficialMeta && typeof a.decree_id === 'string' && a.decree_id.trim() ? { decreeId: a.decree_id.trim() } : {}),
        };
      });
    }
  }

  return result;
}
