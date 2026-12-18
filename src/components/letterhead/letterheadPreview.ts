/**
 * letterheadPreview.ts — W-11: the sample page of the margins form, made in the
 * browser. The uploaded page is read the way the export reads it
 * (letterheadSheet), and a sample Arabic text fills the space the two margins
 * leave, so the lawyer sees where the first and the last line fall on his own
 * paper. The dashed lines mark the limits; no exported file carries them.
 */
import { rgb } from "pdf-lib";
import { A4_MM, PDF_SIDE_MARGIN_MM, type PdfMargins } from "@/lib/branding/letterheadMargins";
import { A4_PT, letterheadSheet, PT_PER_MM } from "@/lib/branding/letterheadPdf";

const PX_PER_MM = 6;
/** The export's text: 11pt on 1.8 lines, a 15pt title. */
const TEXT_PX = (11 / PT_PER_MM) * PX_PER_MM;
const TITLE_PX = (15 / PT_PER_MM) * PX_PER_MM;
const LINE_PX = TEXT_PX * 1.8;
const FONT = '"IBM Plex Sans Arabic", "Noto Naskh Arabic", "Noto Sans Arabic", Tahoma, "Segoe UI", Arial, sans-serif';

const TITLE_AR = "عنوان المستند";
const SAMPLE_AR =
  "هذا نص تجريبي يوضّح موضع الكتابة على ورقك المروّس. يبدأ النص بعد الهامش العلوي وينتهي قبل الهامش السفلي، وتتكرر الهوامش نفسها في كل صفحة من المستند.";

function wrapped(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return line ? [...lines, line] : lines;
}

async function sampleText(widthMm: number, heightMm: number): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(widthMm * PX_PER_MM);
  canvas.height = Math.round(heightMm * PX_PER_MM);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#1F2937";
  ctx.direction = "rtl";
  ctx.textBaseline = "middle";

  ctx.font = `700 ${TITLE_PX}px ${FONT}`;
  ctx.textAlign = "center";
  let y = TITLE_PX;
  ctx.fillText(TITLE_AR, canvas.width / 2, y);
  y += TITLE_PX + LINE_PX / 2;

  ctx.font = `400 ${TEXT_PX}px ${FONT}`;
  ctx.textAlign = "right";
  const lines = wrapped(ctx, SAMPLE_AR, canvas.width);
  for (let i = 0; y + LINE_PX / 2 <= canvas.height; i++) {
    ctx.fillText(lines[i % lines.length], canvas.width, y);
    y += i % lines.length === lines.length - 1 ? LINE_PX * 1.3 : LINE_PX;
  }

  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("canvas");
  return new Uint8Array(await png.arrayBuffer());
}

export async function letterheadPreview(bytes: Uint8Array, m: PdfMargins): Promise<Blob> {
  const { doc, page } = await letterheadSheet(bytes);
  const width = A4_MM.width - 2 * PDF_SIDE_MARGIN_MM;
  const height = A4_MM.height - m.topMm - m.bottomMm;
  const text = await doc.embedPng(await sampleText(width, height));
  page.drawImage(text, { x: PDF_SIDE_MARGIN_MM * PT_PER_MM, y: m.bottomMm * PT_PER_MM, width: width * PT_PER_MM, height: height * PT_PER_MM });
  for (const y of [m.bottomMm * PT_PER_MM, A4_PT.height - m.topMm * PT_PER_MM]) {
    page.drawLine({ start: { x: 0, y }, end: { x: A4_PT.width, y }, thickness: 0.8, dashArray: [6, 4], color: rgb(0.78, 0.2, 0.2) });
  }
  return new Blob([(await doc.save()) as BlobPart], { type: "application/pdf" });
}
