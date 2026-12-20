"use client";

/**
 * «مشاركة المادة» (owner package 25-Nov §2.5, batch l16, B-12): a small share
 * button in the article's header, beside «نسخ». It opens a small sheet with
 *   - «مشاركة كصورة (قصاصة نظامي)»: a PNG card (royal green, the law's name,
 *     the article's label, its text — cut with «…» when long — the wordmark
 *     and nezamy.sa), previewed first, then shared through the system share
 *     sheet where the browser can share files, else downloaded. Owner v9
 *     (16 Dec 2026, OWN15-08): a QR code on it opens this very text on
 *     nezamy.sa, and the gold logo has no white square behind it;
 *   - «نسخ رابط المادة المباشر»: the page link with the article's anchor;
 *   - the link to WhatsApp, X and LinkedIn (those take a link, not an image).
 *
 * The card is drawn on a canvas with the page's own Arabic fonts (read from
 * the --font-cairo / --font-ibm-plex-sans-arabic variables next/font sets, and
 * loaded before drawing): canvas fillText shapes each whole line as the page
 * does, so the letters join correctly. No new dependency (_share-card.ts).
 *
 * The image is offered only for text this reader may read (`canImage`: never
 * a locked or repealed article) — the caller decides; the link is for everyone.
 * Two steps (preview, then «مشاركة» or «تنزيل»): building the card waits for
 * fonts, and a browser allows the share sheet only from a fresh click.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, DownloadSimple, LinkSimple, ShareNetwork, X } from "@phosphor-icons/react";
import { stripMarkdownMarks } from "@/lib/text/stripMarkdownMarks";
import { BASE_URL } from "@/lib/seo";
import { logLibraryExport } from "@/lib/library/exportLogClient";
import {
  articleShareUrl, clampLines, shareCardFileName, shareCardFooter, shareCardText, shareQrSymbol, wrapText,
  SHARE_CARD_HEIGHT as H, SHARE_CARD_WIDTH as W, SHARE_QR_QUIET,
} from "./_share-card";

const ROYAL = "#0B3D2E";
const ROYAL_DEEP = "#072a20";
const GOLD = "#C8A762";
const PAPER = "#F4EFE3";
const PAD = 84;

function fontVar(name: string, fallback: string): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch {
    return fallback;
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}

/** The link's code, or null when it cannot be made (the card is still shared, with the address in words). */
async function qrSymbolOf(link: string) {
  try {
    const mod = await import("qrcode");
    // CommonJS: the functions arrive as named exports or under `default`.
    const create = typeof mod.create === "function" ? mod.create : mod.default.create;
    return shareQrSymbol(link, (text, level) => create(text, { errorCorrectionLevel: level }).modules);
  } catch {
    return null;
  }
}

async function drawShareCard(input: { lawName: string; articleLabel: string; text: string; link: string }): Promise<Blob> {
  const brand = fontVar("--font-cairo", "Cairo, sans-serif");
  const body = fontVar("--font-ibm-plex-sans-arabic", brand);
  const sample = "نظامي المادة";
  await Promise.all([
    document.fonts?.load(`700 46px ${brand}`, sample),
    document.fonts?.load(`400 36px ${body}`, sample),
  ]).catch(() => undefined);
  const [logo, code] = await Promise.all([loadImage("/brand/nezamy-wordmark-gold.png"), qrSymbolOf(input.link)]);

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.setAttribute("dir", "rtl");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.direction = "rtl";
  ctx.textBaseline = "alphabetic";

  // Background and frame.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, ROYAL);
  bg.addColorStop(1, ROYAL_DEEP);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(200,167,98,0.45)";
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  const right = W - PAD;
  const maxWidth = W - 2 * PAD;

  // Wordmark (right) and «قصاصة نظامي» (left).
  let y = 80;
  if (logo && logo.naturalWidth > 0) {
    const h = 110;
    const w = (logo.naturalWidth / logo.naturalHeight) * h;
    ctx.drawImage(logo, right - w, y, w, h);
  }
  ctx.fillStyle = GOLD;
  ctx.font = `700 30px ${brand}`;
  ctx.textAlign = "left";
  ctx.fillText("قصاصة نظامي", PAD, y + 70);
  y += 110 + 80;

  // The law's name (two lines at most).
  ctx.textAlign = "right";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 46px ${brand}`;
  const measureTitle = (s: string) => ctx.measureText(s).width;
  const title = clampLines(wrapText(input.lawName, maxWidth, measureTitle), 2, maxWidth, measureTitle).lines;
  for (const line of title) {
    ctx.fillText(line, right, y);
    y += 66;
  }

  // The article's label in a gold pill.
  if (input.articleLabel) {
    ctx.font = `700 34px ${brand}`;
    const lw = Math.min(ctx.measureText(input.articleLabel).width + 48, maxWidth);
    const top = y - 10;
    ctx.fillStyle = GOLD;
    roundedRect(ctx, right - lw, top, lw, 62, 18);
    ctx.fillStyle = ROYAL;
    ctx.fillText(input.articleLabel, right - 24, top + 43, lw - 48);
    y = top + 62 + 56;
  }

  // Divider.
  ctx.strokeStyle = "rgba(200,167,98,0.35)";
  ctx.beginPath();
  ctx.moveTo(PAD, y - 20);
  ctx.lineTo(right, y - 20);
  ctx.stroke();
  y += 36;

  // The text, cut with «…» to the room left above the footer; a long one in a smaller size, so less is cut.
  const { textBottom, divider, qr } = shareCardFooter(code?.size ?? null);
  ctx.fillStyle = PAPER;
  const measureBody = (s: string) => ctx.measureText(s).width;
  const fit = (size: number, height: number) => {
    ctx.font = `400 ${size}px ${body}`;
    const room = Math.max(1, Math.floor((textBottom - y) / height) + 1);
    return { lineHeight: height, ...clampLines(wrapText(input.text, maxWidth, measureBody), room, maxWidth, measureBody) };
  };
  let fitted = fit(36, 62);
  if (fitted.truncated) fitted = fit(32, 54);
  const { lines, lineHeight } = fitted;
  for (const line of lines) {
    if (line === "") {
      y += lineHeight / 2;
      continue;
    }
    ctx.fillText(line, right, y);
    y += lineHeight;
  }

  // Footer: the library and the address; beside them the code that opens this text.
  ctx.strokeStyle = "rgba(200,167,98,0.35)";
  ctx.beginPath();
  ctx.moveTo(PAD, divider);
  ctx.lineTo(right, divider);
  ctx.stroke();
  const middle = qr ? qr.y + qr.size / 2 : H - 96;
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `600 ${qr ? 32 : 28}px ${brand}`;
  ctx.fillText("المكتبة القانونية — نظامي", right, qr ? middle - 44 : middle);
  if (qr) {
    ctx.fillStyle = PAPER;
    ctx.font = `400 28px ${body}`;
    ctx.fillText("امسح الرمز لفتح النص في موضعه", right, middle + 6);
  }
  ctx.direction = "ltr";
  ctx.textAlign = qr ? "right" : "left";
  ctx.fillStyle = GOLD;
  ctx.font = `700 34px ${brand}`;
  ctx.fillText("nezamy.sa", qr ? right : PAD, qr ? middle + 64 : middle);

  if (qr && code) {
    ctx.fillStyle = "#FFFFFF";
    roundedRect(ctx, qr.x, qr.y, qr.size, qr.size, 12);
    ctx.fillStyle = ROYAL;
    for (let row = 0; row < code.size; row++) {
      for (let col = 0; col < code.size; col++) {
        if (code.symbol.get(row, col)) {
          ctx.fillRect(qr.x + (col + SHARE_QR_QUIET) * qr.cell, qr.y + (row + SHARE_QR_QUIET) * qr.cell, qr.cell, qr.cell);
        }
      }
    }
  }

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"));
}

type Card = { url: string; file: File; canShareFile: boolean };

export function ArticleShareButton({
  articleId, lawName, articleLabel, text, canImage, isDark, label = "مشاركة المادة",
}: {
  articleId: string;
  lawName: string;
  /** «المادة الأولى» — how the card names the article. */
  articleLabel: string;
  /** The article's text as stored (Markdown allowed); used only when `canImage`. */
  text: string;
  /** May this reader get the text as an image? Never for a locked or repealed article. */
  canImage: boolean;
  isDark: boolean;
  /** The button's accessible name; a regulation block names itself (owner v9, OWN15-07 ب). */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [card, setCard] = useState<Card | null>(null);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const link = () => (typeof window === "undefined" ? "" : articleShareUrl(window.location.origin, window.location.pathname, articleId));

  // l16 review: the image's object URL is released on close, on a rebuild and
  // when the card unmounts with the menu still open (the page navigates away).
  const cardUrlRef = useRef<string | null>(null);
  useEffect(() => {
    cardUrlRef.current = card?.url ?? null;
  }, [card]);
  useEffect(() => () => {
    if (cardUrlRef.current) URL.revokeObjectURL(cardUrlRef.current);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setError(null);
    setCard((c) => {
      if (c) URL.revokeObjectURL(c.url);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  async function copyLink() {
    setError(null);
    try {
      await navigator.clipboard.writeText(link());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("تعذّر النسخ في هذا المتصفح — انسخ الرابط من شريط العنوان.");
    }
  }

  async function buildCard() {
    if (!canImage || building) return;
    setBuilding(true);
    setError(null);
    try {
      const blob = await drawShareCard({
        lawName, articleLabel, text: shareCardText(text, stripMarkdownMarks),
        // The site's own address, not this host's: the image travels.
        link: articleShareUrl(BASE_URL, window.location.pathname, articleId),
      });
      const file = new File([blob], shareCardFileName(lawName, articleLabel), { type: "image/png" });
      const canShareFile = typeof navigator !== "undefined" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
      const url = URL.createObjectURL(blob);
      setCard((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url, file, canShareFile };
      });
    } catch {
      setError("تعذّر تجهيز الصورة في هذا المتصفح.");
    } finally {
      setBuilding(false);
    }
  }

  async function shareCard() {
    if (!card) return;
    try {
      await navigator.share({ files: [card.file], title: `${lawName} — ${articleLabel}`, text: link() });
      logLibraryExport("image", { chars: shareCardText(text, stripMarkdownMarks).length });
    } catch {
      // Cancelled by the reader, or refused: the download stays offered.
    }
  }

  function downloadCard() {
    if (!card) return;
    const a = document.createElement("a");
    a.href = card.url;
    a.download = card.file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    logLibraryExport("image", { chars: shareCardText(text, stripMarkdownMarks).length });
  }

  const shareText = encodeURIComponent(`${lawName} — ${articleLabel}`);
  const item = `flex w-full items-center gap-2 min-h-11 rounded-xl px-3 text-[13px] font-bold transition ${isDark ? "text-zinc-200 hover:bg-white/[0.06]" : "text-slate-700 hover:bg-slate-100"}`;
  const pill = `inline-flex items-center justify-center gap-1.5 min-h-11 rounded-xl px-4 text-[13px] font-bold transition`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        className={`min-w-11 min-h-11 inline-flex items-center justify-center p-2 rounded-lg transition flex-shrink-0 ${isDark ? "hover:bg-white/[0.06] text-zinc-400" : "hover:bg-slate-100 text-slate-500"}`}
      >
        <ShareNetwork size={12} />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[70]" dir="rtl" onClick={(e) => e.stopPropagation()}>
          <div className="absolute inset-0 bg-black/50" onClick={close} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={label}
            className={`absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-2xl border p-4 sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[420px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl ${isDark ? "bg-zinc-900 border-white/[0.08]" : "bg-white border-slate-200"}`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className={`text-[14px] font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>مشاركة {articleLabel}</p>
              <button type="button" onClick={close} aria-label="إغلاق" className={`min-w-11 min-h-11 inline-flex items-center justify-center rounded-lg ${isDark ? "text-zinc-400 hover:bg-white/10" : "text-slate-500 hover:bg-slate-100"}`}>
                <X size={16} />
              </button>
            </div>

            {card ? (
              <div className="space-y-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview, not a page image */}
                <img src={card.url} alt={`قصاصة نظامي: ${lawName} — ${articleLabel}`} className="mx-auto w-full max-w-[300px] rounded-xl border border-black/10" />
                <div className="flex flex-wrap justify-center gap-2">
                  {card.canShareFile && (
                    <button type="button" onClick={() => void shareCard()} className={`${pill} text-white`} style={{ background: ROYAL }}>
                      <ShareNetwork size={14} /> مشاركة الصورة
                    </button>
                  )}
                  <button type="button" onClick={downloadCard} className={`${pill} border ${isDark ? "border-white/15 text-zinc-200" : "border-slate-200 text-slate-700"}`}>
                    <DownloadSimple size={14} /> تنزيل الصورة
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                {canImage && (
                  <button type="button" onClick={() => void buildCard()} disabled={building} className={`${item} disabled:opacity-60`}>
                    <ShareNetwork size={14} className="text-[#C8A762]" />
                    {building ? "جارٍ تجهيز الصورة…" : "مشاركة كصورة (قصاصة نظامي)"}
                  </button>
                )}
                <button type="button" onClick={() => void copyLink()} className={item}>
                  {copied ? <Check size={14} className="text-emerald-500" /> : <LinkSimple size={14} className="text-[#C8A762]" />}
                  {copied ? "نُسخ رابط المادة" : "نسخ رابط المادة المباشر"}
                </button>
                <div className={`flex flex-wrap gap-2 pt-2 text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-slate-600"}`}>
                  <a className="inline-flex items-center min-h-11 px-2 underline-offset-4 hover:underline" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${shareText}%20${encodeURIComponent(link())}`}>واتساب</a>
                  <a className="inline-flex items-center min-h-11 px-2 underline-offset-4 hover:underline" target="_blank" rel="noopener noreferrer" href={`https://twitter.com/intent/tweet?text=${shareText}&url=${encodeURIComponent(link())}`}>إكس</a>
                  <a className="inline-flex items-center min-h-11 px-2 underline-offset-4 hover:underline" target="_blank" rel="noopener noreferrer" href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link())}`}>لينكدإن</a>
                </div>
              </div>
            )}
            {error && <p role="alert" className={`mt-2 text-[12px] ${isDark ? "text-red-400" : "text-red-600"}`}>{error}</p>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
