/**
 * An article's own address — pure, so `node --test` loads it.
 *
 * The canonical address of /blog/<slug> is that address itself. The stored
 * `canonical_url` is kept only when it names ANOTHER article of this blog
 * (https://nezamy.sa/blog/<other>) and that article is published — the
 * route checks the second part (./[slug]/page.tsx). Any other stored value
 * (an address under another name, another site, outside /blog, or a broken
 * value) gives way to the route's own address. The same address is the
 * page's og:url, its JSON-LD @id/url and its share links.
 *
 * Older links that used such a stored address under /blog are sent on to
 * the article that stored it (movedSlugCandidates).
 */

export const BLOG_SITE = "https://nezamy.sa";

const SITE_HOSTS = new Set(["nezamy.sa", "www.nezamy.sa"]);

/** decodeURIComponent that never throws (a malformed escape stays as it is). */
export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The address of the article `slug`. */
export function articleUrl(slug: string): string {
  return `${BLOG_SITE}/blog/${slug}`;
}

/**
 * The other article a stored `canonical_url` names — its slug, decoded — or
 * `null` when the value names this article, nothing on this blog, or
 * nothing readable.
 */
export function canonicalTargetSlug(routeSlug: string, canonicalUrl: string | null | undefined): string | null {
  const raw = (canonicalUrl ?? "").trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !SITE_HOSTS.has(url.host)) return null;
  const m = /^\/blog\/([^/]+)\/?$/.exec(url.pathname);
  if (!m) return null;
  const target = safeDecode(m[1]).trim();
  if (!target || target === routeSlug || target === "page" || target === "category") return null;
  return target;
}

/** True when a slug holds anything outside ASCII (an Arabic address). */
export function isNonAsciiSlug(slug: string): boolean {
  return /[^\x00-\x7f]/.test(slug);
}

/** The longest older address looked up (characters, decoded). */
export const MOVED_SLUG_MAX = 200;

/**
 * Characters an older article address never holds: a double quote, a comma,
 * a bracket, a slash, a backslash or a control character. Such a value is a
 * plain 404 without a lookup.
 */
const NOT_IN_MOVED_SLUG = /[",()\\/\p{Cc}]/u;

/**
 * The stored `canonical_url` spellings that name /blog/<slug>: decoded and
 * percent-encoded, with and without a closing slash. Only for a non-ASCII
 * slug — every live article's own slug is ASCII, so an Arabic slug with no
 * article of its own can only be such an older address — with none of the
 * characters above and at most MOVED_SLUG_MAX characters. `null` otherwise
 * (a plain 404, no read).
 */
export function movedSlugCandidates(slug: string): string[] | null {
  const decoded = safeDecode(slug).trim();
  if (!decoded || decoded.length > MOVED_SLUG_MAX || !isNonAsciiSlug(decoded) || NOT_IN_MOVED_SLUG.test(decoded)) return null;
  const encoded = encodeURIComponent(decoded);
  const out = new Set<string>();
  for (const host of SITE_HOSTS) {
    for (const s of [decoded, encoded]) {
      out.add(`https://${host}/blog/${s}`);
      out.add(`https://${host}/blog/${s}/`);
    }
  }
  return [...out];
}

/** A published post with the stored canonical_url its route may keep. */
export interface CanonicalCandidate {
  slug: string;
  canonical_url?: string | null;
}

/**
 * True when the post's canonical is ANOTHER published post (`published`:
 * the published slugs), as its route decides (./[slug]/page.tsx
 * resolveCanonical) — such a post is not listed in the sitemap or llms.txt.
 */
export function isCanonicalElsewhere(row: CanonicalCandidate, published: ReadonlySet<string>): boolean {
  const target = canonicalTargetSlug(row.slug, row.canonical_url);
  return target !== null && published.has(target);
}

/**
 * The posts that are their own canonical. `published` defaults to the rows'
 * own slugs (a full list of published posts, as the sitemap reads).
 */
export function canonicalPostsOnly<T extends CanonicalCandidate>(
  rows: readonly T[],
  published: ReadonlySet<string> = new Set(rows.map((r) => r.slug)),
): T[] {
  return rows.filter((row) => !isCanonicalElsewhere(row, published));
}
