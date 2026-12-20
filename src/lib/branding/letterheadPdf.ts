/**
 * letterheadPdf.ts — W-11 (owner v9 decision 4, 16 Dec 2026): the office's own
 * PDF page as paper. readLetterheadPdf is the one check of an uploaded file
 * (the form's preview, the upload and the export all call it);
 * stampOnLetterhead lays page 1 of it UNDER every page of a finished document,
 * so a letterhead that is one opaque scan never hides the text.
 *
 * Only page 1 is read. Its own /Rotate and crop box are honoured; a page of A4
 * shape at another scale is drawn at A4.
 *
 * pdf-lib only (browser and server); no React, no I/O. On the server every
 * read goes through letterheadPdfLimits.ts, which passes a `guard`: the size
 * limit, checked before pdf-lib reads the file, while it reads it, and before
 * it unpacks the page.
 */
import { degrees, PDFDocument, type PDFEmbeddedPage, type PDFPage } from "pdf-lib";
import { A4_MM } from "./letterheadMargins.ts";

export const PT_PER_MM = 72 / 25.4;
export const A4_PT = Object.freeze({ width: A4_MM.width * PT_PER_MM, height: A4_MM.height * PT_PER_MM });

const A4_RATIO = A4_MM.height / A4_MM.width;
const RATIO_TOLERANCE = 0.03;

export const PDF_NOT_READABLE_AR = "تعذّرت قراءة الصفحة الأولى من ملف PDF. أعد حفظه من برنامج التصميم ثم ارفعه.";
export const PDF_LOCKED_AR = "ملف PDF محمي بكلمة مرور. ارفع نسخة بلا حماية.";
export const PDF_NOT_A4_AR = "الصفحة الأولى ليست بمقاس A4 طولي. ارفع الورق المروّس بمقاس A4 (٢١ × ٢٩٫٧ سم).";

class LetterheadPdfError extends Error {}

/** The size limit's hooks; each answers an Arabic refusal, or null. */
export interface LetterheadPdfGuard {
  /** Before pdf-lib reads the file. */
  file?: (bytes: Uint8Array) => string | null;
  /** Around pdf-lib's reading of the file, up to page 1. */
  read?: (open: () => Promise<PDFPage>) => Promise<PDFPage | string>;
  /** After page 1 is found, before its content is unpacked. */
  page?: (page: PDFPage) => string | null;
}

interface LetterheadPage {
  page: PDFEmbeddedPage;
  /** Clockwise, as the file says it is shown: 0, 90, 180 or 270. */
  turned: number;
}

async function embedLetterhead(target: PDFDocument, bytes: Uint8Array, guard: LetterheadPdfGuard = {}): Promise<LetterheadPage> {
  const refused = guard.file?.(bytes);
  if (refused) throw new LetterheadPdfError(refused);
  const open = async () => (await PDFDocument.load(bytes, { updateMetadata: false })).getPage(0);
  const first = guard.read ? await guard.read(open) : await open();
  if (typeof first === "string") throw new LetterheadPdfError(first);
  const tooLarge = guard.page?.(first);
  if (tooLarge) throw new LetterheadPdfError(tooLarge);
  const turned = ((first.getRotation().angle % 360) + 360) % 360;
  if (turned % 90 !== 0) throw new LetterheadPdfError(PDF_NOT_READABLE_AR);
  const box = first.getCropBox();
  const sideways = turned === 90 || turned === 270;
  const ratio = sideways ? box.width / box.height : box.height / box.width;
  if (!Number.isFinite(ratio) || Math.abs(ratio / A4_RATIO - 1) > RATIO_TOLERANCE) throw new LetterheadPdfError(PDF_NOT_A4_AR);
  const page = await target.embedPage(first, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
  return { page, turned };
}

/** Draws the letterhead over the whole A4 page, upright. */
function drawLetterhead(on: PDFPage, { page, turned }: LetterheadPage): void {
  const { width: W, height: H } = A4_PT;
  if (turned === 90) on.drawPage(page, { x: 0, y: H, width: H, height: W, rotate: degrees(-90) });
  else if (turned === 180) on.drawPage(page, { x: W, y: H, width: W, height: H, rotate: degrees(180) });
  else if (turned === 270) on.drawPage(page, { x: W, y: 0, width: H, height: W, rotate: degrees(90) });
  else on.drawPage(page, { x: 0, y: 0, width: W, height: H });
}

/** A new A4 page that already carries the letterhead, for the form's preview. */
export async function letterheadSheet(letterhead: Uint8Array, guard?: LetterheadPdfGuard): Promise<{ doc: PDFDocument; page: PDFPage }> {
  const doc = await PDFDocument.create();
  const paper = await embedLetterhead(doc, letterhead, guard);
  const page = doc.addPage([A4_PT.width, A4_PT.height]);
  drawLetterhead(page, paper);
  return { doc, page };
}

/** Can this file be the paper? The same steps the export takes, so what is accepted prints. */
export async function readLetterheadPdf(bytes: Uint8Array, guard?: LetterheadPdfGuard): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await (await letterheadSheet(bytes, guard)).doc.save();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: letterheadPdfErrorAr(err) };
  }
}

/** The Arabic sentence for anything reading the letterhead threw. */
export function letterheadPdfErrorAr(err: unknown): string {
  if (err instanceof LetterheadPdfError) return err.message;
  // pdf-lib's own error class is compiled to ES5, where instanceof does not hold
  if (err instanceof Error && /is encrypted/.test(err.message)) return PDF_LOCKED_AR;
  return PDF_NOT_READABLE_AR;
}

/** Every page of `content` on the letterhead: the letterhead first, the text above it. */
export async function stampOnLetterhead(content: Uint8Array, letterhead: Uint8Array, guard?: LetterheadPdfGuard): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const paper = await embedLetterhead(out, letterhead, guard);
  const text = await PDFDocument.load(content, { updateMetadata: false });
  const pages = await out.embedPdf(text, text.getPageIndices());
  for (const sheet of pages) {
    const page = out.addPage([A4_PT.width, A4_PT.height]);
    drawLetterhead(page, paper);
    page.drawPage(sheet, { x: 0, y: 0, width: A4_PT.width, height: A4_PT.height });
  }
  return out.save();
}
