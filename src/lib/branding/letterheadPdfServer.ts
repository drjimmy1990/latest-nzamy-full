/**
 * letterheadPdfServer.ts — W-11: the printer behind the PDF export on an
 * uploaded letterhead. The journal's renderer (headless Chromium, JavaScript
 * off, every network request refused, 30 seconds at most), with a see-through
 * page, and one document at a time: each render starts a browser. A request
 * waits a short while for its turn, then is told the printer is busy.
 *
 * Ready = a Chromium is configured AND the system has a font that draws
 * Arabic (fontconfig, as Chromium uses it on Linux). Without one the page
 * would print as empty boxes, so the export stays off and the header print
 * stays. A missing font is looked for again every 10 minutes.
 */
import "server-only";
import { execFileSync } from "node:child_process";
import { pdfConfigured } from "@/lib/journal/journal";
import { renderIssuePdf } from "@/lib/journal/journalPdf";
import { fontListHasArabic } from "./letterheadPdfExport";

const WAIT_MS = 15_000;
const STEP_MS = 250;
let printing = false;

const FONT_RECHECK_MS = 10 * 60_000;
let arabicFont: { found: boolean; at: number } | null = null;

function arabicFontInstalled(): boolean {
  // Windows and macOS ship Arabic fonts; Chromium there does not use fontconfig.
  if (process.platform !== "linux") return true;
  if (arabicFont && (arabicFont.found || Date.now() - arabicFont.at < FONT_RECHECK_MS)) return arabicFont.found;
  let found = false;
  try {
    found = fontListHasArabic(execFileSync("fc-list", [":lang=ar", "family"], { encoding: "utf8", timeout: 3000 }));
  } catch {
    found = false;
  }
  if (!found) console.error("[branding/letterhead-pdf] no Arabic font found; the PDF on an uploaded letterhead stays off");
  arabicFont = { found, at: Date.now() };
  return found;
}

export const letterheadPrinterReady = (): boolean => pdfConfigured() && arabicFontInstalled();

export async function printSeeThrough(html: string): Promise<Uint8Array | null | "busy"> {
  const deadline = Date.now() + WAIT_MS;
  while (printing) {
    if (Date.now() >= deadline) return "busy";
    await new Promise((resolve) => setTimeout(resolve, STEP_MS));
  }
  printing = true;
  try {
    return await renderIssuePdf(html, { omitBackground: true });
  } finally {
    printing = false;
  }
}
