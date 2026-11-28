// /blog — the list of every published article. The list itself is the client
// component <BlogList>, shared with the category pages
// (/blog/category/<slug>); its metadata is ./layout.tsx's. The URL's
// `?category=` is read by <BlogListFromUrl> inside <Suspense> (Next 16 asks
// for a boundary around useSearchParams on a prerendered route). The
// boundary's fallback is the unfiltered <BlogList /> itself, so the server's
// HTML carries the page, its <h1> and the JSON-LD below — before, the fallback
// was null and a crawler read an empty body (owner package 25-Nov, annex 09
// GSC-02).
//
// It sits in the (list) route group with its own loading.tsx (owner file 20 §2,
// file 15 row 42; batch l9): a loading boundary above /blog/[slug] streamed a
// 200 before the article's notFound() could run (a soft 404). The group
// changes no URL: this is still /blog.
//
// Batch seo1: the first HTML lists the first page of articles (title, link,
// excerpt, date) and the category pills, read on the server (../_blogData.ts)
// and handed to the list as `seed`; it ends in links to /blog/page/<n>
// (../page/[page]/page.tsx, outside this group: a page past the last one is a
// real 404). Rebuilt every BLOG_LIST_REVALIDATE seconds (ISR). A read that
// fails during the build leaves the list to the browser, as before; one that
// fails at run time keeps the last good copy.

import { Suspense } from "react";
import type { Metadata } from "next";
import { buildMetadata, BASE_URL } from "@/lib/seo";
import { buildBlogListJsonLd, serializeJsonLd } from "@/lib/publicSeo/structuredData";
import BlogList from "../BlogList";
import BlogListFromUrl from "../BlogListFromUrl";
import { loadBlogHub } from "../_blogData";

// Literal, as Next requires: BLOG_LIST_REVALIDATE (../_listItems.ts).
export const revalidate = 300;

const base = buildMetadata({
  titleAr: "المدونة القانونية",
  titleEn: "Legal Blog",
  descriptionAr: "مقالات قانونية متخصصة في الأنظمة السعودية — عمالي، مدني، تجاري، أسري، وأكثر",
  descriptionEn: "Specialized legal articles on Saudi regulations — labor, civil, commercial, family, and more",
  path: "/blog",
  keywords: ["مقالات قانونية","نظام سعودي","حقوق قانونية"],
});

// /blog's own head (moved from ../layout.tsx in batch l9) + the feed link.
export const metadata: Metadata = {
  ...base,
  alternates: {
    ...base.alternates,
    types: { "application/rss+xml": [{ url: `${BASE_URL}/blog/rss.xml`, title: "المدونة القانونية — نظامي" }] },
  },
};

const jsonLd = buildBlogListJsonLd({
  name: "المدونة القانونية",
  description: "مقالات قانونية معمّقة في الأنظمة السعودية",
  path: "/blog",
});

export default async function BlogPage() {
  const hub = await loadBlogHub({ page: 1 });
  const seed = hub.kind === "ok" ? hub.seed : undefined;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <Suspense fallback={<BlogList seed={seed} pageBase="/blog" />}>
        <BlogListFromUrl seed={seed} pageBase="/blog" />
      </Suspense>
    </>
  );
}
