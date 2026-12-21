/**
 * sectionDocument.ts — a long result in a fixed order of sections (OP-3 «الدراسة القانونية»; made for
 * OP-4 too). The tool's own module turns its stored output into sections; the screen, the copied text and
 * the Word file are all drawn from them, so they cannot differ.
 *
 * Pure: `node --test` reads it.
 */
import type { DocBlock } from "../docx/ooxml.ts";
import { stripCitationMarkers } from "./citationMarkers.ts";

export const JUDICIAL_NONE_AR = "لا تطبيق قضائي مثبت في المكتبة — لا يُدّعى اجتهاد.";
export const NOT_VERIFIED_AR = "غير متحقق منه";

export type SectionItem =
  | { kind: "heading"; text: string }
  | { kind: "text"; text: string; label?: string }
  /** The library's own words in « », then their source: only what the workflow matched to the text it was sent.
   *  `source` is the title written beside it off the screen, where no marker is left. */
  | { kind: "quote"; text: string; source?: string }
  | { kind: "list"; items: string[]; label?: string }
  | { kind: "table"; head: readonly string[]; rows: string[][] }
  | { kind: "judicial"; text: string; source?: string }
  /** The library does not back this part; each one keeps the document «تحتاج استيفاء». */
  | { kind: "unverified"; text: string };

export interface DocSection {
  id: string;
  title: string;
  items: SectionItem[];
  /** The user may leave it out of his copy, with a reason. */
  removable: boolean;
}

/** A section that is not in the document, and why. */
export interface DroppedSection { title: string; why: string }

const ORDINALS = ["أولاً", "ثانياً", "ثالثاً", "رابعاً", "خامساً", "سادساً", "سابعاً", "ثامناً", "تاسعاً", "عاشراً", "حادي عشر", "ثاني عشر"];
export const sectionHeading = (i: number, title: string): string => (ORDINALS[i] ? `${ORDINALS[i]}: ${title}` : title);

export const unverifiedItems = (sections: readonly DocSection[]): number =>
  sections.reduce((n, s) => n + s.items.filter((it) => it.kind === "unverified").length, 0);

const plain = (s: string) => stripCitationMarkers(s).trim();
const paras = (s: string): DocBlock[] => plain(s).split(/\n+/).map((t) => t.trim()).filter(Boolean).map((text) => ({ kind: "para", text }));

function itemBlocks(it: SectionItem): DocBlock[] {
  switch (it.kind) {
    case "heading": return [{ kind: "heading", text: plain(it.text) }];
    case "text": return paras(it.label ? `${it.label}: ${it.text}` : it.text);
    case "list": return [...(it.label ? paras(`${it.label}:`) : []), { kind: "list", items: it.items.map(plain), ordered: false }];
    case "table": return [{ kind: "table", header: [...it.head], rows: it.rows.map((r) => r.map(plain)) }];
    case "unverified": return paras(it.text);
    default: return paras(it.source ? `${plain(it.text)} — ${it.source}` : it.text);
  }
}

/** The Word file: no source markers, what was left out said at the end with its reason. */
export function sectionBlocks(title: string, sections: readonly DocSection[], dropped: readonly DroppedSection[]): DocBlock[] {
  return [
    { kind: "title", text: title },
    ...sections.flatMap((s, i): DocBlock[] => [{ kind: "heading", text: sectionHeading(i, s.title) }, ...s.items.flatMap(itemBlocks)]),
    ...(dropped.length ? [...paras("أقسام لم تُدرج:"), { kind: "list", items: dropped.map((d) => `${d.title}: ${d.why}`), ordered: false } as DocBlock] : []),
  ];
}

/** The copied text: the same blocks, a table row on one line. */
export function blocksText(blocks: readonly DocBlock[]): string {
  return blocks.flatMap((b): string[] => {
    if (b.kind === "table") return b.rows.map((r) => `- ${r.map((cell, i) => (i === 0 ? cell : `${b.header[i]}: ${cell}`)).join(" · ")}`);
    if (b.kind === "list") return b.items.map((x) => `- ${x}`);
    if (b.kind === "signature") return b.lines;
    return [b.kind === "heading" ? `\n${b.text}` : b.text];
  }).join("\n");
}
