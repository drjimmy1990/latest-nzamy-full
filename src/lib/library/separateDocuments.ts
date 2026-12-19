/**
 * Owner v10 (R29 Q5, 19 Dec 2026): «يفتح اسم كل وثيقة من السبع في قائمة نظامها
 * الوثيقة المستقلة مباشرة». Seven documents that a law's own list names
 * («يشتمل على: …») are not stored inside the law: each is a file of its own in
 * the library. Their name opens that file.
 *
 * The pairs live here and not in library.laws, because the owner's loader
 * writes those rows again on every load. A pair is a link only when the file is
 * in the library now (separateDocumentsServer.ts); otherwise the name stays the
 * plain text it was. Nothing of the file is sent with the link: it opens the
 * ordinary law page, with its ordinary lock.
 *
 * Pure: `node --test src/lib/library/separateDocuments.test.ts`.
 */
import { mergedTitleCore } from "./mergedSearch.ts";

export interface SeparateDocument {
  /** The name in the law's list. */
  name: string;
  /** The file's own address: /laws/<slug>. */
  slug: string;
}

const BY_LAW: Readonly<Record<string, readonly SeparateDocument[]>> = {
  "real-estate-brokerage-law": [
    { name: "اللائحة التنظيمية للمزادات العقارية", slug: "real-estate-auctions-regulation" },
    { name: "اللائحة التنظيمية للاستشارات والتحليلات العقارية", slug: "real-estate-consultancy-analysis-regulation" },
  ],
  "real-estate-contributions-law": [
    { name: "الضوابط المنظمة لتأهيل وتصنيف ممارسي نشاط المساهمات العقارية", slug: "controls-q-m-4-2024-t-1445-08-25-law-07-12289" },
    { name: "تعليمات طرح شهادات المساهمات العقارية", slug: "instructions-3-6-2024-1445-07-05" },
    { name: "ضوابط حساب الضمان للمساهمات العقارية", slug: "decision-q-m-2-2024-t-1445-07-18-law-07-12256" },
  ],
  "personal-data-protection-law": [
    { name: "لائحة نقل البيانات الشخصية خارج المملكة", slug: "regulation-1517-1445-08-19" },
  ],
  "nazaha-anti-corruption-commission-law": [
    { name: "الترتيبات التنظيمية والهيكلية المتصلة بمكافحة الفساد المالي والإداري", slug: "financial-administrative-corruption-control-restructuring-1441" },
  ],
};

export const SEPARATE_DOCUMENT_SLUGS: readonly string[] = Object.values(BY_LAW).flat().map((d) => d.slug);

/** Does this law's list name any of the seven? (No read is made for a law that does not.) */
export function namesSeparateDocuments(lawSlug: unknown): boolean {
  return typeof lawSlug === "string" && Object.hasOwn(BY_LAW, lawSlug);
}

/** The documents of this law's list whose own file is in the library (`inLibrary` holds its slug). */
export function separateDocumentsOf(lawSlug: unknown, inLibrary: { has(slug: string): boolean }): SeparateDocument[] {
  return namesSeparateDocuments(lawSlug) ? BY_LAW[lawSlug as string].filter((d) => inLibrary.has(d.slug)) : [];
}

/**
 * The document a name is, or null. The whole name, as mergedSelection compares
 * one document's two spellings: tashkeel, a year or a bracket with a number may
 * differ; a shorter or a sibling name is never the same document.
 */
export function separateDocumentNamed(docs: readonly SeparateDocument[], name: string): SeparateDocument | null {
  const core = mergedTitleCore(name);
  return (core && docs.find((d) => mergedTitleCore(d.name) === core)) || null;
}

/** The {name, slug} pairs of an API answer, as a whitelist. */
export function readSeparateDocuments(raw: unknown): SeparateDocument[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    const name = typeof r?.name === "string" ? r.name.trim() : "";
    return name && typeof r.slug === "string" && /^[a-z0-9-]+$/.test(r.slug) ? [{ name, slug: r.slug as string }] : [];
  });
}
