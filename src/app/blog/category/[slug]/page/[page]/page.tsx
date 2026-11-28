// /blog/category/<slug>/page/<n> — page n (2 and up) of a category's list.
// Page 1 is the category page itself (…/page/1 is sent there). The first HTML
// lists the page's articles, read on the server (../../../../_blogData.ts),
// and ends in links to the other pages; each page is its own canonical
// address. An unknown category, a page past the last one, or a number that is
// not a page is a real 404.
//
// Rendered on request (no ISR: a page number comes from the URL, so a cached
// copy per number would let any address add a cache entry). The reads are
// the cached ones of _blogData.ts, and a number past the last page is a 404
// decided from the cached tally before any page read. A read that fails is
// an error answer, never a stored empty list.

import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { buildMetadata } from "@/lib/seo";
import { buildBlogListJsonLd, serializeJsonLd } from "@/lib/publicSeo/structuredData";
import BlogList from "../../../../BlogList";
import { blogCategoryBySlug } from "../../../../_categories";
import { loadBlogHub } from "../../../../_blogData";
import { arabicDigits, blogPagePath, parseBlogPageParam } from "../../../../_listItems";

type Props = { params: Promise<{ slug: string; page: string }> };

const NOT_A_PAGE: Metadata = { robots: { index: false, follow: false }, alternates: { canonical: null } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, page } = await params;
  const category = blogCategoryBySlug(slug);
  const n = parseBlogPageParam(page);
  if (!category || !n) return NOT_A_PAGE;
  const hub = await loadBlogHub({ categorySlug: category.slug, page: n });
  if (hub.kind !== "ok") return NOT_A_PAGE;
  return buildMetadata({
    titleAr: `${category.label} — المدونة القانونية — الصفحة ${arabicDigits(n)}`,
    descriptionAr: `مقالات المدونة القانونية في ${category.label} — الصفحة ${arabicDigits(n)} من ${arabicDigits(hub.seed.pageCount)}.`,
    path: blogPagePath(`/blog/category/${category.slug}`, n),
    keywords: ["مقالات قانونية", category.label],
  });
}

export default async function BlogCategoryListPage({ params }: Props) {
  const { slug, page } = await params;
  const category = blogCategoryBySlug(slug);
  if (!category) notFound();
  const base = `/blog/category/${category.slug}`;
  if (page === "1") permanentRedirect(base);
  const n = parseBlogPageParam(page);
  if (!n) notFound();
  const hub = await loadBlogHub({ categorySlug: category.slug, page: n });
  if (hub.kind === "past-end") notFound();
  if (hub.kind !== "ok") throw new Error("[blog] the category list page could not be read");
  const jsonLd = buildBlogListJsonLd({
    name: `${category.label} — الصفحة ${arabicDigits(n)}`,
    description: `مقالات المدونة القانونية في ${category.label}.`,
    path: blogPagePath(base, n),
    categoryLabel: category.label,
    categoryPath: base,
  });
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <BlogList key={category.slug} categorySlug={category.slug} seed={hub.seed} pageBase={base} />
    </>
  );
}
