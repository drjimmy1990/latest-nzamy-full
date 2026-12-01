import { NextResponse } from 'next/server';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { checkLibraryAccess, getLibraryAccessForUser, libraryAccessMemo } from '@/lib/access-control';
import { enforceLibraryDevice } from '@/lib/library/deviceLimitServer';
import { TIER_SHAPED_CACHE_CONTROL } from '../../laws/[slug]/_official-meta';
import { spendLibraryDocument } from '@/lib/library/libraryDocQuota';
import { spendPublicView } from '@/lib/library/publicViewCapServer';
import { libraryGate } from '@/lib/library-gate';
import { isFreeLibraryItem } from '@/lib/library-item-access';
import { isPrincipleLocked, parsePrincipleTarget, planPrincipleWindow, targetWindowOffset } from './_window';
import type { CollectionSeriesInfo } from '@/lib/library/precedentVolumes';
import { readCollectionSeries } from '@/lib/library/collectionSeriesLookup';
import { withCleanCardRows } from '@/lib/library/lawSummaryVisibility';
// Owner item 2 (batch l8): browsing depth. Register 14 item 13 (batch l9): the
// public reads N full items per collection, the rest are titles — no excerpt.
import { collectionFreeCount, isBeyondPublicDepth, libraryDepthMessageAr } from '@/lib/library/publicGuard';
import { loadLibraryGuardSettings } from '@/lib/library/publicGuardServer';
import { groupBasisAlerts, type BasisAlertLink } from '@/lib/library/basisAlertsImport';

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

/**
 * q390-ب: the 0-based position of principle `target` in collection `slug`, in
 * the window order (order_index, then id). Two head counts on the service role
 * (the principles are server-only since 20261016_01); the target only ever
 * reaches `.eq()`, never a filter string. null when the principle is not in
 * this collection or a lookup fails — the caller then keeps the plain window.
 */
async function principlePosition(serverOnly: ServiceClient, slug: string, target: string): Promise<number | null> {
  const row = await serverOnly
    .schema('library')
    .from('principles')
    .select('order_index, id')
    .eq('collection_id', slug)
    .eq('id', target)
    .maybeSingle();
  if (row.error) {
    console.warn('[Precedents API] target lookup failed:', row.error);
    return null;
  }
  const orderIndex = row.data?.order_index;
  const id = row.data?.id;
  if (typeof orderIndex !== 'number' || typeof id !== 'string') return null;

  const before = await serverOnly
    .schema('library')
    .from('principles')
    .select('id', { count: 'exact', head: true })
    .eq('collection_id', slug)
    .lt('order_index', orderIndex);
  const tied = await serverOnly
    .schema('library')
    .from('principles')
    .select('id', { count: 'exact', head: true })
    .eq('collection_id', slug)
    .eq('order_index', orderIndex)
    .lt('id', id);
  if (before.error || tied.error || typeof before.count !== 'number' || typeof tied.count !== 'number') {
    console.warn('[Precedents API] target position count failed:', before.error ?? tied.error);
    return null;
  }
  return before.count + tied.count;
}

/**
 * GET /api/library/precedents/[slug]?offset=0&limit=50[&target=<principle id>]
 * A judicial principles collection plus ONE window of its principles.
 *
 * The principles used to come back from one unranged select, which PostgREST
 * silently caps at max-rows (1000): «mabadi-qararat-qanuniya» holds 2,323
 * principles and its page showed 1,000, with no error anywhere. A full
 * collection with text is also ~1.5 MB, so the list is windowed instead:
 *   - `offset` + `limit` pick the window (at most 50 principles, q390-ب);
 *     `page` is still accepted and means offset = (page - 1) * limit.
 *   - `target` (a principle id) moves the window to the one that holds it;
 *     `targetFound` says whether it did. Not found = the plain window.
 *   - `total` / `pagination.total` is the exact count, so the page knows when
 *     it has everything (it loads more on scroll, and all of it on search).
 * The paywall is enforced per principle by its GLOBAL index (offset + i), so a
 * later window never re-unlocks the free first N.
 *
 * Owner decision ١٧١ (migration 20261016_01): a principle's text, ruling basis,
 * facts, reasons and ruling, its `fts`, and every principle_paragraphs row are
 * SERVER-ONLY — the anon key holds no privilege on them. The window below is
 * read with the service role, and this route's masking (a locked item sends
 * no text, no paragraphs, no details — register 14 item 13) is the paywall.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const gate = await libraryGate();
  if (gate) return gate;

  try {
    const { slug } = await params;
    const { searchParams } = new URL(request.url);
    const plan = planPrincipleWindow(searchParams);
    const { limit } = plan;
    const supabase = await createClient();

    // Fetch collection metadata — the columns the response below reads. Never
    // `*`: `metadata` (the source front matter, internal review notes
    // included) is column-locked for the anon key since 20261004_01, so a `*`
    // select would be refused outright.
    const { data: collection, error: collError } = await supabase
      .schema('library')
      .from('judicial_collections')
      .select('id, title, court, year_hijri, part, source_id, series_id, track, description, ruling_count, free')
      .eq('id', slug)
      .maybeSingle();

    if (collError) {
      console.error('[Precedents API] collection lookup failed:', collError);
      return NextResponse.json({ error: 'تعذّر تحميل مجموعة المبادئ' }, { status: 500, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } });
    }
    if (!collection) {
      return NextResponse.json({ error: 'لم يُعثر على مجموعة المبادئ هذه' }, { status: 404, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } });
    }

    // N2.4: the other volumes of a series, for the reader's volume selector.
    // Tagged by series_id, or (owner file 11 item 7) untagged with the same
    // court + base title (collectionSeriesLookup.ts). Catalogue columns only
    // (all on the anon allow-list); each volume keeps its own `free`. A failed
    // lookup only hides the selector.
    const seriesId = typeof collection.series_id === 'string' ? collection.series_id.trim() : '';
    const lookup = await readCollectionSeries(supabase, collection);
    if (lookup.error) console.warn('[Precedents API] series volumes lookup failed:', lookup.error);
    const series: CollectionSeriesInfo | null = lookup.series;

    // Check user authentication
    const { data: { user } } = await supabase.auth.getUser();
    const userId = user?.id || null;

    // Check library access — probe once for freeLimit/tier, then gate EACH
    // principle by its own enumeration index below. (Probing at index 0 and
    // treating access.allowed as a document-level gate unlocked the whole
    // collection for guests — the bug.)
    // The collection is only a container. Its ID must not stand in for a
    // principle ID in library_free_items.principles, so retain first-N policy
    // while evaluating explicit free access for every principle below.
    // O26 (batch l11): one memo shared by the two calls.
    const accessMemo = libraryAccessMemo(userId);
    const probe = await checkLibraryAccess(userId, slug, 0, "principles", { includeExplicitFreeItem: false, memo: accessMemo });
    const { hasFullAccess, freeItemsByType, whitelistedSlugs } = await getLibraryAccessForUser(userId, accessMemo);
    // Owner ٤٢٧: a subscriber's full text opens on at most N authorised
    // devices (src/lib/library/deviceLimitServer.ts; fails open).
    const deviceRefusal = await enforceLibraryDevice(userId, hasFullAccess);
    if (deviceRefusal) return deviceRefusal;
    // Final review 2026-11-08 (3): the document is spent HERE, after the device
    // check — never in the proxy — so a read refused for its device spends
    // none of the account's quota and cannot open its lock.
    const quotaRefusal = await spendLibraryDocument(request, userId, hasFullAccess);
    if (quotaRefusal) return quotaRefusal;
    // Batch l11 (O18 / A16): the non-subscriber daily view cap — switched
    // off until the owner approves (publicViewCapServer.ts; a subscriber is
    // never counted here).
    const viewRefusal = await spendPublicView(request, { userId, hasFullLibrary: hasFullAccess });
    if (viewRefusal) return viewRefusal;
    const isWhitelisted = false;

    // ?target=<principle id> (q390-ب): open the window that holds it. It only
    // moves the window; the paywall below still uses the global index. Not in
    // this collection (or a failed lookup) = the plain offset/page window.
    let offset = plan.offset;
    let targetFound = false;
    const target = parsePrincipleTarget(searchParams.get('target'));
    if (target) {
      const position = await principlePosition(await createServiceClient(), slug, target);
      if (position !== null) {
        offset = targetWindowOffset(position, limit);
        targetFound = true;
      }
    }

    // Owner item 2 (batch l8): a non-subscriber pages at most
    // library_public_protection.max_public_offset items into a collection
    // (a free-marked collection is not capped). Past it: 403 with the code
    // the reader shows as its subscribe card — no text, no titles.
    const guard = await loadLibraryGuardSettings();
    const maxPublicOffset = guard.protection.maxPublicOffset;
    if (collection.free !== true && isBeyondPublicDepth(offset, hasFullAccess, maxPublicOffset)) {
      return NextResponse.json(
        { error: libraryDepthMessageAr(maxPublicOffset), code: 'library_depth_limit', maxOffset: maxPublicOffset },
        { status: 403, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } },
      );
    }
    // Owner register 14 item 13 / file 16 §9.5 (19 Nov): a non-subscriber
    // reads the first public_full_rulings_per_collection.full items of the
    // collection in full (owner: 2, at most 3); every other item is its title
    // and a subscribe card, cut HERE — no text, no excerpt (the 180-character
    // excerpt and the «3 أو 5» preview are cancelled).
    const publicRulings = guard.rulings;

    // Fetch one window of principles with paragraphs. Explicit columns: `*`
    // dragged the fts tsvector along for every row. Service role: the text
    // columns and principle_paragraphs are server-only since 20261016_01.
    const serverOnly = await createServiceClient();
    const principlesQuery = await serverOnly
      .schema('library')
      .from('principles')
      .select(`
        id, principle_number, issuing_body, session_date, decision_number,
        reference, text, ruling_basis, facts, reasons, ruling,
        classification_keywords, order_index,
        principle_paragraphs ( letter, text, keywords, order_index )
      `, { count: 'exact' })
      .eq('collection_id', slug)
      .order('order_index', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + limit - 1);

    let principles = principlesQuery.data as Record<string, unknown>[] | null;
    let total = principlesQuery.count;
    if (principlesQuery.error) {
      // PGRST103 = offset past the end: an empty window, not a failure.
      if (principlesQuery.error.code === 'PGRST103') {
        const head = await serverOnly
          .schema('library')
          .from('principles')
          .select('id', { count: 'exact', head: true })
          .eq('collection_id', slug);
        if (head.error) {
          console.error('[Precedents API] principle count failed:', head.error);
          return NextResponse.json({ error: 'تعذّر تحميل مبادئ هذه المجموعة' }, { status: 500, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } });
        }
        principles = [];
        total = head.count;
      } else {
        console.error('[Precedents API] principles query failed:', principlesQuery.error);
        return NextResponse.json({ error: 'تعذّر تحميل مبادئ هذه المجموعة' }, { status: 500, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } });
      }
    }
    const totalCount = total ?? offset + (principles?.length ?? 0);
    // Register 14 item 13: the free first items are the setting's N (an admin
    // per-collection override still wins); -1 = unlimited (full access). The
    // server-rendered page (precedents/[slug]/layout.tsx) prints the same N.
    const freeLimit = collectionFreeCount(probe, totalCount, publicRulings);

    // The lock of each principle of the window, once (the alerts below and the
    // payload use the same answer).
    const lockedFlags = (principles || []).map((p: Record<string, unknown>, idx: number) => {
      const isFree = isFreeLibraryItem({
        contentType: 'principles',
        itemId: p.id as string,
        hasFullAccess,
        freeItemsByType,
        whitelistedLawSlugs: whitelistedSlugs,
      });
      // The GLOBAL position in the collection, not the index in this window.
      const isLocked = isPrincipleLocked(isFree, freeLimit, offset + idx);
      return isLocked;
    });
    // Batch l21 (library delivery 30-Nov §2.2): «تغيّر السند النظامي بعد صدور
    // الحكم» — for UNLOCKED principles only (an alert follows the lock), on the
    // service client (library_graph is server-only; 20261220_71). A missing
    // function or a failed read only hides the alerts.
    let alertsByPrinciple = new Map<string, BasisAlertLink[]>();
    const unlockedIds = (principles || [])
      .filter((_p: Record<string, unknown>, idx: number) => !lockedFlags[idx])
      .map((p: Record<string, unknown>) => String(p.id ?? ''))
      .filter(Boolean);
    if (unlockedIds.length > 0) {
      const alerts = await serverOnly.rpc('library_principle_basis_alerts', { p_principle_ids: unlockedIds });
      if (alerts.error) {
        if (alerts.error.code !== 'PGRST202' && alerts.error.code !== '42883') {
          console.warn('[Precedents API] basis alerts read failed:', alerts.error.message);
        }
      } else if (Array.isArray(alerts.data)) {
        alertsByPrinciple = groupBasisAlerts(alerts.data as Record<string, unknown>[]);
      }
    }

    // Format response matching frontend interface
    const response = {
      id: collection.id,
      slug: collection.id,
      title: collection.title,
      court: collection.court,
      yearHijri: collection.year_hijri,
      part: collection.part,
      sourceId: collection.source_id,
      seriesId: seriesId || null,
      series,
      track: collection.track,
      description: collection.description,
      rulingCount: collection.ruling_count,
      free: collection.free,
      paywall: {
        isWhitelisted,
        freeLimit,
        // Owner item 2 (l8): full rulings a non-subscriber reads here, and how
        // far into the collection he may page.
        freeRulings: hasFullAccess ? -1 : freeLimit,
        maxPublicOffset: hasFullAccess || collection.free === true ? null : maxPublicOffset,
        hasFullAccess,
        totalItems: totalCount,
      },
      total: totalCount,
      targetFound,
      pagination: {
        offset,
        limit,
        total: totalCount,
        hasMore: offset + (principles?.length ?? 0) < totalCount,
      },
      principles: (principles || []).map((p: Record<string, unknown>, idx: number) => {
        // The GLOBAL position in the collection, not the index in this window (lockedFlags).
        const isLocked = lockedFlags[idx] === true;
        const paragraphs = p.principle_paragraphs as Record<string, unknown>[];
        return {
          id: p.id,
          number: p.principle_number,
          issuing_body: p.issuing_body,
          session_date: p.session_date,
          decision_number: p.decision_number,
          reference: p.reference,
          // Owner ٢٥٩ (أ): the card table a court precedent's text opens with
          // («بطاقة تعريف السابقة القضائية») without its «غير متوفر» rows.
          // Register 14 item 13: a locked item sends NO text — its title
          // (number, court, date, reference) and the subscribe card only.
          text: isLocked ? '' : typeof p.text === 'string' ? withCleanCardRows(p.text) : p.text,
          // The page indexes and searches on this; it was never sent, so the
          // page threw on `.slice` of undefined.
          classification_keywords: Array.isArray(p.classification_keywords)
            ? (p.classification_keywords as unknown[]).filter((k): k is string => typeof k === 'string')
            : [],
          locked: isLocked,
          lockedMessage: isLocked
            ? 'نص هذا الحكم أو المبدأ لمشتركي المكتبة القانونية؛ اشترك لقراءته كاملاً'
            : undefined,
          // Locked principles: paragraphs & details are withheld from the payload.
          paragraphs: isLocked
            ? []
            : (paragraphs || [])
                .sort((a, b) => (a.order_index as number) - (b.order_index as number))
                .map((pg) => ({
                  letter: pg.letter,
                  text: pg.text,
                  keywords: pg.keywords || [],
                })),
          details: isLocked ? null : {
            ruling_basis: p.ruling_basis,
            facts: p.facts,
            reasons: p.reasons,
            ruling: p.ruling,
          },
          // l21: the changing instrument(s) — title and link only, no date.
          basisAlerts: isLocked ? [] : alertsByPrinciple.get(String(p.id ?? '')) ?? [],
        };
      }),
      hasAccess: hasFullAccess, // legacy field kept for existing client checks
    };

    return NextResponse.json(response, { headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } });
  } catch (error) {
    console.error('[Precedents API] Error:', error);
    return NextResponse.json({ error: 'تعذّر تحميل مجموعة المبادئ' }, { status: 500, headers: { 'Cache-Control': TIER_SHAPED_CACHE_CONTROL } });
  }
}
