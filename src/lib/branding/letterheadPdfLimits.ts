/**
 * letterheadPdfLimits.ts — the size limit on an uploaded PDF letterhead
 * (release 30, W-11). A PDF stores most of its parts compressed; pdf-lib
 * unpacks some of them whole while it reads the file. Before it does, this
 * file measures them with zlib under a hard cap, and refuses what is larger,
 * or packed in a way the measure cannot read:
 *
 *   checkLetterheadPdfSize — the raw file, before pdf-lib sees it: every
 *     compressed part that is not an image (object streams, cross-reference
 *     streams, page content, fonts) counts toward one total; on each, one
 *     FlateDecode at most, alone or under one ASCII85Decode (the text form
 *     several PDF libraries write by default); a bounded number of objects.
 *   readWithinLimits — while pdf-lib reads the file: the same measure on each
 *     part it is about to unpack, and a bounded number of values and object
 *     numbers (release 33).
 *   checkPageContentSize — page 1's content, once pdf-lib has found the page
 *     and before it unpacks it, whatever the content's dictionary says it is.
 *
 * Images are never unpacked: pdf-lib copies them as they are.
 *
 * Every server read of an uploaded letterhead goes through the two functions
 * at the end (the upload, the margins, the export). Server only (node:zlib).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { constants, inflateRawSync } from "node:zlib";
import {
  decodePDFRawStream, PDFArray, PDFContext, PDFCrossRefSection, PDFName, PDFObjectParser, PDFObjectStreamParser, PDFPageTree,
  PDFRawStream, PDFRef, PDFXRefStreamParser, type PDFPage,
} from "pdf-lib";
import { readLetterheadPdf, stampOnLetterhead, type LetterheadPdfGuard } from "./letterheadPdf.ts";

export const LETTERHEAD_PDF_LIMITS = Object.freeze({
  /** Unpacked bytes of everything but images, for the whole file; the same again for page 1's content. */
  inflatedBytes: 32 * 1024 * 1024,
  objects: 20_000,
  /** What pdf-lib makes of the file: every number, name, array… it reads, and every page-tree entry it visits. */
  values: 500_000,
  /** Object numbers: in object streams, in cross-reference data, and the different ones referred to. */
  numbers: 100_000,
});

/** The allowance of one reading: unpacked bytes, values, object numbers. */
export type PdfReadLimits = Readonly<Record<"inflatedBytes" | "values" | "numbers", number>>;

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

const ASCII85 = PDFContext.create().obj({ Filter: "ASCII85Decode" });

/**
 * The bytes ASCII85 text stands for, by pdf-lib's own decoder, up to its end
 * mark «~»; `cost` is what reading it takes from the budget (the text, and the
 * three bytes more that a «z» stands for). Null: no end mark, or over `budget`.
 */
function ascii85Bytes(data: Uint8Array, budget: number): { bytes: Uint8Array; cost: number } | null {
  const end = data.indexOf(0x7e);
  if (end < 0 || end > budget) return null;
  let cost = end;
  for (let i = 0; i < end; i++) if (data[i] === 0x7a) cost += 3;
  if (cost > budget) return null;
  return { bytes: decodePDFRawStream(PDFRawStream.of(ASCII85, data.subarray(0, end))).decode(), cost };
}

/** What unpacking one part takes from the budget, or null when it is over it or broken. */
function unpackedCost(filter: "flate" | "ascii85", data: Uint8Array, budget: number): number | null {
  if (filter === "flate") return inflatedSize(data, budget);
  const text = ascii85Bytes(data, budget);
  const size = text && inflatedSize(text.bytes, budget - text.cost);
  return text === null || size === null ? null : text.cost + size;
}

type Filter = "none" | "flate" | "ascii85" | "image" | "refuse";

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
  if (names.length === 2 && names[0] === "/ASCII85Decode" && names[1] === "/FlateDecode") return "ascii85";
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
    if (filter !== "flate" && filter !== "ascii85") continue;
    // where the measure cannot see the dictionary, an unreadable part counts as nothing
    const size = unpackedCost(filter, bytes.subarray(start), budget);
    if (size === null) {
      if (dict !== null) return refuse;
      continue;
    }
    budget -= size;
    if (budget < 0) return refuse;
  }
  return objects > LETTERHEAD_PDF_LIMITS.objects ? refuse : { ok: true };
}

/** What pdf-lib unpacking this part takes from `budget`, or null to refuse: one FlateDecode at most, alone or under ASCII85Decode. */
function partCost(part: PDFRawStream, budget: number): number | null {
  const filter = part.dict.get(PDFName.of("Filter"));
  const names = filter instanceof PDFArray ? filter.asArray() : filter === undefined ? [] : [filter];
  if (names.length === 0) return 0;
  const text = names.length === 2 && names[0] === PDFName.of("ASCII85Decode");
  if (names.length > (text ? 2 : 1) || names[names.length - 1] !== PDFName.of("FlateDecode")) return null;
  const size = unpackedCost(text ? "ascii85" : "flate", part.contents, budget);
  return size === null || size > budget ? null : size;
}

/** What is left of the limits while one file is read. `spent`: it asked for more, and is refused. */
interface Allowance { bytes: number; values: number; numbers: number; refs: Set<PDFRef>; spent: boolean }

const reading = new AsyncLocalStorage<Allowance>();

function spend(left: Allowance, what: "bytes" | "values" | "numbers", amount: number | null): void {
  if (!left.spent && amount !== null && amount <= left[what]) left[what] -= Math.max(0, amount);
  else {
    left.spent = true;
    throw new Error(PDF_TOO_LARGE_AR);
  }
}

type Method = (this: unknown, ...args: never[]) => unknown;

/** Puts `rule` around one of pdf-lib's own methods, for the files read under an allowance only. */
function around(owner: object, name: string, rule: (left: Allowance, call: () => unknown, self: never, args: never[]) => unknown): void {
  const methods = owner as Record<string, Method | undefined>;
  const own = methods[name];
  if (typeof own !== "function") throw new Error(`pdf-lib has no ${name}`);
  methods[name] = function (...args) {
    const left = reading.getStore();
    const call = () => own.apply(this, args);
    return left ? rule(left, call, this as never, args) : call();
  };
}

let limited = false;
function limitReader(): void {
  if (limited) return;
  limited = true;
  const unpack = (left: Allowance, part: PDFRawStream) => spend(left, "bytes", partCost(part, left.bytes));
  around(PDFObjectStreamParser, "forStream", (left, call, _self, args) => {
    unpack(left, args[0]);
    const parser = call() as { objectCount: number };
    spend(left, "numbers", parser.objectCount);
    return parser;
  });
  around(PDFXRefStreamParser, "forStream", (left, call, _self, args) => {
    unpack(left, args[0]);
    const parser = call() as { subsections: { length: number }[] };
    for (const part of parser.subsections) spend(left, "numbers", part.length);
    return parser;
  });
  for (const add of ["addEntry", "addDeletedEntry"]) {
    around(PDFCrossRefSection.prototype, add, (left, call) => { spend(left, "numbers", 1); return call(); });
  }
  around(PDFObjectParser.prototype, "parseObject", (left, call) => {
    spend(left, "values", 1);
    const value = call();
    if (value instanceof PDFRef && !left.refs.has(value)) { spend(left, "numbers", 1); left.refs.add(value); }
    return value;
  });
  around(PDFPageTree.prototype, "Kids", (left, call) => {
    const kids = call() as PDFArray;
    spend(left, "values", 1 + kids.size());
    return kids;
  });
  // pdf-lib keeps an object it could not read as raw bytes and goes on: past the allowance it stops here
  around(PDFContext.prototype, "assign", (left, call) => { spend(left, "values", 0); return call(); });
}

/** Runs pdf-lib's reading of one file under the limits; the Arabic refusal when it asks for more. The AI tools' page count uses it too, with its own limits. */
export async function readWithinLimits<T>(open: () => Promise<T>, limits: PdfReadLimits = LETTERHEAD_PDF_LIMITS): Promise<T | string> {
  limitReader();
  const { inflatedBytes: bytes, values, numbers } = limits;
  const left: Allowance = { bytes, values, numbers, refs: new Set(), spent: false };
  try {
    const read = await reading.run(left, open);
    return left.spent ? PDF_TOO_LARGE_AR : read;
  } catch (err) {
    if (left.spent) return PDF_TOO_LARGE_AR;
    throw err;
  }
}

/** Page 1's content, as pdf-lib is about to unpack it, within the limit. */
export function checkPageContentSize(page: PDFPage): string | null {
  const raw = page.node.get(PDFName.of("Contents"));
  const target = raw instanceof PDFRef ? page.doc.context.lookup(raw) : raw;
  const parts = target instanceof PDFArray ? target.asArray().map((p) => (p instanceof PDFRef ? page.doc.context.lookup(p) : p)) : [target];
  let budget = LETTERHEAD_PDF_LIMITS.inflatedBytes;
  for (const part of parts) {
    if (!(part instanceof PDFRawStream)) continue; // pdf-lib refuses it as unreadable
    const size = partCost(part, budget);
    if (size === null) return PDF_TOO_LARGE_AR;
    budget -= size;
  }
  return null;
}

const fileLimit = (bytes: Uint8Array) => (checkLetterheadPdfSize(bytes).ok ? null : PDF_TOO_LARGE_AR);
const READ: LetterheadPdfGuard = { read: (open) => readWithinLimits(open), page: checkPageContentSize };
const LIMITED: LetterheadPdfGuard = { file: fileLimit, ...READ };

/** readLetterheadPdf under the size limit: the upload and the margins call this. */
export function readLetterheadPdfLimited(bytes: Uint8Array) {
  return readLetterheadPdf(bytes, LIMITED);
}

/** stampOnLetterhead under the size limit. `fileChecked`: the caller has just run checkLetterheadPdfSize. */
export function stampOnLetterheadLimited(content: Uint8Array, letterhead: Uint8Array, opts: { fileChecked?: boolean } = {}) {
  return stampOnLetterhead(content, letterhead, opts.fileChecked ? READ : LIMITED);
}
