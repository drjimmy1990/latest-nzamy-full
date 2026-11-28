// /blog/page/<n> — page n (2 and up) of the blog list. Page 1 is /blog itself
// (/blog/page/1 is sent there). The first HTML lists the page's articles,
// read on the server (../../_blogData.ts), and ends in links to the other
// pages; each page is its own canonical address.
//
// Outside the (list) route group on purpose: that group's loading.tsx would
// stream a 200 before notFound() runs, and a page past the last one, or a
// number that is not a page, must be a real 404 (batch l9, owner file 20 §2).
//
// Built on first request and kept BLOG_LIST_REVALIDATE seconds (ISR: no
// pages at build time, every one on demand). A read that fails keeps the
// last good copy; with none yet, the request fails rather than store an
// empty list.

import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { buildMetadata } from "@/lib/seo";
import { buildBlogListJsonLd, serializeJsonLd } from "@/lib/publicSeo/structuredData";
import BlogList from "../../BlogList";
import { loadBlogHub } from "../../_blogData";
import { arabicDigits, blogPagePath, parseBlogPageParam } from "../../_listItems";

type Props = { params: Promise<{ page: string }> };

// Literal, as Next requires: BLOG_LIST_REVALIDATE (../../_listItems.ts).
export const revalidate = 300;
export const dynamicParams = true;

export function generateStaticParams(): { page: string }[] {
  return [];
}

const NOT_A_PAGE: Metadata = { robots: { index: false, follow: false }, alternates: { canonical: null } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { page } = await params;
  const n = parseBlogPageParam(page);
  if (!n) return NOT_A_PAGE;
  const hub = await loadBlogHub({ page: n });
  if (hub.kind !== "ok") return NOT_A_PAGE;
  return buildMetadata({
    titleAr: `المدونة القانونية — الصفحة ${arabicDigits(n)}`,
    descriptionAr: `مقالات قانونية في الأنظمة السعودية — الصفحة ${arabicDigits(n)} من ${arabicDigits(hub.seed.pageCount)}.`,
    path: blogPagePath("/blog", n),
    keywords: ["مقالات قانونية", "نظام سعودي"],
  });
}

export default async function BlogListPage({ params }: Props) {
  const { page } = await params;
  if (page === "1") permanentRedirect("/blog");
  const n = parseBlogPageParam(page);
  if (!n) notFound();
  const hub = await loadBlogHub({ page: n });
  if (hub.kind === "past-end") notFound();
  if (hub.kind !== "ok") throw new Error("[blog] the list page could not be read");
  const jsonLd = buildBlogListJsonLd({
    name: `المدونة القانونية — الصفحة ${arabicDigits(n)}`,
    description: "مقالات قانونية معمّقة في الأنظمة السعودية",
    path: blogPagePath("/blog", n),
  });
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <BlogList seed={hub.seed} pageBase="/blog" />
    </>
  );
}
