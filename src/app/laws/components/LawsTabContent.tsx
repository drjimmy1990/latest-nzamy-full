"use client";

import { Fragment, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Lock,
  Sparkle,
  ArrowRight,
  Gavel,
  Scroll,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import { LAW_DOC_TYPES, type DocSubType, getDocAnchorPrefix } from "@/constants/lawsLibraryData";
import { LEGAL_TAXONOMY } from "@/constants/taxonomies";
import { SECTION_30 } from "../lawsIndexFacets";
import { type SearchSection, SECTION_DEGRADED_NOTICE, SEARCH_SECTION_LABELS_AR, formatArabicNumber } from "../searchCounts";
import type { MatchedArticle } from "../lawSearchGroups";
import { articleStatusNotice } from "../data";
import { isRepealedLawStatus } from "../law-status";
import { OfficialMetaLockedRow } from "./OfficialMetaLockedRow";
import { ResultsSkeleton } from "./ResultsSkeleton";
import { ClampedSummary } from "./ClampedSummary";
import { lawCardSummaryText } from "./summaryClamp";
import { CARD_SUB_NAMES_SHOWN, cardSubLegislationNames, lawCardDates, mergedFileBadge, subLegislationCountLabel, subLegislationDocument, subNameFormOf, unnamedSubLegislationCount } from "../catalogueCardLabels";
import { withSearchQuery } from "@/lib/search/multiColorSearch";
import { mergedReaderHref } from "@/lib/library/mergedSearch";
import { apiSlug } from "@/utils/apiSlug";
import { Hl } from "@/components/search/MultiColorHighlight";
import { deepHitHref, resultHref, groupFeqhSearchCards, groupPrincipleSearchCards, type FeqhHitLike, type PrincipleHitLike } from "../searchHitGroups";
import { SearchHitGroupCard } from "./SearchHitGroupCard";
import { SaveToFolderButton } from "./SaveToFolderButton";
import { bookSaveDoc, collectionSaveDoc, lawSaveDoc, orderSaveDoc, type SaveToFolderDoc } from "../saveToFolder";
import {
  PrincipleCard,
  PrincipleRow,
  PrecedentCard,
  PrecedentRow,
  OrderRow,
  OrderCard,
  EmptyState,
} from "./ListItems";

/**
 * The label for a law card's section id, resolved the way the /laws chips
 * are: LEGAL_TAXONOMY, plus SECTION_30 (103 laws), which that list lacks.
 */
function lawCategoryLabel(id: string): { label: string; labelEn: string } | null {
  return LEGAL_TAXONOMY.find(c => c.id === id) ?? (id === SECTION_30.id ? SECTION_30 : null);
}

/**
 * File 03 L3 (batch l12): the sub-legislation names under a /laws card —
 * two names, then «إظهار المزيد» opens the rest in place; the documents the
 * API counted but did not name stay a «+N تشريعات فرعية» line. The button
 * never opens the card (it sits inside the card's click target). Owner v10
 * (R29 Q5, 19 Dec 2026): a name `documentOf` knows as a file of its own opens it.
 */
function SubLegislationNames({ names, prefix, unnamed, documentOf, isDark }: { names: string[]; prefix: string; unnamed: number; documentOf: (name: string) => { slug: string } | null; isDark: boolean }) {
  const [open, setOpen] = useState(false);
  const hidden = Math.max(0, names.length - CARD_SUB_NAMES_SHOWN);
  const shown = open ? names : names.slice(0, CARD_SUB_NAMES_SHOWN);
  const moreLabel = subLegislationCountLabel((open ? 0 : hidden) + unnamed);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div className="mb-2">
      {shown.length > 0 && (
        <p
          className={`text-[11px] font-semibold leading-snug ${open ? "" : "line-clamp-2"} ${isDark ? "text-gray-400" : "text-gray-500"}`}
          data-testid="law-card-merged-includes"
        >
          {prefix}{" "}
          {shown.map((name, i) => {
            const doc = documentOf(name);
            return (
              <Fragment key={name}>
                {i > 0 && " • "}
                {doc ? (
                  <Link
                    href={`/laws/${apiSlug(doc.slug)}`}
                    onClick={stop}
                    onKeyDown={stop}
                    data-testid="law-card-separate-document"
                    className={`underline underline-offset-2 ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
                  >
                    {name}
                  </Link>
                ) : name}
              </Fragment>
            );
          })}
        </p>
      )}
      {(moreLabel || hidden > 0) && (
        <div className="mt-0.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          {moreLabel && (
            <span className={`text-[10.5px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`} data-testid="law-card-merged-more">
              {moreLabel}
            </span>
          )}
          {hidden > 0 && (
            <button
              type="button"
              aria-expanded={open}
              onClick={(e) => { stop(e); setOpen((v) => !v); }}
              onKeyDown={stop}
              className={`min-h-[32px] px-2 text-[10.5px] font-bold underline decoration-dotted underline-offset-4 rounded-md ${isDark ? "text-[#C8A762] hover:bg-white/5" : "text-[#0B3D2E] hover:bg-gray-100"}`}
            >
              {open ? "إظهار أقل" : "إظهار المزيد"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** A search section that failed to read: a notice, never «0 نتيجة». */
function DegradedSectionNotice({ section, isDark }: { section: SearchSection; isDark: boolean }) {
  return (
    <div role="status" className={`mb-8 rounded-xl border px-4 py-3 text-sm font-medium ${
      isDark ? "bg-amber-950/20 border-amber-500/30 text-amber-200" : "bg-amber-50 border-amber-200 text-amber-900"
    }`}>
      <span className="font-bold">{SEARCH_SECTION_LABELS_AR[section]}: </span>
      {SECTION_DEGRADED_NOTICE}
    </div>
  );
}

export interface SearchLoadingStateProps {
  isDark: boolean;
  isRTL?: boolean;
  layoutMode?: "grid" | "list";
  query?: string;
}

export function SearchLoadingSkeleton({
  isDark,
  isRTL = true,
  layoutMode = "grid",
  query = "",
}: SearchLoadingStateProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="col-span-full py-6 space-y-6 w-full"
      dir={isRTL ? "rtl" : "ltr"}
    >
      {/* Search Pulse Hub Banner */}
      <div
        className={`p-6 sm:p-8 rounded-3xl border flex flex-col items-center justify-center text-center relative overflow-hidden transition-all duration-300 ${
          isDark
            ? "bg-[#161b22]/90 border-[#2d3748] shadow-lg shadow-black/20"
            : "bg-white/95 border-gray-200/90 shadow-sm"
        }`}
      >
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#C8A762]/10 to-transparent animate-pulse pointer-events-none" />

        <div className="relative mb-4 flex items-center justify-center">
          <div className="w-14 h-14 rounded-2xl bg-[#0B3D2E]/10 dark:bg-[#C8A762]/15 flex items-center justify-center text-[#0B3D2E] dark:text-[#C8A762] shadow-inner">
            <MagnifyingGlass
              size={30}
              weight="duotone"
              className="animate-spin"
              style={{ animationDuration: "2.5s" }}
            />
          </div>
          <div className="absolute -inset-1.5 rounded-2xl border-2 border-[#0B3D2E]/20 dark:border-[#C8A762]/30 animate-ping opacity-25 pointer-events-none" />
        </div>

        <div className="space-y-1.5 z-10 max-w-md">
          <h3 className={`text-base sm:text-lg font-black ${isDark ? "text-white" : "text-gray-900"}`}>
            {isRTL
              ? `جاري البحث في قاعدة البيانات والأنظمة${query ? ` عن «${query}»` : ""}...`
              : `Searching database & legal library${query ? ` for "${query}"` : ""}...`}
          </h3>
          <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? "text-gray-400" : "text-gray-500"}`}>
            {isRTL
              ? "لحظات ويتم جلب نتائج الاستعلام والمطابقة التشريعية المعتمدة من السجل المركزي"
              : "Retrieving verified statutory matches and official gazette instruments"}
          </p>
        </div>

        <div className="mt-4 flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#0B3D2E] dark:bg-[#C8A762] animate-bounce" style={{ animationDelay: "0ms" }} />
          <span className="w-2 h-2 rounded-full bg-[#0B3D2E] dark:bg-[#C8A762] animate-bounce" style={{ animationDelay: "150ms" }} />
          <span className="w-2 h-2 rounded-full bg-[#0B3D2E] dark:bg-[#C8A762] animate-bounce" style={{ animationDelay: "300ms" }} />
        </div>
      </div>

      {/* Responsive Skeleton Pulse Cards */}
      <div className={layoutMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5" : "flex flex-col gap-4"}>
        {[1, 2, 3, 4, 5, 6].map((idx) => (
          <div
            key={idx}
            className={`p-5 rounded-2xl border animate-pulse ${
              isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"
            } space-y-3.5 shadow-xs`}
          >
            <div className="flex items-center justify-between">
              <div className="h-4 w-24 bg-gray-200 dark:bg-white/10 rounded-lg" />
              <div className="h-4 w-12 bg-gray-200 dark:bg-white/10 rounded-lg" />
            </div>
            <div className="h-5 w-4/5 bg-gray-200 dark:bg-white/10 rounded-lg" />
            <div className="space-y-2">
              <div className="h-3 w-full bg-gray-100 dark:bg-white/5 rounded" />
              <div className="h-3 w-2/3 bg-gray-100 dark:bg-white/5 rounded" />
            </div>
            <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between">
              <div className="h-3 w-20 bg-gray-200 dark:bg-white/10 rounded" />
              <div className="h-3 w-16 bg-gray-200 dark:bg-white/10 rounded" />
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

export function shouldShowEmptyState({
  isLoading,
  hasSearched,
  resultsCount,
}: {
  isLoading: boolean;
  hasSearched: boolean;
  resultsCount: number;
}): boolean {
  if (isLoading) return false;
  if (!hasSearched) return false;
  return resultsCount === 0;
}

interface LawsTabContentProps {
  isDark: boolean;
  isRTL: boolean;
  muted: string;
  activeType: string;
  setActiveType: (type: any) => void;
  layoutMode: "grid" | "list";
  isLoggedIn: boolean;
  q: string;
  filteredLaws: any[];
  filteredFeqhBooks: any[];
  filteredCollections: any[];
  filteredPrinciples: any[];
  filteredPrecedents: any[];
  filteredOrders: any[];
  setShowPaywall: (show: boolean) => void;
  setPrecMode: (mode: string) => void;
  setSelectedHashtag: (tag: string | null) => void;
  catHasContent: (catId: string) => boolean;
  activeCat: string;
  hasResults: (type: any) => boolean;
  // أقسام تعذّر البحث فيها (section=all degrades): تُعرض كتنبيه لا كـ«0 نتيجة»
  searchDegraded?: SearchSection[];
  // عدد نتائج كل قسم من واجهة البحث («١٠٤» أو «أكثر من ١٬٠٠٠»)؛ غيابه = عدد الصفوف المعروضة
  searchCountLabels?: Partial<Record<SearchSection, string>>;
  // نص زر «عرض كل النتائج» لكل قسم؛ «كل» فقط حين يمكن الوصول إلى كل النتائج
  searchViewAllLabels?: Partial<Record<SearchSection, string>>;
  // فلتر النوع الفرعي لأنظمة ولوائح
  docSubType: DocSubType;
  setDocSubType: (type: DocSubType) => void;
  // اشتراك المكتبة — يفتح كل محتوى أنظمة ولوائح
  librarySubscribed?: boolean;
  // للزائر المكتبة كاملة (viewer.hasFullAccess من /api/library/init): باقة Pro فما فوق أو اشتراك مكتبة أو مدير
  viewerHasFullAccess: boolean;
  // T28-22: بيانات الإصدار الرسمية محجوبة عن غير المشترك (علم من /api/library/init)
  officialMetaLocked?: boolean;
  // طلب البحث لم يكتمل بعد: هياكل نابضة بدل البطاقات وبدل «لا توجد نتائج»
  resultsPending?: boolean;
  // فشل طلب البحث: رسالة الخطأ تُعرض فوق؛ لا «لا توجد نتائج» تحتها
  searchFailed?: boolean;
  // ملاحظة المالك ٠٤: زر «حفظ في مجلد» على كل بطاقة نتيجة (يفتح نافذة المجلدات)
  onSaveToFolder?: (doc: SaveToFolderDoc) => void;
}

export function LawsTabContent({
  isDark,
  isRTL,
  muted,
  activeType,
  setActiveType,
  layoutMode,
  isLoggedIn,
  q,
  filteredLaws,
  filteredFeqhBooks,
  filteredCollections,
  filteredPrinciples,
  filteredPrecedents,
  filteredOrders,
  setShowPaywall,
  setPrecMode,
  setSelectedHashtag,
  catHasContent,
  activeCat,
  hasResults,
  searchDegraded = [],
  searchCountLabels = {},
  searchViewAllLabels = {},
  docSubType,
  setDocSubType,
  librarySubscribed = false,
  viewerHasFullAccess,
  officialMetaLocked = false,
  resultsPending = false,
  searchFailed = false,
  onSaveToFolder,
}: LawsTabContentProps) {
  const router = useRouter();
  // Owner note ٠٦ (المسار الثاني): every result link carries the search as
  // ?q= (withSearchQuery keeps a #hash) so the reader can highlight it.
  const searchQ = q && q.trim().length >= 2 ? q.trim() : "";

  // Owner note ١٢-١ («الكل» view): a principle hit sits under its collection's
  // card and a fiqh passage under its book's card, as highlighted rows that
  // open the matching place. A collection found by its title and by its
  // principles is the one group card, not also a collection card.
  const principlesAreHits = filteredPrinciples.some((p) => p?._isSearchResult === true);
  const principleGroups = principlesAreHits
    ? groupPrincipleSearchCards(filteredPrinciples as PrincipleHitLike[], filteredCollections, searchQ).filter((g) => g.total > 0)
    : [];
  const groupedCollectionIds = new Set(principleGroups.map((g) => g.collectionId).filter(Boolean));
  const previewCollections = groupedCollectionIds.size > 0
    ? filteredCollections.filter((col) => !groupedCollectionIds.has(String(col.slug ?? col.id)))
    : filteredCollections;
  const feqhAreHits = filteredFeqhBooks.some((b) => b?._isSearchResult === true);
  const feqhGroups = feqhAreHits ? groupFeqhSearchCards(filteredFeqhBooks as FeqhHitLike[], searchQ) : [];
  // A card's «حفظ في مجلد» handler, or undefined (no button) without a doc.
  const saveHandler = (doc: SaveToFolderDoc | null) => (doc && onSaveToFolder ? () => onSaveToFolder(doc) : undefined);

  if (resultsPending) {
    return (
      <motion.div key="laws-section-pending" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
        <SearchLoadingSkeleton isDark={isDark} isRTL={isRTL} layoutMode={layoutMode} query={q} />
      </motion.div>
    );
  }

  return (
    <motion.div
      key="laws-section"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
    >
      {/* No sort bar: laws arrive server-ordered (N2.5, /api/library/init):
          merged regulation first, then newest first by the later of the
          latest amendment and the issue date — one integer Hijri key that
          migration 20261025_40 builds from the free-text dates. Before it
          runs: section, title. */}
      {(activeType === "all" || activeType === "laws") && searchDegraded.includes("laws") && (
        <DegradedSectionNotice section="laws" isDark={isDark} />
      )}

      {/* Laws grid */}
      {(activeType === "all" || activeType === "laws") && filteredLaws.length > 0 && (
        <>
          {activeType === "all" && (
            <p className={`text-[11px] font-bold uppercase tracking-wider mb-3 flex items-center gap-1.5 ${muted}`}>
              <BookOpen size={13} />
              {isRTL ? "الأنظمة واللوائح" : "Laws & Regulations"}
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${isDark ? "bg-white/5 text-gray-400" : "bg-gray-100 text-gray-500"}`}>
                {searchCountLabels.laws ?? filteredLaws.length}
              </span>
            </p>
          )}
          <div className={layoutMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mb-8" : "flex flex-col gap-4 mb-8"}>
            <AnimatePresence mode="popLayout">
              {filteredLaws.map((sys, idx) => {
                const isUnlocked = sys.free || viewerHasFullAccess;
                // API search rows describe an article; never substitute the parent law status here.
                const searchArticleStatusNotice = sys._isSearchResult && sys.articleStatus === "status_undeclared"
                  ? articleStatusNotice(sys.articleStatus, isRTL)
                  : null;
                // T28-23: the LAW's own status. A catalogue row carries it from
                // /api/library/init; a search row carries the parent law's
                // status from `meta.lawStatus` (page.tsx) — never the article's
                // status, which stays in `articleStatus`. Owner test 2026-10-01:
                // a repealed law found by search must look repealed too.
                const isRepealedLaw = isRepealedLawStatus(sys.status);
                // T28-22: one locked row replaces the instrument and «صدر:» lines.
                const showLockedMeta = officialMetaLocked && !sys._isSearchResult;
                // Owner test 2026-10-01: red text, red frame and the badge mark a
                // repealed law; the title is no longer struck through.
                const titleClass = isRepealedLaw
                  ? isDark ? "text-red-200" : "text-red-900"
                  : isDark ? "text-white" : "text-gray-900";
                // Owner decision ١٦٠: a law the viewer has not unlocked is an open
                // card — name, category chips and keywords — that opens the law
                // page, where the first articles are free. No blur, no paywall
                // click. The API already withholds a locked row's description
                // and official metadata; a locked search hit's snippet is not
                // shown either, so the card says nothing the catalogue locks.
                const keywords: string[] = Array.isArray(sys.keywords)
                  ? sys.keywords.filter((k: unknown): k is string => typeof k === "string" && k.trim().length > 0)
                  : [];
                // Owner note ٠٤: «حفظ في مجلد» (a <button>: the card's click handler skips it).
                const saveButton = <SaveToFolderButton doc={lawSaveDoc(sys)} onSave={onSaveToFolder} isDark={isDark} />;
                const mergedHref = sys.regulation ? withSearchQuery(mergedReaderHref(sys.slug, sys.regulation), searchQ) : "";
                const openLaw = () =>
                  router.push(mergedHref || withSearchQuery(`/laws/${sys.slug}${getDocAnchorPrefix(docSubType) ? `?fromType=${encodeURIComponent(docSubType)}` : ""}`, searchQ));
                const cardTitle = mergedHref ? (
                  <a href={mergedHref} className="hover:underline">
                    {sys.title}
                    <span className="block text-xs font-normal">{isRTL ? "تشريع فرعي ضمن" : "Included in"} {sys.parentTitle}</span>
                  </a>
                ) : isRTL ? sys.title : sys.titleEn;
                const freePreviewHint = (
                  <span className={`px-2 py-0.5 text-[9px] font-bold rounded-lg flex items-center gap-1 border ${
                    isDark ? "bg-[#C8A762]/10 border-[#C8A762]/25 text-[#C8A762]" : "bg-amber-50 border-amber-200 text-amber-800"
                  }`}>
                    <BookOpen size={9} weight="fill" />
                    {isRTL ? "المواد الأولى مجاناً" : "First articles free"}
                  </span>
                );
                const keywordChips = keywords.map((k) => (
                  <span key={`kw-${k}`} className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded border ${
                    isDark ? "bg-purple-950/30 border-purple-500/20 text-purple-300" : "bg-purple-50 border-purple-200 text-purple-700"
                  }`}>
                    #{k}
                  </span>
                ));
                const repealedBadge = (
                  <span className={`px-2 py-0.5 text-[10px] font-black rounded-lg border ${
                    isDark ? "bg-red-950/50 border-red-500/40 text-red-300" : "bg-red-50 border-red-300 text-red-700"
                  }`}>
                    ⛔ ملغى وغير سارٍ
                  </span>
                );
                // §2.4-1 (owner package 2026-11-02): the law that replaced a
                // repealed one, linked next to «ملغى» — only when the data names
                // it (/api/library/init `replaced_by`, from supersedes_law_slug).
                const successor: { slug: string; title: string } | null =
                  isRepealedLaw && sys.replacedBy && typeof sys.replacedBy.slug === "string" && sys.replacedBy.slug ? sys.replacedBy : null;
                const successorLink = successor ? (
                  <Link
                    href={`/laws/${apiSlug(successor.slug)}`}
                    onClick={(e) => e.stopPropagation()}
                    data-testid="law-successor-link"
                    title={successor.title || successor.slug}
                    className={`inline-flex items-center gap-1 max-w-[16rem] px-2 py-0.5 text-[10px] font-bold rounded-lg border underline-offset-2 hover:underline ${
                      isDark ? "bg-white/5 border-white/10 text-[#C8A762]" : "bg-white border-gray-200 text-[#0B3D2E]"
                    }`}
                  >
                    <span className="shrink-0">{isRTL ? "النظام البديل:" : "Replaced by:"}</span>
                    <span className="truncate">{successor.title || successor.slug}</span>
                  </Link>
                ) : null;
                // Owner note ١٢-٤: the merged file is said once, prominently,
                // in place of the faint «لائحة تنفيذية» chip; a repealed law
                // keeps its red frame and badge, so the merged badge goes muted.
                const mergedLabel = mergedFileBadge(sys.hasMerged === true || (sys.sub_types ?? []).includes("لائحة تنفيذية"));
                const mergedBadge = mergedLabel ? (
                  <span
                    role="link"
                    tabIndex={0}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      // The law page gates what is locked (decision ١٦٠).
                      router.push(withSearchQuery(`/laws/${sys.slug}?viewMode=regulation`, searchQ));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") router.push(withSearchQuery(`/laws/${sys.slug}?viewMode=regulation`, searchQ));
                    }}
                    title={isRTL ? "يضم الملف النظام ولائحته في مكان واحد — افتح اللائحة" : "Merged file: the law and its regulation"}
                    className={`clickable-badge cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-black rounded-lg border transition-colors ${
                      isRepealedLaw
                        ? isDark ? "bg-white/5 border-white/10 text-gray-300" : "bg-white border-gray-200 text-gray-600"
                        : isDark ? "bg-sky-950/40 border-sky-400/40 text-sky-300 hover:bg-sky-900/40" : "bg-sky-50 border-sky-300 text-sky-800 hover:bg-sky-100"
                    }`}
                  >
                    {mergedLabel}
                  </span>
                ) : null;
                // Owner 2026-11-07 (screenshot 1): the grey «يشتمل على: A • B»
                // line under the title — at most two names, none → no line.
                // Arabic only: the names are Arabic (an English card shows no line).
                // File 03 L3 (batch l12): the merged regulations first, then the
                // linked documents' titles (sub_legislation_titles), in the form
                // the admin setting names (owner Q172 (ب), batch l13: "auto" by
                // default — short when the name only repeats the law's title,
                // full when that would be ambiguous).
                const linkedTitles: string[] = Array.isArray(sys.subLegislationTitles) ? sys.subLegislationTitles : [];
                const subNames = isRTL
                  ? cardSubLegislationNames(sys.title, mergedLabel ? sys.mergedNames ?? [] : [], linkedTitles, subNameFormOf(sys.childNameForm))
                  : [];
                const mergedIncludes = subNames.length > 0;
                // Owner file 16 §7: «+N تشريعات فرعية» counts the sub-legislation the
                // card does not name — the merged names past the two above, plus
                // (batch l10, library agent §1.8) the documents whose parent_law_id
                // names this law and are not among them (sub_legislation_count from
                // /api/library/init). On every card that has any, merged or not.
                const subLegislationCount = typeof sys.subLegislationCount === "number" ? sys.subLegislationCount : 0;
                const unnamedSubs = unnamedSubLegislationCount(subLegislationCount, linkedTitles.length);
                const mergedMore = isRTL
                  ? subLegislationCountLabel(unnamedSubs)
                  : subLegislationCount > 0 ? `+${subLegislationCount} sub-legislation` : "";
                const mergedIncludesRow = mergedIncludes || mergedMore ? (
                  isRTL ? (
                    <SubLegislationNames
                      names={subNames}
                      prefix={mergedLabel && (sys.mergedNames ?? []).length > 0 ? "يشتمل على:" : "التشريعات الفرعية:"}
                      unnamed={unnamedSubs}
                      documentOf={(name) => subLegislationDocument(sys.title, name, sys.separateDocuments)}
                      isDark={isDark}
                    />
                  ) : (
                    <div className="mb-2">
                      <p className={`mt-0.5 text-[10.5px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`} data-testid="law-card-merged-more">
                        {mergedMore}
                      </p>
                    </div>
                  )
                ) : null;
                // Owner note ١٢-٦ / answers ٣١٧–٣١٨: the one public date
                // («آخر تحديث تشريعي», the date alone, everyone); «صدر» only
                // for a viewer the official data is open to.
                const cardDates = lawCardDates(sys.latestUpdate, sys.lastUpdated, officialMetaLocked);
                const repealedNote = (
                  <p className={`text-[10.5px] font-semibold mb-2 ${isDark ? "text-red-300/90" : "text-red-700"}`}>
                    يُعرض للأرشيف وللوقائع السابقة لإلغائه
                  </p>
                );
                // A search card lists the law's matching articles (owner package
                // 10-06; page.tsx groups the hits with lawSearchGroups.ts). A
                // locked hit shows its article label only, never its text. The
                // «+N» counts loaded hits only, never the law's total.
                const matchedArticles: MatchedArticle[] = sys._isSearchResult && Array.isArray(sys.matchedArticles) ? sys.matchedArticles : [];
                const moreMatched: number = typeof sys.moreMatchedArticles === "number" ? sys.moreMatchedArticles : 0;
                const matchedArticlesList = matchedArticles.length > 0 ? (
                  <div className={`w-full text-start mb-3 rounded-lg border px-3 py-2 ${isDark ? "border-white/[0.06] bg-white/[0.02]" : "border-gray-100 bg-gray-50/60"}`}>
                    <p className={`text-[10px] font-bold mb-1.5 ${muted}`}>{isRTL ? "المواد المطابقة" : "Matching articles"}</p>
                    <ul className="space-y-1.5">
                      {matchedArticles.map((a) => {
                        const articleNotice = a.status === "status_undeclared" ? articleStatusNotice(a.status, isRTL) : null;
                        // Owner note ١٢-أ: the article row opens the law ON that article
                        // (?target=<id>#<id>) with the search highlighted (?q=).
                        const articleHref = deepHitHref(`/laws/${sys.slug}`, a.id, searchQ);
                        return (
                          <li key={a.id} className="text-[11px] leading-relaxed">
                            {/* Decision ١٦٠: a locked law still opens; its page gates the text. */}
                            <Link
                              href={articleHref}
                              onClick={(e) => e.stopPropagation()}
                              data-testid="law-matched-article-link"
                              className={`font-bold underline-offset-2 hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
                            >
                              {a.label || (isRTL ? "مادة مطابقة" : "Matching article")}
                            </Link>
                            {articleNotice && (
                              <span className="ms-1.5 text-[9px] font-bold px-1 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                                {isRTL ? `حالة المادة: ${articleNotice}` : `Article status: ${articleNotice}`}
                              </span>
                            )}
                            {/* Owner decisions ٥١/٥٢: a repealed article found by search carries the
                                same red badge as a repealed law; its text stays behind the wall. */}
                            {a.status === "repealed" && (
                              <span className={`ms-1.5 text-[9px] font-black px-1 py-0.5 rounded border ${
                                isDark ? "bg-red-950/50 border-red-500/40 text-red-300" : "bg-red-50 border-red-300 text-red-700"
                              }`}>
                                ⛔ ملغى وغير سارٍ
                              </span>
                            )}
                            {isUnlocked && a.snippet && (
                              <span className={`block line-clamp-2 ${muted}`}><Hl text={a.snippet} /></span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {moreMatched > 0 && (
                      <p className={`text-[10px] mt-1.5 ${muted}`}>
                        {isRTL
                          ? `و${formatArabicNumber(moreMatched)} من المواد المطابقة الأخرى ضمن النتائج المحمّلة`
                          : `+${moreMatched} more matching articles among the loaded results`}
                      </p>
                    )}
                  </div>
                ) : null;
                return (
                <motion.div
                  key={sys.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx, 10) * 0.05 }}
                  onClick={(e) => {
                    const target = e.target as HTMLElement;
                    if (target.closest("button") || target.closest("a") || target.closest(".clickable-badge")) {
                      return;
                    }
                    openLaw();
                  }}
                  className={`group relative rounded-2xl border p-5 transition-all cursor-pointer ${
                    isRepealedLaw
                      ? `hover:border-red-500 ${isDark ? "bg-red-950/20 border-red-500/40" : "bg-red-50/60 border-red-300"}`
                      : `hover:border-[#0B3D2E]/40 ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`
                  }`}
                >
                  {layoutMode === "grid" ? (
                    <div className="h-full flex flex-col items-center text-center">
                      {/* Owner note ١٢-٤: no fixed «مُحدّث» badge — every card said it. */}
                      <div className="flex items-center justify-between w-full mb-3 text-xs gap-2">
                        {isRepealedLaw ? (
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {repealedBadge}
                            {successorLink}
                          </div>
                        ) : <span />}
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {/* Owner 2026-11-07: «مدمج» in the top row beside «متاح», not alone under the title. */}
                        {mergedBadge}
                        {isUnlocked ? (
                          <span className="px-2 py-0.5 text-[9px] font-bold tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-lg flex items-center gap-1">
                            <Sparkle size={9} weight="fill" />
                            {librarySubscribed && !sys.free ? (isRTL ? "مكتبة" : "SUBSCRIBED") : (isRTL ? "متاح" : "FREE")}
                          </span>
                        ) : freePreviewHint}
                        {saveButton}
                        </div>
                      </div>

                      <h3 className={`text-base font-black mb-2 group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition-colors leading-snug ${titleClass}`}>
                        {cardTitle}
                      </h3>
                      {mergedIncludesRow}
                      {isRepealedLaw && repealedNote}

                      {/* Rich Metadata Section */}
                      <div className="flex flex-wrap justify-center gap-1 mb-2.5">
                        {sys.cat && (() => {
                          const catObj = lawCategoryLabel(sys.cat);
                          if (!catObj) return null;
                          return (
                            <span className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded ${isDark ? "bg-white/5 text-gray-400 border border-white/[0.04]" : "bg-gray-100 text-gray-600 border border-gray-200"}`}>
                              {isRTL ? catObj.label : catObj.labelEn}
                            </span>
                          );
                        })()}
                        {sys.doc_type && !(sys.sub_types ?? []).includes(sys.doc_type) && (
                          <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                            {sys.doc_type}
                          </span>
                        )}
                        {/* Other sub-types (an appendix) keep their chip; the regulation is the merged badge above. */}
                        {sys.sub_types && sys.sub_types.filter((st: string) => !(mergedBadge && (st === "لائحة تنفيذية" || st === "لائحة"))).map((st: string) => {
                          const isReg = st === "لائحة تنفيذية" || st === "لائحة";
                          return (
                            <span
                              key={st}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                // The law page gates what is locked (decision ١٦٠).
                                router.push(withSearchQuery(`/laws/${sys.slug}?viewMode=${isReg ? "regulation" : "appendix"}`, searchQ));
                              }}
                              className="clickable-badge cursor-pointer hover:bg-blue-500/20 transition-colors text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20"
                            >
                              {st}
                            </span>
                          );
                        })}
                        {searchArticleStatusNotice && (
                          <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                            {isRTL ? `حالة المادة: ${searchArticleStatusNotice}` : `Article status: ${searchArticleStatusNotice}`}
                          </span>
                        )}
                        {keywordChips}
                      </div>

                      {/* N2.2: the law's موجز in two lines + «قراءة المزيد» in place.
                          The API sends summary_brief only to viewers the ٢٦٠ flag
                          admits; a description is shown to unlocked laws only, and
                          never when it is just the title again. */}
                      {(() => {
                        const text = lawCardSummaryText(sys.summaryBrief, isUnlocked ? (isRTL ? sys.desc : sys.descEn || sys.desc) : "", sys.title);
                        return text ? <ClampedSummary text={text} isDark={isDark} isRTL={isRTL} className="mb-3" textClassName="text-[11.5px]" /> : null;
                      })()}

                      {matchedArticlesList}

                      {/* Inline Compact Articles/Chapters Summary */}
                      <div className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mb-4 py-1.5 px-3 rounded-lg text-[10px] font-bold text-center ${isDark ? "bg-white/[0.03] text-gray-400" : "bg-gray-50 text-gray-600"}`}>
                        {/* Counts render only when known (owner test 2026-09-28, T28-05):
                            «الأبواب» is not in the catalogue payload, and a search hit is
                            an article, not a law — the «0» shown there was a made-up value. */}
                        {sys.articlesCount > 0 && (
                          <span>{isRTL ? `المواد: ${sys.articlesCount}` : `Articles: ${sys.articlesCount}`}</span>
                        )}
                        {sys.articlesCount > 0 && sys.chaptersCount > 0 && <span className="w-1 h-1 rounded-full bg-gray-400 opacity-50" />}
                        {sys.chaptersCount > 0 && (
                          <span>{isRTL ? `الأبواب: ${sys.chaptersCount}` : `Chapters: ${sys.chaptersCount}`}</span>
                        )}
                        {sys.issuing_instrument && !showLockedMeta && (
                          <>
                            {(sys.articlesCount > 0 || sys.chaptersCount > 0) && <span className="w-1 h-1 rounded-full bg-gray-400 opacity-50" />}
                            <span className="truncate max-w-[120px]">{sys.issuing_instrument.split(" وتاريخ ")[0]}</span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 w-full mt-auto pt-2 border-t border-dashed border-gray-200 dark:border-white/[0.04]">
                        <span className={`text-[11px] flex items-center gap-1 font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                          {isRTL ? "تصفح النظام" : "Browse System"}
                          <ArrowRight size={12} className={isRTL ? "rotate-180 transition-transform group-hover:-translate-x-1" : "transition-transform group-hover:translate-x-1"} />
                        </span>
                        {cardDates.update && (
                          <span className={`text-[10px] font-semibold ${isDark ? "text-gray-300" : "text-gray-600"}`} data-testid="law-card-latest-update">
                            {cardDates.update}
                          </span>
                        )}
                        {showLockedMeta ? (
                          <OfficialMetaLockedRow isDark={isDark} onUnlock={() => setShowPaywall(true)} />
                        ) : cardDates.issued && (
                          <span className={`text-[10px] ${muted}`}>
                            {cardDates.issued}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      {/* Left: Text info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                          {isUnlocked ? (
                            <span className="px-2 py-0.5 text-[10px] font-bold tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-md flex items-center gap-1">
                              <Sparkle size={9} weight="fill" />
                              {librarySubscribed && !sys.free ? (isRTL ? "مكتبة" : "SUBSCRIBED") : (isRTL ? "متاح" : "FREE")}
                            </span>
                          ) : freePreviewHint}
                          {isRepealedLaw && repealedBadge}
                          {successorLink}
                          {mergedBadge}
                          {saveButton}
                        </div>

                        <h3 className={`text-sm font-black mb-1.5 group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition-colors leading-snug ${titleClass}`}>
                          {cardTitle}
                        </h3>
                        {mergedIncludesRow}
                        {isRepealedLaw && repealedNote}

                        {/* Badges */}
                        <div className="flex flex-wrap gap-1 mb-1.5">
                          {sys.cat && (() => {
                            const catObj = lawCategoryLabel(sys.cat);
                            if (!catObj) return null;
                            return (
                              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${isDark ? "bg-white/5 text-gray-400 border border-white/[0.04]" : "bg-gray-100 text-gray-600 border border-gray-200"}`}>
                                {isRTL ? catObj.label : catObj.labelEn}
                              </span>
                            );
                          })()}
                          {sys.doc_type && !(sys.sub_types ?? []).includes(sys.doc_type) && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              {sys.doc_type}
                            </span>
                          )}
                          {sys.sub_types && sys.sub_types.filter((st: string) => !(mergedBadge && (st === "لائحة تنفيذية" || st === "لائحة"))).map((st: string) => {
                            const isReg = st === "لائحة تنفيذية" || st === "لائحة";
                            return (
                              <span
                                key={st}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  // The law page gates what is locked (decision ١٦٠).
                                  router.push(withSearchQuery(`/laws/${sys.slug}?viewMode=${isReg ? "regulation" : "appendix"}`, searchQ));
                                }}
                                className="clickable-badge cursor-pointer hover:bg-blue-500/25 transition-colors text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20"
                              >
                                {st}
                              </span>
                            );
                          })}
                          {searchArticleStatusNotice && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                              {isRTL ? `حالة المادة: ${searchArticleStatusNotice}` : `Article status: ${searchArticleStatusNotice}`}
                            </span>
                          )}
                          {sys.issuing_instrument && !showLockedMeta && (
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isDark ? "bg-[#C8A762]/10 border-[#C8A762]/20 text-[#C8A762]" : "bg-amber-50 border-amber-200 text-amber-800"}`}>
                              {sys.issuing_instrument}
                            </span>
                          )}
                          {keywordChips}
                        </div>

                        {/* N2.2: the موجز in two lines (same rule as the grid card). */}
                        {(() => {
                          const text = lawCardSummaryText(sys.summaryBrief, isUnlocked ? (isRTL ? sys.desc : sys.descEn || sys.desc) : "", sys.title);
                          return text ? <ClampedSummary text={text} isDark={isDark} isRTL={isRTL} textClassName="text-[11px]" /> : null;
                        })()}
                        {matchedArticlesList && <div className="mt-2">{matchedArticlesList}</div>}
                      </div>

                      {/* Right: Stats + CTA */}
                      <div className="flex items-center gap-3 sm:shrink-0">
                        {(sys.articlesCount > 0 || sys.chaptersCount > 0) && (
                        <div className={`grid ${sys.articlesCount > 0 && sys.chaptersCount > 0 ? "grid-cols-2" : "grid-cols-1"} gap-3 px-3 py-2 rounded-lg border ${isDark ? "border-[#2d3748] bg-white/5" : "border-gray-100 bg-gray-50/60"}`}>
                          {sys.articlesCount > 0 && (
                          <div className="flex flex-col items-center">
                            <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "المواد" : "Articles"}</span>
                            <span className={`text-sm font-black ${isDark ? "text-gray-300" : "text-gray-800"}`}>{sys.articlesCount}</span>
                          </div>
                          )}
                          {sys.chaptersCount > 0 && (
                          <div className="flex flex-col items-center">
                            <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "الأبواب" : "Chapters"}</span>
                            <span className={`text-sm font-black ${isDark ? "text-gray-300" : "text-gray-800"}`}>{sys.chaptersCount}</span>
                          </div>
                          )}
                        </div>
                        )}
                        <div className="flex flex-col justify-center gap-1">
                          <span className={`text-[11px] flex items-center gap-1 font-bold whitespace-nowrap ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                            {isRTL ? "تصفح النظام" : "Browse"}
                            <ArrowRight size={12} className={isRTL ? "rotate-180 transition-transform group-hover:-translate-x-1" : "transition-transform group-hover:translate-x-1"} />
                          </span>
                          {cardDates.update && (
                            <span className={`text-[9px] font-semibold whitespace-nowrap ${isDark ? "text-gray-300" : "text-gray-600"}`}>
                              {cardDates.update}
                            </span>
                          )}
                          {showLockedMeta ? (
                            <OfficialMetaLockedRow isDark={isDark} onUnlock={() => setShowPaywall(true)} textSize="text-[9px]" />
                          ) : cardDates.issued && (
                            <span className={`text-[9px] ${muted} whitespace-nowrap`}>
                              {cardDates.issued}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </>
      )}

      {activeType === "all" && previewCollections.length > 0 && (
        <div className="mb-8">
          <p className={`text-[11px] font-bold uppercase tracking-wider mb-3 flex items-center gap-1.5 ${muted}`}>
            <Gavel size={13} />
            {isRTL ? "مجموعات المبادئ القضائية" : "Judicial Collections"}
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-700"}`}>
              {previewCollections.length}
            </span>
          </p>
          <div className={layoutMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mb-4" : "flex flex-col gap-4 mb-4"}>
            {previewCollections.slice(0, 3).map((col, idx) => {
              const isColFree = col.free || viewerHasFullAccess;
              return (
              <motion.div
                key={col.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
                className={`group relative rounded-2xl border p-5 transition-all ${
                  isColFree
                    ? `hover:border-[#0B3D2E]/40 cursor-pointer ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`
                    : `${isDark ? "bg-[#161b22]/60 border-[#2d3748]/60" : "bg-gray-50 border-gray-200/80"}`
                } ${layoutMode === "grid" ? "min-h-[340px] h-full flex flex-col" : ""}`}
              >
                {!isColFree && (
                  <div
                    className={`absolute inset-0 rounded-2xl ${isDark ? "bg-[#0c0f12]/30" : "bg-white/30"} backdrop-blur-[1px] z-10 flex items-center justify-center cursor-pointer`}
                    onClick={() => setShowPaywall(true)}
                  >
                    <div className={`rounded-2xl border px-4 py-2 flex items-center gap-2 ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"} shadow-lg`}>
                      <Lock size={16} color="#C8A762" weight="fill" />
                      <span className={`text-xs font-bold ${isDark ? "text-gray-300" : "text-gray-700"}`}>
                        {isRTL ? "يتطلب اشتراكاً" : "Requires Subscription"}
                      </span>
                    </div>
                  </div>
                )}

                <SaveToFolderButton doc={collectionSaveDoc(col)} onSave={onSaveToFolder} isDark={isDark} className="absolute bottom-4 left-4 z-20" />
                <Link
                  href={isColFree ? resultHref(`/precedents/${col.slug}`, searchQ) : "#"}
                  onClick={(e) => {
                    if (!isColFree) {
                      e.preventDefault();
                      setShowPaywall(true);
                    }
                  }}
                  className={layoutMode === "grid" ? "flex flex-col flex-1 justify-between" : "flex flex-col md:flex-row md:items-center justify-between w-full gap-5"}
                >
                  {layoutMode === "grid" ? (
                    <>
                      <div className={!isColFree ? "opacity-40 filter blur-[2px]" : ""}>
                        <div className="flex items-center justify-between mb-4">
                          <span className={`px-2.5 py-1 text-[10px] font-bold rounded-lg ${
                            col.track === "ordinary"
                              ? isDark
                                ? "bg-[#0B3D2E]/20 text-emerald-400 border border-emerald-500/10"
                                : "bg-emerald-50 text-[#0B3D2E] border border-emerald-200"
                              : col.track === "admin"
                              ? isDark
                                ? "bg-blue-950/40 text-blue-400 border border-blue-500/10"
                                : "bg-blue-50 text-blue-700 border border-blue-200"
                              : isDark
                              ? "bg-purple-950/40 text-purple-400 border border-purple-500/10"
                              : "bg-purple-50 text-purple-700 border border-purple-200"
                          }`}>
                            {col.court}
                          </span>
                          {col.free && (
                            <span className="px-2 py-1 text-[10px] font-bold tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-lg flex items-center gap-1">
                              <Sparkle size={10} weight="fill" />
                              {isRTL ? "متاح" : "FREE"}
                            </span>
                          )}
                        </div>

                        <h3 className={`text-base font-black mb-1 group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition-colors leading-snug ${isDark ? "text-white" : "text-gray-900"}`}>
                          {col.title}
                        </h3>
                        <p className="text-[11px] text-amber-600 dark:text-[#C8A762] font-semibold mb-2">
                          {isRTL ? `إصدار: ${col.year}` : `Year: ${col.year}`}
                        </p>
                        <p className={`text-xs mb-5 line-clamp-2 leading-relaxed ${muted}`}>{col.desc}</p>
                      </div>

                      <div className={!isColFree ? "opacity-40 filter blur-[2px]" : ""}>
                        <div className={`grid grid-cols-2 gap-3 mb-4 p-2.5 rounded-xl border ${isDark ? "border-[#2d3748] bg-white/5" : "border-gray-100 bg-gray-50/50"}`}>
                          <div className="flex flex-col">
                            <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "عدد المبادئ" : "Principles Count"}</span>
                            <span className={`text-sm font-bold ${isDark ? "text-zinc-200" : "text-gray-800"}`}>{col.rulingCount}</span>
                          </div>
                          <div className="flex flex-col">
                            <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "المسار" : "Track"}</span>
                            <span className={`text-sm font-bold ${isDark ? "text-zinc-200" : "text-gray-800"}`}>
                              {col.track === "ordinary"
                                ? isRTL
                                  ? "قضاء عادي"
                                  : "Ordinary"
                                : col.track === "admin"
                                ? isRTL
                                  ? "قضاء إداري"
                                  : "Administrative"
                                : isRTL
                                ? "شبه قضائي"
                                : "Semi-Judicial"}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between">
                          <span className={`text-xs flex items-center gap-1 font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                            {isRTL ? "تصفح المجموعة" : "Browse Collection"}
                            <ArrowRight size={14} className={isRTL ? "rotate-180 transition-transform group-hover:-translate-x-1" : "transition-transform group-hover:translate-x-1"} />
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className={`flex-1 ${!isColFree ? "opacity-40 filter blur-[2px]" : ""}`}>
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          <span className={`px-2.5 py-1 text-[10px] font-bold rounded-lg ${
                            col.track === "ordinary"
                              ? isDark
                                ? "bg-[#0B3D2E]/20 text-emerald-400 border border-emerald-500/10"
                                : "bg-emerald-50 text-[#0B3D2E] border border-emerald-200"
                              : col.track === "admin"
                              ? isDark
                                ? "bg-blue-950/40 text-blue-400 border border-blue-500/10"
                                : "bg-blue-50 text-blue-700 border border-blue-200"
                              : isDark
                              ? "bg-purple-950/40 text-purple-400 border border-purple-500/10"
                              : "bg-purple-50 text-purple-700 border border-purple-200"
                          }`}>
                            {col.court}
                          </span>
                          {col.free && (
                            <span className="px-2 py-1 text-[10px] font-bold tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-lg flex items-center gap-1">
                              <Sparkle size={10} weight="fill" />
                              {isRTL ? "متاح" : "FREE"}
                            </span>
                          )}
                        </div>
                        <h3 className={`text-base font-black mb-1 group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition-colors leading-snug ${isDark ? "text-white" : "text-gray-900"}`}>
                          {col.title}
                        </h3>
                        <p className="text-[11px] text-amber-600 dark:text-[#C8A762] font-semibold mb-2">
                          {isRTL ? `إصدار: ${col.year}` : `Year: ${col.year}`}
                        </p>
                        <p className={`text-xs line-clamp-2 leading-relaxed ${muted}`}>{col.desc}</p>
                      </div>

                      <div className={`flex flex-col sm:flex-row items-stretch sm:items-center gap-8 md:shrink-0 ${!isColFree ? "opacity-40 filter blur-[2px]" : ""}`}>
                        <div className={`grid grid-cols-2 gap-4 p-4 rounded-xl border min-w-[220px] ${isDark ? "border-[#2d3748] bg-white/5" : "border-gray-100 bg-gray-50/50"}`}>
                          <div className="flex flex-col">
                            <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "عدد المبادئ" : "Principles Count"}</span>
                            <span className={`text-sm font-bold ${isDark ? "text-zinc-200" : "text-gray-800"}`}>{col.rulingCount}</span>
                          </div>
                          <div className="flex flex-col">
                            <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "المسار" : "Track"}</span>
                            <span className={`text-sm font-bold ${isDark ? "text-zinc-200" : "text-gray-800"}`}>
                              {col.track === "ordinary"
                                ? isRTL
                                  ? "قضاء عادي"
                                  : "Ordinary"
                                : col.track === "admin"
                                ? isRTL
                                  ? "قضاء إداري"
                                  : "Administrative"
                                : isRTL
                                ? "شبه قضائي"
                                : "Semi-Judicial"}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col justify-center gap-2 sm:min-w-[130px]">
                          <span className={`text-xs flex items-center gap-1 font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                            {isRTL ? "تصفح المجموعة" : "Browse Collection"}
                            <ArrowRight size={14} className={isRTL ? "rotate-180 transition-transform group-hover:-translate-x-1" : "transition-transform group-hover:translate-x-1"} />
                          </span>
                        </div>
                      </div>
                    </>
                  )}
                </Link>
              </motion.div>
              );
            })}
          </div>
          {previewCollections.length > 3 && (
            <button
              onClick={() => setActiveType("precedents")}
              className={`text-sm font-bold flex items-center gap-1.5 mb-8 ${isDark ? "text-[#C8A762] hover:text-[#C8A762]/80" : "text-[#0B3D2E] hover:text-[#0a3328]"} transition-colors`}
            >
              {isRTL ? `عرض كل ${previewCollections.length} مجموعات قضائية` : `View all ${previewCollections.length} collections`}
              <ArrowRight size={14} className={isRTL ? "rotate-180" : ""} />
            </button>
          )}
        </div>
      )}

      {activeType === "all" && searchDegraded.includes("precedents") && (
        <DegradedSectionNotice section="precedents" isDark={isDark} />
      )}

      {/* "all" mode: also show principles + orders below */}
      {activeType === "all" && filteredPrinciples.length > 0 && (
        <div className="mb-8">
          <p className={`text-[11px] font-bold uppercase tracking-wider mb-3 flex items-center gap-1.5 ${muted}`}>
            <Gavel size={13} />
            {isRTL ? "أبرز المبادئ القضائية" : "Featured Principles"}
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-700"}`}>
              {searchCountLabels.precedents ?? filteredPrinciples.length}
            </span>
          </p>
          {principlesAreHits ? (
            <div className={layoutMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5" : "flex flex-col gap-4"}>
              {principleGroups.slice(0, 3).map((g, idx) => (
                <SearchHitGroupCard
                  key={g.key}
                  kind="principle"
                  title={g.title}
                  subtitle={g.court}
                  excerpt={g.collection?.desc}
                  rows={g.rows}
                  more={g.more}
                  href={g.href}
                  locked={g.collection?.free === false && !viewerHasFullAccess}
                  setShowPaywall={setShowPaywall}
                  isDark={isDark}
                  muted={muted}
                  layoutMode={layoutMode}
                  index={idx}
                  onSaveToFolder={saveHandler(collectionSaveDoc({ id: g.collectionId, title: g.title }))}
                />
              ))}
            </div>
          ) : (
          <div className={layoutMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5" : "space-y-3"}>
            <AnimatePresence mode="popLayout">
              {filteredPrinciples.slice(0, 3).map((p, idx) =>
                layoutMode === "grid" ? (
                  <PrincipleCard key={p.id} p={p} isDark={isDark} idx={idx} isRTL={isRTL} q={q} />
                ) : (
                  <PrincipleRow key={p.id} p={p} isDark={isDark} idx={idx} isRTL={isRTL} q={q} />
                )
              )}
            </AnimatePresence>
          </div>
          )}
          {filteredPrinciples.length > 3 && (
            <button
              onClick={() => setActiveType("precedents")}
              className={`text-sm font-bold flex items-center gap-1.5 ${isDark ? "text-[#C8A762] hover:text-[#C8A762]/80" : "text-[#0B3D2E] hover:text-[#0a3328]"} transition-colors`}
            >
              {searchViewAllLabels.precedents ? searchViewAllLabels.precedents : isRTL ? `عرض كل ${filteredPrinciples.length} مبدأ` : `View all ${filteredPrinciples.length} principles`}
              <ArrowRight size={14} className={isRTL ? "rotate-180" : ""} />
            </button>
          )}
        </div>
      )}

      {/* precedents list in 'all' view */}
      {activeType === "all" && filteredPrecedents.length > 0 && (
        <div className="mb-8">
          <p className={`text-[11px] font-bold uppercase tracking-wider mb-3 flex items-center gap-1.5 ${muted}`}>
            <Gavel size={13} />
            {isRTL ? "أبرز السوابق القضائية" : "Featured Precedents"}
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${isDark ? "bg-purple-900/20 text-purple-400" : "bg-purple-50 text-purple-700"}`}>
              {filteredPrecedents.length}
            </span>
          </p>
          <div className={layoutMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5" : "space-y-3"}>
            <AnimatePresence mode="popLayout">
              {filteredPrecedents.slice(0, 3).map((pr, idx) =>
                layoutMode === "grid" ? (
                  <PrecedentCard
                    key={pr.id}
                    pr={pr}
                    isDark={isDark}
                    idx={idx}
                    isRTL={isRTL}
                    onClick={() => router.push(resultHref(`/precedents/judgment/${pr.id}`, q))}
                    onHashtagClick={(tag) => setSelectedHashtag(tag)}
                    q={q}
                  />
                ) : (
                  <PrecedentRow
                    key={pr.id}
                    pr={pr}
                    isDark={isDark}
                    idx={idx}
                    isRTL={isRTL}
                    onClick={() => router.push(resultHref(`/precedents/judgment/${pr.id}`, q))}
                    onHashtagClick={(tag) => setSelectedHashtag(tag)}
                    q={q}
                  />
                )
              )}
            </AnimatePresence>
          </div>
          {filteredPrecedents.length > 3 && (
            <button
              onClick={() => {
                setActiveType("precedents");
                setPrecMode("precedents");
              }}
              className={`text-sm font-bold flex items-center gap-1.5 mt-4 ${isDark ? "text-[#C8A762] hover:text-[#C8A762]/80" : "text-[#0B3D2E] hover:text-[#0a3328]"} transition-colors`}
            >
              {isRTL ? `عرض كل ${filteredPrecedents.length} سابقة قضائية` : `View all ${filteredPrecedents.length} precedents`}
              <ArrowRight size={14} className={isRTL ? "rotate-180" : ""} />
            </button>
          )}
        </div>
      )}

      {activeType === "all" && searchDegraded.includes("feqh") && (
        <DegradedSectionNotice section="feqh" isDark={isDark} />
      )}

      {/* "all" mode: show Feqh books preview */}
      {activeType === "all" && filteredFeqhBooks.length > 0 && (
        <div className="mb-8">
          <p className={`text-[11px] font-bold uppercase tracking-wider mb-3 flex items-center gap-1.5 ${muted}`}>
            <BookOpen size={13} />
            {isRTL ? "الفقه والمراجع" : "Fiqh & References"}
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-amber-50 text-amber-700"}`}>
              {searchCountLabels.feqh ?? filteredFeqhBooks.length}
            </span>
          </p>
          <div className={layoutMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mb-4" : "flex flex-col gap-4 mb-4"}>
            {feqhAreHits ? feqhGroups.slice(0, 3).map((g, idx) => (
              <SearchHitGroupCard
                key={g.key}
                kind="feqh"
                title={g.volumesLabel ? `${g.title} (${g.volumesLabel})` : g.title}
                subtitle={g.author && g.author !== "—" ? g.author : ""}
                excerpt={g.bookHit?.desc}
                rows={g.rows}
                more={g.more}
                href={g.href}
                locked={false}
                setShowPaywall={setShowPaywall}
                isDark={isDark}
                muted={muted}
                layoutMode={layoutMode}
                index={idx}
                onSaveToFolder={saveHandler(bookSaveDoc({ slug: g.bookSlug, title: g.title }))}
              />
            )) : filteredFeqhBooks.slice(0, 3).map((book, idx) => (
              <motion.div
                key={book.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
                className={`group relative rounded-2xl border p-5 transition-all flex flex-col ${
                  layoutMode === "grid" ? "min-h-[340px] h-full" : ""
                } ${
                  book.free
                    ? `hover:border-[#0B3D2E]/40 cursor-pointer ${isDark ? "bg-[#161b22] border-[#2d3748]" : "bg-white border-gray-200"}`
                    : `${isDark ? "bg-[#161b22]/60 border-[#2d3748]/60" : "bg-gray-50 border-gray-200/80"}`
                }`}
              >
                {/* N05-L7 (owner package 13 Nov, owner ١٨٣ / س ٤٤٩): the card opens
                    the reader; the books route serves the first two pages and
                    locks the rest itself, so no overlay hides the book. */}

                <SaveToFolderButton doc={bookSaveDoc(book)} onSave={onSaveToFolder} isDark={isDark} className="absolute bottom-4 left-4 z-20" />
                <Link
                  href={resultHref(`/book/${book.slug}`, searchQ)}
                  className={layoutMode === "grid" ? "flex flex-col flex-1 justify-between" : "w-full"}
                >
                  {layoutMode === "grid" ? (
                    <div className="flex flex-col flex-1 justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-4">
                          {book.categoryLabel && (
                          <span className={`px-2.5 py-1 text-[10px] font-bold rounded-lg ${
                            book.type === "sharia"
                              ? isDark
                                ? "bg-amber-950/40 text-amber-400 border border-amber-500/10"
                                : "bg-amber-50 text-amber-700 border border-amber-200"
                              : book.type === "comparative"
                              ? isDark
                                ? "bg-purple-950/40 text-purple-400 border border-purple-500/10"
                                : "bg-purple-50 text-purple-700 border border-purple-200"
                              : isDark
                              ? "bg-blue-950/40 text-blue-400 border border-blue-500/10"
                              : "bg-blue-50 text-blue-700 border border-blue-200"
                          }`}>
                            {book.categoryLabel}
                          </span>
                          )}
                          {book.free && !book.locked && (
                            <span className="px-2 py-1 text-[10px] font-bold tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-lg flex items-center gap-1">
                              <Sparkle size={10} weight="fill" />
                              {isRTL ? "متاح" : "FREE"}
                            </span>
                          )}
                          {!book.free && (
                            <span className="px-2 py-1 text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 rounded-lg flex items-center gap-1">
                              <Lock size={10} weight="fill" />
                              {isRTL ? "النص للمشتركين" : "Subscribers only"}
                            </span>
                          )}
                        </div>

                        <h3 className={`text-base font-black mb-1 group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition-colors leading-snug ${isDark ? "text-white" : "text-gray-900"}`}>
                          {book.title}
                        </h3>
                        {book.author && book.author !== "—" && (
                          <p className="text-[11px] text-amber-600 dark:text-[#C8A762] font-semibold mb-2">{book.author}</p>
                        )}
                        <p className={`text-xs mb-5 line-clamp-2 leading-relaxed ${muted}`}>{book.desc}</p>
                      </div>

                      <div className={`grid ${book.type ? "grid-cols-2" : "grid-cols-1"} gap-3 mb-4 p-2.5 rounded-xl border ${isDark ? "border-[#2d3748] bg-white/5" : "border-gray-100 bg-gray-50/50"}`}>
                        <div className="flex flex-col">
                          <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "المجلدات" : "Volumes"}</span>
                          <span className={`text-sm font-bold ${isDark ? "text-gray-300" : "text-gray-800"}`}>{book.volCount}</span>
                        </div>
                        {book.type && (
                        <div className="flex flex-col">
                          <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "نوع المرجع" : "Type"}</span>
                          <span className={`text-sm font-bold ${isDark ? "text-gray-300" : "text-gray-800"}`}>
                            {book.type === "sharia" ? (isRTL ? "شرعي" : "Sharia") : book.type === "comparative" ? (isRTL ? "مقارن" : "Comparative") : (isRTL ? "وضعي" : "Positive")}
                          </span>
                        </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between mt-auto">
                        <span className={`text-xs flex items-center gap-1 font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                          {isRTL ? "تصفح المرجع" : "Browse Reference"}
                          <ArrowRight size={14} className={isRTL ? "rotate-180 transition-transform group-hover:-translate-x-1" : "transition-transform group-hover:translate-x-1"} />
                        </span>
                        {book.lastUpdated && book.lastUpdated !== "—" && <span className={`text-[10px] ${muted}`}>{book.lastUpdated}</span>}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          {book.categoryLabel && (
                          <span className={`px-2.5 py-1 text-[10px] font-bold rounded-lg ${
                            book.type === "sharia"
                              ? isDark
                                ? "bg-amber-950/40 text-amber-400 border border-amber-500/10"
                                : "bg-amber-50 text-amber-700 border border-amber-200"
                              : book.type === "comparative"
                              ? isDark
                                ? "bg-purple-950/40 text-purple-400 border border-purple-500/10"
                                : "bg-purple-50 text-purple-700 border border-purple-200"
                              : isDark
                              ? "bg-blue-950/40 text-blue-400 border border-blue-500/10"
                              : "bg-blue-50 text-blue-700 border border-blue-200"
                          }`}>
                            {book.categoryLabel}
                          </span>
                          )}
                          {book.free && !book.locked && (
                            <span className="px-2 py-1 text-[10px] font-bold tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-lg flex items-center gap-1">
                              <Sparkle size={10} weight="fill" />
                              {isRTL ? "متاح" : "FREE"}
                            </span>
                          )}
                          {!book.free && (
                            <span className="px-2 py-1 text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 rounded-lg flex items-center gap-1">
                              <Lock size={10} weight="fill" />
                              {isRTL ? "النص للمشتركين" : "Subscribers only"}
                            </span>
                          )}
                        </div>
                        <h3 className={`text-base font-black mb-1 group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition-colors leading-snug ${isDark ? "text-white" : "text-gray-900"}`}>
                          {book.title}
                        </h3>
                        {book.author && book.author !== "—" && (
                          <p className="text-[11px] text-amber-600 dark:text-[#C8A762] font-semibold mb-2">{book.author}</p>
                        )}
                        <p className={`text-xs line-clamp-2 leading-relaxed ${muted}`}>{book.desc}</p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-8 md:shrink-0">
                        <div className={`grid ${book.type ? "grid-cols-2" : "grid-cols-1"} gap-4 p-4 rounded-xl border min-w-[220px] ${isDark ? "border-[#2d3748] bg-white/5" : "border-gray-100 bg-gray-50/50"}`}>
                          <div className="flex flex-col">
                            <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "المجلدات" : "Volumes"}</span>
                            <span className={`text-sm font-bold ${isDark ? "text-gray-300" : "text-gray-800"}`}>{book.volCount}</span>
                          </div>
                          {book.type && (
                          <div className="flex flex-col">
                            <span className={`text-[9px] uppercase tracking-wider ${muted}`}>{isRTL ? "نوع المرجع" : "Type"}</span>
                            <span className={`text-sm font-bold ${isDark ? "text-gray-300" : "text-gray-800"}`}>
                              {book.type === "sharia" ? (isRTL ? "شرعي" : "Sharia") : book.type === "comparative" ? (isRTL ? "مقارن" : "Comparative") : (isRTL ? "وضعي" : "Positive")}
                            </span>
                          </div>
                          )}
                        </div>
                        <div className="flex flex-col justify-center gap-2 sm:min-w-[130px]">
                          <span className={`text-xs flex items-center gap-1 font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                            {isRTL ? "تصفح المرجع" : "Browse Reference"}
                            <ArrowRight size={14} className={isRTL ? "rotate-180 transition-transform group-hover:-translate-x-1" : "transition-transform group-hover:translate-x-1"} />
                          </span>
                          {book.lastUpdated && book.lastUpdated !== "—" && <span className={`text-[10px] ${muted}`}>{book.lastUpdated}</span>}
                        </div>
                      </div>
                    </div>
                  )}
                </Link>
              </motion.div>
            ))}
          </div>
          {filteredFeqhBooks.length > 3 && (
            <button
              onClick={() => setActiveType("feqh")}
              className={`text-sm font-bold flex items-center gap-1.5 mb-8 ${isDark ? "text-[#C8A762] hover:text-[#C8A762]/80" : "text-[#0B3D2E] hover:text-[#0a3328]"} transition-colors`}
            >
              {searchViewAllLabels.feqh ? searchViewAllLabels.feqh : isRTL ? `عرض كل ${filteredFeqhBooks.length} كتب ومراجع` : `View all ${filteredFeqhBooks.length} books`}
              <ArrowRight size={14} className={isRTL ? "rotate-180" : ""} />
            </button>
          )}
        </div>
      )}

      {activeType === "all" && searchDegraded.includes("orders") && (
        <DegradedSectionNotice section="orders" isDark={isDark} />
      )}

      {/* orders list in 'all' view */}
      {activeType === "all" && filteredOrders.length > 0 && (
        <div className="mb-8">
          <p className={`text-[11px] font-bold uppercase tracking-wider mb-3 flex items-center gap-1.5 ${muted}`}>
            <Scroll size={13} />
            {isRTL ? "أحدث الأوامر والتعاميم" : "Latest Orders & Circulars"}
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${isDark ? "bg-white/5 text-gray-400" : "bg-gray-100 text-gray-500"}`}>
              {searchCountLabels.orders ?? filteredOrders.length}
            </span>
          </p>
          <div className={layoutMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5" : "space-y-3"}>
            <AnimatePresence mode="popLayout">
              {filteredOrders.slice(0, 3).map((o, idx) =>
                layoutMode === "grid" ? (
                  <OrderCard
                    key={o.id}
                    o={o}
                    isDark={isDark}
                    idx={idx}
                    isRTL={isRTL}
                    onClick={() => router.push(resultHref(`/laws/orders/${o.id}`, q))}
                    onSaveToFolder={onSaveToFolder}
                    onHashtagClick={(tag) => setSelectedHashtag(tag)}
                  />
                ) : (
                  <OrderRow
                    key={o.id}
                    o={o}
                    isDark={isDark}
                    idx={idx}
                    isRTL={isRTL}
                    onClick={() => router.push(resultHref(`/laws/orders/${o.id}`, q))}
                    onSaveToFolder={onSaveToFolder}
                    onHashtagClick={(tag) => setSelectedHashtag(tag)}
                  />
                )
              )}
            </AnimatePresence>
          </div>
          {filteredOrders.length > 3 && (
            <button
              onClick={() => setActiveType("orders")}
              className={`text-sm font-bold flex items-center gap-1.5 mt-4 ${isDark ? "text-gray-300 hover:text-white" : "text-gray-600 hover:text-gray-900"} transition-colors`}
            >
              {searchViewAllLabels.orders ? searchViewAllLabels.orders : isRTL ? `عرض كل ${filteredOrders.length} أوامر وتعاميم` : `View all ${filteredOrders.length} orders`}
              <ArrowRight size={14} className={isRTL ? "rotate-180" : ""} />
            </button>
          )}
        </div>
      )}

      {/* Empty states */}
      {/* Some sections failed and the rest found nothing: say so for the rest,
          so the failure notice is not read as "nothing was searched". */}
      {activeType === "all" && !hasResults(activeType) && searchDegraded.length > 0 && (
        <p role="status" className={`mb-8 rounded-xl border px-4 py-3 text-sm font-medium ${
          isDark ? "bg-[#161b22] border-[#2d3748] text-gray-300" : "bg-white border-gray-200 text-gray-700"
        }`}>
          {`لا توجد نتائج تطابق بحثك في: ${(["laws", "precedents", "orders", "feqh"] as SearchSection[])
            .filter(k => !searchDegraded.includes(k))
            .map(k => SEARCH_SECTION_LABELS_AR[k])
            .join("، ")}`}
        </p>
      )}
      {((Boolean(q && q.trim().length >= 2) ? shouldShowEmptyState({ isLoading: Boolean(resultsPending), hasSearched: true, resultsCount: hasResults(activeType) ? 1 : 0 }) : (!resultsPending && !hasResults(activeType))) && searchDegraded.length === 0 && !searchFailed) && (
        <EmptyState
          type={catHasContent(activeCat) ? "no-results" : "coming-soon"}
          catId={activeCat}
          isDark={isDark}
          isRTL={isRTL}
          hasSearch={Boolean(q && q.trim().length >= 2)}
        />
      )}
    </motion.div>
  );
}
