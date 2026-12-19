/**
 * _regulation-items.ts — l26 (owner 4 Dec, task 10 part B; library note 03
 * «طلب عرض اللوائح», first example نظام السياحة): the regulation articles
 * under each law article in «عرض الكل».
 *
 *   3. Each regulation item (one article_regulations row) is its own box with
 *      its own id (regulationItemId), under the law article it hangs from.
 *   4. Each instrument has one colour, from its key — the flat view's
 *      `regulationInstruments[i].ref`, the same key `selectedRegName` holds
 *      (the owner's `instrument`). Never the per-article `ref`: a guest gets
 *      that one cleaned of decree numbers (owner ٤٢٤), so it is not stable.
 *      The colour is the key's hash slot — the same on every page — moved to
 *      the next free slot only when another instrument of the same law holds
 *      it, so two instruments of one law never share a colour (up to
 *      REGULATION_COLORS.length of them). Literal classes, light and dark,
 *      none of the grays globals.css remaps in dark mode.
 *   2. Choosing one regulation keeps only its items, and only the law articles
 *      that carry it (regulationItemsForFilter); the index lists only its
 *      group (regulationIndexGroups).
 *   1. Each item knows its card in the flat view, so the sub-legislation index
 *      (whose entries point at cards) can jump to the box and mark it.
 *
 * The paywall is the server's: a locked law article has no rows, so it has no
 * items and is never inferred to carry an instrument; no text is read here.
 *
 * Pure: `node --test` runs _regulation-items.test.ts.
 */
import { regulationCardId, rowInstrumentIndex } from "./_reader-anchors.ts";
import type { RegulationOption } from "./_regulation-options.ts";

/** DOM id of one regulation item's box in «عرض الكل» (never a card's `regview-` or an article id). */
export function regulationItemId(articleId: string, index: number): string {
  return `regitem-${articleId}-${index}`;
}

export interface RegulationColor {
  name: string;
  /** The box's inline-start stripe. */
  stripe: { light: string; dark: string };
  /** The dot beside the name (chips, index groups). */
  dot: { light: string; dark: string };
  /** The instrument's name in the box. */
  text: { light: string; dark: string };
}

/**
 * Ten hues, every class written out (Tailwind builds only what it reads).
 * Not gray/slate/zinc (remapped in dark mode), not emerald or sky-50/100
 * (remapped too), not red / amber (the reader's repealed / amended / active
 * marks).
 */
export const REGULATION_COLORS: readonly RegulationColor[] = [
  { name: "sky", stripe: { light: "border-s-sky-500", dark: "border-s-sky-400" }, dot: { light: "bg-sky-500", dark: "bg-sky-400" }, text: { light: "text-sky-700", dark: "text-sky-300" } },
  { name: "orange", stripe: { light: "border-s-orange-500", dark: "border-s-orange-400" }, dot: { light: "bg-orange-500", dark: "bg-orange-400" }, text: { light: "text-orange-700", dark: "text-orange-300" } },
  { name: "violet", stripe: { light: "border-s-violet-500", dark: "border-s-violet-400" }, dot: { light: "bg-violet-500", dark: "bg-violet-400" }, text: { light: "text-violet-700", dark: "text-violet-300" } },
  { name: "teal", stripe: { light: "border-s-teal-500", dark: "border-s-teal-400" }, dot: { light: "bg-teal-500", dark: "bg-teal-400" }, text: { light: "text-teal-700", dark: "text-teal-300" } },
  { name: "rose", stripe: { light: "border-s-rose-500", dark: "border-s-rose-400" }, dot: { light: "bg-rose-500", dark: "bg-rose-400" }, text: { light: "text-rose-700", dark: "text-rose-300" } },
  { name: "lime", stripe: { light: "border-s-lime-500", dark: "border-s-lime-400" }, dot: { light: "bg-lime-500", dark: "bg-lime-400" }, text: { light: "text-lime-700", dark: "text-lime-300" } },
  { name: "indigo", stripe: { light: "border-s-indigo-500", dark: "border-s-indigo-400" }, dot: { light: "bg-indigo-500", dark: "bg-indigo-400" }, text: { light: "text-indigo-700", dark: "text-indigo-300" } },
  { name: "fuchsia", stripe: { light: "border-s-fuchsia-500", dark: "border-s-fuchsia-400" }, dot: { light: "bg-fuchsia-500", dark: "bg-fuchsia-400" }, text: { light: "text-fuchsia-700", dark: "text-fuchsia-300" } },
  { name: "cyan", stripe: { light: "border-s-cyan-500", dark: "border-s-cyan-400" }, dot: { light: "bg-cyan-500", dark: "bg-cyan-400" }, text: { light: "text-cyan-700", dark: "text-cyan-300" } },
  { name: "pink", stripe: { light: "border-s-pink-500", dark: "border-s-pink-400" }, dot: { light: "bg-pink-500", dark: "bg-pink-400" }, text: { light: "text-pink-700", dark: "text-pink-300" } },
];

/** No instrument known (an older answer): a neutral stripe, still in both modes. */
const NEUTRAL = {
  stripe: { light: "border-s-stone-400", dark: "border-s-white/30" },
  dot: { light: "bg-stone-400", dark: "bg-white/40" },
  text: { light: "text-stone-600", dark: "text-zinc-300" },
};

/** FNV-1a over the key's UTF-16 units: the same number on every page, every viewer. */
export function instrumentKeyHash(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * key → colour slot for one law's instruments. Each key wants its hash slot;
 * keys are settled in a fixed order (by that slot, then the key), so the
 * result does not depend on the order given, and a key that loses its slot
 * takes the next free one. Past REGULATION_COLORS.length keys, slots repeat.
 */
export function regulationColorSlots(keys: Iterable<string>): Map<string, number> {
  const n = REGULATION_COLORS.length;
  const unique = Array.from(new Set(Array.from(keys).filter((k) => typeof k === "string" && k !== "")));
  const wanted = new Map(unique.map((k) => [k, instrumentKeyHash(k) % n] as const));
  const order = [...unique].sort((a, b) => wanted.get(a)! - wanted.get(b)! || (a < b ? -1 : a > b ? 1 : 0));
  const taken = new Set<number>();
  const out = new Map<string, number>();
  for (const key of order) {
    let slot = wanted.get(key)!;
    if (taken.size < n) {
      while (taken.has(slot)) slot = (slot + 1) % n;
      taken.add(slot);
    }
    out.set(key, slot);
  }
  return out;
}

/** The classes for a slot in this mode; neutral when the instrument is unknown. */
export function regulationColorClasses(slot: number | null | undefined, isDark: boolean): { stripe: string; dot: string; text: string } {
  const c = typeof slot === "number" && slot >= 0 ? REGULATION_COLORS[slot % REGULATION_COLORS.length] : NEUTRAL;
  const mode = isDark ? "dark" : "light";
  return { stripe: c.stripe[mode], dot: c.dot[mode], text: c.text[mode] };
}

interface InstrumentLike {
  ref: string;
  label?: string;
  articles: ReadonlyArray<{ regNum: string | null; text: string }>;
}

interface RowLike {
  ref?: string | null;
  regNum?: string | null;
  text?: string | null;
  status?: string;
  isSecondaryDisplay?: boolean;
  instrumentIndex?: number | null;
}

interface ArticleLike {
  id: string;
  regulations?: ReadonlyArray<RowLike>;
}

/** The rows that are boxes: those with text, in the order sent (getMergedReg's rule, #26). */
export function regulationRowsWithText<T extends { text?: string | null }>(rows: ReadonlyArray<T> | undefined | null): T[] {
  return (rows ?? []).filter((r) => (r.text || "").trim());
}

export interface MergedRegulation {
  /** The rows' distinct names, joined with «، ». */
  ref: string;
  /** The rows' texts, joined by a blank line. */
  text: string;
  /** «ملغاة» only when EVERY merged row is repealed (owner 6-Nov #5/#16). */
  repealed: boolean;
  /** The citation's fallback number: the first row shown (no filter: the article's first row, as before). */
  regNum: string | null;
}

/**
 * The regulation section's merge (the article card's getMergedReg) over the
 * rows SHOWN: without `items`, every row with text, exactly as before; with
 * the items the page hands a card, only theirs. l26 fix round 1: under a
 * «عرض الكل» filter the section's copy, «أضف للمسودة», subtitle and «ملغاة»
 * must not carry the regulations the filter hid. null = nothing to show.
 */
export function mergedRegulationOf(
  regulations: ReadonlyArray<RowLike> | undefined | null,
  items?: ReadonlyArray<{ index: number }> | null,
): MergedRegulation | null {
  const rows = regulationRowsWithText(regulations);
  const shown = items ? items.map((i) => rows[i.index]).filter((r): r is RowLike => r !== undefined) : rows;
  if (shown.length === 0) return null;
  const distinctRefs = Array.from(new Set(shown.map((r) => r.ref || "").filter(Boolean)));
  return {
    ref: distinctRefs.join("، "),
    text: shown.map((r) => String(r.text ?? "")).join("\n\n"),
    repealed: shown.every((r) => r.status === "repealed"),
    // Narrowed by a filter: its first row; else the article's first row, as before.
    regNum: (shown.length < rows.length ? shown[0]?.regNum : regulations?.[0]?.regNum) ?? null,
  };
}

export interface RegulationItemView {
  id: string;
  articleId: string;
  /** Its row among regulationRowsWithText(article.regulations). */
  index: number;
  /** The instrument key (regulationInstruments[i].ref); null when not known. */
  instrument: string | null;
  /** The instrument's name for this viewer (its label), else the row's own name. */
  label: string;
  /** Colour slot (regulationColorSlots); null when the instrument is not known. */
  slot: number | null;
  /** The same row's card in the flat view; null when none. */
  card: string | null;
  repealed: boolean;
}

export interface RegulationItems {
  /** law article id → its items, in order. Only articles with items. */
  byArticle: Map<string, RegulationItemView[]>;
  articleIdByItemId: Map<string, string>;
  /** flat card → the box of the row it shows (the primary row, not a duplicate). */
  itemIdByCard: Map<string, string>;
  cardByItemId: Map<string, string>;
  /** instrument key → colour slot, for this law. */
  slots: Map<string, number>;
}

/** Every item of the law, its instrument, colour and card. */
export function buildRegulationItems(
  instruments: ReadonlyArray<InstrumentLike>,
  articles: ReadonlyArray<ArticleLike>,
): RegulationItems {
  const slots = regulationColorSlots(instruments.map((i) => i.ref));
  const key = (ii: number, regNum: unknown, text: unknown) =>
    `${ii}\u0000${regNum == null ? "" : String(regNum)}\u0000${String(text ?? "")}`;
  // Every card of the flat view by (instrument, number, text), in order.
  const cardsByKey = new Map<string, string[]>();
  instruments.forEach((inst, ii) => {
    inst.articles.forEach((row, ai) => {
      const k = key(ii, row.regNum, row.text);
      cardsByKey.set(k, [...(cardsByKey.get(k) ?? []), regulationCardId(ii, ai)]);
    });
  });

  const byArticle = new Map<string, RegulationItemView[]>();
  const articleIdByItemId = new Map<string, string>();
  const itemIdByCard = new Map<string, string>();
  const cardByItemId = new Map<string, string>();
  const used = new Set<string>();
  const secondary: Array<[RegulationItemView, string]> = [];

  for (const article of articles) {
    const rows = regulationRowsWithText(article.regulations);
    if (rows.length === 0) continue;
    const views = rows.map((row, index): RegulationItemView => {
      const ii = rowInstrumentIndex(row, instruments);
      const inst = ii >= 0 ? instruments[ii] : undefined;
      const id = regulationItemId(article.id, index);
      const view: RegulationItemView = {
        id,
        articleId: article.id,
        index,
        instrument: inst ? inst.ref : null,
        label: ((inst?.label || inst?.ref || row.ref || "") as string).trim(),
        slot: inst ? slots.get(inst.ref) ?? null : null,
        card: null,
        repealed: row.status === "repealed",
      };
      articleIdByItemId.set(id, article.id);
      if (inst) {
        const cards = cardsByKey.get(key(ii, row.regNum, row.text)) ?? [];
        if (row.isSecondaryDisplay === true) {
          view.card = cards[0] ?? null;
          if (view.card) secondary.push([view, view.card]);
        } else {
          // A primary row takes the first card no other primary row took.
          const card = cards.find((c) => !used.has(c)) ?? cards[0] ?? null;
          view.card = card;
          if (card && !used.has(card)) {
            used.add(card);
            itemIdByCard.set(card, id);
          }
        }
        if (view.card) cardByItemId.set(id, view.card);
      }
      return view;
    });
    byArticle.set(article.id, views);
  }
  // A card no primary row named (rare): its duplicate's box stands in.
  for (const [view, card] of secondary) if (!itemIdByCard.has(card)) itemIdByCard.set(card, view.id);

  return { byArticle, articleIdByItemId, itemIdByCard, cardByItemId, slots };
}

/**
 * The items shown for a chosen instrument: «الكل» (null) is the same map;
 * otherwise only that instrument's items, and only the articles that have one.
 */
export function regulationItemsForFilter(items: RegulationItems, instrument: string | null): Map<string, RegulationItemView[]> {
  if (instrument === null) return items.byArticle;
  const out = new Map<string, RegulationItemView[]>();
  for (const [articleId, views] of items.byArticle) {
    const kept = views.filter((v) => v.instrument === instrument);
    if (kept.length > 0) out.set(articleId, kept);
  }
  return out;
}

/** `selected` when it is one of this law's instrument keys (a filter); else null (nothing filtered). */
export function instrumentFilterKey(selected: string | null, instruments: ReadonlyArray<{ ref: string }>): string | null {
  return selected !== null && instruments.some((i) => i.ref === selected) ? selected : null;
}

export interface RegulationIndexGroupView {
  name: string;
  /** The instrument key; null for a group whose every entry is locked. */
  instrument: string | null;
  slot: number | null;
  entries: Array<{ label: string; locked: boolean; card: [number, number] | null }>;
}

/**
 * The sub-legislation index (law.regulationIndex) with each group's
 * instrument and colour — every group, or only the chosen instrument's.
 */
export function regulationIndexGroups(
  index: ReadonlyArray<{ name: string; entries: Array<{ label: string; locked: boolean; card: [number, number] | null }> }>,
  instruments: ReadonlyArray<{ ref: string }>,
  selected: string | null,
  slots: ReadonlyMap<string, number>,
): RegulationIndexGroupView[] {
  const out: RegulationIndexGroupView[] = [];
  for (const group of index) {
    const card = group.entries.find((e) => e.card != null)?.card ?? null;
    const instrument = card ? instruments[card[0]]?.ref ?? null : null;
    if (selected !== null && instrument !== selected) continue;
    out.push({ name: group.name, instrument, slot: instrument ? slots.get(instrument) ?? null : null, entries: group.entries });
  }
  return out;
}

/** The chooser's entries: the regulations merged into this file (and the locked ones), and the names in its list that are separate files — never a linked file. */
export function regulationFilterOptions(options: readonly RegulationOption[]): RegulationOption[] {
  return options.filter((o) => o.kind !== "linked");
}

/**
 * l27 (owner 6 Dec §٦.١, screenshot 07): the sub-legislation chooser shows
 * under the «التشريعات الفرعية» tab only — never in «عرض الكل», «النظام فقط»
 * or the appendices — and lists the regulations merged into this file (and
 * the locked ones). The separate files linked to the law are not chips any
 * more: they are in the header's «تشريعات مرتبطة (N)» (§٦.٢). null = no row:
 * another tab, or fewer than two entries (nothing to choose between). Owner v10
 * (R29 Q5, 19 Dec 2026): a name in the law's own list that is a separate file is
 * an entry, and one is enough — it is a link, not a choice.
 */
export function subLegislationBarOptions(viewMode: string, options: readonly RegulationOption[]): RegulationOption[] | null {
  if (viewMode !== "regulation") return null;
  const entries = regulationFilterOptions(options);
  return entries.length >= 2 || entries.some((o) => o.kind === "separate") ? entries : null;
}
