/**
 * sitemapIndex.ts — /sitemap_index.xml (batch seo1, audit sitemap L7): one
 * <sitemapindex> naming every sitemap of the site — /sitemap.xml and the
 * library's segmented ones — so a search console can be given one URL.
 *
 * The list is the robots.txt one (librarySitemapUrls, the same ids the
 * library's generateSitemaps serves), so a new library sitemap joins both.
 * No <lastmod>: the index has no honest date for a file it does not read.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { librarySitemapUrls } from "../library/libraryMetadata.ts";

const SITE = "https://nezamy.sa";

export function sitemapIndexUrls(): string[] {
  return [`${SITE}/sitemap.xml`, ...librarySitemapUrls()];
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export function buildSitemapIndexXml(urls: readonly string[] = sitemapIndexUrls()): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => `  <sitemap><loc>${escapeXml(u)}</loc></sitemap>`),
    "</sitemapindex>",
    "",
  ].join("\n");
}
