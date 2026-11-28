import { buildLlmsTxt, LLMS_TOP_POSTS, type LlmsPost } from "@/lib/publicSeo/llmsTxt";
import { loadPlatformRegistry } from "@/lib/publicSeo/platformRegistryServer";
import { createServiceClient } from "@/lib/supabase/server";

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
 */
async function readTopPosts(): Promise<LlmsPost[]> {
  try {
    const supabase = await createServiceClient();
    const { data, error } = await supabase
      .from("articles")
      .select("slug, title")
      .eq("status", "published")
      .order("featured", { ascending: false })
      .order("date_modified", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false, nullsFirst: false })
      .order("slug")
      .limit(LLMS_TOP_POSTS);
    if (error || !Array.isArray(data)) {
      console.error("[llms.txt] top posts read failed:", error?.message ?? "no data");
      return [];
    }
    return data as LlmsPost[];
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
