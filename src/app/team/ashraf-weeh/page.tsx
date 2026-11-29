// /team/ashraf-weeh — the page of the blog's writer (owner decision ٢٦٠,
// batch seo2). Server-rendered: the head, the JSON-LD (ProfilePage + Person +
// BreadcrumbList), his bio and his newest articles are in the first HTML.
//
// The bio is ./_profile.ts (facts from his own site only). The article list
// is one cached read (../../blog/_blogData.ts loadAuthorArticles): at most
// BLOG_PAGE_SIZE cards, the rest in /blog. Rebuilt every
// BLOG_LIST_REVALIDATE seconds (ISR). A read that fails at run time throws,
// so the last good copy stays served; during the build (no database) the
// page is built without the list and rebuilt on the same short window.

import type { Metadata } from "next";
import { buildMetadata } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/library/libraryMetadata";
import { ASHRAF_WEEH_STORED_NAMES, isAshrafWeehName } from "@/constants/authors";
import { loadAuthorArticles } from "../../blog/_blogData";
import { PAGE_DESCRIPTION_AR, PAGE_TITLE_AR, PROFILE, buildAuthorProfileJsonLd } from "./_profile";
import AuthorProfileView from "./AuthorProfileView";

// Literal, as Next requires: BLOG_LIST_REVALIDATE (../../blog/_listItems.ts).
export const revalidate = 300;

const base = buildMetadata({
  titleAr: PAGE_TITLE_AR,
  descriptionAr: PAGE_DESCRIPTION_AR,
  path: PROFILE.path,
  keywords: [PROFILE.nameAr, PROFILE.nameEn, "المدونة القانونية"],
});

export const metadata: Metadata = {
  ...base,
  openGraph: { ...base.openGraph, type: "profile" },
};

export default async function AshrafWeehPage() {
  const load = await loadAuthorArticles(ASHRAF_WEEH_STORED_NAMES, isAshrafWeehName);
  const articles = load.kind === "ok" ? load.items : null;
  return (
    <>
      {buildAuthorProfileJsonLd().map((block, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(block) }} />
      ))}
      <AuthorProfileView articles={articles} total={load.kind === "ok" ? load.total : null} />
    </>
  );
}
