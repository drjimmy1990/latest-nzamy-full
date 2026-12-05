/**
 * decreeSideFields — owner package 1–2 Dec, item ٩: a decree / order page
 * (/laws/orders/[slug]) no longer prints the «بطاقة التعريف» table at the top
 * of «الديباجة التمهيدية»: it repeated the side card «تفاصيل المستند», and
 * sometimes disagreed with it on the type. The useful fields that card did
 * NOT have move to it instead — exactly the owner's five, in his order:
 * تاريخ النشر، تاريخ النفاذ، عدد المواد، حالة السريان، أداة آخر تحديث.
 *
 * The side card keeps its own rows (type and issuer from the database, the
 * subscriber's number / date / official link, the section's name); nothing it
 * shows is taken from the table again, so nothing is printed twice.
 *
 * Card keys are matched exactly (after trimming), as lawCardFields.ts does:
 * «تاريخ النشر» never fills «تاريخ النفاذ». Values are never invented: a field
 * the table does not have is absent. The table comes from the preamble, which
 * the decree route sends to a subscriber only, so a visitor gets none of these.
 *
 * Pure: `node --test` loads it directly.
 */
import type { LawCardField, LawMetadataCard } from "../../lib/library/lawPreambleBlocks.ts";
import { isShownCardValue } from "../../lib/library/lawCardFields.ts";
import { httpUrlOrNull } from "./[slug]/_official-meta.ts";

export type DecreeSideFieldId = "published" | "effective" | "articles" | "status" | "lastUpdate";

export interface DecreeSideFieldSpec {
  id: DecreeSideFieldId;
  /** The side card's label. */
  label: string;
  labelEn: string;
  /** Card keys that fill it, in order of preference (exact match). */
  keys: readonly string[];
}

/** The owner's five (item ٩), in his order. */
export const DECREE_SIDE_FIELDS: readonly DecreeSideFieldSpec[] = [
  { id: "published", label: "تاريخ النشر", labelEn: "Published", keys: ["تاريخ النشر", "تاريخ النشر (هجري)", "تاريخ النشر في الجريدة الرسمية"] },
  { id: "effective", label: "تاريخ النفاذ", labelEn: "In force from", keys: ["تاريخ النفاذ", "تاريخ السريان", "تاريخ بدء النفاذ", "بدء النفاذ"] },
  { id: "articles", label: "عدد المواد", labelEn: "Articles", keys: ["عدد المواد", "عدد المواد الكلي", "عدد المواد الإجمالي"] },
  { id: "status", label: "حالة السريان", labelEn: "Status", keys: ["حالة التشريع", "حالة السريان", "حالة الوثيقة", "الحالة"] },
  {
    id: "lastUpdate",
    label: "أداة آخر تحديث",
    labelEn: "Last update",
    keys: ["أداة آخر تحديث", "آخر تحديث", "أداة إصدار آخر تحديث", "أداة آخر تعديل", "آخر تعديل", "أداة إصدار آخر تعديل"],
  },
];

export interface DecreeSideField {
  id: DecreeSideFieldId;
  label: string;
  labelEn: string;
  value: string;
}

/** The owner's five from a decree's identity card, in his order; absent ones left out. */
export function decreeSideFields(card: LawMetadataCard | null | undefined): DecreeSideField[] {
  if (!card) return [];
  const rows: LawCardField[] = [...(card.main ?? []), ...(card.more ?? [])].filter((f) => f && isShownCardValue(f.value));
  const out: DecreeSideField[] = [];
  for (const spec of DECREE_SIDE_FIELDS) {
    for (const key of spec.keys) {
      const row = rows.find((f) => f.key.trim() === key);
      if (row) {
        out.push({ id: spec.id, label: spec.label, labelEn: spec.labelEn, value: row.value.replace(/\s+/g, " ").trim() });
        break;
      }
    }
  }
  return out;
}

export type DecreeOfficialSource = { kind: "link"; href: string } | { kind: "text"; text: string };

/**
 * l26 (owner ١٠; library reply 2026-12-04 §5): the side card's official row.
 * The decree parser falls back to the file's `source` when it has no
 * official_url, so 597 orders hold an issuer's NAME there («المركز الوطني
 * للوثائق والمحفوظات», «ncar.gov.sa»); used as an href it became the broken
 * relative path /laws/orders/المركز الوطني…. Only an absolute http(s) URL
 * (httpUrlOrNull) is a link; any other value is shown as the text it is —
 * never turned into a URL. Blank or «—»: no row.
 */
export function decreeOfficialSource(value: unknown): DecreeOfficialSource | null {
  const href = httpUrlOrNull(value);
  if (href) return { kind: "link", href };
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text && text !== "—" ? { kind: "text", text } : null;
}
