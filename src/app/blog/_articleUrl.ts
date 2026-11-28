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

/**
 * The stored `canonical_url` spellings that name /blog/<slug>: decoded and
 * percent-encoded, with and without a closing slash. Only for a non-ASCII
 * slug — every live article's own slug is ASCII, so an Arabic slug with no
 * article of its own can only be such an older address. `null` otherwise.
 */
export function movedSlugCandidates(slug: string): string[] | null {
  const decoded = safeDecode(slug).trim();
  if (!decoded || !isNonAsciiSlug(decoded) || decoded.includes("/")) return null;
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
