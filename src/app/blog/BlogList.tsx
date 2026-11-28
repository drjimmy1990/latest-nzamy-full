"use client";

// The blog list, shared by /blog and the category pages /blog/category/<slug>
// (4 Oct item 99). The category is the URL's: a category page's own, or
// `?category=<label>` on /blog for a label with no page of its own. Every pill
// is a link, so the browser's back button and a shared link both keep it.
//
// Owner package 25-Nov (annex 09 GSC-02): the server renders it. It no longer
// reads useSearchParams itself — on a prerendered route that hook makes Next
// leave everything up to the nearest <Suspense> to the browser, so the first
// HTML had no heading at all (and a `mounted` gate emptied it too). /blog's
// `?category=` is read by ./BlogListFromUrl.tsx and passed in as
// `urlCategory`; a category page passes its own slug and needs no Suspense.

import { useState, useEffect, useRef, useCallback } from "react";
import { motion } from "framer-motion";
import {
  MagnifyingGlass, Newspaper, Clock, Eye, Tag, Warning, ArrowClockwise,
} from "@phosphor-icons/react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { useTheme } from "@/components/ThemeProvider";
import Link from "next/link";
import Image from "next/image";
import { BLOG_FALLBACK_AUTHOR } from "@/constants/platformContent";
import {
  blogCategoryBySlug, blogCategorySlug, blogCategoryValues,
  groupCategoryPills, type CategoryPill,
} from "./_categories";
import { allPillCount } from "./blogCounts";
import {
  BLOG_PAGE_SIZE, arabicDigits, blogPagePath, blogPageWindow, rowToListItem,
  type BlogListItem, type BlogListRow, type BlogListSeed,
} from "./_listItems";

// No static catalog. A hardcoded ARTICLES list (six articles by three named
// lawyers who never wrote them, with view counts) rendered whenever the read
// failed or came back empty — a blog nobody wrote, shown as this one. A failed
// read now says so, and an empty blog is empty.

// The card, its row and its page numbers live in ./_listItems.ts, shared with
// the server read (./_blogData.ts) that fills the first HTML.
const PAGE_SIZE = BLOG_PAGE_SIZE;
type Article = BlogListItem;

/** First letter of a name, past an «أ.»/«د.»/«م.» title. */
function initialOf(name: string): string {
  return name.replace(/^(?:أ\.|د\.|م\.)\s*/, "").trim().charAt(0) || "ن";
}

function rowToArticle(row: BlogListRow, index: number): Article {
  return rowToListItem(row, index, BLOG_FALLBACK_AUTHOR);
}

// ─── Component ─────────────────────────────────────────────────────────────
/**
 * `categorySlug` is a category page's slug (the route has already checked
 * it). Without one this is /blog, filtered by `urlCategory` (the URL's
 * `?category=<label>`, read by ./BlogListFromUrl.tsx) or not at all.
 *
 * `seed` is the server's read of this page (./_blogData.ts): its cards, the
 * category tally and the totals, so the first HTML already lists the
 * articles and the pills, and the browser does not read them again. It is
 * used only for the list it was read for — unfiltered /blog or this
 * category page — never under a `?category=` filter. `pageBase` is the
 * list's own address ("/blog" or "/blog/category/<slug>"): with it, the
 * list ends in links to its numbered pages (/…/page/<n>).
 */
export default function BlogList({
  categorySlug, urlCategory, seed, pageBase,
}: { categorySlug?: string; urlCategory?: string | null; seed?: BlogListSeed; pageBase?: string }) {
  const { isRTL, isDark } = useTheme();
  const fixed = categorySlug ? blogCategoryBySlug(categorySlug) : null;
  // A pill's id is its label; "all" is no filter.
  const category = fixed ? fixed.label : (urlCategory?.trim() || "all");
  // The server's read, when it is this list's (decided once, at mount).
  const [start] = useState<BlogListSeed | null>(() => (seed && (fixed || category === "all") ? seed : null));
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Article[]>(() => start?.items ?? []);
  const [total, setTotal] = useState(() => start?.total ?? 0);
  // Every published article — the `total` of one unfiltered read. Not
  // `total`, which is the count of whatever is filtered or searched now.
  const [allTotal, setAllTotal] = useState<number | null>(() => start?.allTotal ?? null);
  const [allTotalSettled, setAllTotalSettled] = useState(() => Boolean(start));
  const [hasMore, setHasMore] = useState(() => (start ? start.page < start.pageCount : false));
  const [loadingMore, setLoadingMore] = useState(false);
  const [initialLoading, setInitialLoading] = useState(() => !start);
  // True when the last list request did not come back. Not the same as an
  // empty blog, and never answered with a stand-in catalog.
  const [loadFailed, setLoadFailed] = useState(false);
  // The pills: an exact tally only.
  const [dbCategories, setDbCategories] = useState<{ category: string; count: number }[]>(
    () => (start && !start.categoriesDegraded ? start.categories : []),
  );
  // The filter values: the category NAMES, which are right even when the
  // tally is capped (only its counts are not).
  const [categoryRows, setCategoryRows] = useState<{ category: string; count: number }[]>(() => start?.categories ?? []);
  // While the list on screen is still the server's page: it ends in page
  // links, and its cards are not animated in (they are already in the HTML).
  const [serverPage, setServerPage] = useState<BlogListSeed | null>(start);
  const offsetRef = useRef(start ? (start.page - 1) * PAGE_SIZE + start.items.length : 0);
  const requestSeqRef = useRef(0);
  // The filter the server's page was read with; the mount read is skipped
  // while the list asks for exactly that (see the effect below).
  const seededKeyRef = useRef<string | null>(start ? start.values.join("\u0001") : null);

  // Distinct categories (with counts) drive the pills — real taxonomy, not a
  // hardcoded list. Already in the server's read when there is one.
  useEffect(() => {
    if (start) return;
    (async () => {
      try {
        const res = await fetch("/api/v1/blog/categories", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as { data?: { category: string; count: number }[]; degraded?: boolean };
        if (Array.isArray(json.data)) {
          setCategoryRows(json.data);
          // A capped tally prints wrong counts — no pills rather than wrong ones.
          if (!json.degraded) setDbCategories(json.data);
        }
      } catch {
        /* only «الكل» */
      }
    })();
  }, [start]);

  // «الكل» counts every published article (owner ٢١٥): the exact total of one
  // unfiltered read, whatever this page itself is filtered by.
  useEffect(() => {
    if (start) return;
    (async () => {
      try {
        const res = await fetch("/api/v1/blog?limit=1", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as { total?: number };
        if (typeof json.total === "number") setAllTotal(json.total);
      } catch {
        /* allPillCount falls back to the category tally */
      } finally {
        setAllTotalSettled(true);
      }
    })();
  }, [start]);

  // Fetch one page. reset=true replaces the list (mount / new search or category);
  // reset=false appends (load more). Search + category are server-side.
  const fetchPage = useCallback(async (reset: boolean, query: string, values: string[]) => {
    // Only the latest request may write the list: a category page asks again
    // once the server's tally adds a value, and the first answer can be late.
    const seq = ++requestSeqRef.current;
    const isLatest = () => seq === requestSeqRef.current;
    const base = reset ? 0 : offsetRef.current;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(base) });
      if (query.trim()) params.set("q", query.trim());
      for (const v of values) params.append("category", v);
      const res = await fetch(`/api/v1/blog?${params.toString()}`, { cache: "no-store" });
      if (!isLatest()) return;
      if (!res.ok) { setLoadFailed(true); return; }
      const json = (await res.json()) as { data?: BlogListRow[]; total?: number; hasMore?: boolean };
      if (!isLatest()) return;
      const rows = Array.isArray(json.data) ? json.data : [];
      const mapped = rows.map((row, i) => rowToArticle(row, base + i));
      offsetRef.current = base + mapped.length;
      setItems((prev) => (reset ? mapped : [...prev, ...mapped]));
      // The list is the browser's now: it ends in «تحميل المزيد», and its
      // cards animate in.
      setServerPage(null);
      setTotal(json.total ?? mapped.length);
      setHasMore(Boolean(json.hasMore));
      setLoadFailed(false);
    } catch {
      // Keep whatever is already loaded, and say the request failed.
      if (isLatest()) setLoadFailed(true);
    } finally {
      if (isLatest()) {
        setLoadingMore(false);
        setInitialLoading(false);
      }
    }
  }, []);

  // Category pills from the real taxonomy, one per label: a topic stored both
  // as its Arabic label and as its section code is one pill, and filters on
  // both values (./_categories.ts).
  const categoryPills: CategoryPill[] = groupCategoryPills(dbCategories);
  // What is known for the label without asking — so a category page's FIRST
  // request is already filtered, never the whole blog — plus every value the
  // server's tally grouped under it (the other numbering's code).
  const serverValues = groupCategoryPills(categoryRows).find((p) => p.id === category)?.values ?? [];
  const categoryValues = blogCategoryValues(category, serverValues);
  const categoryKey = categoryValues.join("\u0001");

  // Initial load, and a refetch when search (debounced) or category changes.
  // Not while the list is still the server's page and asks for that same
  // filter with no search: those cards are already on screen.
  useEffect(() => {
    if (seededKeyRef.current !== null && search === "" && categoryKey === seededKeyRef.current) return;
    seededKeyRef.current = null;
    const values = categoryKey ? categoryKey.split("\u0001") : [];
    const t = setTimeout(() => { void fetchPage(true, search, values); }, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [search, categoryKey, fetchPage]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const card = `rounded-[2rem] border overflow-hidden backdrop-blur-xl shadow-[0_20px_40px_-15px_rgba(11,61,46,0.04)] ${isDark ? "bg-[#161b22]/80 border-white/[0.06]" : "bg-white/80 border-slate-200/50"}`;

  const source: Article[] = items;
  const featured = source.filter(a => a.featured);
  // The featured strip only shows on the unfiltered first view; anywhere else a
  // featured article belongs in the grid (a search used to hide it entirely).
  const showFeatured = category === "all" && search === "" && featured.length > 0 && (!serverPage || serverPage.page === 1);
  // Search + category are both server-side now; only the featured/grid split is client.
  const filtered = source.filter(a => !showFeatured || !a.featured);

  // The exact number of published articles (owner ٢١٥), not the sum of the
  // category pills, which leaves out every article with a blank category.
  // The sum is only the fallback once the total's read has failed — never a
  // number shown for a moment before the real one arrives.
  const allCount = allPillCount(allTotal, allTotalSettled ? dbCategories.map((c) => c.count) : []);
  // Every pill is a link: «الكل» to /blog, a category with a page to that
  // page, any other label to /blog?category=<label>.
  const pillHref = (label: string) => {
    const slug = blogCategorySlug(label);
    return slug ? `/blog/category/${slug}` : `/blog?category=${encodeURIComponent(label)}`;
  };
  const pills: { id: string; label: string; count?: number; href: string }[] = [
    { id: "all", label: isRTL ? "الكل" : "All", count: allCount, href: "/blog" },
    ...categoryPills.map(c => ({ id: c.id, label: c.label, count: c.count, href: pillHref(c.label) })),
  ];
  // A category page keeps its own pill even before (or without) a tally.
  if (fixed && !pills.some((p) => p.id === fixed.label)) {
    pills.push({ id: fixed.label, label: fixed.label, href: `/blog/category/${fixed.slug}` });
  }

  const ArticleCard = ({ article, big = false }: { article: Article; big?: boolean }) => (
    <Link href={`/blog/${article.slug}`} className={`group ${card} flex flex-col hover:border-[#0B3D2E]/30 transition-colors`}>
      {/* Cover image (Supabase Storage) with gradient fallback */}
      <div className={`w-full ${big ? "h-52" : "h-36"} flex items-center justify-center relative ${article.cover ? "bg-[#0B3D2E]" : "bg-gradient-to-br from-[#0B3D2E]/10 via-[#C8A762]/10 to-[#0B3D2E]/5"}`}>
        {article.cover ? (
          <Image
            src={article.cover}
            alt={isRTL ? article.title : article.titleEn}
            fill
            sizes="(max-width: 768px) 100vw, 400px"
            className="object-cover"
          />
        ) : (
          <Newspaper size={big ? 40 : 28} color="#C8A762" weight="duotone" className="opacity-40" />
        )}
        <div className="absolute top-3 start-3 z-10">
          <span className={`text-xs px-2.5 py-1 rounded-full font-bold ${isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E] text-white"}`}>
            {isRTL ? article.tag : article.tagEn}
          </span>
        </div>
      </div>
      <div className="p-5 flex flex-col flex-1">
        <h2 className={`font-bold leading-snug mb-2 group-hover:text-[#0B3D2E] dark:group-hover:text-[#C8A762] transition tracking-tight ${big ? "text-xl" : "text-sm"} ${isDark ? "text-zinc-100" : "text-slate-800"}`}>
          {isRTL ? article.title : article.titleEn}
        </h2>
        <p className={`text-xs leading-relaxed mb-4 flex-1 ${muted}`}>
          {(isRTL ? article.excerpt : article.excerptEn).slice(0, big ? 150 : 90)}...
        </p>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-[#0B3D2E] flex items-center justify-center text-white text-xs font-bold">
              {initialOf(isRTL ? article.author : article.authorEn)}
            </div>
            <span className={`text-xs ${muted}`}>{isRTL ? article.author : article.authorEn}</span>
          </div>
          <div className={`flex items-center gap-2 text-xs ${muted}`}>
            <span className="flex items-center gap-1"><Clock size={11} />{isRTL ? article.readTime : article.readTimeEn}</span>
            <span className="flex items-center gap-1"><Eye size={11} />{article.views.toLocaleString(isRTL ? "ar-SA" : "en-US")}</span>
          </div>
        </div>
      </div>
    </Link>
  );

  return (
    <div className={`min-h-[100dvh] flex flex-col ${isDark ? "bg-[#0c0f12] text-white" : "bg-[#f9fafb] text-zinc-900"}`} dir={isRTL ? "rtl" : "ltr"} suppressHydrationWarning>
      <Navbar />

      {/* pt-32 clears the fixed z-50 Navbar — same convention as /laws. */}
      <div className="flex-1 max-w-6xl mx-auto w-full px-4 pt-32 pb-8">

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            {fixed && (
              <Link href="/blog" className={`inline-block text-[12px] font-bold mb-2 hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                {isRTL ? "المدونة القانونية" : "Legal Blog"}
              </Link>
            )}
            <h1 className={`${fixed ? "text-3xl sm:text-4xl" : "text-4xl"} font-black tracking-tight mb-2 ${isDark ? "text-white" : "text-zinc-900"}`}>
              {fixed ? fixed.label : isRTL ? "المدونة القانونية" : "Legal Blog"}
            </h1>
            <p className={`text-[13.5px] leading-relaxed ${muted}`}>
              {/* Not «بقلم محامين متخصصين»: the articles are written by the
                  platform's consultants, and each one names its own author. */}
              {fixed
                ? (isRTL ? "مقالات المدونة القانونية في هذا القسم" : "Legal Blog articles in this section")
                : (isRTL ? "مقالات قانونية معمّقة في الأنظمة السعودية" : "In-depth articles on Saudi regulations")}
            </p>
          </div>
          {/* No «اشترك بـ RSS» button: the site serves no feed, and the
              button did nothing (N12, fix plan 2026-10-16). */}
        </div>

        {/* Featured */}
        {showFeatured && (
          <motion.div initial={serverPage ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
            <div className="flex items-center gap-2 mb-4">
              <span className="w-8 h-1 bg-[#C8A762] rounded-full inline-block" />
              <span className={`text-[11px] uppercase tracking-widest font-black ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>{isRTL ? "مقالات مميزة" : "Featured Articles"}</span>
            </div>
            <div className={`grid grid-cols-1 sm:grid-cols-2 gap-5`}>
              {featured.map(a => <ArticleCard key={a.slug} article={a} big />)}
            </div>
          </motion.div>
        )}

        {/* Search + Categories */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className={`flex-1 flex items-center gap-2 rounded-2xl border px-4 backdrop-blur-sm transition-all focus-within:ring-2 focus-within:ring-[#0B3D2E]/20 ${isDark ? "bg-[#161b22]/60 border-white/[0.06]" : "bg-white/80 border-slate-200/60 shadow-sm"}`}>
            <MagnifyingGlass size={18} className={muted} weight="duotone" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={isRTL ? "ابحث في المقالات..." : "Search articles..."} className={`flex-1 py-3.5 text-sm bg-transparent outline-none ${isDark ? "text-white placeholder-zinc-500" : "text-slate-900 placeholder-slate-400"}`} />
          </div>
        </div>

        {/* Category pills */}
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide mb-6">
          {pills.map(cat => (
            <Link key={cat.id} href={cat.href} aria-current={category === cat.id ? "page" : undefined} className={`flex-shrink-0 flex items-center gap-1.5 px-5 py-2.5 rounded-2xl text-[13px] font-semibold border backdrop-blur-sm transition-all active:scale-[0.97] whitespace-nowrap ${category === cat.id ? "bg-[#0B3D2E] text-white border-[#0B3D2E] shadow-md" : `${muted} bg-white/60 dark:bg-[#161b22]/60 border-slate-200/60 dark:border-white/[0.06] hover:border-[#0B3D2E]/30`}`}>
              <Tag size={15} weight={category === cat.id ? "fill" : "regular"} />
              {cat.label}
              {typeof cat.count === "number" && (
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${category === cat.id ? "bg-white/20" : isDark ? "bg-white/10" : "bg-black/5"}`}>{cat.count}</span>
              )}
            </Link>
          ))}
        </div>

        {/* Articles grid */}
        {initialLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className={`${card} animate-pulse`}>
                <div className={`w-full h-36 ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`} />
                <div className="p-5 space-y-3">
                  <div className={`h-4 rounded-full w-3/4 ${isDark ? "bg-white/[0.06]" : "bg-slate-200"}`} />
                  <div className={`h-3 rounded-full w-full ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`} />
                  <div className={`h-3 rounded-full w-2/3 ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`} />
                  <div className="flex justify-between pt-2">
                    <div className={`h-3 rounded-full w-20 ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`} />
                    <div className={`h-3 rounded-full w-16 ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : loadFailed && items.length === 0 ? (
          <div className={`rounded-[2rem] border p-16 text-center backdrop-blur-sm min-h-[300px] flex flex-col items-center justify-center ${isDark ? "bg-[#161b22]/80 border-white/[0.06]" : "bg-white/80 border-slate-200/50 shadow-sm"}`}>
            <Warning size={36} weight="fill" className="text-amber-500 mb-4" />
            <p className={`text-lg font-black tracking-tight mb-2 ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{isRTL ? "تعذّر تحميل المقالات" : "Could not load articles"}</p>
            <p className={`text-sm mb-6 ${muted}`}>{isRTL ? "هذه ليست مدونة فارغة — لم نتمكّن من القراءة." : "This is not an empty blog — the read failed."}</p>
            <button
              type="button"
              onClick={() => void fetchPage(true, search, categoryValues)}
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#0B3D2E] text-white text-sm font-bold rounded-xl hover:bg-[#0a3328] transition"
            >
              <ArrowClockwise size={14} weight="bold" /> {isRTL ? "إعادة المحاولة" : "Retry"}
            </button>
          </div>
        ) : filtered.length === 0 && !showFeatured ? (
          <div className={`rounded-[2rem] border p-16 text-center backdrop-blur-sm min-h-[300px] flex flex-col items-center justify-center ${isDark ? "bg-[#161b22]/80 border-white/[0.06]" : "bg-white/80 border-slate-200/50 shadow-sm"}`}>
            <div className="w-20 h-20 rounded-3xl bg-white border border-slate-200 shadow-sm flex items-center justify-center mb-5 dark:bg-zinc-800 dark:border-white/10">
              <Newspaper size={36} color="#C8A762" weight="duotone" />
            </div>
            <p className={`text-lg font-black tracking-tight mb-2 ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{isRTL ? "لم يُعثر على مقالات" : "No articles found"}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((a, i) => (
              <motion.div key={a.slug} initial={serverPage ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: (i % PAGE_SIZE) * 0.05 }}>
                <ArticleCard article={a} />
              </motion.div>
            ))}
          </div>
        )}

        {/* The server's page ends in links to the list's numbered pages
            (/…/page/<n>): plain links a reader — or a crawler — can follow. */}
        {serverPage && pageBase && serverPage.pageCount > 1 && (
          <nav aria-label={isRTL ? "صفحات المقالات" : "Article pages"} className="flex flex-col items-center gap-3 mt-10">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {serverPage.page > 1 && (
                <Link href={blogPagePath(pageBase, serverPage.page - 1)} className={`px-4 py-2 rounded-xl text-sm font-bold border ${isDark ? "border-white/10 text-zinc-200 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-white"}`}>
                  {isRTL ? "الصفحة السابقة" : "Previous page"}
                </Link>
              )}
              {blogPageWindow(serverPage.page, serverPage.pageCount).map((n, i) =>
                n === null ? (
                  <span key={`gap-${i}`} className={`px-1 text-sm ${muted}`}>…</span>
                ) : n === serverPage.page ? (
                  <span key={n} aria-current="page" className="min-w-9 px-3 py-2 rounded-xl text-sm font-bold text-center bg-[#0B3D2E] text-white">
                    {isRTL ? arabicDigits(n) : n}
                  </span>
                ) : (
                  <Link key={n} href={blogPagePath(pageBase, n)} className={`min-w-9 px-3 py-2 rounded-xl text-sm font-bold text-center border ${isDark ? "border-white/10 text-zinc-200 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-white"}`}>
                    {isRTL ? arabicDigits(n) : n}
                  </Link>
                ),
              )}
              {serverPage.page < serverPage.pageCount && (
                <Link href={blogPagePath(pageBase, serverPage.page + 1)} className={`px-4 py-2 rounded-xl text-sm font-bold border ${isDark ? "border-white/10 text-zinc-200 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-white"}`}>
                  {isRTL ? "الصفحة التالية" : "Next page"}
                </Link>
              )}
            </div>
            <span className={`text-xs ${muted}`}>
              {isRTL
                ? `الصفحة ${arabicDigits(serverPage.page)} من ${arabicDigits(serverPage.pageCount)}`
                : `Page ${serverPage.page} of ${serverPage.pageCount}`}
            </span>
          </nav>
        )}

        {/* Load more — once the list is the browser's (a search, or no
            server page). */}
        {!(serverPage && pageBase) && hasMore && (
          <div className="flex flex-col items-center gap-2 mt-8">
            {loadFailed && (
              <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                {isRTL ? "تعذّر تحميل المزيد — أعد المحاولة." : "Could not load more — try again."}
              </span>
            )}
            <button
              onClick={() => void fetchPage(false, search, categoryValues)}
              disabled={loadingMore}
              className="px-8 py-3 rounded-2xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] disabled:opacity-50 transition-all shadow-[0_4px_14px_0_rgba(11,61,46,0.25)] active:scale-[0.98]"
            >
              {loadingMore ? (isRTL ? "جارٍ التحميل…" : "Loading…") : (isRTL ? "تحميل المزيد" : "Load more")}
            </button>
            <span className={`text-xs ${muted}`}>
              {isRTL ? `عُرض ${items.length} من ${total}` : `Showing ${items.length} of ${total}`}
            </span>
          </div>
        )}

        {/* No «اشترك في النشرة القانونية» form: no newsletter is sent and
            nothing stored the address it asked for — the button did nothing
            (N12, fix plan 2026-10-16). */}
      </div>

      <Footer />
          </div>
  );
}