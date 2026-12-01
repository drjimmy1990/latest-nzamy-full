/**
 * regulationSections.ts — library delivery 30-Nov §2.3 and the library team's
 * plan «خطة ربط اللوائح 2026-11-23» §4: regulation items that name no article
 * of the law («لائحة عامة»), and the items that name the article they
 * implement (`implements_article` + `link_basis`, preferred over position).
 *
 * INERT until the next full library reload. Nothing here runs unless the
 * parser AND the seeder are both run with `--regulation-sections`
 * (REGULATION_SECTIONS_FLAG); without the flag the parser and the seeder take
 * their old path, byte for byte (scripts/parsers/parse-laws.l21-regulation-
 * sections.test.ts compares against rows written by the code before §2.3).
 *
 * Source format (the library's marker of 2026-09-10; no file on this machine
 * holds one, so this is the format we read — recorded in the l21-regs report):
 *   <!-- REGULATION_SECTION_START -->            (an optional {JSON} after the
 *                                                  word is allowed and ignored)
 *   <!-- REGULATION {…} --> … one or more items …
 *   <!-- REGULATION_SECTION_END -->
 * and on one item: "implements_article": "17" | "17,18", "link_basis":
 * "explicit_text" | "explicit_numbering" | "parallel_documented".
 *
 * Pure: no I/O.
 */

/** The parser's and the seeder's opt-in switch (both must carry it, or the seeder refuses). */
export const REGULATION_SECTIONS_FLAG = "--regulation-sections";

/** The plan's three link bases (§2.1). Anything else is no basis. */
export const LINK_BASIS_VALUES = ["explicit_text", "explicit_numbering", "parallel_documented"] as const;
export type LinkBasis = (typeof LINK_BASIS_VALUES)[number];

/** The plan's gate (§4 step 3): an article may carry at most this many items with no link_basis. */
export const POSITIONAL_ITEMS_MAX = 5;

/** A valid link_basis, else null («guessed», "", a number …). */
export function linkBasisOf(value: unknown): LinkBasis | null {
  const v = typeof value === "string" ? value.trim() : "";
  return (LINK_BASIS_VALUES as readonly string[]).includes(v) ? (v as LinkBasis) : null;
}

const ARABIC_INDIC = /[٠-٩]/g;
const PERSIAN = /[۰-۹]/g;

/** An article-number key: Arabic-Indic digits → Latin, spaces collapsed («٢٣  مكرر» → «23 مكرر»). */
export function articleNumberKey(value: unknown): string {
  return String(value ?? "")
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(PERSIAN, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * `implements_article` → its article numbers, in the order written:
 * «17» → ["17"], «17,18» / «17، 18» → ["17","18"], 17 → ["17"]. Empty and
 * duplicate parts are dropped. Nothing is read out of a sentence: the value
 * is a list of `ARTICLE_START.number` values (plan §2.1), not text.
 */
export function implementsArticleNumbers(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  const raw = Array.isArray(value) ? value.map((v) => String(v)).join(",") : String(value);
  const out: string[] = [];
  for (const part of raw.split(/[,،;؛]/)) {
    const key = articleNumberKey(part);
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

// ── Section spans ────────────────────────────────────────────────────────────

const SECTION_TOKEN_RE = /<!--\s*REGULATION_SECTION_(START|END)\b[^\n]*?-->/g;
/** Anchors that may never sit inside a section: cutting the span would lose them. */
const STRUCTURAL_IN_SECTION_RE = /<!--\s*(?:ARTICLE_START|ARTICLE_END|CHAPTER_START|CHAPTER_END|ATTACHED_REGULATION(?:_END)?|REGULATION_PREAMBLE(?:_END)?)\b/;

export interface CutSections {
  /** The body with every well-formed section replaced by one newline. */
  body: string;
  /** Each cut section's inner text (between the two markers), in source order. */
  sections: string[];
  /** Malformed sections — left in the body as written, and gating the parse. */
  problems: string[];
}

/**
 * Cuts every `REGULATION_SECTION_START … REGULATION_SECTION_END` span out of
 * a law body. A START inside an open section, an END with no START, a START
 * never closed, or a span holding an article / chapter / attached-regulation
 * / preamble anchor is a problem: that span stays in the body untouched (it
 * parses as before) and the caller refuses the run.
 */
export function cutRegulationSections(body: string): CutSections {
  const tokens: Array<{ kind: "START" | "END"; start: number; end: number }> = [];
  SECTION_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SECTION_TOKEN_RE.exec(body)) !== null) {
    tokens.push({ kind: m[1] as "START" | "END", start: m.index, end: m.index + m[0].length });
  }
  const problems: string[] = [];
  const spans: Array<{ start: number; end: number; inner: string }> = [];
  let open: { start: number; end: number } | null = null;
  const lineOf = (offset: number) => body.slice(0, offset).split("\n").length;
  for (const t of tokens) {
    if (t.kind === "START") {
      if (open) problems.push(`REGULATION_SECTION_START at line ${lineOf(t.start)} opens inside the section opened at line ${lineOf(open.start)}`);
      open = { start: t.start, end: t.end };
      continue;
    }
    if (!open) {
      problems.push(`REGULATION_SECTION_END at line ${lineOf(t.start)} has no REGULATION_SECTION_START`);
      continue;
    }
    const inner = body.slice(open.end, t.start);
    if (STRUCTURAL_IN_SECTION_RE.test(inner)) {
      problems.push(`REGULATION_SECTION at line ${lineOf(open.start)} holds an article, chapter, attached-regulation or preamble anchor — kept as written`);
    } else {
      spans.push({ start: open.start, end: t.end, inner });
    }
    open = null;
  }
  if (open) problems.push(`REGULATION_SECTION_START at line ${lineOf(open.start)} is never closed`);
  if (problems.length) return { body, sections: [], problems };
  let out = "";
  let at = 0;
  for (const s of spans) {
    out += body.slice(at, s.start) + "\n";
    at = s.end;
  }
  out += body.slice(at);
  return { body: out, sections: spans.map((s) => s.inner), problems };
}

/** Text written inside a section before its first REGULATION anchor (a heading, say), comments and quote marks aside. */
export function textBeforeFirstItem(inner: string): string {
  const first = inner.search(/<!--\s*REGULATION\s/);
  const head = first === -1 ? inner : inner.slice(0, first);
  return head.replace(/<!--[\s\S]*?-->/g, "").replace(/^>\s*/gm, "").trim();
}

// ── implements_article precedence (plan §4 step 2) ───────────────────────────

/** The fields this module reads and writes on one parsed regulation item. */
export interface PlannedRegulation {
  ref?: string;
  regNum?: string;
  implements_article?: string;
  link_basis?: string;
  isSecondaryDisplay?: boolean;
}

/** The fields this module reads on one parsed article. */
export interface PlannedArticle<R extends PlannedRegulation = PlannedRegulation> {
  number: number | string;
  number_label?: string;
  number_text?: string;
  /** Set for an article of an ATTACHED_REGULATION block — never a target. */
  regulation_ref?: string;
  regulations: R[];
}

export interface ImplementsPlan {
  /** Items moved from their position (or from «لائحة عامة») to the article they name. */
  moved: number;
  /** Extra display rows added for an item naming two or more articles (is_secondary_display). */
  secondaryCopies: number;
  /** Items left where they were: the number is not one article of the law. */
  problems: string[];
}

function articleKeyOf(a: PlannedArticle): string {
  return articleNumberKey(a.number_label ?? a.number);
}

/**
 * Moves each item that names its article(s) in `implements_article` to that
 * article, whatever its position — from another article, or from the law's
 * «لائحة عامة» (`documentRegulations`). Matched on the law's OWN articles only
 * (never an article of an attached regulation), on the article-number key.
 *
 * Every listed number must name exactly one such article; otherwise the item
 * stays where it is and a problem names it (a number the law does not have,
 * or a number shared by two articles — the library's 111 duplicate runs).
 * An item naming «4، 2» goes to article 4, and a copy marked
 * is_secondary_display (the 2026-07-28 rule: shown in place, never counted
 * twice in the flat view) goes to article 2. Mutates the lists in place.
 */
export function applyImplementsArticle<R extends PlannedRegulation>(
  articles: PlannedArticle<R>[],
  documentRegulations: R[],
  label = "",
): ImplementsPlan {
  const byKey = new Map<string, PlannedArticle<R>[]>();
  for (const a of articles) {
    if (a.regulation_ref) continue;
    const key = articleKeyOf(a);
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), a]);
  }
  const plan: ImplementsPlan = { moved: 0, secondaryCopies: 0, problems: [] };
  const where = (r: R) => `${label}REGULATION ${JSON.stringify(r.ref ?? "")} ${JSON.stringify(r.regNum ?? "")}`;
  const moves: Array<{ reg: R; from: R[]; targets: PlannedArticle<R>[] }> = [];
  const consider = (reg: R, from: R[], origin: PlannedArticle<R> | null) => {
    if (reg.isSecondaryDisplay === true && origin === null) return;
    const numbers = implementsArticleNumbers(reg.implements_article);
    if (numbers.length === 0) return;
    const targets: PlannedArticle<R>[] = [];
    for (const n of numbers) {
      const found = byKey.get(n) ?? [];
      if (found.length !== 1) {
        plan.problems.push(
          `${where(reg)} — implements_article «${n}» ${found.length === 0 ? "is not an article of this law" : `names ${found.length} articles (shared number)`}; kept in its place`,
        );
        return;
      }
      targets.push(found[0]);
    }
    if (targets.length === 1 && targets[0] === origin) return;
    moves.push({ reg, from, targets });
  };
  for (const a of articles) for (const r of [...a.regulations]) consider(r, a.regulations, a);
  for (const r of [...documentRegulations]) consider(r, documentRegulations, null);
  for (const { reg, from, targets } of moves) {
    const at = from.indexOf(reg);
    if (at !== -1) from.splice(at, 1);
    targets[0].regulations.push(reg);
    plan.moved++;
    for (const t of targets.slice(1)) {
      t.regulations.push({ ...reg, isSecondaryDisplay: true });
      plan.secondaryCopies++;
    }
  }
  return plan;
}

/**
 * The plan's gate (§4 step 3): own articles carrying more than
 * POSITIONAL_ITEMS_MAX items with no valid link_basis — a whole instrument
 * hung on one article by position. Secondary copies are not counted.
 */
export function positionalOverloads(articles: readonly PlannedArticle[], label = ""): string[] {
  const out: string[] = [];
  for (const a of articles) {
    if (a.regulation_ref) continue;
    const n = a.regulations.filter((r) => r.isSecondaryDisplay !== true && linkBasisOf(r.link_basis) === null).length;
    if (n > POSITIONAL_ITEMS_MAX) {
      out.push(`${label}article ${a.number_text || a.number} carries ${n} regulation items with no link_basis (more than ${POSITIONAL_ITEMS_MAX})`);
    }
  }
  return out;
}

// ── Display: «لائحة عامة» and «آليات مرتبطة» ──────────────────────────────────

/**
 * A mechanism («آلية …»): the instrument's own type in the law's
 * merged_regulation_details says «آلية», or its name begins with the word
 * «آلية» / «آليات». Decides only under which heading a general group sits.
 */
export function isMechanismInstrument(name: unknown, type?: unknown): boolean {
  const t = typeof type === "string" ? type.trim() : "";
  if (t === "آلية" || t === "آليات") return true;
  const n = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  return /^آلي(?:ة|ات)(?:\s|$)/.test(n);
}

/** One entry of library.laws.merged_regulations as the reader uses it (extra keys ignored). */
export interface MergedInstrumentLinks {
  name: string;
  type?: string;
  /** Plan §2.1: the article that empowered the whole instrument, as written («المادة التاسعة والثلاثون من …»). */
  enabling_article?: string;
  /** §2.3 / plan §5.3-1: other laws the instrument also serves, by their instrument_id (the parent_law_id namespace). */
  linked_laws?: string[];
}

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/**
 * The §2.3 keys of frontmatter `merged_regulation_details` — `enabling_article`
 * and `linked_laws` — per named entry; entries with neither are left out.
 * null when none. Read by the parser only under the flag.
 */
export function mergedInstrumentLinksOf(raw: unknown): MergedInstrumentLinks[] | null {
  if (!Array.isArray(raw)) return null;
  const out: MergedInstrumentLinks[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    const name = cleanText(e.name, 300) || cleanText(e.title, 300);
    if (!name) continue;
    const enabling = cleanText(e.enabling_article, 300);
    const linkedRaw = Array.isArray(e.linked_laws) ? e.linked_laws : typeof e.linked_laws === "string" ? e.linked_laws.split(/[,،]/) : [];
    const linked = Array.from(new Set(linkedRaw.map((v) => cleanText(v, 100)).filter(Boolean))).slice(0, 20);
    if (!enabling && linked.length === 0) continue;
    out.push({ name, ...(enabling ? { enabling_article: enabling } : {}), ...(linked.length ? { linked_laws: linked } : {}) });
  }
  return out.length ? out : null;
}

/** One article_regulations row of the law with no article (article_id null), as the route reads it. */
export interface GeneralRegulationRow {
  ref?: unknown;
  reg_num?: unknown;
  sort_key?: unknown;
  text?: unknown;
  status?: unknown;
  is_secondary_display?: unknown;
}

export interface GeneralRegulationGroup<A> {
  ref: string;
  /** «آليات مرتبطة» instead of «لائحة عامة». */
  isMechanism: boolean;
  /** «صدرت بتفويض …» line, when the law's merged_regulations states it. */
  enablingArticle?: string;
  /** Rows shown (none when locked). */
  articles: A[];
  /** Rows of the group, shown or not. */
  count: number;
}

/**
 * Groups the law's general rows by `ref` (first appearance order), each group
 * sorted with `compareSortKey`. Rows with no ref, no text (`textOf` → '') or
 * marked is_secondary_display are left out. `locked`: groups keep their
 * names and counts but no row is shown.
 */
export function groupGeneralRegulations<A>(
  rows: readonly GeneralRegulationRow[] | null | undefined,
  merged: readonly unknown[] | null | undefined,
  options: {
    locked: boolean;
    textOf: (row: GeneralRegulationRow) => string;
    compareSortKey: (a: unknown, b: unknown) => number;
    toArticle: (row: GeneralRegulationRow, text: string) => A;
  },
): GeneralRegulationGroup<A>[] {
  const details = new Map<string, { type?: string; enabling?: string }>();
  for (const raw of merged ?? []) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Record<string, unknown>;
    const name = cleanText(e.name, 300);
    if (!name || details.has(name)) continue;
    details.set(name, { type: cleanText(e.type, 50) || undefined, enabling: cleanText(e.enabling_article, 300) || undefined });
  }
  const byRef = new Map<string, Array<{ row: GeneralRegulationRow; text: string }>>();
  for (const row of rows ?? []) {
    if (row.is_secondary_display === true) continue;
    const ref = cleanText(row.ref, 300);
    const text = options.textOf(row);
    if (!ref || !text) continue;
    if (!byRef.has(ref)) byRef.set(ref, []);
    byRef.get(ref)!.push({ row, text });
  }
  return Array.from(byRef.entries()).map(([ref, list]) => {
    const d = details.get(ref);
    const sorted = [...list].sort((a, b) => options.compareSortKey(a.row.sort_key, b.row.sort_key));
    return {
      ref,
      isMechanism: isMechanismInstrument(ref, d?.type),
      ...(d?.enabling ? { enablingArticle: d.enabling } : {}),
      articles: options.locked ? [] : sorted.map(({ row, text }) => options.toArticle(row, text)),
      count: sorted.length,
    };
  });
}

/** A mechanism hosted in another law's «لائحة عامة» that names this law in linked_laws. */
export interface RelatedMechanism {
  /** The instrument's name as written in the host law. */
  name: string;
  hostSlug: string;
  hostTitle: string;
}

/**
 * «آليات مرتبطة» of the law whose instrument_id is `lawKey`: every entry of
 * another law's merged_regulations that lists `lawKey` in linked_laws. A law
 * never lists itself; duplicates (same host, same name) once. Sorted by name.
 */
export function relatedMechanismsFor(
  lawKey: unknown,
  lawSlug: unknown,
  hosts: readonly unknown[] | null | undefined,
): RelatedMechanism[] {
  const key = cleanText(lawKey, 100);
  const self = cleanText(lawSlug, 200);
  if (!key) return [];
  const out = new Map<string, RelatedMechanism>();
  for (const raw of hosts ?? []) {
    if (!raw || typeof raw !== "object") continue;
    const h = raw as Record<string, unknown>;
    const slug = cleanText(h.slug, 200);
    if (!slug || slug === self) continue;
    for (const e of Array.isArray(h.merged_regulations) ? h.merged_regulations : []) {
      if (!e || typeof e !== "object") continue;
      const entry = e as Record<string, unknown>;
      const linked = Array.isArray(entry.linked_laws) ? entry.linked_laws.map((v) => cleanText(v, 100)) : [];
      const name = cleanText(entry.name, 300);
      if (!name || !linked.includes(key)) continue;
      out.set(`${slug}|${name}`, { name, hostSlug: slug, hostTitle: cleanText(h.title, 300) || slug });
    }
  }
  return Array.from(out.values()).sort((a, b) => a.name.localeCompare(b.name, "ar") || (a.hostSlug < b.hostSlug ? -1 : 1));
}
