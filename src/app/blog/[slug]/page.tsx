// Server component for /blog/[slug] — fetches the article server-side, emits
// per-article metadata + JSON-LD (BlogPosting/FAQPage/Breadcrumb), and renders the
// interactive <ArticleView> client child. Converted from a "use client" page so
// generateMetadata + structured data land in the initial HTML.
//
// Batch seo1: the canonical, og:url, JSON-LD @id/url and share links are the
// route's own address unless the stored canonical_url names another
// published article (../_articleUrl.ts); an older Arabic address kept in
// canonical_url is sent on (308) to the article that stored it.
// Batch l20 (owner ٢٦٢): an archived merged-away article's address is sent on
// (308) to the article it was merged into (../_mergedArticles.ts).

import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { ArticleJsonLd } from "@/components/ArticleJsonLd";
import ArticleView from "./ArticleView";
import { BLOG_FALLBACK_AUTHOR } from "@/constants/platformContent";
import { resolveBlogAuthor, reviewerDisplayName } from "@/constants/authors";
import type { PlatformBlogArticle } from "@/constants/platformContent";
import { BLOG_CATEGORY_FALLBACK, blogCategoryLabel, blogCategorySlug } from "../_categories";
import { articleUrl, canonicalTargetSlug, movedSlugCandidates, safeDecode } from "../_articleUrl";
import { mergedArticleTarget } from "../_mergedArticles";
// The site's one head format (src/lib/seo.ts): «<title> | نظامي», site name
// «نظامي», and the default og image at its real size.
import { DEFAULT_OG, DEFAULT_OG_SIZE, SITE_NAME, pageTitle } from "@/lib/seo";

/** Format an ISO date string for display. */
function formatDate(iso?: string | null, en = false): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(en ? "en-US" : "ar-SA", { year: "numeric", month: "short", day: "numeric" });
}

interface AeoPair { question: string; answer: string; }

interface BlogRow {
  id?: string;
  slug: string;
  title: string;
  title_en?: string | null;
  excerpt?: string | null;
  excerpt_en?: string | null;
  body?: string | null;
  category?: string | null;
  author_name?: string | null;
  author_credentials?: string | null;
  author_url?: string | null;
  reviewer?: string | null;
  cover?: string | null;
  read_time?: string | null;
  views?: number | null;
  featured?: boolean | null;
  published_at?: string | null;
  schema_type?: string | null;
  date_modified?: string | null;
  aeo_pairs?: AeoPair[] | null;
  related_articles?: string[] | null;
  canonical_url?: string | null;
  category_code?: string | null;
}

/**
 * `read_time` is a text column, but the seeded corpus stores the frontmatter's
 * numeric `reading_time` (minutes) in it — a bare "6" rendered as "6 قراءة".
 * Give a bare number its unit; pass any already-worded value through unchanged.
 */
function formatReadTime(value: string | null | undefined, en: boolean): string {
  const raw = (value ?? "").trim();
  if (!raw) return en ? "5 min" : "٥ دقائق";
  if (!/^\d+$/.test(raw)) return raw;
  return en ? `${raw} min` : `${raw} دقائق`;
}

/** `canonical` is the article's own address (../_articleUrl.ts), never the stored value unchecked. */
function rowToDetail(row: BlogRow, canonical: string = articleUrl(row.slug)): PlatformBlogArticle {
  // His rows print the one profile (owner ٢٦٠, src/constants/authors.ts),
  // whatever spelling, title or address the row stores.
  const author = resolveBlogAuthor(row, BLOG_FALLBACK_AUTHOR);
  // Raw `sec_*` section codes are never printed — see ../_categories.ts.
  const tag = blogCategoryLabel(row.category) ?? BLOG_CATEGORY_FALLBACK;
  return {
    id: row.id || row.slug,
    slug: row.slug,
    category: row.category || "news",
    tag,
    tagEn: tag,
    title: row.title,
    titleEn: row.title_en || row.title,
    excerpt: row.excerpt || "",
    excerptEn: row.excerpt_en || row.excerpt || "",
    cover: row.cover || null,
    author: {
      name: author.name,
      nameEn: author.nameEn,
      // The writer's page on this site (/team/<slug>) when he has a profile.
      slug: author.profile?.slug ?? "",
      // No invented specialty. «قانوني» here became «محامٍ متخصص في قانوني»
      // in the author box, for authors who are consultants. The box prints
      // `credentials` (the row's own author_credentials) or nothing.
      specialty: "",
      specialtyEn: "",
      // No rating and no review count. This used to be a hardcoded
      // `rating: 5, reviewCount: 0` — every article's author card rendered
      // «★ 5 (0)»: a perfect score from zero reviews, on the public blog,
      // for an author the platform has never rated. There is no author
      // review system, so the card now shows nothing rather than a five.
      url: author.profile?.url ?? null,
      credentials: author.credentials,
      credentialsEn: author.credentialsEn,
    },
    date: formatDate(row.published_at),
    dateEn: formatDate(row.published_at, true),
    publishedDate: row.published_at || "",
    readTime: formatReadTime(row.read_time, false),
    readTimeEn: formatReadTime(row.read_time, true),
    views: row.views ?? 0,
    // No `likes` column on the articles table — left undefined rather than a
    // hardcoded 0 that would render as a fake "0 إعجاب" on every article.
    featured: Boolean(row.featured),
    status: "published",
    seoScore: 0,
    source: "backend-ready",
    content: row.body || "",
    schema_type: row.schema_type || null,
    author_credentials: author.credentials,
    // Never the stored address (it named a page that does not exist): his page, or none.
    author_url: author.profile?.url ?? null,
    // A reviewer's name only — the team's label and markup are no «راجعه» line.
    reviewer: reviewerDisplayName(row.reviewer, author.name),
    date_modified: row.date_modified || null,
    aeo_pairs: row.aeo_pairs || null,
    related_articles: row.related_articles || null,
    canonical_url: canonical,
    category_code: row.category_code || null,
  };
}

/** Get a Supabase client that can read published articles without auth issues. */
async function getBlogClient() {
  // Prefer service client (no cookie dependency, bypasses RLS) for public reads.
  // Fall back to cookie-based client if service role key is missing.
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return createServiceClient();
  }
  return createClient();
}

type ArticleLoad =
  | { status: "ok"; row: BlogRow; canonical: string }
  /** An older address of the live article `slug` (its stored canonical_url). */
  | { status: "moved"; slug: string }
  | { status: "not_found" }
  | { status: "error" };

/**
 * The article's canonical address: its own, unless the stored canonical_url
 * names another article of this blog that is published (../_articleUrl.ts).
 * A failed check keeps the article's own address.
 */
async function resolveCanonical(row: BlogRow): Promise<string> {
  const own = articleUrl(row.slug);
  const target = canonicalTargetSlug(row.slug, row.canonical_url);
  if (!target) return own;
  try {
    const supabase = await getBlogClient();
    const { data, error } = await supabase
      .from("articles")
      .select("slug")
      .eq("slug", target)
      .eq("status", "published")
      .maybeSingle();
    if (error || !data) return own;
    return articleUrl(target);
  } catch {
    return own;
  }
}

/**
 * For an address with no article of its own: the live article whose stored
 * canonical_url is this address (an Arabic one, kept by older links), or
 * null. A failed read throws (the page then fails, never a false 404).
 */
async function findMovedSlug(slug: string): Promise<string | null> {
  const candidates = movedSlugCandidates(slug);
  if (!candidates) return null;
  const supabase = await getBlogClient();
  const { data, error } = await supabase
    .from("articles")
    .select("slug")
    .in("canonical_url", candidates)
    .eq("status", "published")
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const found = (data as { slug: string }[] | null)?.[0]?.slug;
  return found && found !== slug ? found : null;
}

/**
 * One read per request (React cache: generateMetadata and the page share it).
 *
 * Owner file 20 §2 / file 15 row 42 (batch l9): a slug with no published
 * article must answer a REAL 404 — not a 200 page saying «غير موجود» with
 * index,follow and /blog's canonical (a soft 404). So "not found" and "the
 * read failed" are kept apart: only a definite miss is a 404; a read error
 * throws (500), so a passing outage never 404s — or de-indexes — a live article.
 */
const loadArticle = cache(async (rawSlug: string): Promise<ArticleLoad> => {
  // The route may hand the slug over percent-encoded or decoded.
  const slug = safeDecode(rawSlug);
  try {
    const supabase = await getBlogClient();
    const { data, error } = await supabase
      .from("articles")
      .select("*")
      .eq("slug", slug)
      .eq("status", "published")
      .maybeSingle();
    if (error) { console.error("[blog] getArticle error:", error.message); return { status: "error" }; }
    if (!data) {
      // Owner ٢٦٢ (l20): an article merged into another one, once archived,
      // answers a permanent redirect to the article that holds its content.
      const moved = (await findMovedSlug(slug)) ?? mergedArticleTarget(slug);
      return moved ? { status: "moved", slug: moved } : { status: "not_found" };
    }
    const row = data as BlogRow;
    return { status: "ok", row, canonical: await resolveCanonical(row) };
  } catch (err) {
    console.error("[blog] getArticle crash:", err);
    return { status: "error" };
  }
});

async function getRelated(article: BlogRow): Promise<PlatformBlogArticle[]> {
  try {
    const supabase = await getBlogClient();
    const slugs = Array.isArray(article.related_articles) ? article.related_articles.filter(Boolean) : [];
    if (slugs.length) {
      const { data } = await supabase
        .from("articles")
        .select("*")
        .in("slug", slugs)
        .eq("status", "published")
        .limit(3);
      if (data && data.length) return (data as BlogRow[]).map((r) => rowToDetail(r));
    }
    // Fallback: same category, exclude self.
    const { data } = await supabase
      .from("articles")
      .select("*")
      .eq("status", "published")
      .eq("category", article.category || "")
      .neq("slug", article.slug)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(3);
    return ((data as BlogRow[] | null) || []).map((r) => rowToDetail(r));
  } catch (err) {
    console.error("[blog] getRelated crash:", err);
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const load = await loadArticle(slug);
  // A miss: noindex and no canonical here; the page body below answers the
  // real 404 (a notFound() thrown from metadata streamed into a 200 page in a
  // production build, so the status comes from the body).
  if (load.status === "not_found") {
    return { title: pageTitle("الصفحة غير موجودة"), robots: { index: false, follow: false }, alternates: { canonical: null } };
  }
  // An older address: the page body sends it on to the article.
  if (load.status === "moved") {
    return { robots: { index: false, follow: false }, alternates: { canonical: articleUrl(load.slug) } };
  }
  // A failed read keeps the article's OWN canonical, never /blog's.
  if (load.status === "error") return { title: pageTitle("المدونة القانونية"), alternates: { canonical: articleUrl(safeDecode(slug)) } };
  const row = load.row;
  const title = row.title;
  const description = row.excerpt || "";
  // The route's own address — or another published article's, checked
  // (../_articleUrl.ts); never a stored address unchecked.
  const url = load.canonical;
  // A real cover's size is unknown, so none is declared; the default image's is DEFAULT_OG_SIZE.
  const image = row.cover ? { url: row.cover, alt: title } : { url: DEFAULT_OG, ...DEFAULT_OG_SIZE, alt: title };
  const headTitle = pageTitle(title);
  return {
    title: headTitle,
    description,
    alternates: { canonical: url },
    robots: { index: true, follow: true },
    openGraph: {
      title: headTitle,
      description,
      url,
      siteName: SITE_NAME,
      locale: "ar_SA",
      type: "article",
      images: [image],
      publishedTime: row.published_at || undefined,
      modifiedTime: row.date_modified || undefined,
      authors: [resolveBlogAuthor(row, BLOG_FALLBACK_AUTHOR).name],
    },
    twitter: {
      card: "summary_large_image",
      title: headTitle,
      description,
      images: [image.url],
    },
  };
}

export default async function BlogArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const load = await loadArticle(slug);
  if (load.status === "not_found") notFound();
  // Permanent: the article lives at its own slug (a 308).
  if (load.status === "moved") permanentRedirect(`/blog/${load.slug}`);
  if (load.status === "error") throw new Error("[blog] the article could not be read");
  const row = load.row;
  const related = await getRelated(row);
  const article = rowToDetail(row, load.canonical);
  const author = resolveBlogAuthor(row, BLOG_FALLBACK_AUTHOR);
  // No byline on the row → the builder makes the Organization the author.
  const ldAuthorName = (row.author_name ?? "").trim() ? author.name : null;

  return (
    <>
      <ArticleJsonLd
        article={{
          url: load.canonical,
          title: row.title,
          description: row.excerpt,
          cover: row.cover,
          published_at: row.published_at,
          date_modified: row.date_modified,
          author_name: ldAuthorName,
          // The credentials are the profile's for him (never the row's), the
          // row's own for another writer; only a writer with a profile gets
          // an address — his page on this site (owner ٢٦٠).
          author_credentials: ldAuthorName ? author.credentials : null,
          author_profile: author.profile
            ? { id: author.profile.personId, url: author.profile.url, alternateName: author.profile.nameEn, sameAs: author.profile.sameAs }
            : null,
          reviewer_name: article.reviewer,
          aeo_pairs: row.aeo_pairs,
          // The breadcrumb's section name: the label, never a `sec_*` code;
          // and its page, when it has one.
          category: blogCategoryLabel(row.category),
          category_slug: blogCategorySlug(row.category),
        }}
      />
      <ArticleView article={article} related={related} />
    </>
  );
}