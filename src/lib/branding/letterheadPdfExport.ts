/**
 * letterheadPdfExport.ts — W-11 (owner v9 decision 4, 16 Dec 2026): a finished
 * document as a PDF on the office's own uploaded letterhead. The decision
 * behind POST /api/v1/branding/letterhead-pdf:
 *
 *   the document's blocks (never markup from the browser) → our own escaped
 *   page whose @page margins are the ones the office chose, so every page of a
 *   long document keeps them → the server's PDF printer → page 1 of the
 *   letterhead laid under each page (letterheadPdf.stampOnLetterhead).
 *
 * Nothing is stored and no text is logged. Where the letterhead, its margins or
 * the printer is missing it says so; the caller then prints with the generated
 * header, as before.
 *
 * Pure: the reads, the download and the printer are passed in.
 */
import type { DocBlock } from "../docx/ooxml.ts";
import type { BrandingOwner } from "./brandingServer.ts";
import { isMissingBrandingTable } from "./brandingVault.ts";
import { PDF_SIDE_MARGIN_MM, type PdfMargins } from "./letterheadMargins.ts";
import { letterheadPdfErrorAr } from "./letterheadPdf.ts";
import { checkLetterheadPdfSize, stampOnLetterheadLimited } from "./letterheadPdfLimits.ts";
import type { VaultForPrint } from "./vaultForPrint.ts";

export const MAX_EXPORT_CHARS = 400_000;
const MAX_BLOCKS = 5_000;

const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function parseBlock(raw: unknown): DocBlock | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  switch (b.kind) {
    case "title":
    case "heading":
    case "para":
      return typeof b.text === "string" ? { kind: b.kind, text: b.text } : null;
    case "list":
      return texts(b.items) ? { kind: "list", items: b.items, ordered: b.ordered === true } : null;
    case "signature":
      return texts(b.lines) ? { kind: "signature", lines: b.lines } : null;
    case "table":
      return texts(b.header) && b.header.length > 0 && Array.isArray(b.rows) && b.rows.every(texts)
        ? { kind: "table", header: b.header, rows: b.rows as string[][] }
        : null;
    default:
      return null;
  }
}

/** The request's document: known shapes only, at least one, within the size; otherwise null. */
export function parseExportDocument(body: unknown): DocBlock[] | null {
  const raw = (body as { blocks?: unknown } | null)?.blocks;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BLOCKS) return null;
  const blocks: DocBlock[] = [];
  for (const item of raw) {
    const block = parseBlock(item);
    if (!block) return null;
    blocks.push(block);
  }
  return JSON.stringify(blocks).length <= MAX_EXPORT_CHARS ? blocks : null;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The same look as the browser's letterhead print (LetterheadPrintDocument.Block). */
function blockHtml(b: DocBlock): string {
  switch (b.kind) {
    case "title":
      return `<h1>${esc(b.text)}</h1>`;
    case "heading":
      return `<h2>${esc(b.text)}</h2>`;
    case "para":
      return `<p>${esc(b.text)}</p>`;
    case "list": {
      const items = b.items.map((i) => `<li>${esc(i)}</li>`).join("");
      return b.ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
    }
    case "signature":
      return `<div class="sig">${b.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div>`;
    case "table":
      return `<table><thead><tr>${b.header.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows
        .map((r) => `<tr>${b.header.map((_, i) => `<td>${esc(r[i] ?? "")}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`;
  }
}

export function letterheadHtml(blocks: readonly DocBlock[], m: PdfMargins): string {
  return (
    `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>` +
    `@page { size: A4; margin: ${m.topMm}mm ${PDF_SIDE_MARGIN_MM}mm ${m.bottomMm}mm; }` +
    `html,body{margin:0;padding:0;background: transparent}` +
    `body{font-family:"IBM Plex Sans Arabic","Noto Naskh Arabic","Noto Sans Arabic",Tahoma,"Segoe UI",Arial,sans-serif;font-size:11pt;line-height:1.8;color:#1F2937;overflow-wrap:anywhere}` +
    `h1{font-size:15pt;text-align:center;margin:0 0 5mm}h2{font-size:12.5pt;margin:4mm 0 2mm;break-after:avoid}` +
    `p{white-space:pre-wrap;margin:0 0 2mm}ul,ol{margin:0 0 2mm;padding-inline-start:7mm}ol{list-style-type:arabic-indic}` +
    `.sig{margin-top:10mm}table{width:100%;border-collapse:collapse;font-size:10pt;margin:0 0 4mm}thead{display:table-header-group}tr{break-inside:avoid}` +
    `th,td{border:1px solid #999;padding:1.5mm 2mm;text-align:center}` +
    `</style></head><body>${blocks.map(blockHtml).join("")}</body></html>`
  );
}

export type LetterheadPdfAnswer = { status: 200; bytes: Uint8Array } | { status: 400 | 403 | 404 | 409 | 422 | 500 | 503; error: string };

export interface LetterheadPdfDeps {
  read: () => Promise<VaultForPrint>;
  download: (path: string) => Promise<Uint8Array | null>;
  /** The server has a PDF printer. */
  ready: () => boolean;
  /** The page as a PDF with a see-through background; null when it failed, "busy" when others are being printed. */
  render: (html: string) => Promise<Uint8Array | null | "busy">;
}

export const LETTERHEAD_PDF_NOT_READY_AR = "الحفظ على ملف PDF المرفوع غير متاح الآن. استخدم الطباعة بترويسة الهوية.";
export const LETTERHEAD_PDF_BUSY_AR = "تُجهَّز ملفات أخرى الآن. أعد المحاولة بعد دقيقة.";
export const LETTERHEAD_PDF_FAILED_AR = "تعذّر إنشاء ملف PDF على ورقك المرفوع. أعد المحاولة، أو استخدم الطباعة بترويسة الهوية.";

export async function letterheadPdfAnswer(owner: BrandingOwner, body: unknown, deps: LetterheadPdfDeps): Promise<LetterheadPdfAnswer> {
  const blocks = owner.permissions.print ? parseExportDocument(body) : null;
  if (owner.permissions.print && !blocks) return { status: 400, error: "المستند فارغ أو أطول من المسموح به في ملف واحد." };

  const vault = await deps.read();
  if (vault.denied || !blocks) return { status: 403, error: "لا تملك صلاحية طباعة هذا الورق المروّس" };
  if (vault.error) {
    return isMissingBrandingTable(vault.error)
      ? { status: 503, error: LETTERHEAD_PDF_NOT_READY_AR }
      : { status: 500, error: "تعذّر قراءة خزنة الهوية" };
  }
  if (!vault.pdf) return { status: 404, error: "لا يوجد ملف PDF مرفوع للورق المروّس." };
  if (!vault.pdf.margins) return { status: 409, error: "حدّد هوامش ملف PDF من خزنة الهوية أولاً." };
  if (!deps.ready()) return { status: 503, error: LETTERHEAD_PDF_NOT_READY_AR };

  const letterhead = await deps.download(vault.pdf.path);
  if (!letterhead) return { status: 404, error: "تعذّر فتح ملف PDF المرفوع." };
  // the size limit before anything else reads it; pdf-lib reads it once, in the stamp
  const size = checkLetterheadPdfSize(letterhead);
  if (!size.ok) return { status: 422, error: size.error };

  const text = await deps.render(letterheadHtml(blocks, vault.pdf.margins));
  if (text === "busy") return { status: 503, error: LETTERHEAD_PDF_BUSY_AR };
  if (!text) return { status: 503, error: LETTERHEAD_PDF_FAILED_AR };
  try {
    return { status: 200, bytes: await stampOnLetterheadLimited(text, letterhead, { fileChecked: true }) };
  } catch (err) {
    return { status: 422, error: letterheadPdfErrorAr(err) };
  }
}

/**
 * H3: `fc-list :lang=ar family` lists at least one font that draws Arabic.
 * Without one the printer would write empty boxes, so the export stays off.
 */
export function fontListHasArabic(fcList: string): boolean {
  return fcList.trim() !== "";
}

/**
 * H3, a server with the fonts but without fontconfig's tools (the live server
 * has fonts-noto-core and no fc-list): a font file whose name says Arabic, in
 * the system font folders, counts. Chromium reads those folders itself.
 */
const ARABIC_FONT_FILE = /(arabic|naskh|kufi|amiri)[^/\\]*\.(ttf|otf|ttc)$/i;
export function fontFilesHaveArabic(fileNames: readonly string[]): boolean {
  return fileNames.some((name) => ARABIC_FONT_FILE.test(name));
}
