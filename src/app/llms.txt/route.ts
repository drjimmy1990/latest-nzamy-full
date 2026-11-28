import { buildLlmsTxt, LLMS_TOP_POSTS, type LlmsPost } from "@/lib/publicSeo/llmsTxt";
import { loadPlatformRegistry } from "@/lib/publicSeo/platformRegistryServer";
import { createServiceClient } from "@/lib/supabase/server";
import { canonicalPostsOnly, canonicalTargetSlug } from "@/app/blog/_articleUrl";

/**
 * GET /llms.txt (owner 18 Nov, item 4.5): plain text, UTF-8, the same for
 * every visitor. Built from src/lib/publicSeo/llmsTxt.ts, and rebuilt every
 * 5 minutes so the licence / CR settings (batch l9) reach it.
 */
export const dynamic = "force-static";
export const revalidate = 300;

/**
 * seo1: the posts «أهم المقالات» names — published, featured first, then the
 * latest revised (`date_modified`, then `updated_at`). Slug and title only:
 * no article text. A failed read leaves the section out for this 5-minute
 * copy; the next rebuild reads again.
 *
 * A post whose stored canonical_url names ANOTHER published post is left out
 * (its canonical is that post), as in sitemap.xml: a few more rows are read
 * than are listed, and the named posts are checked in one read. A failed
 * check keeps the posts, as the article page keeps its own canonical.
 */
type TopPostRow = LlmsPost & { canonical_url: string | null };

async function readTopPosts(): Promise<LlmsPost[]> {
  try {
    const supabase = await createServiceClient();
    const { data, error } = await supabase
      .from("articles")
      .select("slug, title, canonical_url")
      .eq("status", "published")
      .order("featured", { ascending: false })
      .order("date_modified", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false, nullsFirst: false })
      .order("slug")
      .limit(LLMS_TOP_POSTS * 2);
    if (error || !Array.isArray(data)) {
      console.error("[llms.txt] top posts read failed:", error?.message ?? "no data");
      return [];
    }
    const rows = data as TopPostRow[];
    const targets = [
      ...new Set(rows.map((r) => canonicalTargetSlug(r.slug, r.canonical_url)).filter((t): t is string => t !== null)),
    ];
    let published = new Set<string>();
    if (targets.length) {
      const check = await supabase.from("articles").select("slug").in("slug", targets).eq("status", "published");
      if (!check.error && Array.isArray(check.data)) published = new Set((check.data as { slug: string }[]).map((r) => r.slug));
    }
    return canonicalPostsOnly(rows, published)
      .slice(0, LLMS_TOP_POSTS)
      .map(({ slug, title }) => ({ slug, title }));
  } catch (err) {
    console.error("[llms.txt] top posts read failed:", err);
    return [];
  }
}

export async function GET() {
  const [registry, posts] = await Promise.all([loadPlatformRegistry(), readTopPosts()]);
  return new Response(buildLlmsTxt(registry, posts), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
