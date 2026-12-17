/**
 * letterheadMargins.ts — W-11 (owner v9 decision 4, 16 Dec 2026): «هوامش ترويسة
 * PDF المرفوعة يحدّدها المحامي عند الرفع (افتراضي ٣ سم أعلى / ٢ سم أسفل +
 * معاينة)». One set of limits for the form, the server and the table's CHECK
 * (20270119_40). Stored in whole millimetres; shown in centimetres.
 *
 * Pure: no React, no pdf-lib, no I/O.
 */
import { toLatinDigits } from "../forms/latinDigits.ts";
import { toArabicDigits } from "../services/arabicCount.ts";

export interface PdfMargins {
  topMm: number;
  bottomMm: number;
}

export const A4_MM = Object.freeze({ width: 210, height: 297 });
/** The sides: what every letterhead print already uses. */
export const PDF_SIDE_MARGIN_MM = 16;

export const DEFAULT_PDF_MARGINS: Readonly<PdfMargins> = Object.freeze({ topMm: 30, bottomMm: 20 });

/** minBodyMm: the height always left for the text, whatever the two margins are. */
export const PDF_MARGIN_LIMITS = Object.freeze({ minMm: 10, maxTopMm: 120, maxBottomMm: 100, minBodyMm: 120 });

const L = PDF_MARGIN_LIMITS;

/** «٢٫٥» — centimetres in Arabic digits. */
export function cmAr(mm: number): string {
  return toArabicDigits(String(mm / 10)).replace(".", "٫");
}

export function marginsAr(m: PdfMargins): string {
  return `${cmAr(m.topMm)} سم أعلى و${cmAr(m.bottomMm)} سم أسفل`;
}

/** The field's text for a stored margin. */
export function mmToCmText(mm: number): string {
  return String(mm / 10);
}

/** Centimetres as typed (Latin or Arabic digits, one decimal) → millimetres; anything else is null. */
export function cmToMm(text: string): number | null {
  const t = toLatinDigits(text).trim().replace(/[٫,]/, ".");
  if (!/^\d{1,2}(\.\d)?$/.test(t)) return null;
  return Math.round(Number(t) * 10);
}

export type MarginsResult = { ok: true; margins: PdfMargins } | { ok: false; error: string };

function wholeMm(v: unknown): number | null {
  if (typeof v === "number") return Number.isSafeInteger(v) ? v : null;
  return typeof v === "string" && /^\d{1,3}$/.test(v) ? Number(v) : null;
}

/** The server's check (and the form's): whole millimetres inside the limits, with room left for the text. */
export function parsePdfMargins(top: unknown, bottom: unknown): MarginsResult {
  const topMm = wholeMm(top);
  const bottomMm = wholeMm(bottom);
  if (topMm === null || bottomMm === null) return { ok: false, error: "اكتب الهامشين بالسنتيمتر، مثل ٣ أو ٢٫٥." };
  if (topMm < L.minMm || topMm > L.maxTopMm) {
    return { ok: false, error: `الهامش العلوي من ${cmAr(L.minMm)} إلى ${cmAr(L.maxTopMm)} سم.` };
  }
  if (bottomMm < L.minMm || bottomMm > L.maxBottomMm) {
    return { ok: false, error: `الهامش السفلي من ${cmAr(L.minMm)} إلى ${cmAr(L.maxBottomMm)} سم.` };
  }
  if (topMm + bottomMm > A4_MM.height - L.minBodyMm) {
    return { ok: false, error: `الهامشان معاً كبيران: يلزم أن يبقى ${cmAr(L.minBodyMm)} سم على الأقل لنص الصفحة.` };
  }
  return { ok: true, margins: { topMm, bottomMm } };
}

/** The margins of an upload: the form's, or the owner's default when none were sent at all. */
export function uploadMargins(top: unknown, bottom: unknown): MarginsResult {
  return top === null && bottom === null ? { ok: true, margins: { ...DEFAULT_PDF_MARGINS } } : parsePdfMargins(top, bottom);
}

/** PostgREST / Postgres codes for "the margin columns are not there yet" (20270119_40 not run). */
export function isMissingMarginColumns(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (error.code === "42703" || error.code === "PGRST204") && /margin_(top|bottom)_mm/.test(error.message ?? "");
}

export const PDF_MARGINS_NOT_ACTIVE_AR = "ضبط هوامش ملف PDF غير مفعّل بعد.";
