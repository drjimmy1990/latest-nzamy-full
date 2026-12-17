/**
 * «مشاركة المادة» (owner package 25-Nov §2.5, batch l16, B-12) — the pure half:
 * the article's direct link, the plain text the image card carries, and the
 * line wrapping the card is drawn with.
 *
 * The card itself is drawn on a canvas in the browser (_article-share.tsx)
 * with the page's own Arabic fonts: canvas `fillText` hands each whole line to
 * the browser's text shaper, so the letters join exactly as on the page
 * (html2canvas, already installed, draws Arabic letter by letter and breaks
 * the joining — it is not used). No new dependency.
 *
 * Wrapping measures each CANDIDATE LINE whole (never the sum of word widths:
 * Arabic shaping changes widths at the joins).
 *
 * Owner v9 (16 Dec 2026, OWN15-08): the card carries a QR code that opens the
 * exact text on nezamy.sa. Its size and place are worked out here, from the
 * code's side in modules: whole pixels a module, the standard's four-module
 * quiet zone inside a white tile, and the text's last line above it.
 *
 * Pure, no imports: `node --test` loads it (_share-card.test.ts).
 */

/** The card's size: 4:5, what X, WhatsApp, LinkedIn and Instagram show uncropped. */
export const SHARE_CARD_WIDTH = 1080;
export const SHARE_CARD_HEIGHT = 1350;

/** Modules of white around the code (the standard's minimum). */
export const SHARE_QR_QUIET = 4;
/** The tile's side the code aims at, quiet zone included: over a quarter of the card's width. */
const QR_TARGET = 300;
/** Never under four pixels a module: a phone reads it off another phone's screen, where 1080px is about 7cm. */
const QR_MIN_MODULE = 4;
/** Past this side (a link of about 330 characters at level M) the code takes level L, so the tile does not eat the text. */
const QR_MAX_MODULES = 69;
/** The tile's inset from the card's edges: inside the gold frame, in line with the text. */
const QR_LEFT = 84;
const QR_BOTTOM = 66;

export interface QrSymbol {
  size: number;
  get(row: number, col: number): number | boolean;
}

/** The link's code: level M (15% repairable: a compressed screenshot), or L for a link too long for it. */
export function shareQrSymbol<T extends QrSymbol>(link: string, create: (text: string, level: "M" | "L") => T): { size: number; symbol: T; level: "M" | "L" } {
  const m = create(link, "M");
  if (m.size <= QR_MAX_MODULES) return { size: m.size, symbol: m, level: "M" };
  const l = create(link, "L");
  return { size: l.size, symbol: l, level: "L" };
}

export interface ShareCardFooter {
  /** The lowest baseline the text may use. */
  textBottom: number;
  /** Where the footer's line is drawn. */
  divider: number;
  /** The white tile and one module's side (`cell`), whole pixels; null without a code. */
  qr: { x: number; y: number; size: number; cell: number } | null;
}

/** The footer for a code `modules` wide; null (the code could not be made) → the line alone. */
export function shareCardFooter(modules: number | null): ShareCardFooter {
  if (!modules) return { textBottom: SHARE_CARD_HEIGHT - 190, divider: SHARE_CARD_HEIGHT - 150, qr: null };
  const side = modules + 2 * SHARE_QR_QUIET;
  const cell = Math.max(QR_MIN_MODULE, Math.floor(QR_TARGET / side));
  const size = side * cell;
  const y = SHARE_CARD_HEIGHT - QR_BOTTOM - size;
  return { textBottom: y - 56, divider: y - 24, qr: { x: QR_LEFT, y, size, cell } };
}

/** The article's direct link: this page, the article's own anchor (the reader scrolls to it). */
export function articleShareUrl(origin: string, pathname: string, articleId: string): string {
  const base = `${String(origin).replace(/\/+$/, "")}${String(pathname).split(/[?#]/)[0]}`;
  return articleId ? `${base}#${encodeURIComponent(articleId)}` : base;
}

/**
 * The article's text as plain lines for the card: no `<details>` history, no
 * tags, comments, Markdown marks or quote prefixes; blank runs collapsed.
 * The caller passes `stripMarks` (src/lib/text/stripMarkdownMarks) so this
 * file keeps no imports.
 */
export function shareCardText(text: string | null | undefined, stripMarks: (s: string) => string = (s) => s): string {
  const raw = String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/<details[\s\S]*?<\/details>/gi, "\n")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, "");
  return stripMarks(raw)
    .replace(/\*\*|__|`/g, "")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type Measure = (text: string) => number;

/**
 * Lines no wider than `maxWidth` (by `measure`), paragraph breaks kept as an
 * empty line. A single word wider than the line gets a line of its own.
 */
export function wrapText(text: string, maxWidth: number, measure: Measure): string[] {
  const out: string[] = [];
  const paragraphs = String(text ?? "").split("\n");
  paragraphs.forEach((para, pi) => {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      if (pi > 0 && pi < paragraphs.length - 1 && out[out.length - 1] !== "") out.push("");
      return;
    }
    let line = "";
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w;
      if (!line || measure(candidate) <= maxWidth) {
        line = candidate;
      } else {
        out.push(line);
        line = w;
      }
    }
    if (line) out.push(line);
  });
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}

/**
 * At most `maxLines` lines; when cut, the last kept line ends with «…» and is
 * shortened word by word until it fits. `truncated` says whether anything was cut.
 */
export function clampLines(lines: readonly string[], maxLines: number, maxWidth: number, measure: Measure): { lines: string[]; truncated: boolean } {
  if (maxLines <= 0) return { lines: [], truncated: lines.length > 0 };
  if (lines.length <= maxLines) return { lines: [...lines], truncated: false };
  const kept = lines.slice(0, maxLines);
  // Never end on an empty paragraph line.
  while (kept.length > 1 && kept[kept.length - 1] === "") kept.pop();
  let last = kept[kept.length - 1];
  let words = last.split(" ");
  while (words.length > 1 && measure(`${words.join(" ")} …`) > maxWidth) words = words.slice(0, -1);
  last = `${words.join(" ")} …`;
  kept[kept.length - 1] = last;
  return { lines: kept, truncated: true };
}

/** The download's file name: «نظامي-<law>-<article>.png», safe on every system. */
export function shareCardFileName(lawName: string, articleLabel: string): string {
  const part = (s: string) =>
    String(s ?? "")
      .replace(/\p{Cc}/gu, " ")
      .replace(/[\\/:*?"<>|#%&{}$!'@+`=]/g, " ")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60);
  return ["نظامي", part(lawName), part(articleLabel)].filter(Boolean).join("-") + ".png";
}
