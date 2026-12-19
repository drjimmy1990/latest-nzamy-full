"use client";

import { useState, useEffect, useRef, useCallback, type FormEvent } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import { instantBoxItems, type InstantItem } from "../instantBox";
import type { SaveToFolderDoc } from "../saveToFolder";
import type { TitleSuggestion } from "@/app/api/library/search/suggest/suggestions";
import Link from "next/link";
import FolderSelectionModal from "@/components/laws/FolderSelectionModal";
import { normalizeArabic, normalizeSearch } from "@/utils/normalizeArabic";
import { stripMarkdownMarks } from "@/lib/text/stripMarkdownMarks";
import { withoutLeadingHeadings } from "../components/summaryClamp";
import { groupLawSearchCards } from "../lawSearchGroups";
import { catalogueMatches } from "../catalogueMatch";
import SearchSyntaxHelp from "@/components/library/SearchSyntaxHelp";
import { courtBadge } from "../principleCardFields";
import { collectionCardExcerpt } from "@/lib/library/precedentVolumes";
import { realPrincipleNumber } from "../principleLink";
import { highlightSearchHtml as highlightText } from "../highlightSearchHtml";
import { subNameFormOf, type SubNameForm } from "../catalogueCardLabels";
import {
  MagnifyingGlass, CaretDown, Check,
} from "@phosphor-icons/react";
// Named imports only (batch seo1): the whole namespace ships every icon.
import {
  ArrowDown as PhArrowDown,
  Books as PhBooks,
  List as PhList,
  Lock as PhLock,
  MagnifyingGlass as PhMagnifyingGlass,
  SidebarSimple as PhSidebarSimple,
  Sparkle as PhSparkle,
  SquaresFour as PhSquaresFour,
  Stamp as PhStamp,
  Tag as PhTag,
} from "@phosphor-icons/react";
import Navbar from "@/components/Navbar";
import InvitationBanner from "@/components/InvitationBanner";
import LibraryCounter from "@/components/marketing/LibraryCounter"; // l21 counter (owner file 04 §1)
import VerifiedReviewsSection from "@/components/reviews/VerifiedReviewsSection"; // l21 counter (owner file 04 §2)
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { PaywallModal, AdvancedSearchModal } from "../components/PaywallModal";
import {
  DEMO_PRINCIPLES,
  DEMO_PRECEDENTS,
  DEMO_ORDERS,
  DEMO_FEQH_BOOKS,
  DEMO_PRECEDENTS_COLLECTIONS,
  ORDER_ISSUERS,
  type PrincipleSourceId,
} from "../demo-data-access";
import { isSupabaseMode } from "@/lib/services/api";
import RecentSessions from "../components/RecentSessions";
import SmartFolders from "../components/SmartFolders";
import { MyNotesSection } from "../components/MyNotesSection";
import { GamificationCard } from "../components/GamificationCard";
import EnactmentCountdownWidget from "../components/EnactmentCountdownWidget";
import JournalNewIssueCard from "@/components/journal/JournalNewIssueCard";
import LegislativeUpdates from "../components/LegislativeUpdates";

import {
  type Cat,
  type ContentType,
  type FeqhType,
  type FeqhMadhab,
  type PrecMode,
  type DocSubType,
  CONTENT_TYPES,
  PLACEHOLDERS,
  PLACEHOLDERS_EN,
  MAIN_CATEGORIES,
  OTHER_CATEGORIES,
  matchesFeqhCategory,
  LAW_DOC_TYPES,
} from "@/constants/lawsLibraryData";

import { LibraryHero } from "../components/LibraryHero";
import { AiTabContent } from "../components/AiTabContent";
import { PrecedentsTabContent } from "../components/PrecedentsTabContent";
import { OrdersTabContent } from "../components/OrdersTabContent";
import { LawsTabContent } from "../components/LawsTabContent";
import { FeqhTabContent } from "../components/FeqhTabContent";
import { ISSUER_MAP } from "../components/ListItems";
import { ResultsSkeleton } from "../components/ResultsSkeleton";
import { HighlightProvider } from "@/components/search/MultiColorHighlight";
import { readSeparateDocuments } from "@/lib/library/separateDocuments";
import {
  type LawFacets,
  SECTION_30,
  countLaws,
  docTypesFor,
  lawsFilterKey,
  lawsFilterParams,
  toSectionCode,
  toTaxonomyId,
} from "../lawsIndexFacets";
import {
  type SearchCountsInfo,
  type SearchSection,
  EMPTY_SEARCH_COUNTS,
  SEARCH_DEPTH_CAP_NOTICE,
  SEARCH_MAX_DEPTH,
  SEARCH_PAGE_SIZE,
  SEARCH_SECTIONS,
  CATEGORY_SEARCH_SECTIONS,
  SECTION_DEGRADED_NOTICE,
  SEARCH_SECTION_LABELS_AR,
  appendSearchRows,
  formatArabicNumber,
  formatCountAr,
  lawMatchesBadge,
  lawsLoadMoreLabel,
  readSearchCounts,
  searchPagingState,
  sectionCountDisplay,
  totalCountDisplay,
  viewAllLabel,
} from "../searchCounts";

/**
 * A single-section search's paging: the request that produced page 1 (same
 * query + filters for every later page) and the last page loaded. `requestId`
 * ties it to one search; a newer search makes it stale.
 */
interface SearchPaging {
  requestId: number;
  request: { query: string; section: SearchSection; filters: Record<string, string> };
  page: number;
  loadingMore: boolean;
  error: string | null;
  /** The API answered a page with no rows, or refused one as too deep. */
  ended: boolean;
  capped: boolean;
  /** The API returns `lawTitleHits`: counts.laws then includes the title hits. */
  lawCountIncludesTitleHits: boolean;
}

// Keep these request values aligned with POST /api/library/search's
// ARTICLE_SEARCH_STATUSES. They describe an article, never the parent law.
const ARTICLE_STATUS_FILTER_OPTIONS = [
  { value: "active", ar: "سارية", en: "Active" },
  { value: "amended", ar: "معدلة", en: "Amended" },
  { value: "repealed", ar: "ملغاة", en: "Repealed" },
  { value: "suspended", ar: "موقوفة", en: "Suspended" },
  { value: "added", ar: "مضافة", en: "Added" },
  { value: "merged", ar: "مدمجة", en: "Merged" },
] as const;

type ArticleStatusFilter = (typeof ARTICLE_STATUS_FILTER_OPTIONS)[number]["value"];

// ─── Main Page ──────────────────────────────────────────────────────────────────
export default function LegalLibraryPage() {
  const { isRTL, isDark } = useTheme();
  const router = useRouter();
  // Owner note ٠٤: the result card whose «حفظ في مجلد» opened the folder modal.
  const [saveDoc, setSaveDoc] = useState<SaveToFolderDoc | null>(null);
  // Owner note ١٢-٣: «هل تقصد …؟» titles for a search that found nothing.
  const [titleSuggestions, setTitleSuggestions] = useState<TitleSuggestion[]>([]);
  const { isLoggedIn }    = useUser();

  // --- Database-backed state variables ---
  const [dbLaws, setDbLaws] = useState<any[]>([]);
  const [dbDecrees, setDbDecrees] = useState<any[]>([]);
  const [dbPrinciples, setDbPrinciples] = useState<any[]>([]);
  const [dbBooks, setDbBooks] = useState<any[]>([]);
  const [dbCollections, setDbCollections] = useState<any[]>([]);
  const [dbLoading, setDbLoading] = useState(true);

  // --- Pagination state per section ---
  const INIT_PAGE_SIZE = 50;
  const [pagination, setPagination] = useState<Record<string, { page: number; hasMore: boolean; total: number; loadingMore: boolean }>>({
    laws:        { page: 1, hasMore: false, total: 0, loadingMore: false },
    decrees:     { page: 1, hasMore: false, total: 0, loadingMore: false },
    principles:  { page: 1, hasMore: false, total: 0, loadingMore: false },
    books:       { page: 1, hasMore: false, total: 0, loadingMore: false },
    collections: { page: 1, hasMore: false, total: 0, loadingMore: false },
  });

  // --- Laws index facets + server-side filters (LIB-03) ---
  // Chip counts come from /api/library/facets (the whole table), not from the
  // pages already loaded; null = not known yet / failed, so no badge is shown
  // rather than a false 0.
  const [lawFacets, setLawFacets] = useState<LawFacets | null>(null);
  const [lawsLoading, setLawsLoading] = useState(false);
  const [lawsError, setLawsError] = useState<string | null>(null);
  // Which (section, doc type) the laws in dbLaws were fetched for; a response
  // for any other key is stale and dropped.
  const lawsKeyRef = useRef<string | null>(null);
  const lawsRequestIdRef = useRef(0);

  // --- Server-side search results (override filtered* when search is active) ---
  const [searchResults, setSearchResults] = useState<Record<string, any[]> | null>(null);
  // Counts per the SEARCH COUNTS CONTRACT: exact / «أكثر من ١٬٠٠٠» / degraded.
  const [searchCounts, setSearchCounts] = useState<SearchCountsInfo>(EMPTY_SEARCH_COUNTS);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [articleStatusFilter, setArticleStatusFilter] = useState<ArticleStatusFilter | "">("");
  const [articleStatusFilterNotice, setArticleStatusFilterNotice] = useState("");
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef(0);
  // Load-more for a single-section search (limit 50, `page` up to the API's
  // SEARCH_MAX_DEPTH). null = section=all, or no search result yet.
  const [searchPaging, setSearchPaging] = useState<SearchPaging | null>(null);
  const loadMoreAbortRef = useRef<AbortController | null>(null);

  // — Core filters —
  const [search,         setSearch]         = useState("");
  const [showSuggest,    setShowSuggest]    = useState(false);
  const [activeCat,      setActiveCat]      = useState<Cat>("all");
  const [activeType,     setActiveType]     = useState<ContentType>("all");
  const [selectedHashtag, setSelectedHashtag] = useState<string | null>(null);
  const [otherMenuOpen,  setOtherMenuOpen]  = useState(false);
  const [showPaywall,    setShowPaywall]    = useState(false);
  // T28-22: /api/library/init withholds each law's issuing instrument and
  // issue date from a non-subscriber and says so with a top-level flag; the
  // cards then show one locked row instead of those two lines.
  const [officialMetaLocked, setOfficialMetaLocked] = useState(false);
  // The same response's `viewer.hasFullAccess`: a Pro+ tier, an active
  // library grant, or an admin. The tabs lock a card on it, so a library
  // subscriber is not shown locks by the client's tier-only gate.
  const [viewerHasFullAccess, setViewerHasFullAccess] = useState(false);
  // File 03 L3 (batch l12) / owner Q172 (ب) (batch l13): /api/library/init's display.childNameForm.
  const [childNameForm, setChildNameForm] = useState<SubNameForm>("auto");

  // — Feqh filters —
  const [feqhType,    setFeqhType]    = useState<FeqhType>("all");
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [feqhMadhab,  setFeqhMadhab]  = useState<FeqhMadhab>("all"); // reserved — Madhab filter UI coming soon
  const [feqhSubCat,  setFeqhSubCat]  = useState<string>("all");

  // — Precedents dual-filter —
  const [precMode,       setPrecMode]       = useState<PrecMode>("all");
  const [precSource,     setPrecSource]     = useState<PrincipleSourceId>("all");
  const [precTrack,      setPrecTrack]      = useState<"all" | "ordinary" | "admin" | "semi">("all");
  const [orderIssuer,    setOrderIssuer]    = useState<string>("all");

  const [precPage,       setPrecPage]       = useState(1);
  const [precSort,       setPrecSort]       = useState<"relevance" | "year-desc" | "year-asc" | "date-desc">("relevance");
  const [docSubType,     setDocSubType]     = useState<DocSubType>("all");
  const [showAdvSearch,  setShowAdvSearch]  = useState(false);
  const [mounted,        setMounted]        = useState(false);
  const [layoutMode,     setLayoutMode]     = useState<"grid" | "list">("grid");
  const [showSidebars,   setShowSidebars]   = useState(true);
  const [libraryMode,    setLibraryMode]    = useState<"library" | "ai">("library");

  // Tell the global floating buttons (WhatsApp/report/draft FABs from the
  // root layout) to hide themselves while the AI tab fills the screen.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("nzamy-ai-mode", { detail: { active: libraryMode === "ai" } }));
    return () => { window.dispatchEvent(new CustomEvent("nzamy-ai-mode", { detail: { active: false } })); };
  }, [libraryMode]);

  // — API-backed autocomplete state —
  // null = no API answer (demo mode / request failed): the dropdown then counts
  // the local lists. Otherwise exact / «أكثر من ١٬٠٠٠» / degraded per section.
  const [autocompleteCounts, setAutocompleteCounts] = useState<SearchCountsInfo | null>(null);
  const [autocompleteMatches, setAutocompleteMatches] = useState<InstantItem[]>([]);
  const autocompleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only the newest autocomplete request may write state: an older, slower
  // response for a previous query is aborted or dropped.
  const autocompleteAbortRef = useRef<AbortController | null>(null);
  const autocompleteRequestIdRef = useRef(0);

  // Debounced autocomplete API call
  const fetchAutocomplete = useCallback(async (q: string) => {
    const requestId = autocompleteRequestIdRef.current + 1;
    autocompleteRequestIdRef.current = requestId;
    autocompleteAbortRef.current?.abort();
    autocompleteAbortRef.current = null;
    if (q.length < 2) {
      setAutocompleteCounts(null);
      setAutocompleteMatches([]);
      return;
    }
    const controller = new AbortController();
    autocompleteAbortRef.current = controller;
    // A failed autocomplete (503 carries counts of null) reads as every
    // section degraded in supabase mode — never as the ≤50 local rows.
    const unavailable = isSupabaseMode ? readSearchCounts({ counts: { laws: null, precedents: null, orders: null, feqh: null } }) : null;
    try {
      const res = await fetch(`/api/library/autocomplete?q=${encodeURIComponent(q)}`, { signal: controller.signal });
      if (!res.ok) {
        const failed = await res.json().catch(() => null);
        if (requestId !== autocompleteRequestIdRef.current) return;
        // The previous query's suggestions must not sit under this one's notice.
        setAutocompleteMatches([]);
        setAutocompleteCounts(failed?.counts ? readSearchCounts(failed) : unavailable);
      }
      if (res.ok) {
        const data = await res.json();
        if (requestId !== autocompleteRequestIdRef.current) return;
        setAutocompleteCounts(data?.counts ? readSearchCounts(data) : unavailable);
        // Owner note ١٢-٢: badge + distinctive name + the document's link
        // (instantBox.ts); a locked principle arrives with no snippet.
        const matches = instantBoxItems(data.topMatches || [], q).map((m) => ({
          ...m,
          label: stripMarkdownMarks(m.label),
          core: stripMarkdownMarks(m.core),
          snippet: stripMarkdownMarks(m.snippet),
        }));
        setAutocompleteMatches(matches);
      }
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError" || requestId !== autocompleteRequestIdRef.current) return;
      console.error("[Autocomplete] fetch error:", e);
      setAutocompleteMatches([]);
      setAutocompleteCounts(unavailable);
    }
  }, [isRTL]);

  // Debounced server-side search
  const fetchSearchResults = useCallback(async (q: string, type: ContentType, cat: string) => {
    if (q.trim().length < 2) {
      searchRequestIdRef.current += 1;
      searchAbortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
      searchAbortRef.current = null;
      setSearchResults(null);
      setSearchPaging(null);
      setSearchCounts(EMPTY_SEARCH_COUNTS);
      setSearchError(null);
      setSearchLoading(false);
      return;
    }
    // Category is a laws/orders API filter. Keep a persisted or stale category
    // from silently widening a precedents or feqh text search. On «الكل»
    // (owner note ١٢-د) the API runs laws and orders only for a category.
    const section = type === 'all' ? 'all' : type;
    if (cat !== 'all' && section !== 'laws' && section !== 'orders' && section !== 'all') {
      searchRequestIdRef.current += 1;
      searchAbortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
      searchAbortRef.current = null;
      setSearchResults(null);
      setSearchPaging(null);
      setSearchCounts(EMPTY_SEARCH_COUNTS);
      setSearchLoading(false);
      setSearchError(isRTL
        ? "مرشح التصنيف يطبّق على الأنظمة والأوامر فقط؛ لم يُنفذ البحث."
        : "The category filter applies only to laws and orders; the search was not sent.");
      return;
    }

    const requestId = searchRequestIdRef.current + 1;
    searchRequestIdRef.current = requestId;
    searchAbortRef.current?.abort();
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearchError(null);
    setSearchLoading(true);
    try {
      const filters: Record<string, string> = {};
      // The DB stores the bare code ('06'); the chips carry 'SA-06' (LIB-02).
      if (cat !== 'all') filters.category = toSectionCode(cat) ?? cat;
      if (section === 'precedents' && precTrack !== 'all') filters.track = precTrack;
      if (section === 'precedents' && precSource !== 'all') filters.source = precSource;
      if (section === 'orders' && orderIssuer !== 'all') filters.issuer = orderIssuer;
      if (section === 'laws' && articleStatusFilter) filters.status = articleStatusFilter;

      const res = await fetch('/api/library/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ query: q.trim(), section, filters, limit: SEARCH_PAGE_SIZE }),
      });
      if (!res.ok) {
        if (requestId === searchRequestIdRef.current) {
          setSearchResults(null);
          setSearchPaging(null);
          setSearchCounts(EMPTY_SEARCH_COUNTS);
          setSearchError(isRTL
            ? `تعذر تنفيذ البحث (HTTP ${res.status}). لم تُعرض نتائج بديلة.`
            : `Search failed (HTTP ${res.status}). No fallback results were shown.`);
        }
        return;
      }
      const data = await res.json();
      if (requestId !== searchRequestIdRef.current) return;
      // Group results by section if 'all', otherwise use flat results
      if (section === 'all') {
        const grouped: Record<string, any[]> = { laws: [], precedents: [], orders: [], feqh: [] };
        (data.results || []).forEach((r: any) => {
          if (grouped[r.section]) grouped[r.section].push(r);
        });
        setSearchResults(grouped);
        setSearchPaging(null);
      } else {
        setSearchResults({ [section]: data.results || [] });
        // Later pages repeat this exact query and these filters.
        setSearchPaging({
          requestId,
          request: { query: q.trim(), section: section as SearchSection, filters },
          page: 1,
          loadingMore: false,
          error: null,
          ended: false,
          capped: false,
          lawCountIncludesTitleHits: typeof data?.lawTitleHits === 'number',
        });
      }
      // Only the requested section(s) count; a section the API names in
      // `degraded` failed, it did not match nothing.
      // «الكل» + a category searched laws and orders only: the other two
      // sections are not counted (not «0», not degraded).
      setSearchCounts(readSearchCounts(data, section === 'all'
        ? (cat !== 'all' ? CATEGORY_SEARCH_SECTIONS : SEARCH_SECTIONS)
        : [section as SearchSection]));
    } catch (e) {
      if ((e as { name?: string }).name !== 'AbortError') {
        console.error('[Search] API error:', e);
        if (requestId === searchRequestIdRef.current) {
          setSearchResults(null);
          setSearchPaging(null);
          setSearchCounts(EMPTY_SEARCH_COUNTS);
          setSearchError(isRTL
            ? "تعذر تنفيذ البحث بسبب خطأ في الاتصال. لم تُعرض نتائج بديلة."
            : "Search failed because of a connection error. No fallback results were shown.");
        }
      }
    } finally {
      if (requestId === searchRequestIdRef.current) setSearchLoading(false);
    }
  }, [precTrack, precSource, orderIssuer, articleStatusFilter, isRTL]);

  // Trigger autocomplete + search with 300ms debounce
  useEffect(() => {
    if (autocompleteTimerRef.current) clearTimeout(autocompleteTimerRef.current);
    autocompleteTimerRef.current = setTimeout(() => {
      fetchAutocomplete(search);
    }, 300);

    // Debounced server-side search
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (search.trim().length >= 2) {
      searchRequestIdRef.current += 1;
      searchAbortRef.current?.abort();
      loadMoreAbortRef.current?.abort();
      searchAbortRef.current = null;
      setSearchResults(null);
      setSearchPaging(null);
      setSearchCounts(EMPTY_SEARCH_COUNTS);
      setSearchError(null);
      setSearchLoading(true);
    } else {
      setSearchError(null);
      setSearchLoading(false);
    }
    searchTimerRef.current = setTimeout(() => {
      fetchSearchResults(search, activeType, activeCat);
    }, 300);

    return () => {
      if (autocompleteTimerRef.current) clearTimeout(autocompleteTimerRef.current);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [search, activeType, activeCat, fetchAutocomplete, fetchSearchResults]);

  useEffect(() => () => {
    searchAbortRef.current?.abort();
    loadMoreAbortRef.current?.abort();
    autocompleteAbortRef.current?.abort();
  }, []);

  // Owner package 25-Nov §2.2 (batch l16, B-06): «بحث» and Enter run the search
  // at once — the pending 300 ms timers are dropped first (or they would send a
  // second request), and the suggestions close so the results are in view.
  const submitSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (autocompleteTimerRef.current) clearTimeout(autocompleteTimerRef.current);
    autocompleteAbortRef.current?.abort();
    setShowSuggest(false);
    void fetchSearchResults(search, activeType, activeCat);
  };

  // Next page of a single-section search. Keeps the loaded rows on failure
  // (an inline notice + retry), and drops a response once a newer search
  // started. searchPagingState never asks for a page past an exact count.
  const loadMoreSearchResults = async () => {
    const paging = searchPaging;
    const requestId = searchRequestIdRef.current;
    if (!paging || paging.loadingMore || paging.requestId !== requestId) return;
    const section = paging.request.section;
    const nextPage = paging.page + 1;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;
    const update = (patch: Partial<SearchPaging>) =>
      setSearchPaging(p => (p && p.requestId === requestId ? { ...p, ...patch } : p));
    update({ loadingMore: true, error: null });
    try {
      const res = await fetch('/api/library/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ ...paging.request, limit: SEARCH_PAGE_SIZE, page: nextPage }),
      });
      const data = await res.json().catch(() => null);
      if (requestId !== searchRequestIdRef.current) return;
      if (!res.ok) {
        if (res.status === 400 && data?.code === 'page_too_deep') {
          update({ loadingMore: false, capped: true });
          return;
        }
        update({ loadingMore: false, error: `تعذّر تحميل المزيد من النتائج (HTTP ${res.status}). النتائج المعروضة باقية — أعد المحاولة.` });
        return;
      }
      const rows: unknown[] = Array.isArray(data?.results) ? data.results.filter((r: { section?: unknown } | null) => r?.section === section) : [];
      setSearchResults(prev => (prev ? { ...prev, [section]: appendSearchRows<unknown>(prev[section] ?? [], rows) } : prev));
      // A later page can only sharpen the count (a short page proves it exact).
      const pageCounts = readSearchCounts(data, [section]);
      if (pageCounts.degraded.length === 0 && pageCounts.exact[section] && pageCounts.counts[section] !== null) {
        setSearchCounts(pageCounts);
      }
      update({ page: nextPage, loadingMore: false, error: null, ended: rows.length === 0 });
    } catch (e) {
      if ((e as { name?: string }).name === 'AbortError' || requestId !== searchRequestIdRef.current) return;
      console.error('[Search] load-more error:', e);
      update({ loadingMore: false, error: "تعذّر تحميل المزيد من النتائج بسبب خطأ في الاتصال. النتائج المعروضة باقية — أعد المحاولة." });
    }
  };

  const isLoadedRef = useRef(false);

  // Reset page index on filter/search changes
  useEffect(() => {
    if (isLoadedRef.current) {
      setPrecPage(1);
    }
  }, [search, activeType, activeCat, precSource, precTrack, precSort, docSubType]);

  // — Rotating placeholder —
  const [phIdx, setPhIdx] = useState(0);
  const phList = (isRTL ? PLACEHOLDERS : PLACEHOLDERS_EN)[activeType];
  useEffect(() => { setPhIdx(0); }, [activeType]);
  useEffect(() => {
    const t = setInterval(() => setPhIdx(i => (i + 1) % phList.length), 3000);
    return () => clearInterval(t);
  }, [phList]);

  useEffect(() => {
    setSelectedHashtag(null);
  }, [activeType, activeCat]);
  // Load state from sessionStorage after component is mounted on the client
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedSearch = sessionStorage.getItem("nzamy_search_search");
      if (savedSearch !== null) setSearch(savedSearch);
      
      const savedActiveCat = sessionStorage.getItem("nzamy_search_activeCat");
      if (savedActiveCat !== null) setActiveCat(savedActiveCat as any);
      
      const savedActiveType = sessionStorage.getItem("nzamy_search_activeType");
      if (savedActiveType !== null) setActiveType(savedActiveType as any);
      // A-51: a link that names a section («/laws?tab=precedents», from the
      // consultations page and the precedents hub) opens it; it wins over the
      // saved tab. An unknown value is ignored.
      const tabParam = new URLSearchParams(window.location.search).get("tab");
      if (tabParam && CONTENT_TYPES.some((t) => t.id === tabParam)) setActiveType(tabParam as ContentType);
      
      const savedLayoutMode = sessionStorage.getItem("nzamy_search_layoutMode");
      if (savedLayoutMode !== null) setLayoutMode(savedLayoutMode as any);
      
      const savedFeqhType = sessionStorage.getItem("nzamy_search_feqhType");
      if (savedFeqhType !== null) setFeqhType(savedFeqhType as any);
      
      const savedFeqhSubCat = sessionStorage.getItem("nzamy_search_feqhSubCat");
      if (savedFeqhSubCat !== null) setFeqhSubCat(savedFeqhSubCat);
      
      const savedPrecMode = sessionStorage.getItem("nzamy_search_precMode");
      if (savedPrecMode !== null) setPrecMode(savedPrecMode as any);
      
      const savedPrecSource = sessionStorage.getItem("nzamy_search_precSource");
      if (savedPrecSource !== null) setPrecSource(savedPrecSource as any);
      
      const savedPrecTrack = sessionStorage.getItem("nzamy_search_precTrack");
      if (savedPrecTrack !== null) setPrecTrack(savedPrecTrack as any);
      
      const savedOrderIssuer = sessionStorage.getItem("nzamy_search_orderIssuer");
      if (savedOrderIssuer !== null) setOrderIssuer(savedOrderIssuer);
      
      const savedPrecPage = sessionStorage.getItem("nzamy_search_precPage");
      if (savedPrecPage !== null) {
        const p = parseInt(savedPrecPage);
        if (!isNaN(p)) setPrecPage(p);
      }
      
      const savedPrecSort = sessionStorage.getItem("nzamy_search_precSort");
      if (savedPrecSort !== null) setPrecSort(savedPrecSort as any);

      const savedDocSubType = sessionStorage.getItem("nzamy_search_docSubType");
      if (savedDocSubType !== null) setDocSubType(savedDocSubType as any);

      const savedShowSidebars = sessionStorage.getItem("nzamy_search_showSidebars");
      if (savedShowSidebars !== null) setShowSidebars(savedShowSidebars === "true");

      isLoadedRef.current = true;
    }
    fetch(`/api/library/init?limit=${INIT_PAGE_SIZE}&page=1`)
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load library data");
        return r.json();
      })
      .then((data) => {
        // New paginated response shape: { data: [...], total, hasMore }
        // The combined first load carries the UNFILTERED laws page. If a
        // filtered laws read has already started (a restored chip), it owns
        // dbLaws and pagination.laws; this response must not overwrite it.
        const lawsOwnedByFilter = lawsRequestIdRef.current !== 0;
        setOfficialMetaLocked(data?.officialMetaLocked === true);
        setViewerHasFullAccess(data?.viewer?.hasFullAccess === true);
        setChildNameForm(subNameFormOf(data?.display?.childNameForm));
        if (!lawsOwnedByFilter) {
          setDbLaws(data.laws?.data || []);
          lawsKeyRef.current = lawsFilterKey("all", "all");
          setLawsError(data.laws?.degraded ? "تعذّر تحميل الأنظمة. أعد تحميل الصفحة." : null);
        }
        setDbDecrees(data.decrees?.data || data.decrees || []);
        setDbPrinciples(data.principles?.data || data.principles || []);
        setDbBooks(data.books?.data || data.books || []);
        setDbCollections(data.collections?.data || data.collections || []);
        // Update pagination metadata
        setPagination(prev => ({
          laws:        lawsOwnedByFilter ? prev.laws : { page: 1, hasMore: data.laws?.hasMore ?? false, total: data.laws?.total ?? 0, loadingMore: false },
          decrees:     { page: 1, hasMore: data.decrees?.hasMore ?? false, total: data.decrees?.total ?? 0, loadingMore: false },
          principles:  { page: 1, hasMore: data.principles?.hasMore ?? false, total: data.principles?.total ?? 0, loadingMore: false },
          books:       { page: 1, hasMore: data.books?.hasMore ?? false, total: data.books?.total ?? 0, loadingMore: false },
          collections: { page: 1, hasMore: data.collections?.hasMore ?? false, total: data.collections?.total ?? 0, loadingMore: false },
        }));
        setDbLoading(false);
        // T28-24: the fiqh tab groups volumes into one card per series
        // (FeqhTabContent → bookVolumes.ts). Grouping a 50-row first page
        // splits a 31-volume series and opens it at the wrong volume, so the
        // whole books list (185 rows, 2026-09-28) is read once in the
        // background. Page arithmetic stays on INIT_PAGE_SIZE for loadMore.
        if (data.books?.hasMore) {
          const BOOKS_FULL = 200;
          fetch(`/api/library/init?limit=${BOOKS_FULL}&page=1&section=books`)
            .then((r) => (r.ok ? r.json() : null))
            .then((all) => {
              const rows = all?.books?.data;
              if (!Array.isArray(rows)) return;
              setDbBooks(rows);
              setPagination(prev => ({
                ...prev,
                books: {
                  page: Math.ceil(rows.length / INIT_PAGE_SIZE),
                  hasMore: all.books?.hasMore ?? false,
                  total: all.books?.total ?? prev.books.total,
                  loadingMore: false,
                },
              }));
            })
            .catch((e) => console.error("[Books] full list fetch error:", e));
        }
      })
      .catch((e) => {
        console.error("Library initialization failed:", e);
        setDbLoading(false);
      });
    fetch("/api/library/facets")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data?.laws) setLawFacets(data.laws as LawFacets); })
      .catch((e) => console.error("[Facets] fetch error:", e));
    setMounted(true);
  }, []);

  // ── Laws: filter on the server (LIB-03) ─────────────────────────────────────
  // A chip or doc-type pick reloads page 1 of the laws list for that filter
  // from /api/library/init, so a section's laws are all reachable instead of
  // only the ones already in the browser. Waits for the first load so the
  // unfiltered page cannot land on top of a filtered one.
  const fetchLawsPage = useCallback(async (sectionId: string, docType: string, page: number) => {
    const key = lawsFilterKey(sectionId, docType);
    const requestId = ++lawsRequestIdRef.current;
    const params = new URLSearchParams({
      limit: String(INIT_PAGE_SIZE),
      page: String(page),
      section: "laws",
      ...lawsFilterParams(sectionId, docType),
    });
    const res = await fetch(`/api/library/init?${params.toString()}`);
    const body = res.ok ? await res.json() : null;
    // The lock is per viewer, not per filter, so any successful page may set it.
    if (body && typeof body === "object") {
      setOfficialMetaLocked(body.officialMetaLocked === true);
      setViewerHasFullAccess(body.viewer?.hasFullAccess === true);
    }
    const stale = requestId !== lawsRequestIdRef.current || (page > 1 && key !== lawsKeyRef.current);
    const laws = body?.laws;
    const ok = !!laws && !laws.degraded && Array.isArray(laws.data);
    return { key, stale, ok, laws };
  }, []);

  useEffect(() => {
    if (!mounted || dbLoading) return;
    const key = lawsFilterKey(activeCat, docSubType);
    if (key === lawsKeyRef.current) return;
    lawsKeyRef.current = key;
    setLawsLoading(true);
    setLawsError(null);
    fetchLawsPage(activeCat, docSubType, 1)
      .then(({ stale, ok, laws }) => {
        if (stale) return;
        if (!ok) {
          setDbLaws([]);
          setPagination(prev => ({ ...prev, laws: { page: 1, hasMore: false, total: 0, loadingMore: false } }));
          setLawsError("تعذّر تحميل الأنظمة لهذا التصنيف. حاول مرة أخرى.");
        } else {
          setDbLaws(laws.data);
          setPagination(prev => ({ ...prev, laws: { page: 1, hasMore: laws.hasMore ?? false, total: laws.total ?? 0, loadingMore: false } }));
        }
        setLawsLoading(false);
      })
      .catch((e) => {
        console.error("[Laws filter] fetch error:", e);
        if (lawsKeyRef.current !== key) return;
        // Drop the previous filter's rows too, or its load-more would append
        // this filter's page 2 onto them.
        setDbLaws([]);
        setPagination(prev => ({ ...prev, laws: { page: 1, hasMore: false, total: 0, loadingMore: false } }));
        setLawsError("تعذّر تحميل الأنظمة لهذا التصنيف. حاول مرة أخرى.");
        setLawsLoading(false);
      });
  }, [mounted, dbLoading, activeCat, docSubType, fetchLawsPage]);

  // Save state to sessionStorage when any search/filter state changes
  useEffect(() => {
    if (mounted && typeof window !== "undefined") {
      sessionStorage.setItem("nzamy_search_search", search);
      sessionStorage.setItem("nzamy_search_activeCat", activeCat);
      sessionStorage.setItem("nzamy_search_activeType", activeType);
      sessionStorage.setItem("nzamy_search_layoutMode", layoutMode);
      sessionStorage.setItem("nzamy_search_feqhType", feqhType);
      sessionStorage.setItem("nzamy_search_feqhSubCat", feqhSubCat);
      sessionStorage.setItem("nzamy_search_precMode", precMode);
      sessionStorage.setItem("nzamy_search_precSource", precSource);
      sessionStorage.setItem("nzamy_search_precTrack", precTrack);
      sessionStorage.setItem("nzamy_search_orderIssuer", orderIssuer);
      sessionStorage.setItem("nzamy_search_precPage", precPage.toString());
      sessionStorage.setItem("nzamy_search_precSort", precSort);
      sessionStorage.setItem("nzamy_search_docSubType", docSubType);
      sessionStorage.setItem("nzamy_search_showSidebars", showSidebars.toString());
    }
  }, [
    mounted,
    search,
    activeCat,
    activeType,
    layoutMode,
    feqhType,
    feqhSubCat,
    precMode,
    precSource,
    precTrack,
    orderIssuer,
    precPage,
    precSort,
    docSubType,
    showSidebars
  ]);
  const isSearchActive = search.trim().length >= 2;
  const isArticleStatusFilterInScope = activeType === "laws" && search.trim().length >= 2;

  // A status filter must never survive outside a law-text search invisibly.
  useEffect(() => {
    if (isArticleStatusFilterInScope || !articleStatusFilter) return;
    setArticleStatusFilter("");
    setArticleStatusFilterNotice(isRTL
      ? "أزيل مرشح حالة المادة لأن البحث لم يعد مقتصرًا على الأنظمة."
      : "The article-status filter was cleared because the search is no longer limited to laws.");
  }, [isArticleStatusFilterInScope, articleStatusFilter, isRTL]);

  // Owner note ١٢-٣: a settled search with no result anywhere (no section
  // failed) asks /api/library/search/suggest for the closest titles —
  // «هل تقصد …؟». Missing function / any failure → [] and the plain «لا نتائج».
  const searchFoundNothing = isSearchActive && !searchLoading && !searchError && !!searchResults
    && searchCounts.degraded.length === 0 && totalCountDisplay(searchCounts).value === 0;
  useEffect(() => {
    setTitleSuggestions([]);
    if (!searchFoundNothing || !isSupabaseMode) return;
    const controller = new AbortController();
    fetch(`/api/library/search/suggest?q=${encodeURIComponent(search.trim())}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (controller.signal.aborted) return;
        setTitleSuggestions(Array.isArray(body?.suggestions) ? body.suggestions : []);
      })
      .catch(() => { /* aborted or offline: no suggestions */ });
    return () => controller.abort();
  }, [searchFoundNothing, search]);

  if (!mounted) return null;

  // ─── Load More function for pagination ──────────────────────────────────────

  const loadMore = async (sectionKey: string) => {
    const sectionMap: Record<string, { setter: (fn: (prev: any[]) => any[]) => void; dbKey: string }> = {
      laws:        { setter: setDbLaws, dbKey: 'laws' },
      decrees:     { setter: setDbDecrees, dbKey: 'decrees' },
      principles:  { setter: setDbPrinciples, dbKey: 'principles' },
      books:       { setter: setDbBooks, dbKey: 'books' },
      collections: { setter: setDbCollections, dbKey: 'collections' },
    };
    const sec = sectionMap[sectionKey];
    if (!sec || !pagination[sectionKey]?.hasMore || pagination[sectionKey]?.loadingMore) return;

    const nextPage = pagination[sectionKey].page + 1;
    setPagination(prev => ({
      ...prev,
      [sectionKey]: { ...prev[sectionKey], loadingMore: true },
    }));

    // Laws pages carry the active chip/doc-type filter; a page that resolves
    // after the filter changed belongs to the old list and is dropped.
    if (sectionKey === "laws") {
      try {
        const { stale, ok, laws } = await fetchLawsPage(activeCat, docSubType, nextPage);
        if (stale) return;
        if (ok) {
          setDbLaws(prev => [...prev, ...laws.data]);
          setPagination(prev => ({
            ...prev,
            laws: { page: nextPage, hasMore: laws.hasMore ?? false, total: laws.total ?? prev.laws.total, loadingMore: false },
          }));
        } else {
          setPagination(prev => ({ ...prev, laws: { ...prev.laws, loadingMore: false } }));
          setLawsError("تعذّر تحميل المزيد من الأنظمة. حاول مرة أخرى.");
        }
      } catch (e) {
        console.error("[LoadMore] laws error:", e);
        setPagination(prev => ({ ...prev, laws: { ...prev.laws, loadingMore: false } }));
      }
      return;
    }

    try {
      const res = await fetch(`/api/library/init?limit=${INIT_PAGE_SIZE}&page=${nextPage}&section=${sectionKey}`);
      if (res.ok) {
        const data = await res.json();
        const sectionData = data[sectionKey];
        if (sectionData?.data) {
          sec.setter((prev: any[]) => [...prev, ...sectionData.data]);
          setPagination(prev => ({
            ...prev,
            [sectionKey]: {
              page: nextPage,
              hasMore: sectionData.hasMore ?? false,
              total: sectionData.total ?? prev[sectionKey].total,
              loadingMore: false,
            },
          }));
        } else {
          setPagination(prev => ({
            ...prev,
            [sectionKey]: { ...prev[sectionKey], loadingMore: false, hasMore: false },
          }));
        }
      }
    } catch (e) {
      console.error(`[LoadMore] ${sectionKey} error:`, e);
      setPagination(prev => ({
        ...prev,
        [sectionKey]: { ...prev[sectionKey], loadingMore: false },
      }));
    }
  };

  const muted       = isDark ? "text-gray-400" : "text-gray-500";
  const q           = search.toLowerCase().trim();
  const nq          = normalizeSearch(q);

  // ─── Search autocomplete suggestions (API-backed with demo fallback) ────────
  const searchSuggestions = nq.length >= 2 ? (() => {
    // If API returned results, use them
    if (autocompleteMatches.length > 0) {
      return autocompleteMatches.slice(0, 6);
    }
    
    // Fallback (demo mode only): scan local demo data for basic matching.
    // In supabase mode the API autocomplete above is authoritative — no mock.
    if (isSupabaseMode) return [];
    const results: InstantItem[] = [];

    DEMO_PRINCIPLES.forEach(p => {
      if (catalogueMatches(q, [p.text, p.source]) && (activeType === "all" || activeType === "precedents")) {
        const label = stripMarkdownMarks(p.text).substring(0, 60) + "...";
        results.push({ label, core: label, badge: "مبدأ", type: "precedents", href: "", snippet: "", locked: false, id: String(p.id) });
      }
    });
    return results.slice(0, 6);
  })() : [];

  // Highlight utility (./highlightSearchHtml): its output goes to
  // dangerouslySetInnerHTML, so every slice is HTML-escaped there.

  // Helper to map principle sourceId to judicial track
  function matchesPrecTrack(sourceId: string, track: string): boolean {
    if (track === "all") return true;
    if (track === "ordinary") {
      return [
        "supreme", "supreme-general", "permanent-cmte", "sjc-general",
        "higher-judicial", "tamyeez", "appeal-courts", "specialized", "sjc"
      ].includes(sourceId);
    }
    if (track === "admin") {
      return ["admin-supreme", "admin-appeal", "admin-first"].includes(sourceId);
    }
    if (track === "semi") {
      return [
        "sama-cmte", "cma-cmte", "zatca-cmte", "commercial-paper",
        "labor-board", "prosecution"
      ].includes(sourceId);
    }
    return false;
  }

  // Helper to map precedent court to judicial track
  function matchesPrecedentTrack(court: string, track: string): boolean {
    if (track === "all") return true;
    const isBOG = court.includes("ديوان") || court.includes("إداري") || court.includes("إدارية");
    const isCommittee = (court.includes("لجنة") || court.includes("لجان") || court.includes("هيئة السوق") || court.includes("ساما") || court.includes("الزكاة") || court.includes("العمالية")) && !court.includes("الهيئة القضائية العليا") && !court.includes("الهيئة العامة") && !court.includes("المحكمة العليا");
    if (track === "ordinary") return !isBOG && !isCommittee;
    if (track === "admin") return isBOG;
    if (track === "semi") return isCommittee;
    return false;
  }

  // ─── Mapping Database Data to Frontend structures ───────────────────────────
  // ─── Helper: Classify law category from section_name or title ────────────────
  function classifyLawCategory(law: any): string {
    // 1. If section_code is already set and valid (e.g. "4" → "SA-04")
    if (law.section_code && law.section_code.trim()) {
      const code = law.section_code.trim();
      // Handle both "SA-04" format and bare "4" format
      if (code.startsWith("SA-")) return code;
      const num = parseInt(code);
      if (!isNaN(num)) return `SA-${String(num).padStart(2, "0")}`;
    }

    // 2. Map from section_name (Arabic category label)
    const sn = (law.section_name || "").trim();
    if (sn.includes("إجرائي") || sn.includes("قضائي") || sn.includes("القضاء")) return "SA-00";
    if (sn.includes("جنائي") || sn.includes("عقوبات")) return "SA-01";
    if (sn.includes("إداري") || sn.includes("خدمة مدنية")) return "SA-02";
    if (sn.includes("مدني") || sn.includes("أحوال شخصية")) return "SA-03";
    if (sn.includes("تجاري") || sn.includes("شركات")) return "SA-04";
    if (sn.includes("ملكية فكرية")) return "SA-05";
    if (sn.includes("عمل") || sn.includes("تأمينات")) return "SA-06";
    if (sn.includes("عقاري") || sn.includes("بناء") || sn.includes("مقاولات")) return "SA-07";
    if (sn.includes("مالي") || sn.includes("مصرفي")) return "SA-08";
    if (sn.includes("ضريبي") || sn.includes("زكو") || sn.includes("جمرك")) return "SA-09";

    // 3. Fallback: classify from title keywords
    const t = (law.title || "").trim();
    if (t.includes("القضاء") || t.includes("المرافعات") || t.includes("الإثبات") || t.includes("التنفيذ") || t.includes("المحاماة") || t.includes("التكاليف القضائية") || t.includes("التوثيق") || t.includes("المظالم") || t.includes("المصالحة") || t.includes("استئناف") || t.includes("التقاضي") || t.includes("خبرة") || t.includes("اعتراض") || t.includes("أعوان القضاء") || t.includes("تفتيش قضائي") || t.includes("تنفيذ") || t.includes("ترخيص") || t.includes("مكاتب المحاماة")) return "SA-00";
    if (t.includes("تجاري") || t.includes("المحاكم التجارية") || t.includes("شركات")) return "SA-04";
    if (t.includes("عمل") || t.includes("عمالي")) return "SA-06";
    if (t.includes("جنائي") || t.includes("عقوبات")) return "SA-01";
    if (t.includes("مدني") || t.includes("معاملات مدنية")) return "SA-03";

    return "SA-00"; // Most seeded laws are procedural/judicial
  }

  const lawsList = (dbLaws.length > 0
    ? dbLaws
        .filter((law: any) => law.title !== "EXTRACTION_MEMORY") // Filter out extraction artifacts
        .map((law: any) => ({
        id: law.slug,
        slug: law.slug,
        title: law.title,
        titleEn: law.title_en || "",
        desc: law.description || "",
        descEn: law.description_en || "",
        // N2.2: the موجز (library.laws.summary_brief), sent by /api/library/init
        // only to viewers the ٢٦٠ flag admits. This mapping is a whitelist.
        summaryBrief: stripMarkdownMarks(withoutLeadingHeadings(law.summary_brief)),
        free: law.free ?? true,
        locked: law.locked ?? false,
        progress: 100,
        articlesCount: law.total_articles || 0,
        chaptersCount: 0,
        lastUpdated: law.issue_date_hijri || "—",
        // Owner note ١٢-٦ / ٣١٧–٣١٨: the one public date, sent to every
        // viewer by /api/library/init («1448/01/08هـ», the date alone).
        latestUpdate: typeof law.latest_legislative_update === "string" ? law.latest_legislative_update : "",
        cat: classifyLawCategory(law),
        type: "laws",
        subType: "basic",
        hasMerged: law.has_merged_regulation === true,
        // Owner 2026-11-07: «يشتمل على: A • B» under the title — the names
        // /api/library/init sends (merged_regulation_names, cleaned per tier;
        // absent before migration 20261107_10 → no line).
        mergedNames: Array.isArray(law.merged_regulation_names)
          ? law.merged_regulation_names.filter((n: unknown): n is string => typeof n === "string" && n.trim() !== "")
          : [],
        // Library agent §1.8 (l10): documents whose parent_law_id names this law
        // (/api/library/init; absent at 0). This mapping is a whitelist.
        subLegislationCount: typeof law.sub_legislation_count === "number" ? law.sub_legislation_count : 0,
        // File 03 L3 (batch l12): their first titles, and the name form the
        // admin setting names (owner Q172 (ب), batch l13: automatic by default).
        subLegislationTitles: Array.isArray(law.sub_legislation_titles)
          ? law.sub_legislation_titles.filter((n: unknown): n is string => typeof n === "string" && n.trim() !== "")
          : [],
        // Owner v10 (R29 Q5): the names among these that are files of their own.
        separateDocuments: readSeparateDocuments(law.separate_documents),
        childNameForm,
        sub_types: law.has_merged_regulation ? ["لائحة تنفيذية"] : [],
        // The row's own type: only 593 of 5,901 are «نظام» (LIB-03).
        doc_type: law.type || "",
        issuing_instrument: law.issuing_instrument || "",
        // The law's own status (T28-23): 617 of 5,899 are «repealed» and get
        // the red card. This mapping is a whitelist — it used to drop it.
        status: law.status || "",
        // Decision ١٦٠: the open card shows a law's keywords. library.laws has
        // no keyword column yet and /api/library/init sends none, so this is
        // [] until the API carries `keywords` (text[]).
        keywords: Array.isArray(law.keywords) ? law.keywords : [],
        // §2.4-1: the law that replaced a repealed one ({slug, title}) — the
        // card links it next to «ملغى». /api/library/init sends it only when
        // a newer law names this one in supersedes_law_slug.
        replacedBy: law.replaced_by && typeof law.replaced_by.slug === "string" && law.replaced_by.slug
          ? { slug: law.replaced_by.slug, title: typeof law.replaced_by.title === "string" ? law.replaced_by.title : "" }
          : null,
      }))
    : []) as any[]; // honest empty state — no fabricated laws in prod (mirrors the gated DEMO_* lists)

  const ordersList = (dbDecrees.length > 0
    ? dbDecrees.map((d: any) => ({
        id: String(d.id),
        title: d.title,
        // A decree with no type is not a circular. With 21 instrument types now
        // in the taxonomy, defaulting to one of them asserts a legal
        // characterisation the source never made (rule ق-2); "unknown" renders
        // through ORDER_TYPE_FALLBACK as «غير محدد».
        type: d.type || "unknown",
        issuer: d.issuer || "—",
        // Owner ٤٢٤ / ٣٨٠: '' for a non-subscriber (the API masks them); the
        // cards hide a blank number or date instead of printing «—».
        ref: d.ref || "",
        date: d.date || "",
        // Owner ٢٦٣: the short موجز, else the source's `summary`.
        summary: stripMarkdownMarks(d.summary_brief || d.summary || d.title || ""),
        summary_brief: stripMarkdownMarks(d.summary_brief || d.summary),
        // decrees_circulars.category holds bare codes, padded or not ('02',
        // '8', '30'); comparing them raw against 'SA-NN' never matched (LIB-09).
        // No code → no category, not a guessed «التجاري».
        cat: toTaxonomyId(d.category) ?? "",
        hashtags: d.hashtags || []
      }))
    : (isSupabaseMode ? [] : DEMO_ORDERS)) as any[];

  const principlesList = (dbPrinciples.length > 0
    ? dbPrinciples.map((p: any) => ({
        id: String(p.id),
        sourceId: p.judicial_collections?.source_id || "supreme",
        // The card links to /precedents/<collection>#<principle>. Its own field,
        // not sourceId (that one drives the track/source filters).
        collectionId: p.judicial_collections?.id != null ? String(p.judicial_collections.id) : "",
        principleNum: realPrincipleNumber(p.principle_number) ?? undefined,
        source: p.issuing_body || p.judicial_collections?.court || "المحكمة العليا",
        // Badge and year from the row only (owner test 2026-09-28, T28-04):
        // the old fallbacks put «م ع» on every card and a made-up 1445هـ.
        srcAbbr: courtBadge(p.issuing_body || p.judicial_collections?.court),
        // Some rows carry raw Markdown marks (owner test 2026-10-01).
        text: stripMarkdownMarks(p.text),
        ref: p.decision_number || "—",
        year: p.year_hijri ? String(p.year_hijri) : "",
        subject: "civil" as any,
        // `judicial_collections.category` does not exist — see the table
        // definition in 20260626_legal_library_schema.sql. This read was always
        // undefined, so the value has always been the constant; it is written
        // as one now, and the phantom column is out of the init select where it
        // was making PostgREST reject the whole embed.
        cat: "SA-03"
      }))
    : (isSupabaseMode ? [] : DEMO_PRINCIPLES)) as any[];

  // NOTE: precedentsList is unified with principlesList to avoid duplication.
  // We use the DEMO_PRECEDENTS only when DB has no data at all.
  const precedentsList = (dbPrinciples.length > 0
    ? [] as any[] // DB principles are already shown in principlesList — no duplication
    : (isSupabaseMode ? [] : DEMO_PRECEDENTS)) as any[];

  const booksList = (dbBooks.length > 0
    ? dbBooks.map((b: any) => {
        let type = b.type || "sharia";
        let category = b.category || "";
        let categoryLabel = "";

        const title = b.title || "";
        
        // Auto-detect type and category based on title if empty
        if (title.includes("كشاف القناع") || title.includes("الشرح الكبير") || title.includes("الروض المربع") || title.includes("زاد المستقنع") || title.includes("المغني") || title.includes("المقنع")) {
          type = "sharia";
          if (title.includes("زاد المستقنع") || title.includes("أخصر المختصرات")) {
            category = "mutun";
            categoryLabel = isRTL ? "متون فقهية" : "Fiqh Texts";
          } else if (title.includes("المغني") || title.includes("الشرح الكبير")) {
            category = "encyclopedia";
            categoryLabel = isRTL ? "موسوعات وخلاف" : "Encyclopedias";
          } else {
            category = "sharuh";
            categoryLabel = isRTL ? "شروح وحواشي" : "Explanations";
          }
        } else if (title.includes("الوسيط") || title.includes("مصادر الحق") || title.includes("السنهوري")) {
          type = "comparative";
          category = "civil";
          categoryLabel = isRTL ? "مدني مقارن" : "Comparative Civil";
        } else if (title.includes("عقوبات") || title.includes("جنائي")) {
          type = "wadi";
          category = "criminal";
          categoryLabel = isRTL ? "جنائي" : "Criminal";
        } else if (title.includes("شركات") || title.includes("تجاري")) {
          type = "wadi";
          category = "corporate";
          categoryLabel = isRTL ? "تجاري" : "Commercial";
        } else {
          // Defaults if no keyword matches
          if (type === "sharia") {
            category = "sharuh";
            categoryLabel = isRTL ? "شروح وحواشي" : "Explanations";
          } else if (type === "comparative") {
            category = "civil";
            categoryLabel = isRTL ? "مدني مقارن" : "Comparative Civil";
          } else {
            category = "civil";
            categoryLabel = isRTL ? "مدني" : "Civil";
          }
        }

        return {
          id: String(b.id),
          slug: b.id,
          title: b.title,
          author: b.author || (title.includes("البهوتي") ? "منصور بن يونس البهوتي" : title.includes("ابن قدامة") ? "موفق الدين ابن قدامة" : "—"),
          type,
          category,
          categoryLabel,
          desc: stripMarkdownMarks(b.description),
          free: b.free ?? true,
          // No per-book reading progress is tracked; the constant 100 rendered
          // «نسبة التحصيل 100%» on every card (owner test 2026-09-28, T28-05).
          progress: 0,
          volCount: b.total_volumes || 1,
          // Owner ٢٦٢: the source's series and volume number (20261026_51),
          // when /api/library/init carries them — the card groups by them.
          seriesId: typeof b.series_id === "string" ? b.series_id : null,
          volumeNumber: typeof b.volume_number === "number" ? b.volume_number : null,
          lastUpdated: ""
        };
      })
    : (isSupabaseMode ? [] : DEMO_FEQH_BOOKS)) as any[];

  const getCatTotalCount = (catId: string, type: string) => {
    let lawsCount = 0;
    let precedentsCount = 0;
    let ordersCount = 0;
    let feqhCount = 0;

    // Laws are counted over the whole table (facets) once those are in; the
    // loaded-rows count is only the fallback while they load or if they fail.
    if (lawFacets) {
      lawsCount = countLaws(lawFacets, catId, docSubType);
    } else if (catId === "all") {
      lawsCount = lawsList.filter(s => docSubType === "all" || s.doc_type === docSubType || (s.sub_types && s.sub_types.includes(docSubType))).length;
    } else {
      lawsCount = lawsList.filter(s => s.cat === catId && (docSubType === "all" || s.doc_type === docSubType || (s.sub_types && s.sub_types.includes(docSubType)))).length;
    }

    if (catId === "all") {
      precedentsCount = precedentsList.length;
      ordersCount = ordersList.length;
      feqhCount = booksList.length;
    } else {
      precedentsCount = precedentsList.filter(s => s.cat === catId).length;
      ordersCount = ordersList.filter(s => s.cat === catId).length;
      feqhCount = booksList.filter(b => matchesFeqhCategory(b as any, catId)).length;
    }

    if (type === "laws")       return lawsCount;
    if (type === "precedents") return precedentsCount;
    if (type === "orders")     return ordersCount;
    if (type === "feqh")       return feqhCount;
    return lawsCount + precedentsCount + ordersCount + feqhCount;
  };

  // ─── Filter: Laws ─────────────────────────────────────────────────────────────
  // When search is active, use server-side results; otherwise filter locally
  const filteredLaws = isSearchActive
    ? (searchResults?.laws ?? []).map((r: any) => ({
        // The hit's own id is the React key: a law-level hit ('law:<slug>')
        // and that law's article hits share lawSlug. Navigation uses slug.
        id: String(r.id),
        slug: r.meta?.lawSlug || r.id,
        title: r.title,
        titleEn: '',
        desc: r.meta?.regulation ? "" : stripMarkdownMarks(r.snippet),
        descEn: '',
        // Preserve the server's per-result entitlement: a locked hit is not free.
        free: !r.locked,
        progress: 100,
        articlesCount: 0,
        chaptersCount: 0,
        lastUpdated: '—',
        // Owner note ١٢-٦: the search route computes it per law (service role).
        latestUpdate: typeof r.meta?.latestLegislativeUpdate === 'string' ? r.meta.latestLegislativeUpdate : '',
        cat: toTaxonomyId(r.meta?.sectionCode) ?? '',
        type: 'laws',
        subType: 'basic',
        // Search returns an article hit; this is deliberately not the parent law's status.
        articleStatus: r.meta?.status,
        // The PARENT LAW's own status, for the repealed card (owner test
        // 2026-10-01). Only `meta.lawStatus` — never the article's
        // `meta.status` above. Until the search API sends it, this is '' and
        // a repealed law found by search still shows as a normal card.
        status: typeof r.meta?.lawStatus === 'string' ? r.meta.lawStatus : '',
        // Grouping keys (lawSearchGroups.ts): one card per law.
        hitKind: r.meta?.kind,
        regulation: r.meta?.regulation,
        parentTitle: r.meta?.parentTitle,
        lawTitle: r.meta?.lawTitle,
        articleLabel: r.meta?.articleLabel,
        _isSearchResult: true,
      }))
    : lawsList.filter(s => {
        const inCat  = activeCat === "all" || s.cat === activeCat;
        const inDoc  = docSubType === "all" || s.doc_type === docSubType ||
                       (s.sub_types && s.sub_types.includes(docSubType));
        const inQ   = !nq || catalogueMatches(q, [s.title, s.desc]);
        return inCat && inDoc && inQ;
      });

  // A search lists one card per law with its matching articles (owner
  // package 10-06). Grouping runs over every loaded hit, so counts, paging
  // and the per-hit lock stay the API's; see lawSearchGroups.ts.
  const lawCards = isSearchActive ? groupLawSearchCards(filteredLaws) : filteredLaws;

  // ─── Filter: Principles ───────────────────────────────────────────────────────
  const filteredPrinciples = isSearchActive
    ? (searchResults?.precedents ?? []).map((r: any) => (
        r?.meta?.kind === 'collection'
          ? null
          : {
              id: String(r.id),
              sourceId: r.meta?.collectionSlug || 'supreme',
              collectionId: r.meta?.collectionSlug != null ? String(r.meta.collectionSlug) : '',
              // Owner note ١٢-١: the hit is listed under its collection's card.
              collectionTitle: typeof r.meta?.collectionTitle === 'string' ? r.meta.collectionTitle : '',
              // The server's per-hit lock: a locked hit shows no text.
              locked: r.locked === true,
              // Shown only when the search sends a real principle number.
              principleNum: realPrincipleNumber(r.meta?.principleNumber) ?? undefined,
              source: r.meta?.court || '',
              srcAbbr: courtBadge(r.meta?.court),
              text: stripMarkdownMarks(r.snippet || r.title),
              ref: r.meta?.decisionNumber || '—',
              year: r.meta?.year ? String(r.meta.year) : "",
              subject: 'civil' as any,
              cat: 'SA-03',
              _isSearchResult: true,
            }
      )).filter(Boolean) as any[]
    : principlesList.filter(p => {
        const inCat    = activeCat === "all" || p.cat === activeCat;
        const inTrack  = matchesPrecTrack(p.sourceId, precTrack);
        const inSrc    = precSource  === "all" || p.sourceId === precSource;
        const inQ      = !nq || catalogueMatches(q, [p.text, p.source, p.ref]);
        return inCat && inTrack && inSrc && inQ;
      });

  // ─── Filter: Precedents ───────────────────────────────────────────────────────
  // When search is active, precedents are merged into filteredPrinciples above
  const filteredPrecedents = isSearchActive
    ? [] as any[]
    : precedentsList.filter(pr => {
        const inCat  = activeCat === "all" || pr.cat === activeCat;
        const inTrack = matchesPrecedentTrack(pr.court, precTrack);
        const inQ    = !nq || catalogueMatches(q, [pr.summary, pr.court, pr.relevance]);
        const inHashtag = !selectedHashtag || pr.hashtags?.includes(selectedHashtag);
        return inCat && inTrack && inQ && inHashtag;
      });

  // ─── Collections: prefer DB data, fallback to demo ──────────────────────────
  const collectionsList = (dbCollections.length > 0
    ? dbCollections.map((col: any) => ({
        id: col.id,
        slug: col.id,
        title: col.title,
        court: col.court || "—",
        track: col.track || "ordinary",
        year: col.year_hijri || "—",
        // Owner note ٠٣ §٢: no «## ديباجة …» heading or raw Markdown on the card.
        desc: collectionCardExcerpt(col.description),
        free: col.free ?? true,
        progress: col.progress || 0,
        rulingCount: col.ruling_count || 0,
        part: col.part ? `المجلد ${col.part}` : undefined,
        // N2.4: the grouping key and the raw columns precedentVolumes reads.
        series_id: col.series_id ?? null,
        partNumber: typeof col.part === "number" ? col.part : null,
      }))
    : (isSupabaseMode ? [] : DEMO_PRECEDENTS_COLLECTIONS)) as any[];

  // Judicial collections returned by POST /api/library/search (`meta.kind === 'collection'`).
  // Fail-closed: never fall back to local `collectionsList` while a search is active/pending/failed.
  const filteredCollections = isSearchActive
    ? (searchResults?.precedents ?? [])
        .filter((r: any) => r?.meta?.kind === "collection")
        .map((r: any) => ({
          id: String(r.meta?.collectionSlug || r.id),
          slug: String(r.meta?.collectionSlug || r.id),
          title: r.title,
          court: r.meta?.court || "—",
          track: r.meta?.track || "ordinary",
          year: r.meta?.year || "—",
          desc: collectionCardExcerpt(r.snippet),
          free: !r.locked,
          progress: r.meta?.progress || 0,
          rulingCount: r.meta?.rulingCount || 0,
          part: r.meta?.part ? `المجلد ${r.meta.part}` : undefined,
          _isSearchResult: true,
        }))
    : collectionsList.filter((col: any) => {
        const inTrack = precTrack === "all" || col.track === precTrack;
        const inQ = !nq || catalogueMatches(q, [col.title, col.court, col.desc]);
        return inTrack && inQ;
      });

  // ─── Filter: Orders ───────────────────────────────────────────────────────────
  const filteredOrders = isSearchActive
    ? (searchResults?.orders ?? []).map((r: any) => ({
        id: String(r.id),
        title: r.title,
        type: r.meta?.type || 'circular',
        issuer: r.meta?.issuer || '—',
        ref: r.meta?.ref || '',
        date: r.meta?.date || '',
        summary: stripMarkdownMarks(r.snippet || r.title),
        summary_brief: stripMarkdownMarks(r.snippet),
        cat: toTaxonomyId(r.meta?.category) ?? '',
        hashtags: r.meta?.hashtags || [],
        _isSearchResult: true,
      }))
    : ordersList.filter(o => {
        const inCat = activeCat === "all" || o.cat === activeCat;
        const inQ   = !nq || catalogueMatches(q, [o.title, o.summary, o.ref]);
        const inIssuer = orderIssuer === "all" || o.issuer === orderIssuer || o.issuer === ISSUER_MAP[orderIssuer]?.ar;
        const inHashtag = !selectedHashtag || o.hashtags?.includes(selectedHashtag);
        return inCat && inQ && inIssuer && inHashtag;
      });

  // ─── Filter: Feqh Books ──────────────────────────────────────────────────────
  const filteredFeqhBooks = isSearchActive
    ? (searchResults?.feqh ?? []).map((r: any) => {
        const slug = r.meta?.bookSlug || r.id;
        // The catalogue's own card for this book, when loaded: its type and
        // category are what the catalogue shows. A hit whose book is not in
        // the loaded catalogue shows no type rather than a guessed one.
        const known = booksList.find((b: any) => b.slug === slug);
        return {
        id: String(r.id),
        slug,
        title: r.title,
        // A book-title hit and a passage hit both carry the book's author;
        // none known → empty, and the card leaves the line out.
        author: (typeof r.meta?.author === 'string' && r.meta.author.trim()) || (known?.author !== '—' && known?.author) || '',
        type: known?.type ?? '',
        category: known?.category ?? '',
        categoryLabel: known?.categoryLabel ?? '',
        desc: stripMarkdownMarks(r.snippet),
        // The card still opens the book: the reader masks each locked block
        // itself, and whether fiqh goes behind the wall is the owner's open
        // question. `locked` is the server's per-hit answer (a short snippet);
        // a locked hit no longer carries the «متاح» badge.
        free: true,
        locked: r.locked === true,
        // No per-book reading progress is tracked (as for the catalogue,
        // T28-05): the constant 100 rendered «نسبة التحصيل 100%».
        progress: 0,
        volCount: r.meta?.volumeCount || 1,
        searchVolumesLabel: r.meta?.volumesLabel ?? null,
        // Owner note ١٢-١: grouping keys — a passage is listed under its book.
        hitKind: r.meta?.kind,
        bookTitle: typeof r.meta?.bookTitle === 'string' ? r.meta.bookTitle : null,
        chapter: typeof r.meta?.chapter === 'string' ? r.meta.chapter : null,
        topic: typeof r.meta?.topic === 'string' ? r.meta.topic : null,
        page: r.meta?.page ?? null,
        volumesLabel: r.meta?.volumesLabel ?? null,
        lastUpdated: '',
        _isSearchResult: true,
        };
      })
    : booksList.filter(book => {
        const matchesCatTab = activeCat === "all" || matchesFeqhCategory(book, activeCat);
        if (activeType === "feqh") {
          const matchesType = feqhType === "all" || book.type === feqhType;
          let matchesSub = true;
          if (feqhSubCat !== "all") {
            matchesSub = book.category === feqhSubCat;
          }
          const matchesQuery = !nq || catalogueMatches(q, [book.title, book.author, book.desc]);
          return matchesType && matchesSub && matchesQuery && matchesCatTab;
        } else {
          const matchesQuery = !nq || catalogueMatches(q, [book.title, book.author, book.desc]);
          return matchesQuery && matchesCatTab;
        }
      });

  const hasResults = (type: ContentType) => {
    if (type === "laws")       return filteredLaws.length > 0;
    if (type === "orders")     return filteredOrders.length > 0;
    if (type === "precedents") return filteredCollections.length > 0 || filteredPrinciples.length > 0 || filteredPrecedents.length > 0;
    if (type === "feqh")       return filteredFeqhBooks.length > 0;
    return filteredLaws.length > 0 || filteredOrders.length > 0 ||
           filteredCollections.length > 0 || filteredPrinciples.length > 0 || filteredPrecedents.length > 0 ||
           filteredFeqhBooks.length > 0;
  };

  // «Does this section hold anything at all?» — it picks EmptyState's
  // «لا نتائج» over its coming-soon copy. For laws that is the section's
  // whole-table total, not the count under the active doc type: «نظام فقط» +
  // a section of تعميم rows is an empty filter, not a section still to come.
  const catHasContent = (catId: string) => {
    if (lawFacets && (activeType === "laws" || activeType === "all")) {
      const lawsInSection = catId === "all" ? lawFacets.total : (lawFacets.sections[catId]?.total ?? 0);
      if (lawsInSection > 0) return true;
    }
    return getCatTotalCount(catId, activeType) > 0;
  };

  // Chip badge for a laws section: null until the whole-table facets are in
  // (no badge beats a false «0»/«قريباً» computed over one loaded page).
  const lawChipCount = (catId: string): number | null =>
    lawFacets ? countLaws(lawFacets, catId, docSubType) : null;
  // A section the table holds no laws in at all (SA-99 is a principles
  // category) is hidden from the laws chips, unless it is the active one.
  const lawSectionExists = (catId: string) =>
    !lawFacets || (lawFacets.sections[catId]?.total ?? 0) > 0 || activeCat === catId;
  const lawOtherCategories = [
    ...OTHER_CATEGORIES,
    { ...SECTION_30, icon: PhStamp },
  ].filter(cat => lawSectionExists(cat.id));
  const isLawOtherActive = lawOtherCategories.some(c => c.id === activeCat);

  // Doc-type row: the types the data actually holds under the active section
  // («قرار» 1,037, «اتفاقية دولية» 504 …), with counts; the fixed list is the
  // fallback until facets arrive. The active type always stays pickable.
  const docTypeOptions: { id: string; count: number | null }[] = lawFacets
    ? (() => {
        const opts: { id: string; count: number | null }[] = docTypesFor(lawFacets, activeCat).map(t => ({ id: t.type, count: t.count }));
        if (docSubType !== "all" && !opts.some(o => o.id === docSubType)) opts.push({ id: docSubType, count: 0 });
        return [{ id: "all", count: countLaws(lawFacets, activeCat, "all") }, ...opts];
      })()
    : LAW_DOC_TYPES.map(t => ({ id: t.id, count: null }));

  // ─── Search counts for display (SEARCH COUNTS CONTRACT) ─────────────────────
  // An inexact section adds its 1,000 floor, never the planner estimate; a
  // degraded one adds nothing and turns the total into «أكثر من …».
  const searchTotal = totalCountDisplay(searchCounts);
  const autocompleteTotal = autocompleteCounts ? totalCountDisplay(autocompleteCounts) : { value: 0, atLeast: false };
  // With no API answer (demo mode) the badge counts the local lists.
  const autocompleteBadge = (k: SearchSection, localCount: number): string => {
    if (!autocompleteCounts) return formatCountAr({ value: localCount, atLeast: false }) ?? String(localCount);
    return formatCountAr(sectionCountDisplay(autocompleteCounts, k)) ?? "تعذّر مؤقتاً";
  };
  // Search sections the API could not read, as the "all" view's blocks.
  const searchDegraded: SearchSection[] = isSearchActive && !searchLoading && !searchError ? searchCounts.degraded : [];
  // A search whose request has not settled: every tab shows skeleton cards,
  // never «لا توجد نتائج» (owner test 2026-10-01). `!searchResults` also
  // covers the render between the article-status select clearing the rows
  // and the effect that starts the next request.
  const searchPending = isSearchActive && !searchError && (searchLoading || !searchResults);
  // A failed search shows its error box only: a failure is not zero results.
  const searchFailed = isSearchActive && !!searchError;
  // The "all" view's section pills show the API's count per section (exact or
  // «أكثر من ١٬٠٠٠»), not the handful of preview rows the response carries.
  const searchCountLabels: Partial<Record<SearchSection, string>> = {};
  // The "all" view's view-all links: «كل» only when every counted row can be
  // paged to in the section's tab (an exact count ≤ the API's depth cap).
  const searchViewAllLabels: Partial<Record<SearchSection, string>> = {};
  if (isSearchActive && !searchLoading && !searchError && searchResults) {
    for (const k of SEARCH_SECTIONS) {
      // Laws count matches but list one card per law: the badge names its unit.
      const label = k === "laws"
        ? lawMatchesBadge(sectionCountDisplay(searchCounts, k))
        : formatCountAr(sectionCountDisplay(searchCounts, k));
      if (label !== null) searchCountLabels[k] = label;
      const viewAll = viewAllLabel(searchCounts, k);
      if (viewAll !== null) searchViewAllLabels[k] = viewAll;
    }
  }

  // Load-more for the single-section search tab that is on screen.
  const pagingSection = searchPaging?.request.section ?? null;
  const pagingRows: unknown[] = pagingSection && searchResults ? (searchResults[pagingSection] ?? []) : [];
  const pagingView = searchPaging && pagingSection && activeType === pagingSection
    && isSearchActive && !searchLoading && !searchError && searchResults
    ? searchPagingState(searchCounts, pagingSection, searchPaging.page, pagingRows, { lawCountIncludesTitleHits: searchPaging.lawCountIncludesTitleHits })
    : null;
  const searchCanLoadMore = !!pagingView && !!searchPaging && pagingView.hasMore && !searchPaging.ended && !searchPaging.capped;
  const searchDepthCapped = !!pagingView && !!searchPaging && (pagingView.depthCapped || searchPaging.capped);
  const searchLoadMoreLabel = (() => {
    if (!pagingSection) return "";
    const shown = formatArabicNumber(pagingRows.length);
    const d = sectionCountDisplay(searchCounts, pagingSection);
    // Laws rows are matches folded into one card per law: say so, and how many
    // cards. An API without `lawTitleHits` counted article matches only, with
    // the title hits beside them, so its total is left out (countKnown false).
    if (pagingSection === "laws") return lawsLoadMoreLabel(pagingRows.length, lawCards.length, d, !!searchPaging?.lawCountIncludesTitleHits);
    if (d.kind === "degraded") return `تحميل المزيد (معروض ${shown})`;
    if (d.kind === "atLeast") return `تحميل المزيد (معروض ${shown} — يمكن تصفّح حتى ${formatArabicNumber(SEARCH_MAX_DEPTH)})`;
    return `تحميل المزيد (معروض ${shown} من ${formatArabicNumber(d.value)})`;
  })();

  return (
    <div
      className={`min-h-screen flex flex-col ${isDark ? "bg-[#0c0f12]" : "bg-gray-50"} font-sans`}
      dir={isRTL ? "rtl" : "ltr"}
    >
      <Navbar />

      {/* ── Invitation Banner (subscribers only) ───────────────────────── */}
      {/* pt-32 clears the fixed z-50 Navbar (~80-140px incl. safe-area-inset on
          notched phones) — this is the first in-flow element on the page, and it
          previously only had pt-4, so whenever the banner rendered (active
          subscribers with pending invitations) it was drawn partly underneath the
          fixed navbar. pt-32 matches the convention already used by the sibling
          /laws/[slug], /laws/orders/[slug] and /laws/civil-procedure pages. */}
      <div className="max-w-6xl mx-auto px-4 pt-32">
        <InvitationBanner />
        <LibraryCounter variant="laws" className="mb-4" />
      </div>

      {/* ── Library Hero + Mode Switcher ── */}
      <div>
        <LibraryHero isDark={isDark} isRTL={isRTL} muted={muted} />
        {/* Mode Switcher — Library / AI */}
        <div className="flex justify-center pb-6 px-4">
          <div className={`flex flex-wrap items-center justify-center gap-1 p-1 rounded-2xl border shadow-lg backdrop-blur-md ${
            isDark
              ? "bg-[#0e1a14]/90 border-white/[0.08] shadow-[0_8px_32px_-8px_rgba(0,0,0,0.5)]"
              : "bg-white/90 border-slate-200/80 shadow-[0_8px_32px_-8px_rgba(11,61,46,0.15)]"
          }`}>
            <button
              onClick={() => setLibraryMode("library")}
              className={`flex items-center gap-2 px-3.5 sm:px-5 py-2 rounded-xl text-sm font-bold transition-all duration-200 ${
                libraryMode === "library"
                  ? "bg-[#0B3D2E] text-white shadow-md"
                  : isDark ? "text-zinc-300 hover:text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <PhBooks size={16} weight={libraryMode === "library" ? "fill" : "regular"} />
              {isRTL ? "المكتبة القانونية" : "Legal Library"}
            </button>
            <button
              onClick={() => setLibraryMode("ai")}
              className={`flex items-center gap-2 px-3.5 sm:px-5 py-2 rounded-xl text-sm font-bold transition-all duration-200 ${
                libraryMode === "ai"
                  ? "text-white shadow-md"
                  : isDark ? "text-zinc-300 hover:text-white" : "text-slate-600 hover:text-slate-900"
              }`}
              style={libraryMode === "ai" ? { background: "linear-gradient(135deg, #0B3D2E, #1a6b50)" } : undefined}
            >
              <PhSparkle size={16} weight={libraryMode === "ai" ? "fill" : "regular"} />
              {isRTL ? "باحث المكتبة الذكي" : "Smart Library Search"}
              {libraryMode !== "ai" && (
                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-[#C8A762]/20 text-[#C8A762]">
                  {isRTL ? "جديد" : "NEW"}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>


      {/* ── Main Layout ─────────────────────────────────────────────────────── */}
      <section className="pb-32 px-4 flex-1">
        <div className="mx-auto max-w-[1200px]">

          {/* ── AI Mode — Full-Width Chat Interface ────────────────────────── */}
          {libraryMode === "ai" && (
            <div className="mt-6">
              <AiTabContent isDark={isDark} isRTL={isRTL} />
            </div>
          )}

          {/* ── Library Mode — all existing content below ─────────────────── */}
          {libraryMode === "library" && (<>

          {/* Search Bar */}
          <div className="mb-6 flex flex-col md:flex-row gap-3">
            {/* Owner Q170 (22 Nov, batch l13): the big bar alone, and under it a
                small «خيارات متقدمة» link that opens the advanced panel (it
                replaces the big green «بحث متقدم» button). */}
            <div className="flex-1 min-w-0">
            <div className="relative">
              {/* B-06 (batch l16): a real search form — Enter or «بحث» submits. */}
              <form role="search" onSubmit={submitSearch} className="relative">
              <div className={`absolute top-1/2 -translate-y-1/2 z-10 ${isRTL ? "right-4" : "left-4"}`}>
                <MagnifyingGlass size={20} className={isDark ? "text-gray-500" : "text-gray-400"} />
              </div>
              <input
                type="text"
                enterKeyHint="search"
                aria-label={isRTL ? "ابحث في المكتبة" : "Search the library"}
                value={search}
                onChange={e => { setSearch(e.target.value); setShowSuggest(true); }}
                onFocus={() => setShowSuggest(true)}
                onBlur={() => setTimeout(() => setShowSuggest(false), 180)}
                placeholder={phList[phIdx]}
                className={`w-full py-4 ${isRTL ? "pr-12 pl-24" : "pl-12 pr-24"} rounded-2xl border text-sm font-medium transition-all focus:ring-2 focus:ring-[#0B3D2E]/20 focus:border-[#0B3D2E] outline-none ${
                  isDark
                    ? "bg-[#161b22] border-[#2d3748] text-white placeholder-gray-500"
                    : "bg-white border-gray-200 text-gray-900 placeholder-gray-400 shadow-sm"
                }`}
              />
              <button
                type="submit"
                data-testid="library-search-submit"
                className={`absolute top-1/2 -translate-y-1/2 z-10 ${isRTL ? "left-2" : "right-2"} min-h-11 px-4 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] transition-colors`}
              >
                {isRTL ? "بحث" : "Search"}
              </button>
              </form>
              {/* Autocomplete dropdown */}
              <AnimatePresence>
                {/* Also open for a failed lookup, so its notice shows instead of nothing. */}
                {showSuggest && nq.length >= 2 && (searchSuggestions.length > 0 || (autocompleteCounts?.degraded.length ?? 0) > 0) && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.98 }}
                    transition={{ duration: 0.12 }}
                    className={`absolute top-full mt-2 w-full rounded-2xl border shadow-2xl z-50 overflow-hidden ${
                      isDark ? "bg-[#161b22]/95 border-[#2d3748] backdrop-blur-md" : "bg-white/95 border-gray-200 backdrop-blur-md"
                    }`}
                  >
                    {/* Header stats block */}
                    <div className={`p-4 border-b ${isDark ? "border-white/[0.06] bg-white/[0.02]" : "border-gray-100 bg-slate-50/50"} text-right`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className={`text-xs font-black ${isDark ? "text-white" : "text-gray-900"}`}>
                          {autocompleteTotal.value > 0
                            ? `تم العثور على ${formatCountAr(autocompleteTotal)} نتيجة لكلمة (${search})`
                            : `نتائج البحث المقترحة بـ (${search})`}
                        </span>
                        <span className="text-[10px] text-[#C8A762] font-bold">معاينة فورية ذكية</span>
                      </div>

                      {/* Distribution badges — API-backed counts (exact, «أكثر من ١٬٠٠٠» or degraded) */}
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-800"}`}>
                          مبادئ وسوابق ({autocompleteBadge("precedents", filteredPrinciples.length + filteredPrecedents.length)})
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-green-900/20 text-green-400" : "bg-green-50 text-green-800"}`}>
                          أنظمة ولوائح ({autocompleteBadge("laws", filteredLaws.length)})
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-blue-900/20 text-blue-400" : "bg-blue-50 text-blue-800"}`}>
                          أوامر وتعاميم ({autocompleteBadge("orders", filteredOrders.length)})
                        </span>
                        {/* Owner note ١٢-ج: the API counts the fiqh section too; the box dropped it. */}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-purple-900/20 text-purple-300" : "bg-purple-50 text-purple-800"}`}>
                          الفقه والمراجع ({autocompleteBadge("feqh", filteredFeqhBooks.length)})
                        </span>
                      </div>
                      {autocompleteCounts && autocompleteCounts.degraded.length > 0 && (
                        <p role="status" className={`mt-2 text-[11px] font-bold ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                          {autocompleteCounts.degraded.map(k => SEARCH_SECTION_LABELS_AR[k]).join("، ")}: {SECTION_DEGRADED_NOTICE}
                        </p>
                      )}
                    </div>

                    {/* Results list */}
                    <div className="max-h-[min(320px,40vh)] overflow-y-auto">
                      {searchSuggestions.map((s, i) => (
                        <button key={`${s.type}:${s.id}:${i}`}
                          type="button"
                          title={s.label}
                          data-testid="instant-box-item"
                          onMouseDown={(e) => {
                            // Owner note ١٢-٢: a suggestion OPENS its document (with
                            // ?q=); it no longer copies its title into the box.
                            e.preventDefault();
                            setShowSuggest(false);
                            if (s.href) {
                              router.push(s.href);
                              return;
                            }
                            // No document link (a principle outside any collection,
                            // demo rows): show that section's results for the query.
                            setActiveType(s.type as ContentType);
                          }}
                          className={`w-full flex items-start gap-3 px-4 py-3 text-sm text-right transition border-b last:border-0 ${
                            isDark
                              ? "hover:bg-white/5 text-zinc-200 border-white/[0.04]"
                              : "hover:bg-gray-50 text-gray-800 border-gray-100"
                          }`}
                          dir={isRTL ? "rtl" : "ltr"}
                        >
                          <span className={`shrink-0 mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            s.badge === "نظام" ? (isDark ? "bg-green-900/30 text-green-400" : "bg-green-50 text-green-700") :
                            s.badge === "لائحة" ? (isDark ? "bg-sky-900/30 text-sky-300" : "bg-sky-50 text-sky-700") :
                            s.badge === "فقه" ? (isDark ? "bg-purple-900/30 text-purple-300" : "bg-purple-50 text-purple-700") :
                            s.badge === "أمر" ? (isDark ? "bg-blue-900/30 text-blue-300" : "bg-blue-50 text-blue-700") :
                            isDark ? "bg-amber-900/30 text-amber-400" : "bg-amber-50 text-amber-700"
                          }`}>{s.badge}</span>
                          <span className="flex-1 min-w-0">
                            <span className="flex items-center gap-1.5">
                              <span
                                className="truncate text-[13px] font-bold"
                                dangerouslySetInnerHTML={{ __html: highlightText(s.core || s.label, search) }}
                              />
                              {s.locked && <PhLock size={11} weight="fill" className="shrink-0 text-[#C8A762]" aria-label="للمشتركين" />}
                            </span>
                            {s.core && s.core !== s.label && (
                              <span className={`block truncate text-[11px] ${isDark ? "text-gray-400" : "text-gray-500"}`}>{s.label}</span>
                            )}
                            {s.snippet && (
                              <span
                                className={`block text-[11px] leading-relaxed line-clamp-2 ${isDark ? "text-gray-300" : "text-gray-600"}`}
                                dangerouslySetInnerHTML={{ __html: highlightText(s.snippet, search) }}
                              />
                            )}
                          </span>
                        </button>
                      ))}
                    </div>

                    {/* Search tip footer */}
                    <div className={`px-4 py-2 text-[10px] border-t flex items-center gap-1.5 justify-between ${
                      isDark ? "bg-[#0B3D2E]/10 border-white/[0.04] text-[#C8A762]/80" : "bg-[#0B3D2E]/5 border-gray-100 text-[#0B3D2E]"
                    }`}>
                      <span className="font-semibold">
                        💡 نصيحة: اكتب ({search} + عقد) للبحث عن الكلمات معاً، أو ({search} - جنائي) للاستبعاد.
                      </span>
                      <span className="font-bold cursor-pointer underline shrink-0 hover:text-white" onClick={() => setShowAdvSearch(true)}>
                        خيارات متقدمة
                      </span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
              <button
                type="button"
                onClick={() => setShowAdvSearch(true)}
                aria-haspopup="dialog"
                data-testid="library-advanced-link"
                className={`mt-1.5 inline-flex items-center min-h-[44px] sm:min-h-0 px-1 text-xs font-bold underline underline-offset-4 decoration-1 hover:decoration-2 transition-colors ${
                  isDark ? "text-[#C8A762] hover:text-[#e0c27f]" : "text-[#0B3D2E] hover:text-[#0a3328]"
                }`}
              >
                {isRTL ? "خيارات متقدمة" : "Advanced options"}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 md:self-start">
              {/* BUG-LIB-04: what the operators do, one example each. */}
              <SearchSyntaxHelp onPick={setSearch} isDark={isDark} panelPosition="start-0 md:start-auto md:end-0" />

              <div className={`flex items-center p-1.5 rounded-2xl border ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"} shadow-sm`}>
                <button
                  type="button"
                  onClick={() => setLayoutMode("grid")}
                  className={`p-2.5 rounded-xl transition-all duration-200 flex items-center justify-center ${
                    layoutMode === "grid"
                      ? "bg-[#0B3D2E] text-white shadow-sm"
                      : isDark ? "text-gray-400 hover:text-white hover:bg-white/5" : "text-gray-500 hover:bg-gray-50 hover:text-gray-800"
                  }`}
                  title={isRTL ? "عرض شبكة" : "Grid View"}
                >
                  <PhSquaresFour size={20} weight={layoutMode === "grid" ? "fill" : "regular"} />
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode("list")}
                  className={`p-2.5 rounded-xl transition-all duration-200 flex items-center justify-center ${
                    layoutMode === "list"
                      ? "bg-[#0B3D2E] text-white shadow-sm"
                      : isDark ? "text-gray-400 hover:text-white hover:bg-white/5" : "text-gray-500 hover:bg-gray-50 hover:text-gray-800"
                  }`}
                  title={isRTL ? "عرض قائمة" : "List View"}
                >
                  <PhList size={20} weight={layoutMode === "list" ? "fill" : "regular"} />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowSidebars(!showSidebars)}
                className={`p-3 rounded-2xl border transition-all duration-200 flex items-center justify-center gap-1.5 font-bold text-sm shadow-sm ${
                  !showSidebars
                    ? "bg-[#C8A762] text-[#0B3D2E] border-[#C8A762] hover:bg-[#b08e4f] hover:border-[#b08e4f]"
                    : isDark
                    ? "bg-[#161b22] border-[#2d3748] text-gray-300 hover:text-white hover:bg-white/5"
                    : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50 hover:text-gray-800"
                }`}
                title={isRTL ? (showSidebars ? "إخفاء الأدوات جانباً (وضع التركيز)" : "إظهار الأدوات جانباً") : (showSidebars ? "Hide Sidebars (Focus Mode)" : "Show Sidebars")}
              >
                <PhSidebarSimple size={20} weight={!showSidebars ? "fill" : "regular"} />
                <span className="hidden md:inline">
                  {isRTL ? (showSidebars ? "إخفاء الأدوات" : "إظهار الأدوات") : (showSidebars ? "Hide Tools" : "Show Tools")}
                </span>
              </button>
            </div>
          </div>

          {/* ── Filter Unit: Content Type + Category Tabs ────── */}
          {/* ROW 1: Content type selector */}
          <div className="flex flex-wrap items-center gap-2 mb-2">
            {CONTENT_TYPES.map(ct => {
              const CtIcon   = ct.icon;
              const isActive = activeType === ct.id;
              return (
                <button key={ct.id}
                  onClick={() => {
                    setActiveType(ct.id);
                    setActiveCat("all");
                    setDocSubType("all");
                    setPrecMode("all");
                    setPrecSource("all");
                    setPrecTrack("all");
                    setOrderIssuer("all");
                    setFeqhType("all");
                    setFeqhMadhab("all");
                    setFeqhSubCat("all");
                    setSelectedHashtag(null);
                    setPrecPage(1);
                  }}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-2xl border text-sm font-semibold transition-all duration-200 ${
                    isActive
                      ? isDark ? "bg-[#0B3D2E] text-white border-[#0B3D2E]" : "bg-[#0B3D2E] text-white border-[#0B3D2E] shadow-sm"
                      : isDark ? "bg-white/5 border-white/10 text-white/70 hover:bg-white/10" : "bg-white border-gray-200 text-gray-500 hover:bg-gray-50 hover:text-[#0B3D2E]"
                  }`}
                >
                  <CtIcon size={15} weight={isActive ? "fill" : "duotone"} className={isActive ? "text-[#C8A762]" : ""} />
                  {isRTL ? ct.label : ct.labelEn}
                </button>
              );
            })}
          </div>

          {/* ROW 1.5: Sub-type selector (Only for Laws) */}
          {activeType === "laws" && (
            <div className="flex flex-wrap items-center gap-1.5 mb-4 p-2 rounded-2xl border bg-white/5 border-white/5">
              {docTypeOptions.map((st) => {
                const isActive = docSubType === st.id;
                const known = LAW_DOC_TYPES.find(t => t.id === st.id);
                let label = known ? (isRTL ? known.label : known.labelEn) : st.id;
                if (st.id === "all") {
                  label = isRTL ? "نظام وتفصيلات فرعية" : "Law & Sub-Legislations";
                } else if (st.id === "نظام") {
                  label = isRTL ? "نظام فقط" : "Law Only";
                }
                return (
                  <button
                    key={st.id}
                    onClick={() => setDocSubType(st.id as DocSubType)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 ${
                      isActive
                        ? isDark
                          ? "bg-[#C8A762]/10 border border-[#C8A762]/30 text-[#C8A762]"
                          : "bg-[#0B3D2E] text-white border border-[#0B3D2E] shadow-sm"
                        : isDark
                        ? "border border-white/5 bg-white/5 text-gray-400 hover:text-white hover:bg-white/10"
                        : "border border-gray-200 bg-white text-gray-500 hover:bg-slate-50 hover:text-gray-800"
                    }`}
                  >
                    {label}
                    {st.count !== null && (
                      <span className={`ms-1.5 text-[10px] font-bold ${isActive ? "opacity-80" : isDark ? "text-gray-500" : "text-gray-400"}`}>{st.count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* ROW 2: Category section tabs */}
          {activeType === "laws" && (
            <div className="mb-8 w-full">
              {/* Owner video (13 Dec 2026): the tabs scroll in their own inner box;
                  «أخرى» sits beside it, outside any overflow box — an overflow-x
                  scroller clipped its absolute menu to a one-item sliver. */}
              <div className={`flex w-fit max-w-full items-center p-1.5 rounded-2xl border ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`}>
                <div className="flex min-w-0 items-center overflow-x-auto scrollbar-none whitespace-nowrap">
                {MAIN_CATEGORIES.filter(cat => cat.id === "all" || lawSectionExists(cat.id)).map(cat => {
                  const isActive = activeCat === cat.id;
                  const Icon     = cat.icon;
                  const count    = cat.id === "all" ? null : lawChipCount(cat.id);
                  return (
                    <button key={cat.id} onClick={() => {
                      setActiveCat(cat.id);
                      if (cat.id === "all") {
                        setDocSubType("all");
                      }
                    }}
                      className={`relative flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${
                        isActive
                          ? isDark ? "text-white" : "text-white bg-[#0B3D2E]"
                          : isDark ? "text-gray-400 hover:text-white hover:bg-white/5" : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                      }`}
                    >
                      {isActive && isDark && <motion.div layoutId="cat-active" className="absolute inset-0 bg-white/10 rounded-xl" />}
                      <Icon size={16} weight={isActive ? "fill" : "duotone"} className="relative z-10 hidden sm:block" />
                      <span className="relative z-10">{isRTL ? cat.label : cat.labelEn}</span>
                      {count !== null && (
                        <span className={`relative z-10 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                          isActive ? "bg-white/20 text-white" : isDark ? "bg-white/5 text-gray-500" : "bg-gray-100 text-gray-500"
                        }`}>{count}</span>
                      )}
                    </button>
                  );
                })}
                </div>

                {/* Other dropdown */}
                <div className="relative shrink-0">
                  <button onClick={() => setOtherMenuOpen(!otherMenuOpen)} aria-haspopup="true" aria-expanded={otherMenuOpen} aria-label={isRTL ? "فئات أخرى" : "Other categories"}
                    className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal dark:focus-visible:ring-gold ${
                      isLawOtherActive
                        ? isDark ? "bg-white/10 text-white" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"
                        : isDark ? "text-gray-400 hover:text-white hover:bg-white/5" : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                    }`}
                  >
                    <span>{isRTL ? "أخرى" : "Other"}</span>
                    <CaretDown size={14} weight="bold" className={`transition-transform duration-200 ${otherMenuOpen ? "rotate-180" : ""}`} />
                  </button>
                  <AnimatePresence>
                    {otherMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }} transition={{ duration: 0.15 }}
                        className={`absolute top-full mt-2 w-56 max-h-[min(420px,60vh)] overflow-y-auto rounded-2xl border shadow-xl z-30 p-2 ${isRTL ? "left-0" : "right-0"} ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`}
                      >
                        {lawOtherCategories.map(cat => {
                          const isSelect = activeCat === cat.id;
                          const count    = lawChipCount(cat.id);
                          return (
                            <button key={cat.id}
                              onClick={() => { setActiveCat(cat.id); setOtherMenuOpen(false); }}
                              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm rounded-xl transition ${
                                isSelect
                                  ? isDark ? "bg-white/10 text-white font-bold" : "bg-gray-100 text-gray-900 font-bold"
                                  : isDark ? "text-gray-400 hover:bg-white/5 hover:text-white" : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                              }`}
                            >
                              <span>{isRTL ? cat.label : cat.labelEn}</span>
                              <div className="flex items-center gap-1.5">
                                {count !== null && (
                                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isDark ? "bg-white/5 text-gray-400" : "bg-gray-100 text-gray-500"}`}>{count}</span>
                                )}
                                {isSelect && <Check size={14} weight="bold" />}
                              </div>
                            </button>
                          );
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          )}

          {/* Active Hashtag Filter Banner */}
          {selectedHashtag && (
            <div className={`mb-6 flex items-center justify-between p-3.5 rounded-2xl border ${
              isDark 
                ? "bg-purple-950/25 border-purple-500/30 text-purple-300" 
                : "bg-purple-50 border-purple-200 text-purple-800"
            }`}>
              <div className="flex items-center gap-2">
                <PhTag size={16} weight="fill" />
                <span className="text-xs font-bold">
                  {isRTL ? "مصفى بالوسم النشط:" : "Filtered by active tag:"}
                </span>
                <span className="text-xs font-mono font-black px-2 py-0.5 rounded-lg bg-purple-500/10 border border-purple-500/25">
                  {selectedHashtag}
                </span>
              </div>
              <button
                onClick={() => setSelectedHashtag(null)}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-lg transition-all ${
                  isDark ? "bg-white/10 hover:bg-white/15 text-white" : "bg-purple-200 hover:bg-purple-300 text-purple-900"
                }`}
              >
                {isRTL ? "إلغاء التصفية" : "Clear Filter"}
              </button>
            </div>
          )}

          {/* ── 3-Column Layout Grid ─────────────────────────────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6">
            
            {/* Right Column: Sessions, Folders & Notes (Desktop Col 3, Mobile stacks below results) */}
            {showSidebars && (
              <aside className="lg:col-span-3 space-y-6 order-2 lg:order-1">
                {isLoggedIn && (
                  // N02-9 / P1-11: the way into «مكتبتي» (/laws/my) from the library home.
                  <Link
                    href="/laws/my"
                    className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-sm font-bold transition ${
                      isDark
                        ? "border-[#2d3748] bg-[#161b22]/60 text-[#C8A762] hover:border-[#C8A762]/30"
                        : "border-gray-200/70 bg-white/70 text-[#0B3D2E] hover:border-[#0B3D2E]/30"
                    }`}
                  >
                    <span>مكتبتي</span>
                    <span className={`text-[11px] font-medium ${isDark ? "text-gray-400" : "text-gray-500"}`}>مجلداتك وملاحظاتك واشتراكك وأجهزتك</span>
                  </Link>
                )}
                <RecentSessions isDark={isDark} isRTL={isRTL} />
                <SmartFolders isDark={isDark} isRTL={isRTL} />
                <MyNotesSection isDark={isDark} isRTL={isRTL} />
              </aside>
            )}

            {/* Center Column: Results & Active Tab Panels (Desktop Col 6, Mobile stacks at top) */}
            <div className={`order-1 lg:order-2 space-y-6 ${showSidebars ? "lg:col-span-6" : "lg:col-span-12"}`}>
              {/* ── Tab Content Panels ── */}
              {/* Owner notes ٠٦/١٢-١: every result's <Hl> paints the search terms
                  in their colours (MultiColorHighlight); no search → plain text. */}
              <HighlightProvider query={isSearchActive ? search : ""}>
              <AnimatePresence mode="wait">
                {dbLoading ? (
                  <motion.div
                    key="loading"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center justify-center py-20"
                  >
                    <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-[#0B3D2E] dark:border-[#C8A762] mb-4"></div>
                    <p className={`text-sm ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                      {isRTL ? "جاري تحميل المكتبة القانونية..." : "Loading legal library..."}
                    </p>
                  </motion.div>
                ) : (
                  <>
                    {/* Search loading indicator */}
                    {searchLoading && (
                      <div className={`flex items-center justify-center gap-2 py-3 px-4 mb-4 rounded-xl border text-sm font-medium ${
                        isDark ? "bg-[#161b22] border-[#2d3748] text-gray-300" : "bg-white border-gray-200 text-gray-600"
                      }`}>
                        <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-[#0B3D2E] dark:border-[#C8A762]"></div>
                        {isRTL ? "جاري البحث..." : "Searching..."}
                      </div>
                    )}

                    {/* Search results banner — only once results are in (no «٠ نتيجة» flash) */}
                    {isSearchActive && !searchLoading && !searchError && searchResults && (
                      <div className={`flex items-center justify-between py-3 px-4 mb-4 rounded-xl border text-sm ${
                        isDark ? "bg-[#0B3D2E]/10 border-[#0B3D2E]/30 text-[#C8A762]" : "bg-[#0B3D2E]/5 border-[#0B3D2E]/20 text-[#0B3D2E]"
                      }`}>
                        <div className="flex items-center gap-2 font-bold">
                          <PhMagnifyingGlass size={16} weight="bold" />
                          {isRTL
                            ? (searchTotal.atLeast && searchTotal.value === 0
                                // Only failed sections could have matched: no «أكثر من ٠».
                                ? `نتائج البحث عن "${search}"`
                                : `نتائج البحث عن "${search}" — ${formatCountAr(searchTotal)} نتيجة`)
                            : `Search results for "${search}" — ${searchTotal.atLeast ? "more than " : ""}${searchTotal.value.toLocaleString("en-US")} results`
                          }
                        </div>
                        <button
                          onClick={() => { setSearch(''); setSearchResults(null); setSearchPaging(null); setSearchCounts(EMPTY_SEARCH_COUNTS); setSearchError(null); }}
                          className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all ${
                            isDark ? "bg-white/10 hover:bg-white/15 text-white" : "bg-[#0B3D2E]/10 hover:bg-[#0B3D2E]/20 text-[#0B3D2E]"
                          }`}
                        >
                          {isRTL ? "مسح البحث" : "Clear Search"}
                        </button>
                      </div>
                    )}

                    {/* Owner note ١٢-٣: no result anywhere → «هل تقصد …؟» + the closest titles. */}
                    {searchFoundNothing && titleSuggestions.length > 0 && (
                      <div data-testid="did-you-mean" className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
                        isDark ? "bg-[#161b22] border-[#2d3748] text-gray-300" : "bg-white border-gray-200 text-gray-700"
                      }`}>
                        <p className="font-bold mb-2">
                          {isRTL ? "هل تقصد: " : "Did you mean: "}
                          <button
                            type="button"
                            onClick={() => setSearch(titleSuggestions[0].title)}
                            className={`underline underline-offset-2 ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
                          >
                            {titleSuggestions[0].title}
                          </button>
                          {isRTL ? "؟" : "?"}
                        </p>
                        <p className={`text-[11px] mb-1.5 ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                          {isRTL ? "أقرب العناوين إلى ما كتبت:" : "The closest titles:"}
                        </p>
                        <ul className="flex flex-col gap-1">
                          {titleSuggestions.map((s) => (
                            <li key={`${s.section}:${s.id}`} className="flex items-center gap-2">
                              <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-white/5 text-gray-300" : "bg-gray-100 text-gray-600"}`}>
                                {s.section === "laws" ? "نظام" : s.section === "precedents" ? "مبادئ" : "فقه"}
                              </span>
                              <Link href={s.href} className={`truncate hover:underline ${s.repealed ? (isDark ? "text-red-300" : "text-red-700") : ""}`}>
                                {s.title}
                              </Link>
                              {s.repealed && <span className={`shrink-0 text-[10px] font-bold ${isDark ? "text-red-300" : "text-red-700"}`}>ملغى</span>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Owner note ١٢-د: «الكل» + a category chip searches laws and
                        orders only (the two sections that carry a category). */}
                    {isSearchActive && !searchLoading && !searchError && searchResults && activeType === "all" && activeCat !== "all" && (
                      <div role="status" data-testid="category-scope-note" className={`mb-4 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                        isDark ? "bg-white/5 border-[#2d3748] text-gray-300" : "bg-slate-50 border-slate-200 text-slate-700"
                      }`}>
                        {isRTL
                          ? "التصنيف المختار يُطبَّق على الأنظمة والأوامر، فالنتائج منهما فقط. لعرض المبادئ والفقه اختر تصنيف «الكل»."
                          : "The selected category applies to laws and orders, so results come from those only. Choose «All» categories to include principles and fiqh."}
                      </div>
                    )}

                    {/* Sections the search could not read (section=all degrades
                        instead of failing): a notice, never «0 نتيجة». */}
                    {isSearchActive && !searchLoading && !searchError && searchCounts.degraded.length > 0 && (
                      <div role="status" aria-live="polite" className={`mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-medium ${
                        isDark ? "bg-amber-950/20 border-amber-500/30 text-amber-200" : "bg-amber-50 border-amber-200 text-amber-900"
                      }`}>
                        <span>
                          {searchCounts.degraded.map(k => SEARCH_SECTION_LABELS_AR[k]).join("، ")}: {SECTION_DEGRADED_NOTICE}
                        </span>
                        <button
                          type="button"
                          onClick={() => fetchSearchResults(search, activeType, activeCat)}
                          className={`shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg transition-all ${
                            isDark ? "bg-white/10 hover:bg-white/15 text-white" : "bg-amber-100 hover:bg-amber-200 text-amber-900"
                          }`}
                        >
                          {isRTL ? "أعد المحاولة" : "Retry"}
                        </button>
                      </div>
                    )}

                    {searchError && (
                      <div role="alert" aria-live="assertive" className={`mb-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                        isDark ? "bg-red-950/20 border-red-500/30 text-red-200" : "bg-red-50 border-red-200 text-red-900"
                      }`}>
                        {searchError}
                      </div>
                    )}

                    {isArticleStatusFilterInScope && (
                      <div className={`mb-4 flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border px-4 py-3 ${
                        isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"
                      }`}>
                        <label htmlFor="law-search-article-status" className={`text-sm font-bold ${isDark ? "text-zinc-200" : "text-gray-800"}`}>
                          {isRTL ? "حالة المادة" : "Article status"}
                        </label>
                        <select
                          id="law-search-article-status"
                          value={articleStatusFilter}
                          onChange={(event) => {
                            setArticleStatusFilter(event.target.value as ArticleStatusFilter | "");
                            setArticleStatusFilterNotice("");
                            setSearchError(null);
                            setSearchResults(null);
                            setSearchPaging(null);
                          }}
                          className={`min-w-52 rounded-lg border px-3 py-2 text-sm font-medium outline-none focus:ring-2 focus:ring-[#C8A762]/50 ${
                            isDark ? "border-[#2d3748] bg-[#0c0f12] text-white" : "border-gray-300 bg-white text-gray-800"
                          }`}
                        >
                          <option value="">{isRTL ? "كل حالات المواد" : "All article statuses"}</option>
                          {ARTICLE_STATUS_FILTER_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {isRTL ? option.ar : option.en}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {articleStatusFilterNotice && (
                      <div role="status" aria-live="polite" className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
                        isDark ? "bg-amber-950/20 border-amber-500/30 text-amber-200" : "bg-amber-50 border-amber-200 text-amber-900"
                      }`}>
                        {articleStatusFilterNotice}
                      </div>
                    )}

                    {activeType === "precedents" && (
                      <>
                        <PrecedentsTabContent
                          isDark={isDark}
                          isRTL={isRTL}
                          muted={muted}
                          precMode={precMode}
                          setPrecMode={(mode) => setPrecMode(mode as any)}
                          precTrack={precTrack}
                          setPrecTrack={setPrecTrack}
                          precSource={precSource}
                          setPrecSource={(src) => setPrecSource(src as any)}
                          filteredCollections={filteredCollections}
                          filteredPrinciples={filteredPrinciples}
                          filteredPrecedents={filteredPrecedents}
                          layoutMode={layoutMode}
                          isLoggedIn={isLoggedIn}
                          setShowPaywall={setShowPaywall}
                          activeCat={activeCat}
                          q={q}
                          setSelectedHashtag={setSelectedHashtag}
                          precPage={precPage}
                          setPrecPage={setPrecPage}
                          precSort={precSort}
                          setPrecSort={setPrecSort}
                          searchCountLabel={searchCountLabels.precedents}
                          viewerHasFullAccess={viewerHasFullAccess}
                          resultsPending={searchPending}
                          searchFailed={searchFailed}
                          onSaveToFolder={setSaveDoc}
                        />
                        {/* Load More for Principles */}
                        {!isSearchActive && pagination.principles?.hasMore && (
                          <div className="flex justify-center mt-6">
                            <button
                              onClick={() => loadMore('principles')}
                              disabled={pagination.principles.loadingMore}
                              className={`flex items-center gap-2 px-6 py-3 rounded-2xl border text-sm font-bold transition-all ${
                                isDark
                                  ? "bg-[#161b22] border-[#2d3748] text-white hover:bg-white/10"
                                  : "bg-white border-gray-200 text-[#0B3D2E] hover:bg-gray-50 shadow-sm"
                              } disabled:opacity-50`}
                            >
                              {pagination.principles.loadingMore ? (
                                <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-current"></div>
                              ) : (
                                <PhArrowDown size={16} weight="bold" />
                              )}
                              {isRTL
                                ? `تحميل المزيد (${dbPrinciples.length} من ${pagination.principles.total})`
                                : `Load More (${dbPrinciples.length} of ${pagination.principles.total})`
                              }
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    {activeType === "orders" && (
                      <>
                        <OrdersTabContent
                          isDark={isDark}
                          isRTL={isRTL}
                          muted={muted}
                          orderIssuer={orderIssuer}
                          setOrderIssuer={setOrderIssuer}
                          filteredOrders={filteredOrders}
                          ORDER_ISSUERS={ORDER_ISSUERS}
                          layoutMode={layoutMode}
                          activeCat={activeCat}
                          catHasContent={catHasContent}
                          q={q}
                          setSelectedHashtag={setSelectedHashtag}
                          resultsPending={searchPending}
                          searchFailed={searchFailed}
                          onSaveToFolder={setSaveDoc}
                        />
                        {/* Load More for Orders/Decrees */}
                        {!isSearchActive && pagination.decrees?.hasMore && (
                          <div className="flex justify-center mt-6">
                            <button
                              onClick={() => loadMore('decrees')}
                              disabled={pagination.decrees.loadingMore}
                              className={`flex items-center gap-2 px-6 py-3 rounded-2xl border text-sm font-bold transition-all ${
                                isDark
                                  ? "bg-[#161b22] border-[#2d3748] text-white hover:bg-white/10"
                                  : "bg-white border-gray-200 text-[#0B3D2E] hover:bg-gray-50 shadow-sm"
                              } disabled:opacity-50`}
                            >
                              {pagination.decrees.loadingMore ? (
                                <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-current"></div>
                              ) : (
                                <PhArrowDown size={16} weight="bold" />
                              )}
                              {isRTL
                                ? `تحميل المزيد (${dbDecrees.length} من ${pagination.decrees.total})`
                                : `Load More (${dbDecrees.length} of ${pagination.decrees.total})`
                              }
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    {(activeType === "laws" || activeType === "all") && !isSearchActive && lawsError && (
                      <div role="alert" className={`mb-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                        isDark ? "bg-red-950/20 border-red-500/30 text-red-300" : "bg-red-50 border-red-200 text-red-900"
                      }`}>
                        {lawsError}
                      </div>
                    )}

                    {(activeType === "laws" || activeType === "all") && !isSearchActive && lawsLoading && (
                      <div className={`flex items-center justify-center gap-2 py-3 px-4 mb-4 rounded-xl border text-sm font-medium ${
                        isDark ? "bg-[#161b22] border-[#2d3748] text-gray-300" : "bg-white border-gray-200 text-gray-600"
                      }`}>
                        <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-[#0B3D2E] dark:border-[#C8A762]"></div>
                        {isRTL ? "جاري تحميل الأنظمة..." : "Loading laws..."}
                      </div>
                    )}
                    {activeType === "laws" && !isSearchActive && lawsLoading && (
                      <ResultsSkeleton isDark={isDark} layoutMode={layoutMode} label="جارٍ تحميل الأنظمة" />
                    )}

                    {(activeType === "laws" || activeType === "all") && !(activeType === "laws" && lawsLoading && !isSearchActive) && (
                      <>
                        <LawsTabContent
                          isDark={isDark}
                          isRTL={isRTL}
                          muted={muted}
                          activeType={activeType}
                          setActiveType={setActiveType}
                          layoutMode={layoutMode}
                          isLoggedIn={isLoggedIn}
                          q={q}
                          filteredLaws={lawCards}
                          filteredFeqhBooks={filteredFeqhBooks}
                          filteredCollections={filteredCollections}
                          filteredPrinciples={filteredPrinciples}
                          filteredPrecedents={filteredPrecedents}
                          filteredOrders={filteredOrders}
                          setShowPaywall={setShowPaywall}
                          setPrecMode={(mode) => setPrecMode(mode as any)}
                          setSelectedHashtag={setSelectedHashtag}
                          catHasContent={catHasContent}
                          activeCat={activeCat}
                          hasResults={hasResults}
                          searchDegraded={searchDegraded}
                          searchCountLabels={searchCountLabels}
                          searchViewAllLabels={searchViewAllLabels}
                          docSubType={docSubType}
                          setDocSubType={setDocSubType}
                          officialMetaLocked={officialMetaLocked}
                          viewerHasFullAccess={viewerHasFullAccess}
                          resultsPending={searchPending}
                          searchFailed={searchFailed}
                          onSaveToFolder={setSaveDoc}
                        />
                        {/* Load More for Laws */}
                        {!isSearchActive && !lawsLoading && pagination.laws?.hasMore && activeType === "laws" && (
                          <div className="flex justify-center mt-6">
                            <button
                              onClick={() => loadMore('laws')}
                              disabled={pagination.laws.loadingMore}
                              className={`flex items-center gap-2 px-6 py-3 rounded-2xl border text-sm font-bold transition-all ${
                                isDark
                                  ? "bg-[#161b22] border-[#2d3748] text-white hover:bg-white/10"
                                  : "bg-white border-gray-200 text-[#0B3D2E] hover:bg-gray-50 shadow-sm"
                              } disabled:opacity-50`}
                            >
                              {pagination.laws.loadingMore ? (
                                <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-current"></div>
                              ) : (
                                <PhArrowDown size={16} weight="bold" />
                              )}
                              {isRTL
                                ? `تحميل المزيد (${dbLaws.length} من ${pagination.laws.total})`
                                : `Load More (${dbLaws.length} of ${pagination.laws.total})`
                              }
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    {activeType === "feqh" && (
                      <>
                        <FeqhTabContent
                          isDark={isDark}
                          isRTL={isRTL}
                          muted={muted}
                          feqhType={feqhType}
                          setFeqhType={setFeqhType}
                          feqhSubCat={feqhSubCat}
                          setFeqhSubCat={setFeqhSubCat}
                          filteredFeqhBooks={filteredFeqhBooks}
                          layoutMode={layoutMode}
                          isLoggedIn={isLoggedIn}
                          setShowPaywall={setShowPaywall}
                          activeCat={activeCat}
                          q={q}
                          viewerHasFullAccess={viewerHasFullAccess}
                          resultsPending={searchPending}
                          searchFailed={searchFailed}
                          onSaveToFolder={setSaveDoc}
                        />
                        {/* Load More for Feqh Books */}
                        {!isSearchActive && pagination.books?.hasMore && (
                          <div className="flex justify-center mt-6">
                            <button
                              onClick={() => loadMore('books')}
                              disabled={pagination.books.loadingMore}
                              className={`flex items-center gap-2 px-6 py-3 rounded-2xl border text-sm font-bold transition-all ${
                                isDark
                                  ? "bg-[#161b22] border-[#2d3748] text-white hover:bg-white/10"
                                  : "bg-white border-gray-200 text-[#0B3D2E] hover:bg-gray-50 shadow-sm"
                              } disabled:opacity-50`}
                            >
                              {pagination.books.loadingMore ? (
                                <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-current"></div>
                              ) : (
                                <PhArrowDown size={16} weight="bold" />
                              )}
                              {isRTL
                                ? `تحميل المزيد (${dbBooks.length} من ${pagination.books.total})`
                                : `Load More (${dbBooks.length} of ${pagination.books.total})`
                              }
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    {/* The laws tab lists every loaded row in one grid, so the next
                        page's placeholders go at its end. The other tabs page
                        their rows on the client; the button spinner covers them. */}
                    {pagingView && searchPaging?.loadingMore && pagingSection === "laws" && (
                      <ResultsSkeleton isDark={isDark} layoutMode={layoutMode} count={3} label="جارٍ تحميل المزيد من النتائج" className="mt-2" />
                    )}

                    {/* Load More for a single-section search: the next API page
                        (same query + filters), up to the API's depth cap. */}
                    {pagingView && searchPaging && (searchCanLoadMore || searchDepthCapped || searchPaging.error) && (
                      <div className="flex flex-col items-center gap-3 mt-6">
                        {searchPaging.error && (
                          <div role="alert" className={`w-full rounded-xl border px-4 py-3 text-sm font-medium ${
                            isDark ? "bg-red-950/20 border-red-500/30 text-red-200" : "bg-red-50 border-red-200 text-red-900"
                          }`}>
                            {searchPaging.error}
                          </div>
                        )}
                        {searchCanLoadMore && (
                          <button
                            type="button"
                            onClick={loadMoreSearchResults}
                            disabled={searchPaging.loadingMore}
                            className={`flex items-center gap-2 px-6 py-3 rounded-2xl border text-sm font-bold transition-all ${
                              isDark
                                ? "bg-[#161b22] border-[#2d3748] text-white hover:bg-white/10"
                                : "bg-white border-gray-200 text-[#0B3D2E] hover:bg-gray-50 shadow-sm"
                            } disabled:opacity-50`}
                          >
                            {searchPaging.loadingMore ? (
                              <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-current"></div>
                            ) : (
                              <PhArrowDown size={16} weight="bold" />
                            )}
                            {searchLoadMoreLabel}
                          </button>
                        )}
                        {searchDepthCapped && (
                          <p role="status" className={`w-full rounded-xl border px-4 py-3 text-sm font-medium ${
                            isDark ? "bg-amber-950/20 border-amber-500/30 text-amber-200" : "bg-amber-50 border-amber-200 text-amber-900"
                          }`}>
                            {SEARCH_DEPTH_CAP_NOTICE}
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}
              </AnimatePresence>
              </HighlightProvider>
            </div>

            {/* Left Column: Activity & Updates (Desktop Col 3, Mobile stacks at bottom) */}
            {showSidebars && (
              <aside className="lg:col-span-3 space-y-6 order-3 lg:order-3">
                <GamificationCard isDark={isDark} isRTL={isRTL} />
                {/* Owner test 2026-10-01: the in-force countdown lives here,
                    under «نشاطك القانوني المعتمد», not full-width above the
                    search bar. Mounted once: below lg this column stacks after
                    the results with the other tools, and «إخفاء الأدوات»
                    hides it with them. */}
                <EnactmentCountdownWidget isDark={isDark} isRTL={isRTL} />
                {/* l21-journal (delivery 30 Nov §1.5): «العدد الجديد» — renders nothing unless the journal is on and an issue is out. */}
                <JournalNewIssueCard isDark={isDark} />
                {/* «أحدث التحديثات التشريعية» (owner TODO P1-12): real laws only —
                    title, link and the «آخر تحديث تشريعي» date alone, from
                    /api/library/legislative-updates. It used to render a
                    hardcoded list of amendments that were never issued (T28-01,
                    removed 2026-10-15); it renders nothing when the list is empty. */}
                <LegislativeUpdates isDark={isDark} isRTL={isRTL} />
              </aside>
            )}

          </div>

          {/* Close library mode conditional */}
          </>)}

        </div>
      </section>

      <VerifiedReviewsSection hideForSubscribers className="mx-auto max-w-6xl px-4 pb-12" />
      {/* The site footer is printed once by ./layout.tsx, after the laws list. */}
            <PaywallModal isOpen={showPaywall} onClose={() => setShowPaywall(false)} isRTL={isRTL} isDark={isDark} />
      {/* Owner note ٠٤: one folder modal for every result card's «حفظ في مجلد». */}
      {saveDoc && (
        <FolderSelectionModal isOpen={true} onClose={() => setSaveDoc(null)} currentDoc={saveDoc} />
      )}
      <AdvancedSearchModal 
        isOpen={showAdvSearch} 
        onClose={() => setShowAdvSearch(false)} 
        isRTL={isRTL} 
        isDark={isDark} 
        onApplySearch={(query, section) => {
          setSearch(query);
          setActiveType(section);
          setShowAdvSearch(false);
        }}
      />
    </div>
  );
}
