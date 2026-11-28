/**
 * excerptBlocks — a law's public excerpt (lawPublicExcerpt.ts) as plain
 * blocks the server block can draw (batch seo1), instead of printing its
 * Markdown and HTML marks («**», «###», «<div align="center">», «| :--- |»).
 * ─────────────────────────────────────────────────────────────────────────────
 * Display only: the TEXT is exactly what lawPublicExcerpt returned — nothing
 * is added. HTML tags are removed (never rendered: the result is drawn as
 * React text), Markdown marks become structure: a heading line, a list, a
 * table (its «:---» separator row dropped; a row cut short by the excerpt's
 * length cap keeps the cells it has), **bold** runs.
 *
 * Pure: `node --test` loads it directly.
 */

export interface InlineRun {
  text: string;
  bold: boolean;
}

export type ExcerptBlock =
  | { type: "heading"; runs: InlineRun[] }
  | { type: "paragraph"; runs: InlineRun[] }
  | { type: "list"; ordered: boolean; items: InlineRun[][] }
  | { type: "table"; rows: InlineRun[][][] };

const TAG = /<\/?[a-z][^<>]*>|<!--[\s\S]*?-->/gi;
const ENTITY: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lt;": "‹", "&gt;": "›" };

/** One line without HTML tags, entities read, spaces collapsed. */
function cleanLine(line: string): string {
  return line
    .replace(TAG, " ")
    .replace(/&(?:nbsp|amp|quot|#39|lt|gt);/g, (m) => ENTITY[m] ?? " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** «نص **غامق** وعادي» → runs; every other mark (*, _, `, ~) is dropped. */
export function inlineRuns(text: string): InlineRun[] {
  const runs: InlineRun[] = [];
  const parts = String(text ?? "").split(/(\*\*|__)/);
  let bold = false;
  for (const part of parts) {
    if (part === "**" || part === "__") {
      bold = !bold;
      continue;
    }
    const plain = part.replace(/[*`~]+/g, "").replace(/(^|\s)_+|_+(\s|$)/g, "$1$2");
    if (!plain) continue;
    const last = runs[runs.length - 1];
    if (last && last.bold === bold) last.text += plain;
    else runs.push({ text: plain, bold });
  }
  // Trim the outer edges only; inner spacing between runs is kept.
  if (runs.length) {
    runs[0].text = runs[0].text.replace(/^\s+/, "");
    runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, "");
  }
  return runs.filter((r) => r.text.length > 0);
}

const isTableRow = (line: string) => /^\|.*\|?$/.test(line) && (line.match(/\|/g) ?? []).length >= 2;
const isSeparatorRow = (line: string) => /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

function tableCells(line: string): string[] {
  return line.replace(/^\|/, "").replace(/\|\s*$/, "").split("|").map((c) => c.trim());
}

/** «- بند» / «• بند» (group 1) or «1- بند» / «٣) بند» (group 2); the item's text is group 3. */
const LIST_ITEM = /^(?:([-*•+])|((?:\d+|[٠-٩]+)[.)-]))\s+(.*)$/;

/** The excerpt as blocks; empty lines and lines that held only tags or marks are dropped. */
export function excerptBlocks(excerpt: string | null | undefined): ExcerptBlock[] {
  const lines = String(excerpt ?? "").replace(/\r\n?/g, "\n").split("\n").map(cleanLine);
  const blocks: ExcerptBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line || /^[-*_]{3,}$/.test(line) || /^#+$/.test(line)) {
      i++;
      continue;
    }
    if (isTableRow(line)) {
      const rows: InlineRun[][][] = [];
      while (i < lines.length && lines[i] && (isTableRow(lines[i]) || isSeparatorRow(lines[i]))) {
        if (!isSeparatorRow(lines[i])) {
          const cells = tableCells(lines[i]).map(inlineRuns);
          if (cells.some((c) => c.length > 0)) rows.push(cells);
        }
        i++;
      }
      if (rows.length) blocks.push({ type: "table", rows });
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      const runs = inlineRuns(heading[1].replace(/\s+#+\s*$/, ""));
      if (runs.length) blocks.push({ type: "heading", runs });
      i++;
      continue;
    }
    const bullet = LIST_ITEM.exec(line);
    if (bullet) {
      const ordered = bullet[2] !== undefined;
      const items: InlineRun[][] = [];
      while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i]);
        if (!m || (m[2] !== undefined) !== ordered) break;
        // A numbered item keeps its own number («1-», «أ)»): the law's, not a renumbering.
        const runs = inlineRuns(ordered ? `${m[2]} ${m[3]}` : m[3]);
        if (runs.length) items.push(runs);
        i++;
      }
      if (items.length) blocks.push({ type: "list", ordered, items });
      continue;
    }
    const runs = inlineRuns(line.replace(/^>\s?/, ""));
    if (runs.length) blocks.push({ type: "paragraph", runs });
    i++;
  }
  return blocks;
}

/** The blocks as one plain text (a test aid: nothing of the excerpt's words is lost or added). */
export function blocksText(blocks: ExcerptBlock[]): string {
  const runText = (runs: InlineRun[]) => runs.map((r) => r.text).join("");
  return blocks
    .map((b) =>
      b.type === "table"
        ? b.rows.map((r) => r.map(runText).join(" ")).join(" ")
        : b.type === "list"
          ? b.items.map(runText).join(" ")
          : runText(b.runs),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
