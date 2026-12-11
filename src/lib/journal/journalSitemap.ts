/**
 * journalSitemap.ts — the legislative journal's entries in sitemap.xml (L-11,
 * owner package 12-10).
 *
 * /journal is listed only while the switch legislative_journal_enabled is on
 * (the caller passes journalEnabled(), the /journal page's own gate): off,
 * the page is the «قيد التفعيل» notice, a placeholder the sitemap leaves out.
 * No issue page (/journal/issues/<id>): it answers noindex on purpose
 * (per-viewer, never cached), and a sitemap must not name a noindex address.
 *
 * Pure: no imports, so `node --test` loads it.
 */

export function journalSitemapEntries(enabled: boolean, baseUrl: string): Array<{ url: string }> {
  return enabled ? [{ url: `${baseUrl}/journal` }] : [];
}
