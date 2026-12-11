/**
 * buildLibraryMetadata — a library document's <head> (owner note ١٤ phase 1,
 * answers ٣١٨ / ٣١٩): its own title without «| نظامي - نظامي», og-image.png
 * kept, and no decree number, date or official link anywhere in it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_OG_SIZE, buildLibraryFallbackMetadata, buildLibraryMetadata, buildMetadata, pageTitle } from "./seo.ts";

const FORBIDDEN = [/م\s*\/\s*[0-9٠-٩]/u, /١٤٤٢|1442/u, /رمضان/u, /gov\.sa/i, /www\./i, /boe/i];

/** Every string in the metadata, with our own canonical / og URLs removed. */
function texts(meta: unknown): string {
  return JSON.stringify(meta).replace(/https:\/\/nezamy\.sa[^"]*/g, "");
}

const LEAKY = {
  kind: "law" as const,
  id: "nizam-al-amal",
  name: "نظام العمل الصادر بالمرسوم الملكي رقم (م/‏51) وتاريخ ١٤٤٢/٩/٢٢هـ - نظامي | Nezamy",
  description:
    "صدر بالمرسوم الملكي رقم (م/‏14) وتاريخ ١٤٤٢/٩/٢٢هـ ويُعمل به من 22 رمضان 1442هـ.\n" +
    "يهدف إلى تنظيم علاقات العمل. المصدر: [هيئة الخبراء](https://www.boe.gov.sa/ar/Laws/1) و www.boe.gov.sa",
};

// Batch seo2 (owner ٢٥٥): the TITLE keeps the decree's number and date (it
// lost them before); the description and every link stay out as before.
test("owner ٢٥٥: the title keeps the number and date; no number, date or link reaches the description", () => {
  const meta = buildLibraryMetadata(LEAKY);
  const title = "نظام العمل الصادر بالمرسوم الملكي رقم (م/51) وتاريخ ١٤٤٢/٩/٢٢هـ | نظامي";
  assert.equal(meta.title, title);
  assert.equal((meta.openGraph as { title?: string }).title, title);
  assert.equal((meta.twitter as { title?: string }).title, title);
  const descriptions = texts([meta.description, (meta.openGraph as { description?: string }).description, (meta.twitter as { description?: string }).description]);
  for (const re of FORBIDDEN) assert.doesNotMatch(descriptions, re, String(re));
  for (const re of [/gov\.sa/i, /www\./i, /boe/i]) assert.doesNotMatch(texts(meta), re, String(re));
  assert.match(String(meta.description), /تنظيم علاقات العمل/);
});

test("the brand once: «<name> | نظامي», never «| نظامي - نظامي» or «- نظامي | Nezamy»", () => {
  const meta = buildLibraryMetadata({ kind: "law", id: "x", name: "نظام العمل - نظامي | Nezamy", description: "تنظيم العمل في المملكة." });
  assert.equal(meta.title, "نظام العمل | نظامي");
  assert.equal((meta.openGraph as { title?: string }).title, "نظام العمل | نظامي");
  assert.equal((meta.twitter as { title?: string }).title, "نظام العمل | نظامي");
  assert.doesNotMatch(String(meta.title), /نظامي\s*[|\-–—]\s*(?:نظامي|Nezamy)/);
  assert.doesNotMatch(String(meta.title), /Nezamy/);
});

test("og-image.png is kept in openGraph and twitter (a child replaces the root's whole)", () => {
  const meta = buildLibraryMetadata({ kind: "book", id: "المغني", name: "المغني", description: "كتاب في الفقه الحنبلي المقارن." });
  const og = meta.openGraph as { images?: Array<{ url: string; width: number; height: number }> };
  assert.equal(og.images?.[0]?.url, "https://nezamy.sa/og-image.png");
  // L-01 (owner package 12-10): the owner's 1200×630 picture.
  assert.equal(og.images?.[0]?.width, 1200);
  assert.equal(og.images?.[0]?.height, 630);
  assert.deepEqual((meta.twitter as { images?: string[] }).images, ["https://nezamy.sa/og-image.png"]);
});

test("canonical is the document's own page, its id encoded once", () => {
  const meta = buildLibraryMetadata({ kind: "book", id: "المغني - الجزء 01", name: "المغني", description: "" });
  assert.equal((meta.alternates as { canonical?: string }).canonical, `https://nezamy.sa/book/${encodeURIComponent("المغني - الجزء 01")}`);
  const order = buildLibraryMetadata({ kind: "order", id: "0b1c2d3e-0000-4000-8000-000000000000", name: "تعميم", description: "" });
  assert.equal((order.alternates as { canonical?: string }).canonical, "https://nezamy.sa/laws/orders/0b1c2d3e-0000-4000-8000-000000000000");
  assert.deepEqual(meta.robots, { index: true, follow: true });
});

test("the fallback <head> carries no database value and is noindex when asked", () => {
  const closed = buildLibraryFallbackMetadata("law", { noIndex: true });
  assert.deepEqual(closed.robots, { index: false, follow: false });
  assert.equal(closed.title, "مكتبة الأنظمة والتشريعات السعودية | نظامي");
  const failed = buildLibraryFallbackMetadata("collection", { noIndex: false, id: "majmuat-1435" });
  assert.deepEqual(failed.robots, { index: true, follow: true });
});

test("the fallback never inherits the section's canonical (/laws, /precedents)", () => {
  // A failed read of a real page: its own URL, so it is not declared a duplicate of /precedents.
  const failed = buildLibraryFallbackMetadata("collection", { noIndex: false, id: "majmuat-1435" });
  assert.deepEqual(failed.alternates, { canonical: "https://nezamy.sa/precedents/majmuat-1435" });
  // Closed / not found: an explicit null overrides the parent's.
  assert.deepEqual(buildLibraryFallbackMetadata("law", { noIndex: true }).alternates, { canonical: null });
});

/* ── buildMetadata: every other page (batch seo1, audit content M5) ─────── */
// Negative control: on the old buildMetadata (titles «عربي | English - نظامي |
// Nezamy», descriptions «عربي | English», og image 1200×630) every test below
// fails.

const og = (m: ReturnType<typeof buildMetadata>) => m.openGraph as { title?: string; url?: string; siteName?: string; images?: Array<{ width: number; height: number }> };
const tw = (m: ReturnType<typeof buildMetadata>) => m.twitter as { title?: string };

test("seo1: «<Arabic title> | نظامي», the English half and «Nezamy» dropped", () => {
  // A static page (contact/layout.tsx passes both halves).
  const contact = buildMetadata({
    titleAr: "تواصل معنا",
    titleEn: "Contact Us",
    descriptionAr: "تواصل مع فريق نظامي",
    descriptionEn: "Contact the Nezamy team",
    path: "/contact",
  });
  assert.equal(contact.title, "تواصل معنا | نظامي");
  assert.equal(contact.description, "تواصل مع فريق نظامي");
  assert.doesNotMatch(JSON.stringify([contact.title, contact.description, og(contact).title, tw(contact).title]), /Nezamy|Contact/);
  // A service page (servicePages.ts, Arabic only already).
  const labor = buildMetadata({ titleAr: "القضايا والحقوق العمالية", descriptionAr: "حقوق العامل.", path: "/services/labor" });
  assert.equal(labor.title, "القضايا والحقوق العمالية | نظامي");
  // A blog category (blog/category/[slug]/page.tsx) and a post (row.title / row.title_en).
  const cat = buildMetadata({ titleAr: "العمل — المدونة القانونية", titleEn: "Legal Blog", descriptionAr: "مقالات.", path: "/blog/category/labor" });
  assert.equal(cat.title, "العمل — المدونة القانونية | نظامي");
  const post = buildMetadata({ titleAr: "تعديلات نظام العمل 2026", titleEn: "Labor law amendments 2026", descriptionAr: "ملخص.", path: "/blog/x" });
  assert.equal(post.title, "تعديلات نظام العمل 2026 | نظامي");
});

test("seo1: og and twitter titles are the page title; og:url is the page's own; site name «نظامي»", () => {
  const m = buildMetadata({ titleAr: "الأسعار والباقات", titleEn: "Pricing & Plans", descriptionAr: "اختر الباقة.", path: "/pricing" });
  assert.equal(og(m).title, m.title);
  assert.equal(tw(m).title, m.title);
  assert.equal(og(m).url, "https://nezamy.sa/pricing");
  assert.equal(og(m).siteName, "نظامي");
  assert.deepEqual((m.alternates as { canonical?: string }).canonical, "https://nezamy.sa/pricing");
});

test("seo1: the og image keeps its real size (1200×630 since L-01), as the library and root heads say", () => {
  const m = buildMetadata({ titleAr: "من نحن", descriptionAr: "وصف", path: "/about" });
  assert.equal(og(m).images?.[0]?.width, 1200);
  assert.equal(og(m).images?.[0]?.height, 630);
});

/* ── L-01 (owner package 12-10): the owner's link-preview picture ─────── */
// Negative control: on ac25579a public/og-image.png is the old 1024×1024
// picture (482,255 bytes) and DEFAULT_OG_SIZE says 1024×1024, so both fail.

/** Width and height from a PNG's IHDR chunk (signature, length, "IHDR", then two uint32BE). */
function pngSize(buf: Buffer): { width: number; height: number } {
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "a PNG signature");
  assert.equal(buf.subarray(12, 16).toString("latin1"), "IHDR");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test("L-01: public/og-image.png is the owner's 1200×630 picture, and DEFAULT_OG_SIZE says so", () => {
  const file = readFileSync(new URL("../../public/og-image.png", import.meta.url));
  assert.deepEqual(pngSize(file), { width: 1200, height: 630 });
  assert.equal(file.length, 157_228, "the owner's file, byte for byte");
  assert.deepEqual({ ...DEFAULT_OG_SIZE }, pngSize(file));
});

test("L-01: every head that names og-image.png with a size says 1200×630", () => {
  // The root layout names the file; the home page takes it from shareMetadata (L-02).
  for (const rel of ["../app/layout.tsx", "../app/page.tsx"]) {
    const src = readFileSync(new URL(rel, import.meta.url), "utf8");
    const sized = [...src.matchAll(/og-image\.png",\s*width:\s*(\d+),\s*height:\s*(\d+)/g)];
    if (rel.endsWith("layout.tsx")) assert.ok(sized.length > 0, `${rel} names the picture with its size`);
    for (const m of sized) assert.deepEqual([m[1], m[2]], ["1200", "630"], rel);
    assert.doesNotMatch(src, /width:\s*1024|height:\s*1024/, rel);
  }
});

// Negative control: on the ends-with-only rule (bd9a84f5) the brand-word
// titles below came out «… نظامي … | نظامي» and this test failed.
test("seo1: the brand is not added when the title already names نظامي as a word", () => {
  assert.equal(pageTitle("المساعد | نظامي"), "المساعد | نظامي");
  assert.equal(pageTitle("المساعد - نظامي"), "المساعد - نظامي");
  assert.equal(pageTitle("شركاء نظامي"), "شركاء نظامي");
  assert.equal(pageTitle("مجتمع نظامي القانوني"), "مجتمع نظامي القانوني");
  assert.equal(pageTitle("نظامي ERP لمكاتب المحاماة والإدارات القانونية"), "نظامي ERP لمكاتب المحاماة والإدارات القانونية");
  assert.equal(pageTitle("نظامي Pro للمحامين ومزودي الخدمة"), "نظامي Pro للمحامين ومزودي الخدمة");
  assert.equal(pageTitle("ذكاء نظامي — أدوات الذكاء الاصطناعي القانونية"), "ذكاء نظامي — أدوات الذكاء الاصطناعي القانونية");
  assert.equal(pageTitle("الأنظمة واللوائح في مكتبة نظامي"), "الأنظمة واللوائح في مكتبة نظامي");
  assert.equal(pageTitle("(نظامي) دليل"), "(نظامي) دليل");
  assert.equal(pageTitle("  عن نظامي  "), "عن نظامي");
  assert.equal(buildMetadata({ titleAr: "شركاء نظامي", descriptionAr: "د", path: "/partners" }).title, "شركاء نظامي");
});

test("seo1: a word that only contains نظامي still gets the brand", () => {
  assert.equal(pageTitle("القضاء النظامي"), "القضاء النظامي | نظامي");
  assert.equal(pageTitle("ابدأ بنظامي"), "ابدأ بنظامي | نظامي");
  assert.equal(pageTitle("لوائح نظامية"), "لوائح نظامية | نظامي");
  assert.equal(pageTitle("تواصل معنا"), "تواصل معنا | نظامي");
});

test("seo1: noIndex still closes the page", () => {
  const m = buildMetadata({ titleAr: "المفرّغ الذكي — قريباً", descriptionAr: "غير متاح.", path: "/ai/transcriber", noIndex: true });
  assert.deepEqual(m.robots, { index: false, follow: false });
  assert.equal(m.title, "المفرّغ الذكي — قريباً | نظامي");
});
