"use client";

/**
 * PdfMarginsEditor — W-11 (owner v9 decision 4, 16 Dec 2026): the top and
 * bottom margins of an uploaded PDF letterhead, chosen at upload (3 cm and 2 cm
 * to start) and changeable later, with a live sample page on the file itself.
 *
 * `file` is the one just picked; null = the letterhead already in the vault,
 * read through GET /api/v1/branding/export-file. A file the export could not
 * use is refused here, before it is sent; the server checks it again.
 */
import { useEffect, useId, useRef, useState } from "react";
import { ArrowSquareOut, SpinnerGap, Warning } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import type { BrandingScope } from "@/lib/branding/brandingVault";
import { A4_MM, cmAr, cmToMm, DEFAULT_PDF_MARGINS, mmToCmText, parsePdfMargins, PDF_MARGIN_LIMITS, type PdfMargins } from "@/lib/branding/letterheadMargins";

/** Long enough to finish typing «٢٫٥», short enough to feel live. */
const PREVIEW_DELAY_MS = 350;

export default function PdfMarginsEditor({ scope, file, initial, busy, saveLabel, onSave, onCancel }: {
  scope: BrandingScope;
  file: File | null;
  initial: PdfMargins | null;
  busy: boolean;
  saveLabel: string;
  onSave: (margins: PdfMargins) => void;
  onCancel: () => void;
}) {
  const { isDark } = useTheme();
  const id = useId();
  const start = initial ?? DEFAULT_PDF_MARGINS;
  const [top, setTop] = useState(mmToCmText(start.topMm));
  const [bottom, setBottom] = useState(mmToCmText(start.bottomMm));
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; failed: boolean } | null>(null);

  /** The address of the sample on screen: released when the next one takes its place, and on closing. */
  const shown = useRef("");
  // This form opens on a click, never on the server. A phone that cannot draw a PDF inside a page would download it.
  const [inlinePdf] = useState(() => typeof navigator !== "undefined" && navigator.pdfViewerEnabled === true);

  useEffect(() => () => URL.revokeObjectURL(shown.current), []);

  const parsed = parsePdfMargins(cmToMm(top), cmToMm(bottom));
  const topMm = parsed.ok ? parsed.margins.topMm : null;
  const bottomMm = parsed.ok ? parsed.margins.bottomMm : null;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setBytes(null);
      setFileError(null);
      try {
        let source: Blob | null = file;
        if (!source) {
          const res = await fetch(`/api/v1/branding/export-file?scope=${scope}&kind=letterhead_pdf`, { cache: "no-store" });
          if (!res.ok) throw new Error("read");
          source = await res.blob();
        }
        const read = new Uint8Array(await source.arrayBuffer());
        const { readLetterheadPdf } = await import("@/lib/branding/letterheadPdf");
        const checked = await readLetterheadPdf(read);
        if (cancelled) return;
        if (checked.ok) setBytes(read);
        else setFileError(checked.error);
      } catch {
        if (!cancelled) setFileError("تعذّر فتح ملف PDF. أعد المحاولة.");
      }
    })();
    return () => { cancelled = true; };
  }, [file, scope]);

  useEffect(() => {
    if (!bytes || topMm === null || bottomMm === null) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { letterheadPreview } = await import("./letterheadPreview");
        const pdf = await letterheadPreview(bytes, { topMm, bottomMm });
        if (cancelled) return;
        URL.revokeObjectURL(shown.current);
        shown.current = URL.createObjectURL(pdf);
        setPreview({ url: shown.current, failed: false });
      } catch {
        if (!cancelled) setPreview({ url: "", failed: true });
      }
    }, PREVIEW_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bytes, topMm, bottomMm]);

  const tp = isDark ? "text-white" : "text-slate-800";
  const ts = isDark ? "text-zinc-400" : "text-slate-500";
  const line = isDark ? "border-white/[0.08]" : "border-slate-200";
  const input = `w-full rounded-lg border px-2.5 py-2 text-[13px] ${line} ${isDark ? "bg-zinc-900 text-zinc-200" : "bg-white text-slate-700"}`;
  const plain = `inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-[12px] font-semibold disabled:opacity-50 ${line} ${isDark ? "text-zinc-300" : "text-slate-600"}`;
  const share = (mm: number) => `${(mm / A4_MM.height) * 100}%`;

  return (
    <div role="group" aria-label="هوامش الورق المروّس" className={`mt-3 space-y-3 border-t pt-3 ${line}`}>
      {file && <p className={`truncate text-[11px] ${ts}`} dir="auto">{file.name}</p>}
      <div className="grid gap-4 sm:grid-cols-[190px_minmax(0,1fr)]">
        <div className="space-y-3">
          <div>
            <label htmlFor={`${id}-top`} className={`mb-1 block text-[12px] font-semibold ${tp}`}>الهامش العلوي (سم)</label>
            <input id={`${id}-top`} value={top} onChange={(e) => setTop(e.target.value)} inputMode="decimal" dir="ltr" maxLength={5} autoFocus aria-describedby={`${id}-hint`} className={input} />
          </div>
          <div>
            <label htmlFor={`${id}-bottom`} className={`mb-1 block text-[12px] font-semibold ${tp}`}>الهامش السفلي (سم)</label>
            <input id={`${id}-bottom`} value={bottom} onChange={(e) => setBottom(e.target.value)} inputMode="decimal" dir="ltr" maxLength={5} aria-describedby={`${id}-hint`} className={input} />
          </div>
          <p id={`${id}-hint`} className={`text-[11px] leading-5 ${ts}`}>
            العلوي من {cmAr(PDF_MARGIN_LIMITS.minMm)} إلى {cmAr(PDF_MARGIN_LIMITS.maxTopMm)} سم، والسفلي من {cmAr(PDF_MARGIN_LIMITS.minMm)} إلى {cmAr(PDF_MARGIN_LIMITS.maxBottomMm)} سم. اجعلهما أكبر من ترويسة ورقك وتذييله حتى لا يُكتب فوقهما.
          </p>
          {!parsed.ok && <p role="alert" className="text-[11px] leading-5 text-red-500">{parsed.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => { if (parsed.ok) onSave(parsed.margins); }}
              disabled={busy || !bytes || !parsed.ok}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0B3D2E] px-3 py-2 text-[12px] font-semibold text-white disabled:opacity-50"
            >
              {busy && <SpinnerGap size={13} className="animate-spin" />} {saveLabel}
            </button>
            <button type="button" onClick={onCancel} disabled={busy} className={plain}>إلغاء</button>
          </div>
        </div>

        <div className="min-w-0">
          {fileError ? (
            <p role="alert" className="flex items-start gap-1.5 text-[12px] leading-5 text-red-500"><Warning size={14} className="mt-0.5 flex-shrink-0" /> {fileError}</p>
          ) : !bytes || !preview ? (
            <p role="status" className={`flex items-center gap-2 text-[12px] ${ts}`}><SpinnerGap size={14} className="animate-spin" /> جارٍ تجهيز المعاينة…</p>
          ) : preview.failed ? (
            <p role="status" className={`flex items-start gap-1.5 text-[12px] leading-5 ${ts}`}><Warning size={14} className="mt-0.5 flex-shrink-0" /> تعذّر عرض المعاينة في هذا المتصفح. يمكنك حفظ الهوامش ثم تجربة تصدير مستند.</p>
          ) : (
            <>
              {inlinePdf ? (
                <iframe src={`${preview.url}#toolbar=0&navpanes=0&view=Fit`} title="معاينة صفحة على ورقك المروّس" className={`h-[460px] w-full rounded-lg border ${line}`} />
              ) : (
                // The shape of the page here; the page itself through the link below. Paper: white in both themes, inline like LetterheadSheet.
                <div aria-hidden="true" className="relative mx-auto w-40 overflow-hidden rounded" style={{ aspectRatio: `${A4_MM.width} / ${A4_MM.height}`, background: "#FFFFFF", border: "1px solid #D1D5DB", color: "#4B5563" }}>
                  <div className="absolute inset-x-0 top-0 border-b border-dashed border-red-400 bg-[#C8A762]/30" style={{ height: share(topMm ?? start.topMm) }} />
                  <div className="absolute inset-x-0 bottom-0 border-t border-dashed border-red-400 bg-[#C8A762]/30" style={{ height: share(bottomMm ?? start.bottomMm) }} />
                  <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold">نص المستند</span>
                </div>
              )}
              <p className={`mt-2 text-[11px] leading-5 ${ts}`}>الخطان المتقطعان هما حدّا الكتابة، ولا يظهران في ملفاتك.</p>
              <a href={preview.url} target="_blank" rel="noopener" className={`mt-1 ${plain}`}><ArrowSquareOut size={13} /> فتح المعاينة كاملة</a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
