// /blog/page/<n> — page n (2 and up) of the blog list. Page 1 is /blog itself
// (/blog/page/1 is sent there). The first HTML lists the page's articles,
// read on the server (../../_blogData.ts), and ends in links to the other
// pages; each page is its own canonical address.
//
// Outside the (list) route group on purpose: that group's loading.tsx would
// stream a 200 before notFound() runs, and a page past the last one, or a
// number that is not a page, must be a real 404 (batch l9, owner file 20 §2).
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
import BlogList from "../../BlogList";
import { loadBlogHub } from "../../_blogData";
import { arabicDigits, blogPagePath, parseBlogPageParam } from "../../_listItems";

type Props = { params: Promise<{ page: string }> };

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
