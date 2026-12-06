/**
 * _related-laws.ts — l26 (owner 4 Dec, task 10 part A): the law page's
 * «تشريعات مرتبطة (N)» list, read from the law API's `relatedLegislation`
 * (src/app/api/library/laws/[slug]/_related-legislation.ts) and grouped for
 * the popup (_related-laws-modal.tsx).
 *
 * The page's law mapping is a whitelist: this is the one place the payload is
 * read, field by field — anything else in a row is dropped, a row without a
 * slug or with an unknown relation is no row, a slug appears once.
 *
 * Pure: `node --test` runs related-legislation.test.ts.
 */
import { lawStatusForDetail } from "../law-status.ts";
import type { RelatedLegislationItem, RelatedLegislationRelation } from "../data.ts";

/** The popup's order: the law's own sub-legislation, then the owner's links. */
export const RELATED_RELATION_ORDER: readonly RelatedLegislationRelation[] = ["child", "related", "affects", "repeals"];

/** Each group's heading. Directional: `affects` / `repeals` say what THIS law did to the listed one. */
export const RELATED_RELATION_LABELS: Readonly<Record<RelatedLegislationRelation, { ar: string; en: string }>> = {
  child: { ar: "تشريعات فرعية", en: "Sub-legislation" },
  related: { ar: "تشريعات ذات صلة", en: "Related legislation" },
  affects: { ar: "تشريعات تتأثر بهذا التشريع", en: "Legislation this one affects" },
  repeals: { ar: "تشريعات ألغاها هذا التشريع", en: "Legislation this one repealed" },
};

const RELATIONS = new Set<string>(RELATED_RELATION_ORDER);

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** The law API's `relatedLegislation`, as a whitelist. */
export function readRelatedLegislation(raw: unknown): RelatedLegislationItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RelatedLegislationItem[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const slug = str(r.slug);
    const relation = str(r.relation);
    if (!slug || !RELATIONS.has(relation) || seen.has(slug)) continue;
    seen.add(slug);
    out.push({
      slug,
      title: str(r.title) || slug,
      type: str(r.type),
      status: lawStatusForDetail(r.status),
      relation: relation as RelatedLegislationRelation,
    });
  }
  return out;
}

export interface RelatedLawGroup {
  relation: RelatedLegislationRelation;
  labelAr: string;
  labelEn: string;
  items: RelatedLegislationItem[];
}

/** The popup's groups, in RELATED_RELATION_ORDER; an empty group is left out. */
export function relatedLawGroups(items: readonly RelatedLegislationItem[]): RelatedLawGroup[] {
  return RELATED_RELATION_ORDER.map((relation) => ({
    relation,
    labelAr: RELATED_RELATION_LABELS[relation].ar,
    labelEn: RELATED_RELATION_LABELS[relation].en,
    items: items.filter((i) => i.relation === relation),
  })).filter((g) => g.items.length > 0);
}

/**
 * l27 (owner 6 Dec §٦.٢, screenshot 06): the groups are named only when there
 * are two kinds or more. One group under the popup's title «تشريعات مرتبطة (N)»
 * would only repeat the same list under another name («تشريعات فرعية (N)»).
 */
export function relatedGroupsHeaded(groups: readonly RelatedLawGroup[]): boolean {
  return groups.length > 1;
}

/** The header button: «تشريعات مرتبطة (N)» — and the popup's title, word for word. */
export function relatedLawsButtonLabel(count: number, isRTL: boolean): string {
  return isRTL ? `تشريعات مرتبطة (${count})` : `Related legislation (${count})`;
}
