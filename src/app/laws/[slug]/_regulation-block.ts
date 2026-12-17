/**
 * _regulation-block.ts — one merged regulation item as a thing the reader can
 * copy, draft, have explained and share (owner v9, 16 Dec 2026, OWN15-07 ب:
 * «نسخ · أضف للمسودة · اشرح لي · مشاركة» on EVERY subordinate block, not only
 * on the container). A block is one article_regulations row: a box under its
 * law article in «عرض الكل» and a card in the «التشريعات الفرعية» tab — the
 * same block, the same id (regulationItemId), the same link.
 *
 * It is named by its own number and its own regulation («المادة 4 من اللائحة
 * التنفيذية لنظام العمل»), never by the law article it hangs from.
 *
 * Pure: `node --test` runs _regulation-block.test.ts.
 */
import type { CartEntry } from "@/components/laws/DraftDrawer";
import { regulationNameOf } from "../../../lib/library/regulationName.ts";
import { lawBaseTitle } from "./_citation.ts";
import { spokenArticle } from "./_explain-greeting.ts";
import { regulationRowsWithText, type RegulationItems, type RegulationItemView } from "./_regulation-items.ts";

export interface RegulationBlockView {
  /** The box's DOM id and link anchor (regulationItemId); also its key in the draft. */
  id: string;
  /** The law article it hangs from. */
  articleId: string;
  /** article_regulations.id: the server reads the block's text by it for «اشرح لي»; null on an older answer. */
  regulationId: string | null;
  regNum: string | null;
  /** The regulation's name. */
  name: string;
  /** «المادة 4», or "" when the row has no number. */
  place: string;
  /** «المادة 4 من اللائحة …», or the regulation's name alone. */
  title: string;
  text: string;
  repealed: boolean;
}

interface BlockRow {
  id?: string | null;
  regNum?: string | null;
  text?: string | null;
}

/** «اللائحة التنفيذية لنظام العمل»: for a row whose ref names no regulation, or says only «لائحة تنفيذية». */
function executiveRegulationOf(lawName: string): string {
  const base = lawBaseTitle(lawName);
  if (!/\p{Script=Arabic}/u.test(base)) return "اللائحة التنفيذية";
  return `اللائحة التنفيذية ${base.startsWith("ال") ? `لل${base.slice(2)}` : `ل${base}`}`;
}

function blockName(label: string, lawName: string): string {
  const name = regulationNameOf(label) || label.replace(/\s+/g, " ").trim();
  // A bare ordinal or «المادة الخامسة» is a place, not a name.
  const nameless = !name || spokenArticle(name) !== name || /^المادة(?:\s|$)/u.test(name);
  return nameless || /^(?:ال)?لائحة (?:ال)?تنفيذية:?$/u.test(name) ? executiveRegulationOf(lawName) : name;
}

function blockPlace(regNum: string | null): string {
  if (!regNum) return "";
  return /^[0-9٠-٩]/.test(regNum) ? `المادة ${regNum}` : spokenArticle(regNum);
}

export function regulationBlock(item: Pick<RegulationItemView, "id" | "articleId" | "label" | "repealed">, row: BlockRow, lawName: string): RegulationBlockView {
  const regNum = String(row.regNum ?? "").replace(/\s+/g, " ").trim() || null;
  const name = blockName(item.label, lawName);
  const place = blockPlace(regNum);
  return {
    id: item.id,
    articleId: item.articleId,
    regulationId: row.id ?? null,
    regNum,
    name,
    place,
    title: place ? `${place} من ${name}` : name,
    text: String(row.text ?? ""),
    repealed: item.repealed,
  };
}

const namePlain = (s: string) => s.replace(/[*_#>`]/g, "").replace(/\s+/g, " ").trim().replace(/[:：.\s]+$/u, "");

/**
 * The block's text as it is shown under the regulation's name: without its own
 * first line when that line is only the name again (two thirds of the merged
 * rows start so; owner v9, OWN15-07 أ: no title twice in a block). Display and
 * the share image only — «نسخ» and the draft keep the stored text.
 */
export function textUnderName(text: string, name: string): string {
  const m = /^\s*([^\n]+)\n\s*(?=\S)/.exec(text);
  return m && name && namePlain(m[1]) === namePlain(name) ? text.slice(m[0].length) : text;
}

/** flat card → its block: the same block its box in «عرض الكل» is, so both act and link alike. */
export function regulationBlocksByCard(
  items: Pick<RegulationItems, "itemIdByCard" | "articleIdByItemId" | "byArticle">,
  articles: ReadonlyArray<{ id: string; regulations?: ReadonlyArray<BlockRow> }>,
  lawName: string,
): Map<string, RegulationBlockView> {
  const rows = new Map(articles.map((a) => [a.id, regulationRowsWithText(a.regulations)]));
  const out = new Map<string, RegulationBlockView>();
  for (const [card, itemId] of items.itemIdByCard) {
    const articleId = items.articleIdByItemId.get(itemId) ?? "";
    const item = items.byArticle.get(articleId)?.find((v) => v.id === itemId);
    const row = item && rows.get(articleId)?.[item.index];
    if (item && row) out.set(card, regulationBlock(item, row, lawName));
  }
  return out;
}

/**
 * The block's own entry in the draft: cited by its regulation («المادة 4 من
 * اللائحة التنفيذية لنظام العمل»), linked to the law page it is merged in.
 * draftCartStore.entryToItem gives it its own key on the server.
 */
export function regulationBlockDraftEntry(block: RegulationBlockView, law: { title: string; slug: string }): CartEntry {
  return {
    articleId: block.id,
    articleNum: block.place || block.name,
    articleTitle: block.place || block.name,
    articleText: block.text,
    lawName: block.place ? block.name : law.title,
    lawSlug: law.slug,
    isArticleAdded: true,
    isExecRegAdded: false,
    principles: [],
    precedents: [],
  };
}

/**
 * The request «اشرح لي» sends for a block. Not worded «المادة 4 من …»: the
 * server reads that as a reference and fetches article 4 of a law by that name
 * (questionRefs.ts); the block itself goes with the request by its id.
 */
export function regulationExplainRequest(block: RegulationBlockView, isRTL: boolean): string {
  if (!isRTL) return `Explain ${block.regNum ? `item ${block.regNum} of ` : ""}«${block.name}» in plain language, with what follows from it.`;
  return `اشرح لي ${block.regNum ? `النص رقم ${block.regNum} من` : "نص"} «${block.name}» بلغة واضحة، مع بيان ما يترتب عليه.`;
}

/** The law article a block id belongs to (`regitem-<article>-<n>`), or null. */
export function regulationItemOwner(id: string): string | null {
  return /^regitem-(.+)-\d+$/.exec(id)?.[1] ?? null;
}

/**
 * Where a link's #hash lands, first that is on the page: the anchor itself,
 * else — a block this reader does not see (locked, or another view) — its
 * law article.
 */
export function arrivalAnchorIds(hash: string): string[] {
  const owner = regulationItemOwner(hash);
  return [hash, ...(owner ? [owner] : [])].filter(Boolean);
}

/**
 * article id → its blocks that are in the draft, as one string: a primitive
 * prop, so only the card whose blocks changed re-renders (A-72).
 */
export function regulationBlockKeys(cart: ReadonlyArray<{ articleId: string }>): Map<string, string> {
  const out = new Map<string, string>();
  for (const { articleId } of cart) {
    const owner = regulationItemOwner(articleId);
    if (owner) out.set(owner, [out.get(owner), articleId].filter(Boolean).join("\n"));
  }
  return out;
}
