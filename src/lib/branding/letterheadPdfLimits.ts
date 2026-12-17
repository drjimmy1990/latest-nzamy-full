/**
 * letterheadPdfLimits.ts — the size limit on an uploaded PDF letterhead
 * (release 30, W-11). A PDF stores most of its parts compressed; pdf-lib
 * unpacks some of them whole while it reads the file. Before it does, this
 * file measures them with zlib under a hard cap, and refuses what is larger,
 * or packed in a way the measure cannot read:
 *
 *   checkLetterheadPdfSize — the raw file, before pdf-lib sees it: every
 *     compressed part that is not an image (object streams, cross-reference
 *     streams, page content, fonts) counts toward one total; at most one
 *     FlateDecode on each; a bounded number of objects.
 *   checkPageContentSize — page 1's content, once pdf-lib has found the page
 *     and before it unpacks it, whatever the content's dictionary says it is.
 *
 * Images are never unpacked: pdf-lib copies them as they are.
 *
 * Every server read of an uploaded letterhead goes through the two functions
 * at the end (the upload, the margins, the export). Server only (node:zlib).
 */
import { constants, inflateRawSync } from "node:zlib";
import { PDFArray, PDFName, PDFRawStream, PDFRef, type PDFPage } from "pdf-lib";
import { readLetterheadPdf, stampOnLetterhead, type LetterheadPdfGuard } from "./letterheadPdf.ts";

export const LETTERHEAD_PDF_LIMITS = Object.freeze({
  /** Unpacked bytes of everything but images, for the whole file; the same again for page 1's content. */
  inflatedBytes: 32 * 1024 * 1024,
  objects: 20_000,
});

export const PDF_TOO_LARGE_AR =
  "ملف PDF أكبر من المسموح به بعد فكّ ضغطه، أو مضغوط بطريقة غير مدعومة. صدّره من جديد من برنامج التصميم بصيغة PDF عادية ثم ارفعه.";

/** How far back from «stream» a dictionary is looked for. */
const DICT_REACH = 64 * 1024;

/** A zlib stream's two-byte header, as pdf-lib's own reader checks it. */
function zlibHeader(data: Uint8Array): boolean {
  if (data.length < 2) return false;
  const [cmf, flg] = data;
  return (cmf & 0x0f) === 8 && ((cmf << 8) | flg) % 31 === 0 && (flg & 0x20) === 0;
}

/** Unpacked size within `budget`, or null when it is larger or broken (the caller refuses). */
function inflatedSize(data: Uint8Array, budget: number): number | null {
  if (!zlibHeader(data)) return 0; // pdf-lib cannot unpack it either: nothing to measure
  try {
    return inflateRawSync(data.subarray(2), { finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength: Math.max(1, budget) }).length;
  } catch {
    return null;
  }
}

type Filter = "none" | "flate" | "image" | "refuse";

/** The dictionary just before «stream» at `at`, or null when none is found. */
function dictBefore(text: string, at: number): string | null {
  let i = at;
  while (i > 0 && /\s/.test(text[i - 1])) i--;
  if (text.slice(i - 2, i) !== ">>") return null;
  const floor = Math.max(0, i - DICT_REACH);
  let depth = 0;
  for (let j = i; j >= floor + 2; ) {
    const pair = text.slice(j - 2, j);
    if (pair === ">>") { depth++; j -= 2; }
    else if (pair === "<<") { depth--; j -= 2; if (depth === 0) return text.slice(j, i); }
    else j--;
  }
  return null;
}

function filterOf(dict: string): Filter {
  if (/\/(Type|Filter|N)\s+\d+\s+\d+\s+R/.test(dict)) return "refuse";
  const image = /\/Subtype\s*\/Image\b/.test(dict) && !/\/Type\s*\/(?!XObject\b)/.test(dict);
  const filter = /\/Filter\s*(\/[A-Za-z0-9#]+|\[[^\]]*\])/.exec(dict);
  if (image) return "image";
  if (!filter) return /\/Filter\b/.test(dict) ? "refuse" : "none";
  const names = filter[1].match(/\/[A-Za-z0-9#]+/g) ?? [];
  return names.length === 1 && (names[0] === "/FlateDecode" || names[0] === "/Fl") ? "flate" : "refuse";
}

export function checkLetterheadPdfSize(bytes: Uint8Array): { ok: true } | { ok: false; error: string } {
  const refuse = { ok: false as const, error: PDF_TOO_LARGE_AR };
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");

  let objects = (text.match(/\d+\s+\d+\s+obj\b/g) ?? []).length;
  let budget = LETTERHEAD_PDF_LIMITS.inflatedBytes;
  const streams = /(?<![A-Za-z])stream(\r\n|\r|\n)?/g;
  for (let m = streams.exec(text); m; m = streams.exec(text)) {
    const start = m.index + m[0].length;
    const dict = dictBefore(text, m.index);
    const filter = dict === null ? "flate" : filterOf(dict);
    if (filter === "refuse") return refuse;
    if (dict && /\/Type\s*\/ObjStm\b/.test(dict)) {
      const n = /\/N\s+(\d+)/.exec(dict);
      if (!n) return refuse;
      objects += Number(n[1]);
    }
    if (objects > LETTERHEAD_PDF_LIMITS.objects) return refuse;
    if (filter !== "flate") continue;
    // where the measure cannot see the dictionary, an unreadable part counts as nothing
    const size = inflatedSize(bytes.subarray(start), budget);
    if (size === null) {
      if (dict !== null) return refuse;
      continue;
    }
    budget -= size;
    if (budget < 0) return refuse;
  }
  return objects > LETTERHEAD_PDF_LIMITS.objects ? refuse : { ok: true };
}

/** Page 1's content, as pdf-lib is about to unpack it: one FlateDecode at most, within the limit. */
export function checkPageContentSize(page: PDFPage): string | null {
  const raw = page.node.get(PDFName.of("Contents"));
  const target = raw instanceof PDFRef ? page.doc.context.lookup(raw) : raw;
  const parts = target instanceof PDFArray ? target.asArray().map((p) => (p instanceof PDFRef ? page.doc.context.lookup(p) : p)) : [target];
  let budget = LETTERHEAD_PDF_LIMITS.inflatedBytes;
  for (const part of parts) {
    if (!(part instanceof PDFRawStream)) continue; // pdf-lib refuses it as unreadable
    const filter = part.dict.get(PDFName.of("Filter"));
    const names = filter instanceof PDFArray ? filter.asArray() : filter === undefined ? [] : [filter];
    if (names.length === 0) continue;
    if (names.length > 1 || names[0] !== PDFName.of("FlateDecode")) return PDF_TOO_LARGE_AR;
    const size = inflatedSize(part.contents, budget);
    if (size === null) return PDF_TOO_LARGE_AR;
    budget -= size;
    if (budget < 0) return PDF_TOO_LARGE_AR;
  }
  return null;
}

const fileLimit = (bytes: Uint8Array) => (checkLetterheadPdfSize(bytes).ok ? null : PDF_TOO_LARGE_AR);
const LIMITED: LetterheadPdfGuard = { file: fileLimit, page: checkPageContentSize };

/** readLetterheadPdf under the size limit: the upload and the margins call this. */
export function readLetterheadPdfLimited(bytes: Uint8Array) {
  return readLetterheadPdf(bytes, LIMITED);
}

/** stampOnLetterhead under the size limit. `fileChecked`: the caller has just run checkLetterheadPdfSize. */
export function stampOnLetterheadLimited(content: Uint8Array, letterhead: Uint8Array, opts: { fileChecked?: boolean } = {}) {
  return stampOnLetterhead(content, letterhead, opts.fileChecked ? { page: checkPageContentSize } : LIMITED);
}
