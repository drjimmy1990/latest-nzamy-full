/**
 * letterheadPdfKit.ts — W-11 (owner v9 decision 4, 16 Dec 2026): the document
 * as a PDF on the office's own uploaded letterhead. Loaded on the click. The
 * cleaned blocks go to POST /api/v1/branding/letterhead-pdf, which prints them
 * and returns the file; nothing is kept there. The button's note says so.
 */
import type { BrandingScope } from "@/lib/branding/brandingVault";
import type { DocBlock } from "@/lib/docx/ooxml";
import { uploadedPdfChoice } from "@/lib/docx/exportPolicy";
import type { LetterheadData } from "./useLetterhead";

export const LETTERHEAD_PDF_FAILED_AR = "تعذّر إنشاء ملف PDF على ورقك المرفوع. أعد المحاولة، أو اطبع بترويسة الهوية.";
/** The server waits 15 seconds for its turn and prints for 30 at most. */
const PDF_TIMEOUT_MS = 60_000;
const READ_TIMEOUT_MS = 20_000;

export interface UploadedPdfInput {
  scope: BrandingScope;
  blocks: DocBlock[];
  filename: string;
}

function save(pdf: Blob, filename: string): void {
  const url = URL.createObjectURL(pdf);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The PDF, or an Error whose message is the sentence to show. */
async function requestPdf(scope: BrandingScope, blocks: DocBlock[]): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/branding/letterhead-pdf?scope=${scope}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blocks }),
      signal: AbortSignal.timeout(PDF_TIMEOUT_MS),
    });
    if (res.ok) return await res.blob();
  } catch {
    throw new Error(LETTERHEAD_PDF_FAILED_AR);
  }
  const body = (await res.json().catch(() => ({}))) as { error?: unknown };
  throw new Error(typeof body.error === "string" ? body.error : LETTERHEAD_PDF_FAILED_AR);
}

export async function downloadOnUploadedLetterhead({ scope, blocks, filename }: UploadedPdfInput): Promise<void> {
  save(await requestPdf(scope, blocks), filename);
}

/**
 * For a print that must not stop (the fee statement): the file ready to save,
 * or null whenever the uploaded letterhead cannot be used, whatever the reason.
 * The caller then prints with the identity's header, as before.
 */
export async function prepareOnUploadedLetterhead(scope: BrandingScope, blocks: DocBlock[], filename: string): Promise<(() => void) | null> {
  try {
    const res = await fetch(`/api/v1/branding?scope=${scope}`, { cache: "no-store", signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
    if (!res.ok) return null;
    const { letterheadPdf } = (await res.json()) as LetterheadData;
    if (uploadedPdfChoice(letterheadPdf).use !== "uploaded") return null;
    const pdf = await requestPdf(scope, blocks);
    return () => save(pdf, filename);
  } catch {
    return null;
  }
}
