/**
 * letterheadPdfServer.ts — W-11: the printer behind the PDF export on an
 * uploaded letterhead. The journal's renderer (headless Chromium, JavaScript
 * off, every network request refused, 30 seconds at most), with a see-through
 * page, and one document at a time: each render starts a browser. A request
 * waits a short while for its turn, then is told the printer is busy.
 */
import "server-only";
import { pdfConfigured } from "@/lib/journal/journal";
import { renderIssuePdf } from "@/lib/journal/journalPdf";

const WAIT_MS = 15_000;
const STEP_MS = 250;
let printing = false;

export const letterheadPrinterReady = (): boolean => pdfConfigured();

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
