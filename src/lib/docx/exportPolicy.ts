/**
 * exportPolicy.ts — q345: who sees the export bar on which letterhead, and what
 * may reach the paper. Pure; the bar only draws the answer. The server still
 * decides each read: this list only says what to offer.
 */
import { stripCitationMarkers } from "../ai/citationMarkers.ts";
import { marginsAr, type PdfMargins } from "../branding/letterheadMargins.ts";
import type { DocBlock } from "./ooxml.ts";

/**
 * A lawyer: his own, plus the firm's when he is a firm member with `firmPrint`
 * (the existing permissions.print: owner, managing partner, office admin; R32).
 * A firm account: the firm's. Everyone else: nothing, so clients keep today's
 * buttons and never see the bar.
 */
export function letterheadScopesFor(
  user: { userType: string | null; affiliation?: { entityType?: string } | null },
  firmPrint: boolean,
): ("lawyer" | "firm")[] {
  if (user.userType === "lawyer") return user.affiliation?.entityType === "firm" && firmPrint ? ["lawyer", "firm"] : ["lawyer"];
  if (user.userType === "firm") return ["firm"];
  return [];
}

/** l28 Track L: the identity has no name yet, so the letterhead would print an empty header. */
export const LETTERHEAD_EMPTY_AR = "لا يحمل ورقك المروّس اسماً بعد — أكمله من خزنة الهوية";
/** l28 Track L: said whenever the toggle is ON but the file goes out plain, so it is never taken for a letterhead one. */
export const LETTERHEAD_FALLBACK_AR = "يُصدَّر الملف بلا ترويسة";
const LETTERHEAD_UNREAD_AR = "تعذّر تحميل الورق المروّس";

/**
 * l28 Track L: is there an issuer to print? A name in either language. With no
 * saved vault the server already falls back to the profile's or the firm's own
 * name, e-mail and phone (`saved: false`); this only refuses what is still
 * nameless, so an empty letterhead is never printed.
 */
export function letterheadIdentityUsable(identity: { nameAr: string; nameEn: string } | null | undefined): boolean {
  return !!identity && (identity.nameAr.trim() !== "" || identity.nameEn.trim() !== "");
}

export type LetterheadExportUse = "letterhead" | "plain" | "wait";

/**
 * l28 Track L: what the result bar's Word and print write with, for a lawyer or a
 * firm (only they see the toggle «على الورق المروّس الرسمي»). OFF → the plain pair.
 * ON → the letterhead once it is read and named ("wait": its buttons stay
 * disabled while it loads); an error or a nameless identity → the plain pair
 * with a note saying the file goes out without a header.
 */
export function letterheadExportChoice(v: {
  toggleOn: boolean;
  status: "loading" | "ready" | "error";
  identity: { nameAr: string; nameEn: string } | null;
}): { use: LetterheadExportUse; note: string | null } {
  if (!v.toggleOn) return { use: "plain", note: null };
  if (v.status === "loading") return { use: "wait", note: null };
  if (v.status === "error") return { use: "plain", note: `${LETTERHEAD_UNREAD_AR}؛ ${LETTERHEAD_FALLBACK_AR}` };
  if (!letterheadIdentityUsable(v.identity)) return { use: "plain", note: `${LETTERHEAD_EMPTY_AR}؛ ${LETTERHEAD_FALLBACK_AR}` };
  return { use: "letterhead", note: null };
}

/**
 * W-11 (owner v9 decision 4, 16 Dec 2026): what the PDF button writes on when
 * the office uploaded a PDF letterhead, and the sentence beside it. A
 * letterhead whose margins are not set yet keeps the generated header, as
 * before. Word cannot carry a PDF page, and the note says so.
 */
export function uploadedPdfChoice(
  pdf: { margins: PdfMargins | null; ready: boolean } | null | undefined,
): { use: "uploaded" | "identity"; note: string | null } {
  if (!pdf) return { use: "identity", note: null };
  if (!pdf.margins) return { use: "identity", note: "لم تُحدَّد هوامش ملف PDF المرفوع، فتُطبع ترويسة الهوية. حدّدها من خزنة الهوية ليُكتب عليه." };
  if (!pdf.ready) return { use: "identity", note: "الحفظ على ملف PDF المرفوع غير متاح الآن، فتُطبع ترويسة الهوية." };
  return {
    use: "uploaded",
    note: `يُكتب ملف PDF على ورقك المرفوع بهوامش ${marginsAr(pdf.margins)}، ويُرسل نص المستند إلى المنصة لإنشاء الملف ولا يُحفظ فيها. ملف Word لا يحمل خلفية PDF: يُكتب على قالب Word المرفوع، وإن لم يوجد فبترويسة الهوية.`,
  };
}

/**
 * The last wall before the paper: both exports pass through here, whatever a
 * tool's helper did, so no raw [S1] is ever printed or written. A block left
 * empty by that is dropped.
 */
export function exportableBlocks(blocks: DocBlock[]): DocBlock[] {
  const clean = (text: string) => stripCitationMarkers(text).trim();
  const out: DocBlock[] = [];
  for (const block of blocks) {
    if (block.kind === "list") {
      const items = block.items.map(clean).filter(Boolean);
      if (items.length) out.push({ ...block, items });
    } else if (block.kind === "table") {
      // N13: cells are data the lawyer stored, cleaned the same way; an empty cell stays a cell.
      const rows = block.rows.map((r) => r.map(clean)).filter((r) => r.some(Boolean));
      if (rows.length) out.push({ ...block, header: block.header.map(clean), rows });
    } else if (block.kind === "signature") {
      const lines = block.lines.map(clean).filter(Boolean);
      if (lines.length) out.push({ ...block, lines });
    } else {
      const text = clean(block.text);
      if (text) out.push({ ...block, text });
    }
  }
  return out;
}

/**
 * A text from the AI as paragraphs: no source markers, one paragraph per line
 * (Word stretches a justified line that ends in a line break), none empty.
 */
export function documentParagraphs(text: string): DocBlock[] {
  return stripCitationMarkers(text)
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ kind: "para", text: line }));
}

/** Resolves when `check` is true or the time is up: printing must never hang on a slow image. */
export function waitUntil(check: () => boolean, opts: { timeoutMs: number; intervalMs: number }): Promise<boolean> {
  return new Promise((resolve) => {
    const deadline = Date.now() + opts.timeoutMs;
    const tick = () => {
      if (check()) return resolve(true);
      if (Date.now() >= deadline) return resolve(false);
      setTimeout(tick, opts.intervalMs);
    };
    tick();
  });
}
