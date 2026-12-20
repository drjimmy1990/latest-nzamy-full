"use client";

import { memo, useState, useCallback, useEffect, useRef, useMemo, Suspense } from "react";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight, ArrowUp, Crown, Stack, Check, Copy, BookOpen, Bookmark, Printer,
  ListBullets, X, Lock, Prohibit, Info, Clock, Gavel
} from "@phosphor-icons/react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { useTheme } from "@/components/ThemeProvider";
import Link from "next/link";
import { useUser } from "@/hooks/useUser";
import { useToolUsable } from "@/hooks/useToolUsable";
import { isSupabaseMode } from "@/lib/services/api";
import { getPreferences, patchPreferences, type RecentSession } from "@/lib/services/preferencesService";
import { recordLawOpened, type ReadingActivity } from "@/lib/services/readingActivityStats";
import { PrintWatermark } from "@/app/laws/components/PrintWatermark";
import { isRepealedArticleStatus, type LawArticle, type LawSystem, type RelatedLegislationItem } from "../data";
import { regulationNamesOf, splitAmendmentText } from "./_amendment-split";
import { isRepealedLawStatus, lawStatusForDetail } from "../law-status";
import { EMPTY_OFFICIAL_META, parseOfficialMeta, type LawOfficialMeta } from "./_official-meta";
import { getSelectedTextWithin } from "./_article-components";
import { OfficialMetaLockedRow } from "../components/OfficialMetaLockedRow";
import { getLawMeta, lawMetaFromDetail, SECTION_COLORS } from "../law-metadata-map";
import type { LawMetaEntry } from "../law-metadata-map";
import { PaywallModal } from "../components/PaywallModal";
import { useDraftCart } from "@/hooks/useDraftCart";
import ReportArticleIssueButton from "@/components/laws/ReportArticleIssueButton";
import {
  ArticleBlock,
  ArticleExplainModal,
  CommunityQuestionModal,
  DraftDrawer,
  LibraryAI,
  PreambleBlock,
  MD,
  RegulationBlockActions,
  type CartEntry,
} from "./_components";
import FolderSelectionModal from "@/components/laws/FolderSelectionModal";
import SidebarPanel from "./_sidebar";
import { LawSummaryBox } from "./_summary-box";
import { SubLegislationOptions } from "./_sub-legislation";
import { RelatedLawsModal } from "./_related-laws-modal";
import { readRelatedLegislation, relatedLawsButtonLabel } from "./_related-laws";
import { READER_TABS_FAB_CLEARANCE } from "./_reader-fab-clearance";
import { GeneralRegulationsSection, hasGeneralRegulationsBlock } from "./_general-regulations";
import { mergedSelection } from "@/lib/library/mergedSearch";
import { regulationOptions } from "./_regulation-options";
import { readSeparateDocuments } from "@/lib/library/separateDocuments";
import { buildChapterTree } from "./_chapter-tree";
import { READER_SCROLL_MARGIN_TOP, buildRegulationAnchors, jumpToReaderAnchor, regulationCardId } from "./_reader-anchors";
import { arrivalAnchorIds, regulationBlockDraftEntry, regulationBlockKeys, regulationBlocksByCard, type RegulationBlockView } from "./_regulation-block";
import {
  buildRegulationItems,
  instrumentFilterKey,
  regulationColorClasses,
  regulationIndexGroups,
  subLegislationBarOptions,
} from "./_regulation-items";
import { ResearchWorkspace } from "@/components/ResearchWorkspace";
import { apiSlug } from '@/utils/apiSlug';
import ScopedSearchPanel from "@/components/library/ScopedSearchPanel";
import LibrarySecurityLockNotice from "@/components/library/LibrarySecurityLockNotice";
import { LibraryDeviceLimitNotice } from "@/components/library/LibraryDeviceLimitNotice";
import { readerRefusalFrom, type ReaderRefusal } from "@/lib/library/readerRefusal";
import { matchArticleJump } from "./articleJump";
import { HighlightProvider, SearchLegendBar, useHighlight } from "@/components/search/MultiColorHighlight";
import { CitationProvider, type CitationReaderContext } from "./_citation-popover";
import { articlesByNumber } from "./_cite-status";
import { LawRefsBox, RefBox, RefBoxProvider, prefetchLawLinks, type RefBoxPageContext } from "./_ref-box";
import { isPageNumberedDocument } from "@/lib/library/pageLocator";
import { readFootnotes } from "@/lib/library/articleFootnotes";
import { logLibraryExport } from "@/lib/library/exportLogClient";

/**
 * Owner note ٠٦: on arrival — from the library search with `?q=` and maybe an
 * article `#hash` — go to the article named by the hash, else to the first
 * coloured match (as useScrollToFirstMark does). Rendered INSIDE
 * <HighlightProvider>: it reads the provider's root; from the page itself it
 * would see no provider. Once per arrival — a later view switch does not jump.
 */
function ReaderArrivalScroll({ query, deps }: { query: string; deps: readonly unknown[] }) {
  const hl = useHighlight();
  const done = useRef(false);
  // The sticky colour bar sits under the navbar: anchors (READER_SCROLL_MARGIN_TOP)
  // land below it by its live height, 0 when it is not shown.
  useEffect(() => {
    const root = hl?.rootRef.current;
    if (!root) return;
    const html = document.documentElement;
    const bar = root.querySelector<HTMLElement>('[role="toolbar"]');
    const set = () => html.style.setProperty("--reader-legend-h", `${bar?.offsetHeight ?? 0}px`);
    set();
    const obs = bar ? new ResizeObserver(set) : null;
    if (bar) obs?.observe(bar);
    return () => {
      obs?.disconnect();
      html.style.removeProperty("--reader-legend-h");
    };
  }, [hl]);
  useEffect(() => {
    if (done.current) return;
    let hash = window.location.hash.slice(1);
    try { hash = decodeURIComponent(hash); } catch { /* keep it raw */ }
    // Owner v9 (OWN15-07 ب): a link to a regulation block this reader does not see lands on its law article.
    const target = arrivalAnchorIds(hash).map((id) => document.getElementById(id)).find(Boolean) ?? null;
    if (target) {
      done.current = true;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (!query.trim()) return;
    const first = hl?.rootRef.current?.querySelector<HTMLElement>("mark[data-hl-term]");
    if (first) {
      done.current = true;
      first.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, hl, ...deps]);
  return null;
}

/**
 * N02-3/4 (batch l11): at lg+ the floating buttons (scroll-to-top on the
 * start side, the site's WhatsApp / draft buttons on the end side, both
 * 1.25rem from the bottom, ≈56px tall) sit over the two side columns, never
 * over the article column (12-column grid, max 1280px). The bottom of each
 * sticky side column is padded by more than their height, so its last rows
 * (the index's last articles, the tools card) scroll clear of them.
 */
const READER_ASIDE_FAB_CLEARANCE = "pb-24";

/** l26: one stable empty list, so a law without related files hands the popup the same array. */
const EMPTY_RELATED_LAWS: RelatedLegislationItem[] = [];

/**
 * One card of the flat «التشريعات الفرعية» view. Memoised for the same reason
 * as ArticleBlock (A-72, ./_components.tsx): scrolling changes `activeId`, and
 * only the card whose `isActive` flips should render again, not every card of
 * every merged regulation.
 * l26 (task 10, library note 03): the inline-start stripe is its instrument's
 * colour (_regulation-items.ts), and a click selects the card like an article.
 * Owner v9 (16 Dec 2026, OWN15-07 ب): the card has the block's own actions.
 * Its link is the box's id (`block.id`), not the card's: a link opens on
 * «عرض الكل», where this card is not on the page.
 */
const RegulationCard = memo(function RegulationCard({ cardId, text, isActive, isDark, isRTL, fontClass, stripeClass, onSelect, block, lawName, isReadingMode, inDraft, onToggleDraft, onExplain, explainUsable }: {
  cardId: string; text: string; isActive: boolean; isDark: boolean; isRTL: boolean; fontClass: string;
  stripeClass: string; onSelect: (cardId: string) => void;
  /** null: a card with no box under a law article (none is expected) — no actions. */
  block: RegulationBlockView | null;
  lawName: string; isReadingMode: boolean; inDraft: boolean;
  onToggleDraft: (block: RegulationBlockView) => void;
  onExplain: (block: RegulationBlockView) => void;
  explainUsable: boolean;
}) {
  return (
    <div
      id={cardId}
      // A contents-list jump lands the card just below the fixed bar.
      style={{ scrollMarginTop: READER_SCROLL_MARGIN_TOP }}
      onClick={() => onSelect(cardId)}
      className={`rounded-xl border border-s-4 ${stripeClass} p-4 ${isDark ? "bg-zinc-900" : "bg-white shadow-sm"} ${
        isActive
          ? isDark ? "border-[#C8A762]/50" : "border-amber-400"
          : isDark ? "border-white/[0.07]" : "border-slate-200"
      }`}
    >
      {block && !isReadingMode && (
        <RegulationBlockActions
          block={block}
          containerId={cardId}
          lawName={lawName}
          isDark={isDark}
          isRTL={isRTL}
          inDraft={inDraft}
          onToggleDraft={onToggleDraft}
          onExplain={onExplain}
          explainUsable={explainUsable}
        />
      )}
      <MD text={text} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
    </div>
  );
});

function LawSystemPageContent() {
  const { isDark, isRTL }  = useTheme();
  const { isLoggedIn, loading: authLoading } = useUser();

  // ── Phase 6: reading activity + recent sessions ride the server for
  // signed-in users (getPreferences/patchPreferences); guests keep the
  // browser. `prefsLoaded` gates the first write until the one-time read
  // below has resolved (or determined this is a guest), so a signed-in
  // user's counters are never overwritten with an empty stub.
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [serverReadingActivity, setServerReadingActivity] = useState<ReadingActivity | null>(null);
  const [serverRecentSessions, setServerRecentSessions] = useState<RecentSession[] | null>(null);

  const [showFolderModal, setShowFolderModal] = useState(false);
  const params = useParams();
  const slug = (params?.slug as string) ?? "companies-law";

  // LIB-17 (2026-09-25): derived from the ONE law-detail response in loadLaw
  // below. A separate fetchLawMetadata() effect used to download the whole law
  // a second time just to count its articles.
  const [lawMeta, setLawMeta] = useState<LawMetaEntry>(() => getLawMeta(slug));

  const [showPaywall, setShowPaywall] = useState(false);
  const [showCart,    setShowCart]    = useState(false);
  /* The article index and the quick-jump search live in an `aside` that is
     `hidden lg:block` with no mobile counterpart, so a phone reader — the
     commonest way anyone reads a law — lost the only means of navigating
     between articles. This opens the same panel as a bottom sheet below
     lg; the desktop aside is untouched. */
  const [showIndexSheet, setShowIndexSheet] = useState(false);
  // l26 (task 10): the header's «تشريعات مرتبطة (N)» popup.
  const [showRelatedLaws, setShowRelatedLaws] = useState(false);
  const closeRelatedLaws = useCallback(() => setShowRelatedLaws(false), []);
  const [activeId,    setActiveId]    = useState<string>("art-1");
  // l26 (task 10): the regulation item (a box of «عرض الكل») or flat card last
  // clicked or scrolled to; it counts only while its law article is `activeId`.
  const [activeRegItemRaw, setActiveRegItemRaw] = useState<string | null>(null);
  const [explainArticle, setExplainArticle] = useState<LawArticle | null>(null);
  // Owner v9 (OWN15-07 ب): «اشرح لي» pressed on one merged regulation block.
  const [explainBlock, setExplainBlock] = useState<RegulationBlockView | null>(null);
  // l16 review: may this reader run «اشرح لي» (asked once for the whole page; a
  // card shows the price only when the answer is yes)
  const explainUsable = useToolUsable("library-assistant");
  // Starts empty. This used to default to a bundled COMPANIES_LAW (deleted, q390), which meant
  // every law page — whichever one you opened — briefly rendered نظام الشركات
  // while its own data loaded. The `if (!law)` guard below the loading/error
  // early-returns is what lets the rest of the component keep reading `law.x`.
  const [law, setLaw] = useState<LawSystem | null>(null);
  // The server-enforced free-article count for THIS law, straight off
  // `paywall.freeLimit` in the API response below (checkLibraryAccess — folds
  // in any per-law override, not just the platform default). Kept separate
  // from `law` because LawSystem has no paywall field; PaywallModal falls
  // back to its own default when this is still null (loading, or the fetch
  // failed before setting it).
  const [libraryFreeLimit, setLibraryFreeLimit] = useState<number | null>(null);
  // `paywall.hasFullAccess` from the same response: full library access (a
  // Pro+ tier, an active library grant, or an admin) or a whitelisted law.
  // ArticleBlock locks an article on it, never on the client's tier.
  // O15 (owner file 16 §2b-ii, batch l11): tri-state — null until THIS law's
  // response arrives. A surface keyed on it draws a lock on `false` only, so
  // nothing shows a lock before the entitlement is known. An article's own
  // lock still comes from the server's per-article `free` (same response).
  const [viewerHasFullAccess, setViewerHasFullAccess] = useState<boolean | null>(null);
  // File 16 §2 (batch l9): the viewer's own library entitlement
  // (`paywall.isSubscriber`), null until THIS law's response arrives — so no
  // «اشترك» card is ever drawn on a guess (the sidebar shows it on false only).
  const [viewerIsSubscriber, setViewerIsSubscriber] = useState<boolean | null>(null);
  // T28-22/23/26: official-publication fields (lock flag, official URL, Umm
  // al-Qura issue, the law that replaced a repealed one). Held beside `law`
  // rather than inside it — the LawSystem mapping below is a shared whitelist.
  const [officialMeta, setOfficialMeta] = useState<LawOfficialMeta>(EMPTY_OFFICIAL_META);
  // T28-22: the API withholds the preamble (it opens with the decree card)
  // from a non-subscriber and says so here.
  const [preambleLocked, setPreambleLocked] = useState(false);
  // A document whose official text is not published has no articles, only a
  // notice (parser: text_availability official_text_unpublished → the law's
  // description). The API sends it as `notice`; shown without an article number.
  const [lawNotice, setLawNotice] = useState("");
  // "not-found" = the API answered 404; "failed" = any other failure (a 500
  // from a failed query, a network error). They get different copy: telling a
  // reader a law does not exist when we merely failed to load it is wrong.
  // "refused" = the library quota said no (owner 2026-11-07): 423 → the lock
  // dialog, 429 → the calm hourly / daily / rate message (readerRefusal.ts).
  const [loadError, setLoadError] = useState<false | "not-found" | "failed" | "refused">(false);
  const [readerRefusal, setReaderRefusal] = useState<ReaderRefusal | null>(null);
  const [loading, setLoading] = useState(true);
  const [jumpQuery,  setJumpQuery]  = useState("");  // بحث سريع للمواد
  const [fontSize,        setFontSize]        = useState<"normal"|"large"|"xlarge">("normal"); // حجم الخط
  const [showCommunity,   setShowCommunity]   = useState(false); // popup اسأل المجتمع
  const isScrolling = useRef(false);                 // منع تعارض scroll و click
  const [isReadingMode, setIsReadingMode] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false); // زر العودة لأعلى

  // ── Scroll-to-Top observer ──
  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 400);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);
  
  const searchParams = useSearchParams();
  // Owner note ٠٦: the search the reader arrived with (/laws result → ?q=).
  // It COLOURS the matches only — it never feeds jumpQuery / jumpArticles,
  // so every other article stays on the page (read in full context).
  const arrivalQuery = searchParams?.get("q") ?? "";
  // BUG-LIB-04 (S1 Task 11): the colours come from ?q= only. The sidebar box
  // is «انتقل إلى مادة» — navigation, not a second search bar; the reader's
  // one search is ScopedSearchPanel.
  const highlightQuery = arrivalQuery;
  const router = useRouter();
  const pathname = usePathname();
  // «✕ مسح الألوان»: empty the box and drop ?q= (other params and the #hash kept, no scroll jump).
  const clearHighlight = useCallback(() => {
    if (!searchParams?.get("q")) return;
    const next = new URLSearchParams(searchParams.toString());
    next.delete("q");
    const qs = next.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}${window.location.hash}`, { scroll: false });
  }, [searchParams, router, pathname]);
  const initialViewMode = (searchParams?.get("viewMode") as "all" | "law" | "regulation" | "appendix") || "all";
  const [viewMode, setViewMode] = useState<"all" | "law" | "regulation" | "appendix">(initialViewMode);
  const [selectedRegName, setSelectedRegName] = useState<string | null>(null); // فلتر اللائحة المختارة عند تعددها

  useEffect(() => {
    const mode = searchParams?.get("viewMode");
    if (mode === "all" || mode === "law" || mode === "regulation" || mode === "appendix") {
      setViewMode(mode);
    }
  }, [searchParams]);

  // The view-mode switcher is hidden for a law with nothing to switch to
  // (T28-09). A catalogue chip can still arrive with ?viewMode=regulation or
  // appendix; with the switcher gone that would leave an empty list and no
  // way back, so such a law always shows «عرض الكل» (independent review m3).
  // Owner spec 06 (l14): the documents linked by parent_law_id count too — the
  // permanent «التشريعات الفرعية (N)» box is gone, so the tab is their way in.
  const hasLinkedSubLegislation = (law?.subLegislation?.children?.length ?? 0) > 0;
  // Owner v10 (R29 Q5, 19 Dec 2026): so do the names in the law's list that are files of their own.
  const hasSeparateDocuments = (law?.separateDocuments?.length ?? 0) > 0;
  // l26 (task 10): the children and the owner's related / affected / repealed files.
  const relatedLaws = law?.relatedLegislation ?? EMPTY_RELATED_LAWS;
  // l21 regs (library §2.3): «لائحة عامة» / «آليات مرتبطة» — false until the full reload sends them.
  const hasGeneralRegulations = hasGeneralRegulationsBlock(law);
  const hasViewModeChoices = !!law && (
    law.chapters.some(ch => ch.articles.some(a => a.regulations && a.regulations.length > 0)) ||
    (law.regulationInstrumentsLocked ?? 0) > 0 ||
    hasLinkedSubLegislation ||
    hasSeparateDocuments ||
    hasGeneralRegulations ||
    (law.appendices?.length ?? 0) > 0
  );
  useEffect(() => {
    if (law && !hasViewModeChoices && viewMode !== "all") setViewMode("all");
  }, [law, hasViewModeChoices, viewMode]);

  // Cart: global, backed by localStorage via useDraftCart
  const { cart, setCart } = useDraftCart();

    // ── Dynamic slug loading (API-backed) ──────────────────────────────────
  useEffect(() => {
    // A slow response for the PREVIOUS slug must not overwrite this one's
    // law/meta after a client-side navigation.
    let cancelled = false;
    async function loadLaw() {
      // NOTE: `companies-law` used to short-circuit to a bundled COMPANIES_LAW (deleted, q390)
      // constant here, BEFORE the fetch — so the reader never asked the database
      // for it. Measured: the database holds 281 articles for that law and the
      // bundled constant held 17, so 264 articles were invisible, and because no
      // request was made the SERVER-SIDE paywall never ran for it either (the
      // 13 "locked" articles shipped in full inside the JS bundle).
      //
      // A second fallback here did `await import('@/constants/laws/<slug>.json')`.
      // That directory does not exist in the repo at all, so the import always
      // threw and the catch set loadError — identical to having no fallback,
      // except it also emitted a build warning on every build.
      //
      // Both are gone: every law now takes the same API path.
      try {
        setLoadError(false);
        setReaderRefusal(null);
        setLoading(true);
        // Reset to the static entry for THIS slug first, so a law that fails
        // to load never shows the previous law's metadata.
        setLawMeta(getLawMeta(slug));
        setOfficialMeta(EMPTY_OFFICIAL_META);
        setPreambleLocked(false);
        setViewerHasFullAccess(null);
        setViewerIsSubscriber(null);
        setLawNotice("");
        const res = await fetch(`/api/library/laws/${apiSlug(slug)}`);
        if (cancelled) return;
        if (!res.ok) {
          console.warn(`[LawReader] Law "${slug}" failed to load from the API (${res.status})`);
          // 403 device_limit: owner ٤٢٧, the third device (readerRefusal.ts).
          if (res.status === 423 || res.status === 429 || res.status === 403) {
            const refusalBody: unknown = await res.json().catch(() => null);
            if (cancelled) return;
            const refusal = readerRefusalFrom(res.status, refusalBody, Date.now());
            if (refusal) {
              setReaderRefusal(refusal);
              setLoadError("refused");
              setLoading(false);
              return;
            }
          }
          setLoadError(res.status === 404 ? "not-found" : "failed");
          setLoading(false);
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        setLawMeta(lawMetaFromDetail(slug, data));
        setLibraryFreeLimit(
          typeof data?.paywall?.freeLimit === "number" ? data.paywall.freeLimit : null,
        );
        setViewerHasFullAccess(data?.paywall?.hasFullAccess === true);
        setViewerIsSubscriber(typeof data?.paywall?.isSubscriber === "boolean" ? data.paywall.isSubscriber : null);
        setOfficialMeta(parseOfficialMeta(data));
        setPreambleLocked(data?.preambleLocked === true);
        setLawNotice(typeof data?.notice === "string" ? data.notice.trim() : "");
        // Transform API response to match LawSystem interface
        setLaw({
          id: data.id || data.slug,
          slug: data.slug,
          title: data.title,
          titleEn: data.titleEn || '',
          documentType: data.documentType || '',
          issuanceDecree: data.issuanceDecree || '',
          issuanceDate: data.issuanceDate || '',
          source: data.source || '',
          // ك-02 (2026-08-23): whitelist mapping — omitting a field here
          // silently discards it (see the `originalText` note below this
          // block from an earlier incident of the same kind).
          law_status: lawStatusForDetail(data.law_status),
          parentLawId: data.parentLawId || '',
          parentLaw: data.parentLaw || '',
          enablingArticle: data.enablingArticle || '',
          parentLawLink: data.parentLawLink && typeof data.parentLawLink.slug === 'string'
            ? { slug: data.parentLawLink.slug, title: data.parentLawLink.title || data.parentLaw || '' }
            : null,
          preamble: data.preamble || '',
          chapters: (data.chapters || []).map((ch: { title: string; articles: LawArticle[]; id?: unknown; level?: unknown; parentChapterId?: unknown }) => ({
            title: ch.title,
            // Two-level chapters (migration 20261004_02): carried only when the
            // API sends them; without them the chapter renders as it always did.
            ...(typeof ch.id === 'string' && ch.id ? { id: ch.id } : {}),
            ...(ch.level === 1 || ch.level === 2 ? { level: ch.level } : {}),
            ...(typeof ch.parentChapterId === 'string' && ch.parentChapterId ? { parentChapterId: ch.parentChapterId } : {}),
            articles: (ch.articles || []).map((a: LawArticle) => {
              // O12 / T14b (owner file 16 §3, batch l11): «تعديل:» notes and «نص …
              // قبل التعديل» wordings left open at the end of the text by data
              // loaded before l9-parser's split move to «الإصدارات السابقة». Done
              // HERE, once, so the body, copy, drafter, cart, explain, search and
              // diff all read the clean current text. A repealed article keeps its
              // own split (_repealed-article.ts). Display only, on the text this
              // viewer was already sent (a locked article's preview is only cleaned).
              const split = isRepealedArticleStatus(a.status || "") ? null : splitAmendmentText(a.text || '', regulationNamesOf(a));
              return ({
              id: a.id,
              num: a.num,
              // Raw locator parts — the citation builder uses these instead of
              // regex-stripping the display label.
              number: a.number,
              numberText: a.numberText,
              title: a.title || '',
              // Detail API already normalizes article status. Keep this client
              // boundary fail-closed as well: a malformed empty payload must
              // not render as evidence that the article is active.
              status: a.status || 'status_undeclared',
              free: a.free ?? true,
              text: split ? split.current : a.text || '',
              liftedVersions: split && a.free !== false ? split.lifted : undefined,
              // This mapping is a whitelist: anything omitted here is silently
              // discarded before the renderer ever sees it. originalText was
              // omitted, so the article's superseded wording never arrived —
              // and for a repealed article that IS the article (1,613 of 1,862
              // have an empty `text` and their whole substance in originalText).
              originalText: a.originalText,
              historicRegulationText: a.historicRegulationText,
              // l21 (§2.2م): «حواشٍ» — the API sends them for unlocked articles only.
              footnotes: readFootnotes(a.footnotes),
              // Owner 2026-11-07: the regulation section's subtitle (law API).
              regulationHeading: a.regulationHeading,
              executiveReg: a.executiveReg,
              regulations: a.regulations,
              amendments: a.amendments,
              instrument: a.instrument,
            });
            }),
          })),
          // N2.1: sent by the law route only to viewers LAW_SUMMARY_AUDIENCE
          // admits; this mapping is a whitelist, so the label must be named too.
          summary: data.summary || '',
          summaryLabel: data.summaryLabel || '',
          metadata_card: data.metadata_card || null,
          appendices: data.appendices || null,
          regulationPreamble: data.regulationPreamble || '',
          regulationInstruments: data.regulationInstruments || [],
          // F13: how many regulation articles the server withheld from the flat
          // view because their نظام article is behind the paywall. This mapping
          // is a whitelist — omitting it here would silently discard the only
          // signal that the «اللائحة وحدها» tab is showing less than the law has.
          regulationInstrumentsLocked: data.regulationInstrumentsLocked || 0,
          // File 16 §2: the full sub-legislation index (names and numbers, no text).
          regulationIndex: Array.isArray(data.regulationIndex) ? data.regulationIndex : [],
          // Library agent §1.8 (l10): the children by parent_law_id, already in
          // the owner's order. This mapping is a whitelist: named, or it is lost.
          subLegislation: data.subLegislation && Array.isArray(data.subLegislation.children)
            ? { count: data.subLegislation.children.length, children: data.subLegislation.children }
            : null,
          // l26 (task 10): «تشريعات مرتبطة (N)»; read field by field (_related-laws.ts).
          relatedLegislation: readRelatedLegislation(data.relatedLegislation),
          separateDocuments: readSeparateDocuments(data.separateDocuments),
          // l21 regs (library §2.3): sent only after the full reload; this mapping is a whitelist.
          generalRegulations: data.generalRegulations && Array.isArray(data.generalRegulations.groups)
            ? data.generalRegulations
            : null,
          relatedMechanisms: Array.isArray(data.relatedMechanisms) ? data.relatedMechanisms : [],
        } as LawSystem);
      } catch (err) {
        if (cancelled) return;
        console.error('[LawReader] Failed to load law:', err);
        setLoadError("failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadLaw();
    return () => { cancelled = true; };
  }, [slug]);

  // ── Load server-side preferences once (signed-in users only) ────────────
  // Runs once per session's auth resolution — not per slug — since the whole
  // point is a single read followed by patches, not a re-read per law page.
  useEffect(() => {
    if (authLoading) return; // wait for the session to settle before deciding guest vs. signed-in
    if (!isLoggedIn || !isSupabaseMode) { setPrefsLoaded(true); return; }
    let cancelled = false;
    getPreferences().then(prefs => {
      if (cancelled) return;
      setServerReadingActivity(prefs?.readingActivity ?? null);
      setServerRecentSessions(prefs?.recentSessions ?? null);
      setPrefsLoaded(true);
    });
    return () => { cancelled = true; };
  }, [authLoading, isLoggedIn]);

  // ── Reading-activity counters (nzamy_activity) ───────────────────────────
  // Server (preferences.readingActivity) for signed-in users; the browser for
  // guests. The week/month rolling-window reset lives in the pure, tested
  // recordLawOpened() helper (src/lib/services/readingActivityStats.ts) —
  // this used to be two duplicated inline blocks here, which double-counted
  // every law opened.
  useEffect(() => {
    // `law.slug !== slug` catches the render between a navigation and the
    // new fetch resolving, where `slug` (the URL param) has already changed
    // but `law` still holds the PREVIOUS law's data — `setLaw` is never
    // cleared to null before the next fetch. Without this guard that render
    // would record the new slug against the old law's title.
    if (authLoading || !prefsLoaded || !slug || !law?.title || law.slug !== slug) return;
    if (isLoggedIn && isSupabaseMode) {
      const next = recordLawOpened(serverReadingActivity);
      setServerReadingActivity(next);
      patchPreferences({ readingActivity: next }).catch(err => {
        console.error("[LawReader] patchPreferences(readingActivity) failed:", err);
      });
    } else {
      try {
        const raw = localStorage.getItem("nzamy_activity");
        const next = recordLawOpened(raw ? JSON.parse(raw) : null);
        localStorage.setItem("nzamy_activity", JSON.stringify(next));
      } catch {}
    }
    // serverReadingActivity is read, not a trigger — including it would fire
    // this effect again on every patch, double-counting the same law visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, law?.title, prefsLoaded, authLoading, isLoggedIn]);

  // ── Recent sessions (nzamy_recent_sessions) ──────────────────────────────
  // Server (preferences.recentSessions, capped at 10 by the route) for
  // signed-in users; the browser for guests. The title is carried on the
  // session entry itself — there is no separate `nzamy_law_title_*` cache.
  useEffect(() => {
    // Same navigation-race guard as the reading-activity effect above.
    if (authLoading || !prefsLoaded || !slug || !law?.title || law.slug !== slug) return;
    const entry: RecentSession = {
      slug,
      title: law.title,
      titleEn: law.titleEn || law.title,
      catId: lawMeta.section_code ? `SA-${lawMeta.section_code}` : "SA-00",
      type: "law",
      openedAt: new Date().toISOString(),
    };
    if (isLoggedIn && isSupabaseMode) {
      const filtered = (serverRecentSessions ?? []).filter(s => !(s.slug === slug && s.type === "law"));
      const next = [entry, ...filtered].slice(0, 10);
      setServerRecentSessions(next);
      patchPreferences({ recentSessions: next }).catch(err => {
        console.error("[LawReader] patchPreferences(recentSessions) failed:", err);
      });
    } else {
      try {
        const raw = localStorage.getItem("nzamy_recent_sessions");
        const sessions = raw ? JSON.parse(raw) : [];
        const filtered = Array.isArray(sessions) ? sessions.filter((s: any) => !(s.slug === slug && s.type === "law")) : [];
        localStorage.setItem("nzamy_recent_sessions", JSON.stringify([entry, ...filtered].slice(0, 10)));
      } catch {}
    }
    // serverRecentSessions is read, not a trigger — see the note above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, law?.title, lawMeta, prefsLoaded, authLoading, isLoggedIn]);

  // Listen to open folder modal from mobile trigger stacked FAB
  useEffect(() => {
    const handleOpenFolder = () => setShowFolderModal(true);
    window.addEventListener("nzamy-open-folder-modal", handleOpenFolder);
    return () => window.removeEventListener("nzamy-open-folder-modal", handleOpenFolder);
  }, []);

  // Current Document Meta for folder auto-add
  const currentDoc = useMemo(() => {
    const meta = getLawMeta(slug);
    // ⚠️ `law` is null until the first fetch resolves, and this memo runs during
    // that render. The `as any` cast hides that from the type checker entirely —
    // `tsc --noEmit` reports zero errors either way — so the optional chaining
    // here is load-bearing, not cosmetic.
    //
    // It is also easy to "verify" as working when it is not: getLawMeta returns
    // {} for any slug absent from law-metadata-map.ts, so `meta.section_code` is
    // falsy and the `||` falls through to this dereference. companies-law HAS a
    // section_code in that map, so testing that page alone passes while most of
    // the 1,532-document corpus throws.
    const sectionCode = meta.section_code || (law as any)?.section_code;
    return {
      slug,
      title: law?.title ?? "",
      titleEn: law?.titleEn || law?.title || "",
      catId: sectionCode ? `SA-${sectionCode}` : "SA-00",
      type: "law" as const
    };
  }, [slug, law]);

  // ك-13: `executiveReg` كان الشكل الوحيد القديم (مادة واحدة = كتلة لائحة
  // مدموجة واحدة). `regulations[]` (مصفوفة، مادة لائحة واحدة لكل عنصر مع
  // regNum حقيقي) هو المصدر الحيّ الآن — route.ts ما زال يبني executiveReg
  // بدمج نفس المصفوفة (ref مُفرَّق بفاصلة، text مدموج بسطرين فارغين) لأجل
  // مستهلكين لم يُرحَّلوا بعد؛ هذه الدالة تُعيد بناء نفس الدمج محلياً بدل
  // القراءة من executiveReg، فتحافظ حرفياً على سلوك كل الاستدلالات أدناه
  // (extractRegFullName/extractRegNum) بلا أي تغيير بمنطقها الداخلي.
  const getMergedReg = (art: any): { ref: string; text: string } | null => {
    if (!art.regulations || art.regulations.length === 0) return null;
    const distinctRefs = Array.from(
      new Set(art.regulations.map((r: any) => String(r.ref || "")).filter(Boolean)),
    );
    return {
      ref: distinctRefs.join("، "),
      text: art.regulations.map((r: any) => String(r.text || "")).join("\n\n"),
    };
  };

  // ── كشف أسماء اللوائح المتعددة في النظام الواحد ──────────────────────────
  // ── كشف الأسماء الكاملة للتشريعات الفرعية (لوائح/قواعد/ضوابط/تعليمات) ──
  const extractRegFullName = (art: any): string => {
    // 1) إذا كانت المادة مدمجة ولها لائحة (regulations[])
    const mergedReg = getMergedReg(art);
    if (mergedReg) {
      const ref = mergedReg.ref.trim();
      const text = mergedReg.text.trim();

      // محاولة استخراج الاسم من أول خط عريض في متن نص اللائحة (وهي الطريقة الأدق والأسلم للوائح المدمجة)
      const boldMatch = text.match(/^\s*\*\*(.+?):\*\*/) || text.match(/^\s*\*\*(.+?)\*\*/);
      if (boldMatch) {
        const candidate = boldMatch[1].trim();
        // نتأكد أن الاسم المستخرج هو اسم اللائحة وليس مجرد كلمة المادة
        if (candidate.length > 5 && 
            !candidate.match(/^المادة\s+/) && 
            (candidate.includes("اللائحة") || candidate.includes("الائحة") || candidate.includes("قواعد") || candidate.includes("ضوابط") || candidate.includes("تعليمات") || candidate.includes("ملحق"))) {
          return candidate;
        }
      }

      if (ref) {
        const cleaned = ref
          .replace(/^من\s+/, "")
          .replace(/^المادة\s+المقابلة\s+(في|من)\s+/, "")
          .replace(/^المواد\s+المقابلة\s+(في|من)\s+/, "")
          .trim();
        // نتأكد أن الاسم النظيف ليس مجرد رقم مادة
        if (cleaned.length > 20) return cleaned;
        if (cleaned.length > 5 && 
            !cleaned.match(/^اللائحة\s*التنفيذية\s*$/) && 
            !cleaned.match(/^المادة\s+/) && 
            !cleaned.match(/^(الأولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|السابعة|الثامنة|التاسعة|العاشرة)/)) {
          return cleaned;
        }
      }
      
      // Fallback للنوع من ref+text
      const combined = ref + " " + text;
      if (combined.includes("قواعد التطبيق")) return "قواعد التطبيق";
      if (combined.includes("القواعد التنفيذية")) return "القواعد التنفيذية";
      if (combined.includes("ضوابط التطبيق")) return "ضوابط التطبيق";
      if (combined.includes("الضوابط")) return "الضوابط";
      if (combined.includes("تعليمات التطبيق")) return "تعليمات التطبيق";
      if (combined.includes("التعليمات")) return "التعليمات";
      if (combined.includes("اللائحة التنفيذية")) return "اللائحة التنفيذية";
      if (combined.includes("اللائحة")) return "اللائحة";
      return ref.substring(0, 40).trim() || "التشريع الفرعي";
    }

    // 2) إذا كانت المادة مستقلة (instrument: لائحة أو ملحق)
    if (art.instrument === "لائحة" || art.instrument === "ملحق") {
      const text = art.text || "";
      // محاولة استخراج الاسم من أول bold label في النص (مثال: > **لائحة الوثائق القضائية:**)
      const boldMatch = text.match(/^\s*>\s*\*\*(.+?):\*\*/m) || text.match(/>\s*\*\*(.+?)\*\*/m);
      if (boldMatch) {
        return boldMatch[1].trim();
      }
      return art.instrument === "لائحة" ? "لائحة مستقلة" : "ملحق مستقل";
    }

    return "النظام الأساسي";
  };

  const availableRegNames = useMemo(() => {
    const names = new Set<string>();
    if (!law?.chapters) return [];
    for (const ch of law.chapters) {
      for (const art of ch.articles) {
        if ((art.regulations && art.regulations.length > 0) || art.instrument === "لائحة" || art.instrument === "ملحق") {
          const regName = extractRegFullName(art);
          if (regName && regName !== "النظام الأساسي") {
            names.add(regName);
          }
        }
      }
    }
    return Array.from(names);
  }, [law]);


  const regulationTabLabel = useMemo(() => {
    // إذا كان هناك نوع واحد فقط → نسميه باسمه (مثل "اللائحة التنفيذية فقط" أو "الضوابط فقط")
    // إذا كان هناك أكثر من نوع → "التشريعات الفرعية" (شامل)
    // وكذلك إذا رُبطت بالنظام ملفات مستقلة (parent_law_id): التبويب يجمعها كلها.
    if (availableRegNames.length === 1 && !hasLinkedSubLegislation && !hasSeparateDocuments) {
      const name = availableRegNames[0];
      // اسم قصير → نضيف "فقط"
      if (name.length <= 25) return isRTL ? `${name} فقط` : "Sub-legislation Only";
      // اسم طويل → نختصره
      return isRTL ? "التشريعات الفرعية" : "Sub-legislation";
    }
    return isRTL ? "التشريعات الفرعية" : "Sub-legislation";
  }, [availableRegNames, hasLinkedSubLegislation, hasSeparateDocuments, isRTL]);

  // ── The flat «التشريعات الفرعية» view (law.regulationInstruments) renders
  // regulation cards, not نظام articles. Its cards carry ids, and each نظام
  // article maps to the first card of its own rows, so the contents list can
  // jump there (owner report 2026-10-03; _reader-anchors.ts). The instrument
  // filter is applied: a hidden card is not an anchor.
  // Memoised on the law, so jumpArticles below recomputes only on a new law or query.
  const allArticles  = useMemo(() => law?.chapters.flatMap(ch => ch.articles) ?? [], [law]);
  const flatRegulationData = !!law &&
    ((law.regulationInstruments?.length ?? 0) > 0 || (law.regulationInstrumentsLocked ?? 0) > 0);
  const flatRegulationView = flatRegulationData && viewMode === "regulation";
  const regulationAnchors = useMemo(
    () => buildRegulationAnchors(
      law?.regulationInstruments ?? [],
      law ? law.chapters.flatMap(ch => ch.articles) : [],
      selectedRegName,
    ),
    [law, selectedRegName],
  );
  const regulationAnchorFor = useCallback(
    (articleId: string) => regulationAnchors.anchorByArticleId.get(articleId),
    [regulationAnchors],
  );
  // l26 (task 10, library note 03 «طلب عرض اللوائح»): in «عرض الكل» each
  // regulation row under a law article is its own box, coloured by its
  // instrument (_regulation-items.ts). l27 (owner 6 Dec §٦.١): «عرض الكل» is
  // never filtered on a regulation any more — the chooser lives under
  // «التشريعات الفرعية» only, so a choice made there cannot narrow «عرض الكل»
  // where nothing on screen would show it or clear it. `selectedRegName`
  // filters the sub-legislation tab alone.
  const regulationItems = useMemo(
    () => buildRegulationItems(law?.regulationInstruments ?? [], allArticles),
    [law?.regulationInstruments, allArticles],
  );
  // Owner v9 (OWN15-07 ب): each flat card's block, for its own actions.
  const blocksByCard = useMemo(
    () => regulationBlocksByCard(regulationItems, allArticles, law?.title ?? ""),
    [regulationItems, allArticles, law?.title],
  );
  const chosenInstrument = flatRegulationData ? instrumentFilterKey(selectedRegName, law?.regulationInstruments ?? []) : null;
  const regulationItemsShown = regulationItems.byArticle;
  // The index of the sub-legislation: in its own view.
  const regulationIndexShown = flatRegulationView;
  const regIndexGroups = useMemo(
    () => regulationIndexGroups(law?.regulationIndex ?? [], law?.regulationInstruments ?? [], chosenInstrument, regulationItems.slots),
    [law?.regulationIndex, law?.regulationInstruments, chosenInstrument, regulationItems.slots],
  );
  // The chosen item or card, and its form in either view: a box stands for its
  // card, a card for its row's box. Only while its law article is the active
  // one — a later article (scroll, click, index) clears it without a write.
  const regItemOwnerOf = (id: string) =>
    regulationAnchors.articleIdByCardId.get(id) ?? regulationItems.articleIdByItemId.get(id);
  const activeRegItem = activeRegItemRaw && regItemOwnerOf(activeRegItemRaw) === activeId ? activeRegItemRaw : null;
  const activeRegulationCard = !activeRegItem ? null
    : regulationAnchors.articleIdByCardId.has(activeRegItem) ? activeRegItem
    : regulationItems.cardByItemId.get(activeRegItem) ?? null;
  const activeRegulationItem = !activeRegItem ? null
    : regulationItems.articleIdByItemId.has(activeRegItem) ? activeRegItem
    : regulationItems.itemIdByCard.get(activeRegItem) ?? null;
  const activeRegItemOwner = activeRegulationItem ? regulationItems.articleIdByItemId.get(activeRegulationItem) ?? null : null;
  // A click on a box or a card selects it as a click on a law article does.
  const selectRegulationItem = useCallback((articleId: string, itemId: string) => {
    setActiveId(articleId);
    setActiveRegItemRaw(itemId);
  }, []);
  const selectRegulationCard = useCallback(
    (cardId: string) => {
      const owner = regulationAnchors.articleIdByCardId.get(cardId);
      if (owner) selectRegulationItem(owner, cardId);
    },
    [regulationAnchors, selectRegulationItem],
  );
  // File 16 §2: an index entry jumps to its card; a chip filter that hides it is cleared first.
  const onRegulationCardJump = useCallback(
    (cardId: string) => {
      // l26: in «عرض الكل» the entry lands on its row's box under the law article.
      const itemId = flatRegulationView ? null : regulationItems.itemIdByCard.get(cardId);
      const owner = itemId ? regulationItems.articleIdByItemId.get(itemId) : regulationAnchors.articleIdByCardId.get(cardId);
      if (owner) selectRegulationItem(owner, itemId ?? cardId);
      if (itemId) {
        jumpToReaderAnchor(isScrolling, itemId);
        return;
      }
      if (document.getElementById(cardId)) {
        jumpToReaderAnchor(isScrolling, cardId);
        return;
      }
      setSelectedRegName(null);
      window.setTimeout(() => jumpToReaderAnchor(isScrolling, cardId), 80);
    },
    [regulationAnchors, regulationItems, flatRegulationView, selectRegulationItem],
  );
  // Owner spec 06 (l14): the «التشريعات الفرعية» tab's options, drawn directly
  // under the tabs — «الكل», the merged regulations (the flat view's
  // instruments; the names read off the articles for an old payload), then
  // the documents linked by parent_law_id. See _regulation-options.ts.
  const regOptions = useMemo(
    () => regulationOptions(
      flatRegulationData
        ? { instruments: law?.regulationInstruments, index: law?.regulationIndex, children: law?.subLegislation?.children }
        : { legacyNames: availableRegNames, children: law?.subLegislation?.children },
      law?.separateDocuments,
    ),
    [law, flatRegulationData, availableRegNames],
  );
  // l27 (owner 6 Dec §٦, screenshots 06–07): the chooser of the «التشريعات
  // الفرعية» tab only, its merged (and locked) regulations — never «عرض الكل»
  // or «النظام فقط», never a linked file (the header's «تشريعات مرتبطة (N)»
  // lists those). null = no row.
  const arrivalRegulation = searchParams?.get("regulation") ?? "";
  const arrivalTarget = useMemo(
    () => mergedSelection(arrivalRegulation, regOptions, law?.title ?? ""),
    [arrivalRegulation, regOptions, law],
  );
  // Owner v9 (16 Dec 2026, OWN16-21): a merged document opened by its name
  // opens at its first article, not at the first coloured word of the search.
  const arrivalInstrument = arrivalTarget?.kind === "merged"
    ? law?.regulationInstruments?.findIndex((i) => i.ref === arrivalTarget.key) ?? -1
    : -1;
  const arrivalCard = arrivalInstrument >= 0 ? regulationCardId(arrivalInstrument, 0) : null;
  useEffect(() => {
    // One stored article by article (`part`) has no one chip to choose: the tab stays whole.
    setSelectedRegName(arrivalTarget?.kind === "merged" && !arrivalTarget.part ? arrivalTarget.key : null);
    if (arrivalTarget?.kind === "locked") setShowPaywall(true);
    if (!arrivalCard) return;
    const jump = window.setTimeout(() => jumpToReaderAnchor(isScrolling, arrivalCard), 80);
    return () => window.clearTimeout(jump);
  }, [arrivalTarget, arrivalCard]);
  const regBarOptions = useMemo(() => subLegislationBarOptions(viewMode, regOptions), [viewMode, regOptions]);
  // Each chip's dot: its instrument's colour (a locked one has no key: no dot).
  const regOptionDot = useCallback(
    (key: string) => {
      const slot = regulationItems.slots.get(key);
      return slot === undefined ? null : regulationColorClasses(slot, isDark).dot;
    },
    [regulationItems.slots, isDark],
  );

  // ــ Intersection Observer: تحديث activeId عند السكرول تلقائياً ــــــــــــــــــ
  // Re-run on a view switch: the article cards are mounted per view, so the
  // elements observed for the previous view are gone.
  useEffect(() => {
    if (!law) return;
    const ids = law.chapters.flatMap(ch => ch.articles.map(a => a.id));
    const observers = ids.map(id => {
      const el = document.getElementById(id);
      if (!el) return null;
      const obs = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting && !isScrolling.current) {
            setActiveId(id);
          }
        },
        { rootMargin: "-20% 0px -60% 0px", threshold: 0 }
      );
      obs.observe(el);
      return obs;
    });
    return () => observers.forEach(o => o?.disconnect());
  }, [law, viewMode]);

  // l26 (task 10): the item boxes of «عرض الكل» — the box in the reading band
  // becomes the active item (its law article the active article), as the law
  // articles do above; a box leaving the band lets go of it. One observer for
  // every box, set up again whenever the boxes shown change.
  useEffect(() => {
    if (!law || viewMode !== "all" || regulationItemsShown.size === 0) return;
    const boxes = Array.from(document.querySelectorAll<HTMLElement>("[data-reg-item]"));
    if (boxes.length === 0) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (isScrolling.current) return;
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          const id = el.id;
          const owner = el.dataset.regItem;
          if (!id || !owner) continue;
          if (entry.isIntersecting) selectRegulationItem(owner, id);
          else setActiveRegItemRaw((prev) => (prev === id ? null : prev));
        }
      },
      { rootMargin: "-20% 0px -60% 0px", threshold: 0 },
    );
    boxes.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [law, viewMode, regulationItemsShown, selectRegulationItem]);

  // Same for the flat regulation view: a visible card marks its نظام article active.
  useEffect(() => {
    if (!law || !flatRegulationView) return;
    const observers = Array.from(regulationAnchors.articleIdByCardId.entries()).map(([cardId, articleId]) => {
      const el = document.getElementById(cardId);
      if (!el) return null;
      const obs = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting && !isScrolling.current) {
            // l26: and the card itself is the active one (not every card of that article).
            setActiveId(articleId);
            setActiveRegItemRaw(cardId);
          }
        },
        { rootMargin: "-20% 0px -60% 0px", threshold: 0 }
      );
      obs.observe(el);
      return obs;
    });
    return () => observers.forEach(o => o?.disconnect());
  }, [law, flatRegulationView, regulationAnchors]);

  const sectionColors = SECTION_COLORS[lawMeta.section_code ?? "00"];

  const activeArticle = allArticles.find(a => a.id === activeId) ?? null;
  const cartMap      = new Map(cart.map(e => [e.articleId, e]));
  const draftBlockKeys = regulationBlockKeys(cart);
  const explainBlockArticle = explainBlock ? allArticles.find(a => a.id === explainBlock.articleId) ?? null : null;

  // «انتقل إلى مادة» (BUG-LIB-04): the articles the sidebar box names by
  // number, locator or title — never by text (articleJump.ts). null = the box
  // is empty and the sidebar shows the chapter tree. The jump box never
  // filters the page body: every article stays on the page.
  const jumpArticles = useMemo(() => {
    if (!jumpQuery.trim()) return null;
    const ids = new Set(matchArticleJump(jumpQuery, allArticles));
    return allArticles.filter((a) => ids.has(a.id));
  }, [jumpQuery, allArticles]);

  const getOrCreateEntry = useCallback((a: LawArticle): CartEntry => {
    const mergedReg = getMergedReg(a);
    return {
      articleId: a.id, articleNum: a.num, articleTitle: a.title, articleText: a.text,
      lawName: law?.title ?? "", lawSlug: law?.slug ?? slug,
      execReg: mergedReg ? { ref: mergedReg.ref, text: mergedReg.text } : undefined,
      principles: [], precedents: [], isArticleAdded: false, isExecRegAdded: false,
    };
  }, [law?.title, law?.slug, slug]);

  const addArticle = useCallback((a: LawArticle) => {
    setCart(prev => {
      const exists = prev.find(e => e.articleId === a.id);
      if (exists) return prev.map(e => e.articleId === a.id ? { ...e, isArticleAdded: true } : e);
      return [...prev, { ...getOrCreateEntry(a), isArticleAdded: true }];
    });
  }, [getOrCreateEntry, setCart]);

  const removeArticle = useCallback((id: string) => {
    setCart(prev => {
      const exists = prev.find(e => e.articleId === id);
      if (!exists) return prev;
      const hasOthers = exists.isExecRegAdded || exists.principles.length > 0 || exists.precedents.length > 0;
      if (!hasOthers) return prev.filter(e => e.articleId !== id);
      return prev.map(e => e.articleId === id ? { ...e, isArticleAdded: false } : e);
    });
  }, [setCart]);

  // l26 fix round 1: `execReg` is the merge the card shows under a «عرض الكل»
  // regulation filter — stored as given, so the draft carries no hidden regulation.
  const addExecReg = useCallback((a: LawArticle, execReg?: { ref: string; text: string }) => {
    setCart(prev => {
      const exists = prev.find(e => e.articleId === a.id);
      if (exists) return prev.map(e => e.articleId === a.id ? { ...e, isExecRegAdded: true, ...(execReg ? { execReg } : {}) } : e);
      return [...prev, { ...getOrCreateEntry(a), isExecRegAdded: true, ...(execReg ? { execReg } : {}) }];
    });
  }, [getOrCreateEntry, setCart]);

  const removeExecReg = useCallback((id: string) => {
    setCart(prev => {
      const exists = prev.find(e => e.articleId === id);
      if (!exists) return prev;
      const hasOthers = exists.isArticleAdded || exists.principles.length > 0 || exists.precedents.length > 0;
      if (!hasOthers) return prev.filter(e => e.articleId !== id);
      return prev.map(e => e.articleId === id ? { ...e, isExecRegAdded: false } : e);
    });
  }, [setCart]);

  // Owner v9 (OWN15-07 ب): a regulation block is its own entry in the draft, in and out on one button.
  const toggleRegulationBlock = useCallback((block: RegulationBlockView) => {
    setCart(prev => prev.some(e => e.articleId === block.id)
      ? prev.filter(e => e.articleId !== block.id)
      : [...prev, regulationBlockDraftEntry(block, { title: law?.title ?? "", slug: law?.slug ?? slug })]);
  }, [law?.title, law?.slug, slug, setCart]);

  const clearAll = useCallback(() => setCart([]), [setCart]);
  // A-72: stable, so the memoised article cards (./_components.tsx) do not all
  // re-render on every scroll step — an inline arrow here is a new prop each time.
  const openPaywall = useCallback(() => setShowPaywall(true), []);

  // N2.6: a hit of the in-document search goes into the same cart, keyed by
  // the article's own id (the same entry the article card adds).
  const addScopedEntry = useCallback((entry: CartEntry) => {
    setCart(prev => prev.find(e => e.articleId === entry.articleId)
      ? prev.map(e => e.articleId === entry.articleId ? { ...e, isArticleAdded: true } : e)
      : [...prev, entry]);
  }, [setCart]);

  const muted  = isDark ? "text-zinc-400" : "text-slate-600";
  const border = isDark ? "border-white/[0.07]" : "border-slate-200";
  const card   = `rounded-2xl border ${isDark ? "bg-zinc-900" : "bg-white shadow-sm"}`;
  const lawTitle = (isRTL ? law?.title : law?.titleEn) ?? "";
  // Batch seo1: Arabic legal text reads at 16 px by default (was 13 px).
  const fontClass = { normal: "text-[16px]", large: "text-[18px]", xlarge: "text-[20px]" }[fontSize];

  // Batch l6-reader (N02-14/15): citation chips resolve against this law's own
  // articles, in the page — no request. Off for a page-numbered document (its
  // «الصفحة n» locators are not articles).
  const citationContext = useMemo<CitationReaderContext | null>(() => {
    if (!law || allArticles.length === 0) return null;
    if (isPageNumberedDocument(allArticles.map((a) => a.numberText ?? a.num))) return null;
    return {
      lawSlug: law.slug || decodeURIComponent(apiSlug(slug)),
      lawTitle: law.title,
      // O14: the merged regulations are this same file (owner file 16 §1).
      ownNames: Array.from(
        new Set(
          [
            ...(law.regulationIndex ?? []).map((g) => g.name),
            ...(law.regulationInstruments ?? []).flatMap((i) => [i.label ?? "", i.ref]),
          ]
            .map((n) => (n ?? "").trim())
            .filter(Boolean),
        ),
      ),
      lawType: law.documentType,
      parentSlug: law.parentLawLink?.slug ?? null,
      byNumber: articlesByNumber(allArticles),
      // A popover shows an article's text only when the reader holds it: unknown (null) is no.
      viewerHasFullAccess: viewerHasFullAccess === true,
      isDark,
      isRTL,
      isInCart: (id: string) => cart.some((e) => e.articleId === id && e.isArticleAdded),
      onAddArticle: addArticle,
      showPaywall: () => setShowPaywall(true),
    };
  }, [law, allArticles, slug, viewerHasFullAccess, isDark, isRTL, cart, addArticle]);

  // Batch l12 (owner L1): the law's links in ONE request, started beside the
  // law request (never after it), so the list under each article and the side
  // box draw without a spinner.
  useEffect(() => {
    prefetchLawLinks(decodeURIComponent(apiSlug(slug)));
  }, [slug]);

  // Batch l8-refbox (owner item 6): the links box beside the article, its
  // «عرض الكل» dialog and its text preview (l12: and the list under each article).
  const refBoxContext = useMemo<RefBoxPageContext | null>(() => {
    if (!law || allArticles.length === 0) return null;
    return {
      lawSlug: law.slug || decodeURIComponent(apiSlug(slug)),
      viewerHasFullAccess,
      isDark,
      isRTL,
      inlineTrigger: isReadingMode,
      showPaywall: () => setShowPaywall(true),
      addSameLawArticle: (articleId: string) => {
        const a = allArticles.find((x) => x.id === articleId);
        if (!a) return false;
        addArticle(a);
        return true;
      },
      addEntry: addScopedEntry,
      isInCart: (id: string) => cart.some((e) => e.articleId === id && e.isArticleAdded),
      articleLabel: (articleId: string) => allArticles.find((x) => x.id === articleId)?.num ?? "",
    };
  }, [law, allArticles, slug, viewerHasFullAccess, isDark, isRTL, isReadingMode, cart, addArticle, addScopedEntry]);

  // Copy DRAFT — HTML Clipboard (Bold في Word)
  const [copiedDraft, setCopiedDraft] = useState(false);
  const handleCopyDraft = async () => {
    if (cart.length === 0) return;
    const base = (name: string) => name.replace(/\s*ولوائحه التنفيذية.*/, "").trim();
    const plainParts = cart.map(e => {
      const parts: string[] = [];
      if (e.isArticleAdded) {
        const bn = base(e.lawName);
        parts.push(`${e.articleNum} من (${bn}):\n"${e.articleText}"`);
        if (e.execReg) parts.push(`${e.execReg.ref} من اللائحة التنفيذية ل (${bn}):\n"${e.execReg.text}"`);
      }
      return parts.join("\n\n");
    }).filter(Boolean).join("\n\n" + "═".repeat(40) + "\n\n");
    const htmlParts = cart.map(e => {
      const parts: string[] = [];
      if (e.isArticleAdded) {
        const bn = base(e.lawName);
        parts.push(`<b>${e.articleNum} من (${bn}):</b><br>“${e.articleText.replace(/\n/g, "<br>")}”`);
        if (e.execReg) parts.push(`<b>${e.execReg.ref} من اللائحة التنفيذية ل (${bn}):</b><br>“${e.execReg.text.replace(/\n/g, "<br>")}”`);
      }
      return parts.join("<br><br>");
    }).filter(Boolean).join(`<br><br>${"═".repeat(40)}<br><br>`);
    try {
      const full = `<html><body><p dir="rtl" style="font-family:'Arial';font-size:14pt;line-height:1.8">${htmlParts}</p></body></html>`;
      await navigator.clipboard.write([
        new ClipboardItem({ "text/html": new Blob([full], { type: "text/html" }), "text/plain": new Blob([plainParts], { type: "text/plain" }) }),
      ]);
    } catch { navigator.clipboard.writeText(plainParts); }
    logLibraryExport("copy", { source: "draft", items: cart.length, chars: plainParts.length });
    setCopiedDraft(true); setTimeout(() => setCopiedDraft(false), 2000);
  };

  const layoutClass = "flex-row";

  if (loading) {
    return (
      <div className={`min-h-screen flex flex-col ${isDark ? "bg-[#0c0f12] text-white" : "bg-gray-50 text-gray-900"}`} dir={isRTL ? "rtl" : "ltr"}>
        <Navbar />
        <div className="print-main flex-1 max-w-[1280px] mx-auto w-full px-3 py-8 pt-32 pb-24 flex items-center justify-center">
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="w-12 h-12 rounded-full border-4 border-t-[#0B3D2E] border-slate-200 dark:border-white/10 animate-spin" />
            <p className={`text-sm font-bold ${isDark ? "text-gray-400" : "text-gray-600"}`}>
              {isRTL ? "جاري تحميل تفاصيل التشريع..." : "Loading law details..."}
            </p>
          </div>
        </div>
        {/* Batch seo1: no footer while loading — it would sit in the first screen and jump down when the law arrives. */}
      </div>
    );
  }

  // `law` is null only before the first successful load. `loading` covers that
  // window, so this is a belt-and-braces guard — but it is also what narrows the
  // type for the ~24 `law.x` reads below now that the state starts empty.
  if (!law && !loadError) return null;

  // Owner 2026-11-07: a lock that started while reading → the same dialog the
  // library guard shows; a reading cap → a calm notice, not «تعذّر التحميل».
  if (loadError === "refused" && readerRefusal) {
    return (
      <div className={`min-h-screen flex flex-col ${isDark ? "bg-[#0c0f12] text-white" : "bg-gray-50 text-gray-900"}`} dir="rtl">
        <Navbar />
        <div className="print-main flex-1 max-w-[1280px] mx-auto w-full px-3 pt-32 pb-24">
          {readerRefusal.kind === "device" ? (
            <LibraryDeviceLimitNotice refusal={readerRefusal} />
          ) : readerRefusal.kind === "lock" ? (
            <LibrarySecurityLockNotice lock={readerRefusal.lock} />
          ) : (
            <div className="flex min-h-[50vh] items-center justify-center">
              <div
                role="status"
                className={`flex flex-col items-center gap-4 text-center max-w-md p-6 rounded-3xl border ${
                  isDark ? "border-amber-500/20 bg-amber-500/10" : "border-amber-200 bg-amber-50"
                }`}
              >
                <Clock size={40} className={isDark ? "text-amber-300" : "text-amber-700"} />
                <p className={`text-sm leading-relaxed font-bold ${isDark ? "text-amber-200" : "text-amber-900"}`}>
                  {readerRefusal.messageAr}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                      isDark ? "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1]" : "bg-white text-zinc-700 border border-amber-200 hover:bg-amber-100"
                    }`}
                  >
                    إعادة المحاولة
                  </button>
                  <Link href="/laws" className="px-4 py-2 rounded-xl text-xs font-bold bg-[#0B3D2E] text-white hover:opacity-90 transition">
                    العودة إلى المكتبة القانونية
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
        <Footer />
      </div>
    );
  }

  if (loadError || !law) {
    return (
      <div className={`min-h-screen flex flex-col ${isDark ? "bg-[#0c0f12] text-white" : "bg-gray-50 text-gray-900"}`} dir={isRTL ? "rtl" : "ltr"}>
        <Navbar />
        <div className="print-main flex-1 max-w-[1280px] mx-auto w-full px-3 py-8 pt-32 pb-24 flex items-center justify-center">
          <div className="flex flex-col items-center gap-4 text-center max-w-md p-6 rounded-2xl border border-red-500/20 bg-red-500/5">
            <Gavel size={48} className="text-red-500" />
            {loadError === "failed" ? (
              <>
                <h2 className="text-lg font-black">تعذّر تحميل هذا التشريع</h2>
                <p className={`text-sm ${isDark ? "text-gray-400" : "text-gray-600"}`}>
                  حدث خطأ أثناء تحميل نص النظام من المكتبة. حدّث الصفحة بعد قليل، أو عد إلى الفهرس الرئيسي.
                </p>
              </>
            ) : (
              <>
                <h2 className="text-lg font-black">{isRTL ? "عذراً، لم نتمكن من العثور على هذا التشريع" : "Law Not Found"}</h2>
                <p className={`text-sm ${isDark ? "text-gray-400" : "text-gray-600"}`}>
                  {isRTL
                    ? "قد يكون الرابط غير صحيح، أو أن الوثيقة لم ترفع بعد. يمكنك العودة إلى الفهرس الرئيسي والبحث من جديد."
                    : "The requested document might not be available or the link is incorrect."}
                </p>
              </>
            )}
            <Link href="/laws" className="px-4 py-2 rounded-xl text-xs font-bold bg-[#0B3D2E] text-white hover:opacity-90 transition">
              {isRTL ? "العودة إلى المكتبة القانونية" : "Back to Legal Library"}
            </Link>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <div className={`min-h-screen flex flex-col ${isDark ? "bg-[#0c0f12] text-white" : "bg-gray-50 text-gray-900"}`} dir={isRTL ? "rtl" : "ltr"}>
      <Navbar />

      <div className="print-main flex-1 max-w-[1280px] mx-auto w-full px-3 py-8 pt-32 pb-24">

        <div className="h-6" />

        {/* ── Law header ── */}
        <div className={`${card} ${border} p-4 mb-5`}>
          <div className={`flex items-center gap-2 text-[11px] mb-3 print:hidden ${muted}`}>
            <Link href="/laws" className="hover:underline">{isRTL ? "المكتبة القانونية" : "Legal Library"}</Link>
            <ArrowRight size={10} className={isRTL ? "rotate-180" : ""} />
            <span className={isDark ? "text-zinc-300" : "text-zinc-700"}>{lawTitle}</span>
          </div>
          <div className="flex flex-wrap items-start gap-3 justify-between">
            <div>
              {/* Batch seo1: the page's one <h1>, at the top (the layout's server heading stands in for it until the reader mounts). */}
              <h1 className={`text-xl font-black mb-0.5 ${isDark ? "text-white" : "text-zinc-900"}`}>{lawTitle}</h1>
              {/* T28-22: withheld for a non-subscriber → one locked row; simply
                  empty → nothing (this used to render an empty line). */}
              {officialMeta.locked ? (
                <OfficialMetaLockedRow isDark={isDark} onUnlock={() => setShowPaywall(true)} textSize="text-[11px]" />
              ) : law.issuanceDecree ? (
                <p className={`text-[12px] ${muted}`}>{law.issuanceDecree}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
                {/* l26 (task 10): the separate files linked to this law — children
                    and the owner's related / affected / repealed ones — in a popup.
                    Nothing when there is none. */}
                {relatedLaws.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowRelatedLaws(true)}
                    aria-haspopup="dialog"
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                      isDark ? "border-[#C8A762]/40 text-[#C8A762] hover:bg-[#C8A762]/10" : "border-[#0B3D2E]/30 text-[#0B3D2E] hover:bg-[#0B3D2E]/5"
                    }`}
                  >
                    <Stack size={11} />
                    <span>{relatedLawsButtonLabel(relatedLaws.length, isRTL)}</span>
                  </button>
                )}
                <button
                  onClick={() => window.print()}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
                    isDark ? "border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:bg-white/5" : "border-slate-200 text-slate-500 hover:text-slate-700 hover:bg-slate-50"
                  }`}
                  title={isRTL ? "طباعة النظام" : "Print Law"}
                >
                  <Printer size={11} />
                  <span>{isRTL ? "طباعة" : "Print"}</span>
                </button>
                <button
                  onClick={handleCopyDraft}
                  disabled={cart.length === 0}
                title={cart.length === 0 ? (isRTL ? "أضف مواد للمسودة أولاً" : "Add articles to the draft first") : (isRTL ? "نسخ محتوى المسودة" : "Copy draft content")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition ${
                  cart.length === 0
                    ? isDark ? "border-white/[0.04] text-zinc-700 cursor-not-allowed" : "border-slate-100 text-slate-300 cursor-not-allowed"
                    : isDark ? "border-white/[0.07] text-zinc-400 hover:text-zinc-200" : "border-slate-200 text-slate-500 hover:text-slate-700"
                }`}>
                {copiedDraft ? <><Check size={11} className="text-emerald-500" /> {isRTL ? "تم" : "Copied"}</> : <><Copy size={11} /> {isRTL ? "نسخ المسودة" : "Copy Draft"}</>}
                {cart.length > 0 && <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-amber-50 text-amber-700"}`}>{cart.length}</span>}
              </button>
              <button onClick={() => setShowCart(true)} className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-[#0B3D2E] text-white hover:opacity-90 transition">
                <Stack size={11} /> {isRTL ? "المسودة" : "Draft"}
                {cart.length > 0 && (
                  <span className={`absolute -top-1.5 ${isRTL ? "-left-1.5" : "-right-1.5"} w-4 h-4 rounded-full bg-[#C8A762] text-[#0B3D2E] text-[9px] font-black flex items-center justify-center`}>{cart.length}</span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* T28-23: a repealed law stays readable — it decides facts that
            happened before its repeal — but it must say so before any article.
            The way forward is offered only when the API names the law that
            replaced it; no replacement is ever guessed. */}
        {isRepealedLawStatus(law.law_status) && (
          <div
            role="note"
            className={`mb-5 flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
              isDark ? "border-red-500/40 bg-red-950/30" : "border-red-300 bg-red-50"
            }`}
          >
            <div className="flex items-start gap-2.5">
              <Prohibit size={20} weight="fill" className="mt-0.5 shrink-0 text-red-500" />
              <div>
                <p className={`text-sm font-black ${isDark ? "text-red-300" : "text-red-700"}`}>هذا التشريع ملغى وغير سارٍ</p>
                <p className={`mt-0.5 text-[12px] leading-relaxed ${isDark ? "text-red-300/80" : "text-red-800/80"}`}>
                  يُعرض نصّه للأرشيف ولحسم الوقائع السابقة لتاريخ إلغائه.
                </p>
              </div>
            </div>
            {officialMeta.replacedBy && (
              <Link
                href={`/laws/${encodeURIComponent(officialMeta.replacedBy.slug)}`}
                title={officialMeta.replacedBy.title || undefined}
                className="inline-flex shrink-0 items-center justify-center rounded-xl bg-red-600 px-3.5 py-2 text-[12px] font-bold text-white transition hover:bg-red-700 print:hidden"
              >
                الانتقال إلى النظام الساري ←
              </Link>
            )}
          </div>
        )}

        {/* ــ شريط وضع القراءة وحجم الخط والعودة ــ */}
        <div className={`relative z-45 flex flex-wrap items-center justify-between gap-4 mb-3 print:hidden ${isDark ? "text-zinc-400" : "text-slate-600"}`}>
          <Link
            href="/laws"
            className={`inline-flex items-center gap-2 text-xs font-bold transition-all ${
              isDark ? "text-gray-400 hover:text-white" : "text-gray-600 hover:text-[#0B3D2E]"
            }`}
          >
            <ArrowRight size={14} className={isRTL ? "" : "rotate-180"} />
            {isRTL ? "العودة إلى المكتبة القانونية" : "Back to Legal Library"}
          </Link>

          <div className="flex items-center gap-4">
            <button
              onClick={() => setIsReadingMode(!isReadingMode)}
              className={`cursor-pointer flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                isReadingMode
                  ? isDark
                    ? "bg-[#C8A762] text-[#0B3D2E] border-[#C8A762]"
                    : "bg-amber-100 text-amber-800 border-amber-300 shadow-sm"
                  : isDark
                  ? "border-white/[0.07] text-zinc-400 hover:text-zinc-200"
                  : "border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              <BookOpen size={13} weight={isReadingMode ? "fill" : "regular"} />
              <span>{isRTL ? (isReadingMode ? "الوضع العادي" : "وضع القراءة") : (isReadingMode ? "Standard Mode" : "Reading Mode")}</span>
            </button>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-medium">{isRTL ? "حجم الخط:" : "Font:"}</span>
              {(["normal", "large", "xlarge"] as const).map((size) => (
                <button
                  key={size}
                  onClick={() => setFontSize(size)}
                  className={`text-[10px] px-2 py-0.5 rounded-lg border transition font-semibold ${
                    fontSize === size
                      ? isDark ? "border-[#C8A762]/40 text-[#C8A762] bg-[#C8A762]/10" : "border-amber-400 text-amber-700 bg-amber-50"
                      : isDark ? "border-white/[0.06] hover:border-white/[0.12]" : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  {size === "normal" ? (isRTL ? "عادي" : "A") : size === "large" ? (isRTL ? "كبير" : "A+") : (isRTL ? "ضخم" : "A++")}
                </button>
              ))}
            </div>

            <ReportArticleIssueButton
              lawSlug={slug}
              // The article's display label only (T28-28): «num — lawTitle»
              // passed the server's 100-char limit on long titles → 400. The
              // law is already on the row as lawSlug.
              articleRef={activeArticle?.num ?? ""}
              // The reader's highlight inside the active article, read at the
              // moment the dialog opens (optional; the reader can remove it).
              captureHighlight={() => (activeArticle ? getSelectedTextWithin(activeArticle.id) : "")}
              isDark={isDark}
              isRTL={isRTL}
              disabled={!activeArticle}
            />
          </div>
        </div>

        {/* ── Dynamic layout ── */}
        <RefBoxProvider value={refBoxContext}>
        <div className={`grid grid-cols-1 lg:grid-cols-12 gap-6 items-start ${isReadingMode ? "justify-center" : ""}`}>

          {/* RIGHT COLUMN: Identity Panel AND Index Panel */}
          {!isReadingMode && (
            <aside className={`hidden lg:block lg:col-span-3 sticky top-28 z-30 space-y-3 print:hidden max-h-[calc(100vh-8rem)] overflow-y-auto ${READER_ASIDE_FAB_CLEARANCE}`} style={{ overscrollBehavior: 'auto' }}>
              {/* Identity Card */}
              <SidebarPanel
                isDark={isDark}
                isRTL={isRTL}
                law={law}
                lawMeta={lawMeta}
                sectionColors={sectionColors}
                activeId={activeId}
                setActiveId={setActiveId}
                jumpQuery={jumpQuery}
                setJumpQuery={setJumpQuery}
                filteredArticles={jumpArticles}
                cartMap={cartMap}
                isScrolling={isScrolling}
                setShowFolderModal={setShowFolderModal}
                setShowPaywall={setShowPaywall}
                viewerIsSubscriber={viewerIsSubscriber}
                mode="identity"
                viewMode={viewMode as any}
                officialMeta={officialMeta}
              />
              {/* Index Panel */}
              <SidebarPanel
                isDark={isDark}
                isRTL={isRTL}
                law={law}
                lawMeta={lawMeta}
                sectionColors={sectionColors}
                activeId={activeId}
                setActiveId={setActiveId}
                jumpQuery={jumpQuery}
                setJumpQuery={setJumpQuery}
                filteredArticles={jumpArticles}
                cartMap={cartMap}
                isScrolling={isScrolling}
                setShowFolderModal={setShowFolderModal}
                setShowPaywall={setShowPaywall}
                viewerIsSubscriber={viewerIsSubscriber}
                mode="index"
                viewMode={viewMode as any}
                regulationAnchorFor={flatRegulationView ? regulationAnchorFor : undefined}
                onRegulationCardJump={regulationIndexShown ? onRegulationCardJump : undefined}
                regulationIndexGroups={regulationIndexShown ? regIndexGroups : undefined}
                activeRegulationCard={activeRegulationCard}
              />
            </aside>
          )}

          {/* CENTER COLUMN: Articles list */}
          <div className={`nzamy-reader-container col-span-12 min-w-0 space-y-4 ${isReadingMode ? "max-w-3xl mx-auto w-full" : "lg:col-span-6"}`}>
            {/* Owner spec 06 (23 Nov, batch l14) — the middle column, top to bottom:
                ١ the search in the law's full text; ٢ the tabs «عرض الكل · النظام فقط ·
                التشريعات الفرعية»; ٣ directly under them, the chosen tab's options
                («الكل» then each sub-legislation by name); ٤ the rest (موجز, preamble,
                articles). The permanent «التشريعات الفرعية (N)» box is gone (the
                library card's «+N» and this tab carry it). */}

            {/* N2.6: search inside this law with the library's operators; the
                matching articles stack here in full (paywall applied by the route).
                Shown in every view, so the tabs under it never move. */}
            <ScopedSearchPanel
              key={`law:${law.slug || slug}`}
              scope={`law:${law.slug || decodeURIComponent(apiSlug(slug))}`}
              documentLabel="هذا النظام"
              isDark={isDark}
              onAddToDraft={addScopedEntry}
              inDraft={(id) => cart.some(e => e.articleId === id && e.isArticleAdded)}
              onLocked={() => setShowPaywall(true)}
            />

            {/* View Mode Switcher (Tabs) — only when there is something to switch
                to. A law with no regulation (unlocked or withheld) and no
                appendix showed «عرض الكل | النظام فقط», two buttons that render
                the same list (owner test 2026-09-28, T28-09). l26: below lg the
                row starts clear of the floating buttons (_reader-fab-clearance.ts). */}
            {!isReadingMode && hasViewModeChoices && (
              <div className={`flex flex-wrap items-center gap-1.5 p-1 rounded-xl border ${isDark ? "bg-zinc-900 border-white/[0.07]" : "bg-white border-slate-200 shadow-sm"} ${READER_TABS_FAB_CLEARANCE} w-fit print:hidden`}>
                <button
                  onClick={() => setViewMode("all")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    viewMode === "all"
                      ? isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E] text-white shadow-sm"
                      : isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {isRTL ? "عرض الكل" : "All View"}
                </button>
                <button
                  onClick={() => setViewMode("law")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    viewMode === "law"
                      ? isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E] text-white shadow-sm"
                      : isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {isRTL ? "النظام فقط" : "Law Only"}
                </button>
                {/* F13: `a.regulations` is emitted by the API for UNLOCKED articles
                    only, so a law whose every regulation-bearing article sits past
                    the free limit would lose the tab itself — not just its content.
                    The withheld count keeps the entry point (and the upgrade
                    affordance behind it) reachable. Owner spec 06 (l14): so do
                    the documents linked by parent_law_id. */}
                {/* l21 regs (§2.3): «لائحة عامة» / «آليات مرتبطة» open it too (false until the reload). */}
                {(hasGeneralRegulations || hasSeparateDocuments || law.chapters.some(ch => ch.articles.some(a => a.regulations && a.regulations.length > 0)) ||
                  (law.regulationInstrumentsLocked ?? 0) > 0 ||
                  hasLinkedSubLegislation) && (
                  <button
                    onClick={() => setViewMode("regulation")}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      viewMode === "regulation"
                        ? isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E] text-white shadow-sm"
                        : isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {regulationTabLabel}
                  </button>
                )}
                {law.appendices && law.appendices.length > 0 && (
                  <button
                    onClick={() => setViewMode("appendix")}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      viewMode === "appendix"
                        ? isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E] text-white shadow-sm"
                        : isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {isRTL ? "الجداول والملاحق فقط" : "Tables & Appendices Only"}
                  </button>
                )}
              </div>
            )}

            {/* Owner spec 06 §٤: «التشريعات الفرعية»'s options — «الكل», then the
                merged regulations by name (each filters the view); three, then
                «عرض المزيد». l27 (owner 6 Dec §٦.١): under this tab ONLY — not in
                «عرض الكل» nor «النظام فقط» — and no linked-file chips (§٦.٢: they
                are in «تشريعات مرتبطة (N)» beside the title). */}
            {regBarOptions && (
              <SubLegislationOptions
                key={law.slug}
                options={regBarOptions}
                selectedKey={selectedRegName}
                onSelect={setSelectedRegName}
                onLocked={() => setShowPaywall(true)}
                dotClassFor={regOptionDot}
                isDark={isDark}
                isRTL={isRTL}
              />
            )}

            {/* N2.1: the موجز, lifted out of the preamble (it no longer repeats there).
                l26: directly under the tabs — the related files moved to the header's
                «تشريعات مرتبطة (N)»; a reviewed summary_card stands in for an empty
                summary (the law API, _reviewed-summary.ts). */}
            {viewMode !== "appendix" && (
              <LawSummaryBox summary={law.summary} label={law.summaryLabel} isDark={isDark} isRTL={isRTL} />
            )}

            {/* Owner note ٠٦: search colours over the reader (preamble → articles →
                regulation → amendment history). The ScopedSearchPanel above stays
                outside: it has its own results and its own highlight. */}
            <CitationProvider value={citationContext}>
            <HighlightProvider query={highlightQuery}>
            <div className="space-y-4">
            <SearchLegendBar
              onClear={clearHighlight}
              // Counts are of what is on the page: locked articles' text is withheld.
              partial={viewerHasFullAccess === false && allArticles.some(a => !a.free)}
              className="sticky top-28 z-20 print:hidden"
            />
            <ReaderArrivalScroll query={arrivalCard ? "" : arrivalQuery} deps={[law, viewMode]} />

            {/* Preamble */}
            <PreambleBlock
              text={law.preamble}
              regulationPreamble={(law as any).regulationPreamble}
              locked={preambleLocked}
              onUnlock={() => setShowPaywall(true)}
            isDark={isDark}
              isRTL={isRTL}
              viewMode={viewMode as any}
            />

            {/* Official text not published: the document's own notice, with no
                article number (it was a synthetic «الصفحة 1» before). */}
            {lawNotice && allArticles.length === 0 && (
              <div
                role="note"
                className={`rounded-2xl border p-4 flex items-start gap-2.5 ${isDark ? "bg-zinc-900 border-white/[0.07]" : "bg-white border-slate-200 shadow-sm"}`}
              >
                <Info size={18} weight="duotone" className="mt-0.5 flex-shrink-0 text-[#C8A762]" />
                <div className="min-w-0 flex-1">
                  <MD text={lawNotice} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
                </div>
              </div>
            )}

            {viewMode === "appendix" ? (
              <div className="space-y-4">
                {(law.appendices ?? []).map(app => (
                  <div key={app.id} className={`${card} ${border} p-5`}>
                    <div className="flex items-center gap-2 mb-3">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-amber-50 text-amber-700"}`}>
                        {app.type === "جدول" ? (isRTL ? "📊 جدول" : "📊 Table") : (isRTL ? "📁 ملحق" : "📁 Appendix")}
                      </span>
                      <h3 className={`font-bold text-sm ${isDark ? "text-white" : "text-zinc-900"}`}>{app.title}</h3>
                    </div>
                    <div className="leading-relaxed">
                      <MD text={app.content} isDark={isDark} isRTL={isRTL} fontClass={fontClass} />
                    </div>
                  </div>
                ))}
              </div>
            ) : viewMode === "regulation" &&
                ((law as any).regulationInstruments?.length > 0 ||
                 (law.regulationInstrumentsLocked ?? 0) > 0) ? (
              // ── العرض المسطَّح الجديد "اللائحة وحدها" ──────────────────────
              // مبني من law.regulationInstruments (محسوب مسبقاً من الخادم:
              // مجمَّع بـref، مرتَّب بـsort_key، ومُستبعَد منه is_secondary_display)
              // بدل محاولة استنتاج الترتيب من نص/ref كل مادة نظامية بتخمين هش.
              // راجع 00_عقل_القوانين/13_دليل_المبرمج/02_عقد_اللوائح_المدمجة_والبذر.md §1-3-د.
              <div className="space-y-4">
                {(() => {
                  // `?? []` because this branch now also opens when the list is
                  // empty and every instrument was withheld by the paywall (F13).
                  const instruments = ((law as any).regulationInstruments ?? []) as Array<{
                    ref: string;
                    label?: string;
                    articles: { regNum: string | null; text: string; status: string; systemArticleNumber: string | null }[];
                  }>;
                  const visible = selectedRegName
                    ? instruments.filter((i) => i.ref === selectedRegName)
                    : instruments;
                  // F13: the server omits (never truncates) the regulation
                  // articles hanging under a locked نظام article, so this tab
                  // would otherwise silently shrink — or come up empty for a
                  // law whose every regulation sits past the free limit.
                  const lockedRegCount = law.regulationInstrumentsLocked ?? 0;
                  // The chips that filter this list now sit directly under the
                  // tabs (owner spec 06, l14: SubLegislationOptions, regOptions).

                  return (
                    <>
                      {visible.map((inst) => {
                        // Ids from the position in the FULL list, so the
                        // instrument filter never renumbers them (_reader-anchors.ts).
                        const instIndex = instruments.indexOf(inst);
                        return (
                          <div key={inst.ref} className="space-y-3">
                            {/* Owner spec 06 §٤-٣: «مدمجة في هذا الملف» left the list and
                                stays here, in the heading of the opened sub-legislation. */}
                            <h3 className={`flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-1 text-[12.5px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                              {/* l26: the instrument's colour, as on its cards' stripe. */}
                              <span aria-hidden className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${regulationColorClasses(regulationItems.slots.get(inst.ref), isDark).dot}`} />
                              {inst.label || inst.ref}
                              <span className={`text-[10.5px] font-normal ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
                                {isRTL ? "مدمجة في هذا الملف" : "Merged in this file"}
                              </span>
                            </h3>
                            {inst.articles.map((a, i) => {
                              const cardId = regulationCardId(instIndex, i);
                              // l26: the chosen card alone once one is chosen; else every card of the active article.
                              const isActiveCard = activeRegulationCard ? activeRegulationCard === cardId : regulationAnchors.articleIdByCardId.get(cardId) === activeId;
                              return (
                                <RegulationCard
                                  key={`${inst.ref}-${a.regNum ?? i}`}
                                  cardId={cardId}
                                  text={a.text}
                                  isActive={isActiveCard}
                                  isDark={isDark}
                                  isRTL={isRTL}
                                  fontClass={fontClass}
                                  stripeClass={regulationColorClasses(regulationItems.slots.get(inst.ref), isDark).stripe}
                                  onSelect={selectRegulationCard}
                                  block={blocksByCard.get(cardId) ?? null}
                                  lawName={lawTitle}
                                  isReadingMode={isReadingMode}
                                  inDraft={cartMap.has(blocksByCard.get(cardId)?.id ?? "")}
                                  onToggleDraft={toggleRegulationBlock}
                                  onExplain={setExplainBlock}
                                  explainUsable={explainUsable === true}
                                />
                              );
                            })}
                          </div>
                        );
                      })}
                      {lockedRegCount > 0 && (
                        <div className={`rounded-xl border p-5 text-center space-y-2.5 ${isDark ? "bg-zinc-900 border-white/[0.07]" : "bg-white border-slate-200 shadow-sm"}`}>
                          <p className={`text-[12px] font-bold leading-relaxed ${isDark ? "text-zinc-300" : "text-slate-600"}`}>
                            {isRTL
                              // The number is law-wide, not per-instrument, so
                              // the copy says "في هذا النظام" and never "هنا":
                              // the chips above can be filtering this list to a
                              // single ref while the withheld articles belong to
                              // another one.
                              ? `${lockedRegCount} من مواد اللوائح في هذا النظام لا تظهر لأن المواد النظامية التابعة لها خارج المعاينة المجانية`
                              : `${lockedRegCount} regulation article(s) in this law are hidden: the law articles they belong to are outside the free preview`}
                          </p>
                          <button
                            onClick={() => setShowPaywall(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B3D2E] text-white text-[11px] font-bold shadow"
                          >
                            <Lock size={11} /> {isRTL ? "اشترك للوصول" : "Subscribe to access"}
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            ) : viewMode === "regulation" ? (
              <div className="space-y-4">
                {/* اختيار اللائحة عند تعدد اللوائح (نمط تراجعي: بيانات قديمة بلا
                    regulationInstruments) صار تحت التبويبات مباشرة (مواصفة ٠٦، l14). */}
                {(() => {
                  // ── تحويل الأعداد الترتيبية العربية اللفظية إلى أرقام تسلسلية للترتيب ──
                  const parseArabicNumeral = (numStr: string): number => {
                    const clean = numStr.replace(/^المادة\s+/, "").trim();
                    const units: Record<string, number> = {
                      "الأولى": 1, "الأول": 1, "الواحدة": 1, "واحد": 1,
                      "الثانية": 2, "الثاني": 2, "اثنان": 2,
                      "الثالثة": 3, "الثالث": 3, "ثلاثة": 3,
                      "الرابعة": 4, "الرابع": 4, "أربعة": 4,
                      "الخامسة": 5, "الخامس": 5, "خمسة": 5,
                      "السادسة": 6, "السادس": 6, "ستة": 6,
                      "السابعة": 7, "السابع": 7, "سبعة": 7,
                      "الثامنة": 8, "الثامن": 8, "ثمانية": 8,
                      "التاسعة": 9, "التاسع": 9, "تسعة": 9,
                      "العاشرة": 10, "العاشر": 10, "عشرة": 10,
                      "الحادية عشرة": 11, "الحادي عشر": 11,
                      "الثانية عشرة": 12, "الثاني عشر": 12,
                      "الثالثة عشرة": 13, "الثالث عشر": 13,
                      "الرابعة عشرة": 14, "الرابع عشر": 14,
                      "الخامسة عشرة": 15, "الخامس عشر": 15,
                      "السادسة عشرة": 16, "السادس عشر": 16,
                      "السابعة عشرة": 17, "السابع عشر": 17,
                      "الثامنة عشرة": 18, "الثامن عشر": 18,
                      "التاسعة عشرة": 19, "التاسع عشر": 19
                    };

                    const tens: Record<string, number> = {
                      "العشرون": 20, "العشرين": 20,
                      "الثلاثون": 30, "الثلاثين": 30,
                      "الأربعون": 40, "الأربعين": 40,
                      "الخمسون": 50, "الخمسين": 50,
                      "الستون": 60, "الستين": 60,
                      "السبعون": 70, "السبعين": 70,
                      "الثمانون": 80, "الثمانين": 80,
                      "التسعون": 90, "التسعين": 90
                    };

                    const hundreds: Record<string, number> = {
                      "المائة": 100, "المئة": 100,
                      "المائتين": 200, "المئتين": 200,
                      "الثلاثمائة": 300,
                      "الأربعمائة": 400
                    };

                    if (units[clean]) return units[clean];
                    if (tens[clean]) return tens[clean];
                    if (hundreds[clean]) return hundreds[clean];

                    // تركيبية مثل: الحادية والعشرون...
                    const waSplit = clean.split(/\s+و\s+/);
                    if (waSplit.length === 2) {
                      const unitPart = waSplit[0];
                      const tenPart = waSplit[1];
                      if (units[unitPart] && tens[tenPart]) {
                        return units[unitPart] + tens[tenPart];
                      }
                    }

                    // تركيبية مع مئات مثل: الأولى بعد المائة
                    const afterSplit = clean.split(/\s+بعد\s+/);
                    if (afterSplit.length === 2) {
                      const unitPart = afterSplit[0];
                      const hundredPart = afterSplit[1];
                      let unitVal = 0;
                      if (units[unitPart]) unitVal = units[unitPart];
                      else {
                        const subWa = unitPart.split(/\s+و\s+/);
                        if (subWa.length === 2 && units[subWa[0]] && tens[subWa[1]]) {
                          unitVal = units[subWa[0]] + tens[subWa[1]];
                        }
                      }
                      if (hundreds[hundredPart]) {
                        return unitVal + hundreds[hundredPart];
                      }
                    }

                    const numMatch = clean.match(/\d+/);
                    if (numMatch) return parseInt(numMatch[0], 10);

                    return 9_999;
                  };

                  // ── استخراج رقم مادة اللائحة: regNum الحقيقي أولاً (ك-13، مصدر
                  // موثوق من article_regulations.reg_num)، ثم الاستدلال النصي
                  // القديم كشبكة أمان فقط حين regNum غائب/فارغ ──
                  const parseRegNumString = (raw: string): number | null => {
                    const slash = raw.match(/(\d+)\s*\/\s*(\d+)/);
                    if (slash) return parseInt(slash[1], 10) * 1000 + parseInt(slash[2], 10);
                    const plain = raw.match(/\d+/);
                    if (plain) return parseInt(plain[0], 10) * 1000;
                    return null;
                  };
                  const extractRegNum = (art: any): number => {
                    const realRegNum = art.regulations?.[0]?.regNum;
                    if (realRegNum) {
                      const parsed = parseRegNumString(String(realRegNum));
                      if (parsed !== null) return parsed;
                    }
                    const mergedReg = getMergedReg(art);
                    if (mergedReg) {
                      const text = mergedReg.text || "";
                      const ref  = mergedReg.ref  || "";
                      // أولاً: نمط (X/Y) في التكست — مثل المادة (1/3) → أولوية X*1000+Y
                      const slashMatch = text.match(/#*\s*\u0627\u0644\u0645\u0627\u062f\u0629\s*\((\d+)\/(\d+)\)/);
                      if (slashMatch) return parseInt(slashMatch[1], 10) * 1000 + parseInt(slashMatch[2], 10);
                      // ثانياً: رقم بسيط داخل قوسين في التكست — مثل (3)
                      const parenText = text.match(/\u0627\u0644\u0645\u0627\u062f\u0629\s*\((\d+)\)/);
                      if (parenText) return parseInt(parenText[1], 10) * 1000;
                      // ثالثاً: رقم داخل قوسين في ref
                      const parenRef = ref.match(/\((\d+)\)/);
                      if (parenRef) return parseInt(parenRef[1], 10) * 1000;
                      // رابعاً: أرقام عربية كلامية في ref
                      const arabicNums: Record<string, number> = {
                        "\u0627\u0644\u0623\u0648\u0644\u0649": 1, "\u0627\u0644\u0623\u0648\u0644": 1,
                        "\u0627\u0644\u062b\u0627\u0646\u064a\u0629": 2, "\u0627\u0644\u062b\u0627\u0646\u064a": 2,
                        "\u0627\u0644\u062b\u0627\u0644\u062b\u0629": 3, "\u0627\u0644\u062b\u0627\u0644\u062b": 3,
                        "\u0627\u0644\u0631\u0627\u0628\u0639\u0629": 4, "\u0627\u0644\u0631\u0627\u0628\u0639": 4,
                        "\u0627\u0644\u062e\u0627\u0645\u0633\u0629": 5, "\u0627\u0644\u062e\u0627\u0645\u0633": 5,
                        "\u0627\u0644\u0633\u0627\u062f\u0633\u0629": 6, "\u0627\u0644\u0633\u0627\u062f\u0633": 6,
                        "\u0627\u0644\u0633\u0627\u0628\u0639\u0629": 7, "\u0627\u0644\u0633\u0627\u0628\u0639": 7,
                        "\u0627\u0644\u062b\u0627\u0645\u0646\u0629": 8, "\u0627\u0644\u062b\u0627\u0645\u0646": 8,
                        "\u0627\u0644\u062a\u0627\u0633\u0639\u0629": 9, "\u0627\u0644\u062a\u0627\u0633\u0639": 9,
                        "\u0627\u0644\u0639\u0627\u0634\u0631\u0629": 10, "\u0627\u0644\u0639\u0627\u0634\u0631": 10,
                      };
                      for (const [word, num] of Object.entries(arabicNums)) {
                        if (ref.includes(word)) return num * 1000;
                      }
                      return 9_999_000;
                    }

                    // إذا كانت مادة مستقلة، نستخرج رقمها اللفظي من num
                    return parseArabicNumeral(art.num || "") * 1000;
                  };

                  // ── مساعد: كشف اسم اللائحة من المادة ──
                  const getRegName = extractRegFullName;

                  const regArticles = law.chapters
                    .flatMap(ch => ch.articles)
                    .filter(a => (a.regulations && a.regulations.length > 0) || a.instrument === "لائحة" || a.instrument === "ملحق")
                    // ── فلترة اللائحة المختارة
                    .filter(a => {
                      if (!selectedRegName) return true;
                      return getRegName(a) === selectedRegName;
                    })
                    // ── ترتيب تسلسلي
                    .sort((a, b) => extractRegNum(a) - extractRegNum(b));

                  // Owner spec 06 (l14): a law whose sub-legislation is only files
                  // linked by parent_law_id has nothing to list here — say where they are.
                  // l27 (owner 6 Dec §٦.٢): no chips any more — they are in «تشريعات
                  // مرتبطة (N)» beside the title, which this note opens too.
                  if (regArticles.length === 0 && hasLinkedSubLegislation) {
                    return (
                      <div
                        role="note"
                        className={`space-y-3 rounded-xl border p-4 text-[12.5px] leading-relaxed ${isDark ? "bg-zinc-900 border-white/[0.07] text-zinc-300" : "bg-white border-slate-200 shadow-sm text-slate-600"}`}
                      >
                        <p>
                          {isRTL
                            ? "التشريعات الفرعية لهذا النظام ملفات مستقلة في المكتبة، تجدها في «تشريعات مرتبطة» بجانب عنوان النظام."
                            : "This law's sub-legislation is kept as separate files in the library, listed under «Related legislation» beside the law's title."}
                        </p>
                        {relatedLaws.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowRelatedLaws(true)}
                            aria-haspopup="dialog"
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border transition print:hidden ${
                              isDark ? "border-[#C8A762]/40 text-[#C8A762] hover:bg-[#C8A762]/10" : "border-[#0B3D2E]/30 text-[#0B3D2E] hover:bg-[#0B3D2E]/5"
                            }`}
                          >
                            <Stack size={11} />
                            <span>{relatedLawsButtonLabel(relatedLaws.length, isRTL)}</span>
                          </button>
                        )}
                      </div>
                    );
                  }

                  // Owner v10 (R29 Q5): only names of separate files — their links are the row above.
                  if (regArticles.length === 0 && hasSeparateDocuments) {
                    return (
                      <p
                        role="note"
                        className={`rounded-xl border p-4 text-[12.5px] leading-relaxed ${isDark ? "bg-zinc-900 border-white/[0.07] text-zinc-300" : "bg-white border-slate-200 shadow-sm text-slate-600"}`}
                      >
                        {isRTL
                          ? "التشريعات المذكورة أعلاه وثائق مستقلة في المكتبة؛ اضغط على اسم الوثيقة لفتحها."
                          : "The legislation named above is kept as separate documents in the library; choose a name to open it."}
                      </p>
                    );
                  }

                  return regArticles.map(article => (
                    <ArticleBlock
                      key={article.id}
                      article={article}
                      lawName={lawTitle}
                      lawType={law.documentType}
                      isDark={isDark}
                      entry={cartMap.get(article.id)}
                      onAddArticle={addArticle}
                      onRemoveArticle={removeArticle}
                      onAddExecReg={addExecReg}
                      onRemoveExecReg={removeExecReg}
                      onActive={setActiveId}
                      isActive={activeId === article.id}
                      showPaywall={openPaywall}
                      onExplain={setExplainArticle}
                      explainUsable={explainUsable === true}
                      isRTL={isRTL}
                      fontClass={fontClass}
                      isReadingMode={isReadingMode}
                      viewMode={viewMode}
                      viewerHasFullAccess={viewerHasFullAccess === true}
                      showAmendmentSource={viewerIsSubscriber === true && !officialMeta.locked}
                    />
                  ));
                })()}
              </div>
            ) : (
              (() => {
                const renderArticle = (article: LawArticle) => (
                  <ArticleBlock
                    key={article.id}
                    article={article}
                    lawName={lawTitle}
                    lawType={law.documentType}
                    isDark={isDark}
                    entry={cartMap.get(article.id)}
                    onAddArticle={addArticle}
                    onRemoveArticle={removeArticle}
                    onAddExecReg={addExecReg}
                    onRemoveExecReg={removeExecReg}
                    onActive={setActiveId}
                    isActive={activeId === article.id}
                    showPaywall={openPaywall}
                    onExplain={setExplainArticle}
                    explainUsable={explainUsable === true}
                    isRTL={isRTL}
                    fontClass={fontClass}
                    isReadingMode={isReadingMode}
                    viewMode={viewMode}
                    viewerHasFullAccess={viewerHasFullAccess === true}
                    showAmendmentSource={viewerIsSubscriber === true && !officialMeta.locked}
                    regulationItems={flatRegulationData ? regulationItemsShown.get(article.id) : undefined}
                    activeRegulationItem={activeRegItemOwner === article.id ? activeRegulationItem : null}
                    onRegulationItemActive={selectRegulationItem}
                    draftBlocks={draftBlockKeys.get(article.id) ?? ""}
                    onToggleRegulationBlock={toggleRegulationBlock}
                    onExplainRegulationBlock={setExplainBlock}
                  />
                );
                const chapterPill = (title: string) => (
                  <div className="flex items-center gap-3 py-1">
                    <div className={`h-px flex-1 ${isDark ? "bg-white/[0.06]" : "bg-slate-200"}`} />
                    <span className={`text-[11px] font-bold px-3 py-1 rounded-full border ${isDark ? "border-white/[0.07] text-zinc-400 bg-zinc-800/60" : "border-slate-200 text-slate-500 bg-slate-50"}`}>{title}</span>
                    <div className={`h-px flex-1 ${isDark ? "bg-white/[0.06]" : "bg-slate-200"}`} />
                  </div>
                );

                // Two-level chapters (2026-10-04): a level-1 heading shows ONCE,
                // above its level-2 chapters. Without level data every node is a
                // plain chapter and renders exactly as before (_chapter-tree.ts).
                return buildChapterTree(law.chapters).map((node) => {
                  if (node.children.length === 0) {
                    const ch = node.chapter;
                    const displayedArts = ch.articles;
                    if (displayedArts.length === 0) return null;
                    return (
                      <div key={node.index} className="space-y-3">
                        {chapterPill(ch.title)}
                        {displayedArts.map(renderArticle)}
                      </div>
                    );
                  }

                  // A group: hidden only when neither the heading nor any of its
                  // chapters has an article to show — a level-1 heading with no
                  // articles of its own still heads its children.
                  const ownArts = node.chapter.articles;
                  const children = node.children.map((child) => ({ ...child, arts: child.chapter.articles }));
                  if (ownArts.length === 0 && children.every((child) => child.arts.length === 0)) return null;
                  return (
                    <div key={node.index} className="space-y-3">
                      <div className="flex items-center gap-3 pt-3 pb-1">
                        <span className={`text-[12px] font-black px-3.5 py-1.5 rounded-xl border ${isDark ? "border-[#C8A762]/25 text-[#C8A762] bg-[#0B3D2E]/40" : "border-[#0B3D2E]/15 text-[#0B3D2E] bg-[#0B3D2E]/5"}`}>
                          {node.chapter.title}
                        </span>
                        <div className={`h-px flex-1 ${isDark ? "bg-[#C8A762]/15" : "bg-[#0B3D2E]/15"}`} />
                      </div>
                      {ownArts.map(renderArticle)}
                      {children.map((child) => child.arts.length === 0 ? null : (
                        <div key={child.index} className="space-y-3">
                          {chapterPill(child.chapter.title)}
                          {child.arts.map(renderArticle)}
                        </div>
                      ))}
                    </div>
                  );
                });
              })()
            )}
            {/* l21 regs (library §2.3): «لائحة عامة» + «آليات مرتبطة» after the law's
                articles and in the sub-legislation tab; renders nothing until the
                full library reload sends the data (_general-regulations.tsx). */}
            {(viewMode === "all" || viewMode === "regulation") && hasGeneralRegulations && (
              <GeneralRegulationsSection
                general={law.generalRegulations}
                related={law.relatedMechanisms}
                onLocked={() => setShowPaywall(true)}
                isDark={isDark}
                isRTL={isRTL}
                fontClass={fontClass}
              />
            )}
            </div>
            </HighlightProvider>
            </CitationProvider>
          </div>

          {/* LEFT COLUMN: AI Tools and related documents */}
          {!isReadingMode && (
            <aside className={`hidden lg:block lg:col-span-3 sticky top-28 z-30 space-y-3 print:hidden max-h-[calc(100vh-8rem)] overflow-y-auto ${READER_ASIDE_FAB_CLEARANCE}`} style={{ overscrollBehavior: 'auto' }}>
              {/* Owner item 6 (18 Nov): the links of the article in view, beside it
                 (_ref-box.tsx). It replaced the «وثائق وأنظمة ذات صلة» card; since l12
                 the same links also sit under each article, from one cache. */}
              {/* Owner ٢٣٦ (27 Nov, batch l18): no «الإحالات المرتبطة» box while the article in view is
                 locked for this reader (the same lock as the article card: !free and no full access). */}
              {viewMode !== "regulation" && (
                <RefBox articleId={activeArticle && (activeArticle.free || viewerHasFullAccess === true) ? activeArticle.id : null} />
              )}
              {viewMode !== "regulation" && <LawRefsBox />}
              <button
                onClick={() => setShowCommunity(true)}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl border text-[11px] font-semibold transition ${
                  isDark ? "border-indigo-500/30 text-indigo-300 bg-indigo-900/10 hover:bg-indigo-900/20" : "border-indigo-200 text-indigo-700 bg-indigo-50 hover:bg-indigo-100"
                }`}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                {isRTL ? "اسأل في المجتمع القانوني" : "Ask Legal Community"}
              </button>
              <LibraryAI isDark={isDark} isRTL={isRTL} />

              <ResearchWorkspace isDark={isDark} pageId={law.id || slug} isRTL={isRTL} />
            </aside>
          )}

        </div>
        </RefBoxProvider>
      </div>

      <Footer />

      {/* The global <FloatingButtons /> in app/layout.tsx already covers this
          page: it derives the same reportConfig from the pathname
          (FloatingButtons.tsx:489-496), reads the same shared useDraftCart, and
          owns its own DraftDrawer. A second instance here rendered a second FAB
          and was hidden after paint by a MutationObserver watching the whole
          document — both copies were visible until it ran. Removing the cause
          removes the workaround. */}

      {/* ── Mobile article index — the phone counterpart of the lg-only aside ──
          Renders the SAME SidebarPanel, in the same two modes, so the index and
          the quick-jump search stay one implementation. lg:hidden throughout:
          the desktop reader keeps its sticky sidebar exactly as before. */}
      {!isReadingMode && (
        <button
          type="button"
          onClick={() => setShowIndexSheet(true)}
          data-fab-autohide=""
          aria-label={isRTL ? "فهرس المواد والبحث" : "Article index and search"}
          // Middle of the phone FAB column (see ResearchWorkspace's stack note).
          style={{ bottom: "calc(5rem + env(safe-area-inset-bottom, 0px))" }}
          className={`lg:hidden fixed ${isRTL ? "right-6" : "left-6"} z-40 flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg print:hidden ${isDark ? "bg-zinc-800 text-white border border-white/10" : "bg-white text-[#0B3D2E] border border-slate-200"}`}
        >
          <ListBullets size={22} weight="bold" />
        </button>
      )}

      <AnimatePresence>
        {showIndexSheet && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setShowIndexSheet(false)}
              className="lg:hidden fixed inset-0 z-[10000] bg-black/50 backdrop-blur-[2px] print:hidden"
            />
            <motion.div
              initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              className={`lg:hidden fixed inset-x-0 bottom-0 z-[10001] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-3xl safe-bottom print:hidden ${isDark ? "bg-zinc-950" : "bg-white"}`}
              dir={isRTL ? "rtl" : "ltr"}
            >
              <div className={`sticky top-0 z-10 flex items-center justify-between px-4 py-3 border-b ${isDark ? "bg-zinc-950 border-white/10" : "bg-white border-slate-200"}`}>
                <span className={`text-sm font-bold ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
                  {isRTL ? "فهرس المواد" : "Article index"}
                </span>
                <button
                  type="button"
                  onClick={() => setShowIndexSheet(false)}
                  aria-label={isRTL ? "إغلاق" : "Close"}
                  className={`flex h-11 w-11 items-center justify-center rounded-xl ${isDark ? "text-zinc-400 hover:bg-white/10" : "text-slate-500 hover:bg-slate-100"}`}
                >
                  <X size={18} weight="bold" />
                </button>
              </div>
              <div
                className="p-3 space-y-3"
                /* Choosing an article should take you to it, not leave the sheet
                   covering the text you just jumped to. */
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("a,button")) setShowIndexSheet(false);
                }}
              >
                <SidebarPanel
                  isDark={isDark} isRTL={isRTL} law={law} lawMeta={lawMeta}
                  sectionColors={sectionColors} activeId={activeId} setActiveId={setActiveId}
                  jumpQuery={jumpQuery} setJumpQuery={setJumpQuery}
                  filteredArticles={jumpArticles} cartMap={cartMap} isScrolling={isScrolling}
                  setShowFolderModal={setShowFolderModal} setShowPaywall={setShowPaywall}
                  viewerIsSubscriber={viewerIsSubscriber} mode="identity" viewMode={viewMode as any}
                  officialMeta={officialMeta}
                />
                <SidebarPanel
                  isDark={isDark} isRTL={isRTL} law={law} lawMeta={lawMeta}
                  sectionColors={sectionColors} activeId={activeId} setActiveId={setActiveId}
                  jumpQuery={jumpQuery} setJumpQuery={setJumpQuery}
                  filteredArticles={jumpArticles} cartMap={cartMap} isScrolling={isScrolling}
                  setShowFolderModal={setShowFolderModal} setShowPaywall={setShowPaywall}
                  viewerIsSubscriber={viewerIsSubscriber} mode="index" viewMode={viewMode as any}
                  regulationAnchorFor={flatRegulationView ? regulationAnchorFor : undefined}
                  onRegulationCardJump={regulationIndexShown ? onRegulationCardJump : undefined}
                  regulationIndexGroups={regulationIndexShown ? regIndexGroups : undefined}
                  activeRegulationCard={activeRegulationCard}
                />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showCart && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShowCart(false)} className="fixed inset-0 z-[10000] bg-black/40 backdrop-blur-[2px]" />
            <DraftDrawer cart={cart} onRemoveArticle={removeArticle} onClearAll={clearAll} onClose={() => setShowCart(false)} isDark={isDark} isRTL={isRTL} />
          </>
        )}
      </AnimatePresence>

      <PaywallModal isOpen={showPaywall} onClose={() => setShowPaywall(false)} isRTL={isRTL} isDark={isDark} freeLimit={libraryFreeLimit ?? undefined} />

      <AnimatePresence>
        {explainArticle && (
          <ArticleExplainModal
            article={explainArticle}
            lawName={law?.title}
            isDark={isDark}
            onClose={() => setExplainArticle(null)}
            isRTL={isRTL}
          />
        )}
        {explainBlock && explainBlockArticle && (
          <ArticleExplainModal
            key={explainBlock.id}
            article={explainBlockArticle}
            block={explainBlock}
            lawName={law?.title}
            isDark={isDark}
            onClose={() => setExplainBlock(null)}
            isRTL={isRTL}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showCommunity && (
          <CommunityQuestionModal
            isDark={isDark}
            isRTL={isRTL}
            lawName={law?.title}
            articleRef={activeArticle?.num}
            onClose={() => setShowCommunity(false)}
          />
        )}
      </AnimatePresence>

      <FolderSelectionModal
        isOpen={showFolderModal}
        onClose={() => setShowFolderModal(false)}
        currentDoc={currentDoc}
      />
      <PrintWatermark isRTL={isRTL} />
      <RelatedLawsModal
        items={relatedLaws}
        open={showRelatedLaws}
        onClose={closeRelatedLaws}
        isDark={isDark}
        isRTL={isRTL}
      />

      {/* ── Scroll-to-Top Button (Positioned on the RIGHT in RTL to prevent collision) ── */}
      <AnimatePresence>
        {showScrollTop && (
          <motion.button
            initial={{ opacity: 0, scale: 0.8, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, y: 20 }}
            transition={{ type: "spring", stiffness: 400, damping: 25 }}
            whileHover={{ scale: 1.1, y: -2 }}
            whileTap={{ scale: 0.92 }}
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            data-fab-autohide=""
            // Bottom of the FAB column, above the safe-area inset; z-40 like
            // the other FABs (it was z-[9999] and covered modals).
            style={{ bottom: "calc(1.25rem + env(safe-area-inset-bottom, 0px))" }}
            className={`fixed z-40 ${isRTL ? "right-6" : "left-6"} w-12 h-12 rounded-full flex items-center justify-center border transition-all duration-300 print:hidden ${
              isDark
                ? "bg-[#0B3D2E] border-[#C8A762]/60 text-[#C8A762] hover:bg-[#082d22] hover:border-[#C8A762] shadow-[0_8px_20px_rgba(200,167,98,0.25)]"
                : "bg-[#0B3D2E] border-[#C8A762] text-[#C8A762] hover:bg-[#082d22] shadow-[0_8px_20px_rgba(11,61,46,0.35)]"
            }`}
            title={isRTL ? "العودة لأعلى الصفحة" : "Scroll to top"}
            aria-label={isRTL ? "العودة لأعلى الصفحة" : "Scroll to top"}
          >
            <ArrowUp size={20} weight="bold" />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function LawSystemPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-400">جاري التحميل...</div>}>
      <LawSystemPageContent />
    </Suspense>
  );
}
