// ArticleJsonLd.tsx — server component printing a blog article's JSON-LD:
// BlogPosting, at most one FAQPage, BreadcrumbList. Rendered from the server
// [slug] page so it lands in the initial HTML (no hydration). No "use client".
// The blocks are built by buildBlogPostingJsonLd (src/lib/publicSeo/
// structuredData.ts — pure, tested there); the row's `schema_type` no longer
// picks the main type (batch seo1).

import { BLOG_FALLBACK_AUTHOR } from "@/constants/platformContent";
import { buildBlogPostingJsonLd, type FaqPair } from "@/lib/publicSeo/structuredData";
// Escapes <, >, & and U+2028/9 so no staff-written field can end the script
// element early (audit X-2); the same helper the library pages use.
import { serializeJsonLd } from "@/lib/library/libraryMetadata";

export interface ArticleLdData {
  /** The article's canonical address (src/app/blog/_articleUrl.ts). */
  url: string;
  title: string;
  description?: string | null;
  cover?: string | null;
  published_at?: string | null;
  date_modified?: string | null;
  author_name?: string | null;
  author_credentials?: string | null;
  aeo_pairs?: FaqPair[] | null;
  /** The category's label — never a `sec_*` code. */
  category?: string | null;
  /** Its page's slug (/blog/category/<slug>), when it has one. */
  category_slug?: string | null;
}

export function ArticleJsonLd({ article }: { article: ArticleLdData }) {
  const blocks = buildBlogPostingJsonLd({
    url: article.url,
    title: article.title,
    description: article.description,
    cover: article.cover,
    published_at: article.published_at,
    date_modified: article.date_modified,
    authorName: (article.author_name || "").trim() || BLOG_FALLBACK_AUTHOR,
    authorCredentials: article.author_credentials,
    aeo_pairs: article.aeo_pairs,
    categoryLabel: article.category,
    categorySlug: article.category_slug,
  });

  return (
    <>
      {blocks.map((b, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(b) }}
        />
      ))}
    </>
  );
}