/**
 * Outreach import routes (import/start, import/[id]/chunk, import/[id]/finish):
 * the pure checks of their bodies, so `node --test` executes them
 * (./importInput.test.ts). The routes import next/server and cannot load there.
 *
 * Nothing here holds personal data: start carries a file name and a format
 * (the import row keeps the name for the imports table; the audit row keeps
 * only its extension — auditFileExt, review M9),
 * finish carries counts and invalid samples of { line, reason } only (no phone,
 * no name — the samples are "masked" by holding neither).
 */
import { sanitizeContactInput, type ImportFormat, type OutreachContactInput } from "../../../../../../lib/outreach/contactImport.ts";

/** The most rows one chunk may carry (API contract: ≤ 1000; the page sends 500). */
export const CHUNK_MAX_ROWS = 1000;
/** The most invalid samples kept on an import row. */
export const INVALID_SAMPLES_MAX = 20;
const ROWS_MAX = 1_000_000;
const FORMATS: readonly ImportFormat[] = ["gold", "firms", "generic"];

export type StartInput = { fileName: string | null; format: ImportFormat; rowsTotal: number | null };

function count(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= ROWS_MAX ? v : null;
}

/**
 * Review M9: the admin audit row never stores the file's name (an owner's file
 * name can carry a person's or a firm's name). Only the lower-cased extension
 * of 1–8 ASCII letters or digits survives; anything else is null.
 */
export function auditFileExt(fileName: string | null): string | null {
  if (!fileName) return null;
  const m = /^[^.].*\.([A-Za-z0-9]{1,8})$/.exec(fileName);
  return m ? m[1].toLowerCase() : null;
}

/** { fileName, format, rowsTotal } → the import row's fields, or an Arabic error. */
export function parseStartInput(body: unknown): StartInput | { error: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  const format = typeof b.format === "string" && (FORMATS as readonly string[]).includes(b.format) ? (b.format as ImportFormat) : null;
  if (!format) return { error: "صيغة الملف غير معروفة (الذهبية، المنشآت، أو العامة)" };
  let fileName: string | null = null;
  if (typeof b.fileName === "string") {
    // the base name only, without control characters, ≤ 300 chars
    const base = b.fileName.split(/[\\/]/).pop() ?? "";
    fileName = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 300) || null;
  }
  const rowsTotal = b.rowsTotal === undefined || b.rowsTotal === null ? null : count(b.rowsTotal);
  if (b.rowsTotal !== undefined && b.rowsTotal !== null && rowsTotal === null) return { error: "عدد الصفوف غير صالح" };
  return { fileName, format, rowsTotal };
}

/**
 * { rows } → the rows that pass sanitizeContactInput and how many did not.
 * Not an array, empty, or over CHUNK_MAX_ROWS → an Arabic error.
 */
export function parseChunkRows(body: unknown): { rows: OutreachContactInput[]; rejected: number } | { error: string } {
  const raw = body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).rows : undefined;
  if (!Array.isArray(raw)) return { error: "بيانات غير صالحة" };
  if (raw.length === 0) return { error: "الدفعة فارغة" };
  if (raw.length > CHUNK_MAX_ROWS) return { error: `الدفعة أكبر من ${CHUNK_MAX_ROWS} صف` };
  const rows: OutreachContactInput[] = [];
  let rejected = 0;
  for (const r of raw) {
    const c = sanitizeContactInput(r);
    if (c) rows.push(c);
    else rejected += 1;
  }
  return { rows, rejected };
}

export type FinishInput = {
  rowsInvalid: number;
  dupInFile: number;
  invalidSamples: { line: number; reason: "no_phone" | "bad_phone" }[];
};

/** { rowsInvalid, dupInFile, invalidSamples } → clean counts and ≤ 20 { line, reason } samples. */
export function parseFinishInput(body: unknown): FinishInput | { error: string } {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "بيانات غير صالحة" };
  const b = body as Record<string, unknown>;
  const rowsInvalid = b.rowsInvalid === undefined ? 0 : count(b.rowsInvalid);
  const dupInFile = b.dupInFile === undefined ? 0 : count(b.dupInFile);
  if (rowsInvalid === null || dupInFile === null) return { error: "الأعداد غير صالحة" };
  const invalidSamples: FinishInput["invalidSamples"] = [];
  if (Array.isArray(b.invalidSamples)) {
    for (const s of b.invalidSamples) {
      if (invalidSamples.length >= INVALID_SAMPLES_MAX) break;
      if (s === null || typeof s !== "object") continue;
      const { line, reason } = s as Record<string, unknown>;
      if (typeof line !== "number" || !Number.isInteger(line) || line < 1 || line > ROWS_MAX + 1) continue;
      if (reason !== "no_phone" && reason !== "bad_phone") continue;
      invalidSamples.push({ line, reason });
    }
  }
  return { rowsInvalid, dupInFile, invalidSamples };
}

/**
 * The import row's final counts. The merge function already added each chunk's
 * server-side rejections to rows_invalid; the page's rowsInvalid is its own
 * invalid rows PLUS those rejections, so the larger of the two is the total
 * (never the sum, which would count the rejections twice). dup_in_file: the
 * merge counted duplicates inside a chunk, the page the ones it folded before
 * sending — different rows, so they add.
 */
export function finishCounts(
  current: { rows_invalid: number | null; dup_in_file: number | null },
  input: FinishInput,
): { rows_invalid: number; dup_in_file: number } {
  return {
    rows_invalid: Math.max(current.rows_invalid ?? 0, input.rowsInvalid),
    dup_in_file: (current.dup_in_file ?? 0) + input.dupInFile,
  };
}
