"use client";

/**
 * LetterheadExportBar — q345: a finished AI document, as a real .docx or as print
 * or PDF, on the lawyer's or the firm's letterhead. Costs nothing: the document
 * was paid for when it was written. Word and the header print never leave the
 * browser, except to fetch the logo and the template.
 *
 * W-11 (owner v9 decision 4, 16 Dec 2026): when the office uploaded a PDF
 * letterhead and set its margins, the PDF button writes on that paper instead.
 * The server prints it (letterheadPdfKit), and the note says the text goes
 * there. If that fails, the reason is shown and the header print comes back.
 *
 * Who sees it: letterheadScopesFor. Clients and everyone else get nothing, and
 * keep the buttons the tools already had. The firm scope is offered to a lawyer
 * only when GET /api/v1/branding?scope=firm answers permissions.print (R32); the
 * server applies that same gate again to each read.
 *
 * l28 Track L (owner ٨): the AI result bar (AiResultActions) folds these same
 * buttons in behind its toggle «على الورق المروّس الرسمي» (LetterheadToggleExport).
 * There ExportButtons gets the bar's plain pair as `plain`, draws inline in the
 * bar's row, and falls back to that pair, with a note, whenever the letterhead
 * cannot be used (an error, or an identity with no name), so a lawyer is never
 * left without Word and print. Nowhere is an empty header printed.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FileDoc, FilePdf, Printer, SpinnerGap, Warning, Info } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { stripCitationMarkers } from "@/lib/ai/citationMarkers";
import type { BrandingScope } from "@/lib/branding/brandingVault";
import {
  exportableBlocks, letterheadExportChoice, letterheadIdentityUsable, letterheadScopesFor, LETTERHEAD_EMPTY_AR, uploadedPdfChoice,
} from "@/lib/docx/exportPolicy";
import type { DocBlock } from "@/lib/docx/ooxml";
import LetterheadPrintDocument from "./LetterheadPrintDocument";
import { useLetterhead } from "./useLetterhead";

const SCOPE_LABEL: Record<BrandingScope, string> = { lawyer: "ورقي الشخصي", firm: "ورق المكتب" };

interface BarProps {
  title: string;
  blocks: DocBlock[];
  filename: string;
}

export function ExportButtons({ scope, scopes, onScope, title, blocks, filename, plain, onExport }: BarProps & {
  scope: BrandingScope;
  scopes: BrandingScope[];
  onScope: (scope: BrandingScope) => void;
  /**
   * l28 Track L: the plain Word / print pair of the result bar. Set → the buttons
   * draw inline in the bar's row, and this pair stands in whenever the
   * letterhead cannot be used.
   */
  plain?: ReactNode;
  /** Called once a file was built or the print was asked for (the library's export log, owner v10 R30 Q22). */
  onExport?: (kind: "word" | "pdf" | "print") => void;
}) {
  const { isDark } = useTheme();
  const { state, identityFor } = useLetterhead(scope);
  const identity = identityFor();
  const [busy, setBusy] = useState<"word" | "pdf" | null>(null);
  const [pdfFailed, setPdfFailed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // A count, not a flag: some browsers never fire afterprint, and the next click must still print.
  const [printRun, setPrintRun] = useState(0);
  const safe = useMemo(() => exportableBlocks(blocks), [blocks]);
  const inline = plain !== undefined;
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";

  // Not signed in, no print permission, or no firm: nothing to offer.
  if (!inline && state.status === "error" && [401, 403, 404].includes(state.httpStatus)) return null;
  if (inline) {
    const choice = letterheadExportChoice({ toggleOn: true, status: state.status, identity });
    if (choice.use === "plain") {
      return (
        <>
          {plain}
          {choice.note && <p role="status" className={`flex w-full items-center gap-1 text-[11px] ${muted}`}><Warning size={12} /> {choice.note}</p>}
        </>
      );
    }
  }

  const data = state.status === "ready" ? state.data : null;
  const empty = state.status === "ready" && !letterheadIdentityUsable(identity);
  const disabled = !identity || empty || safe.length === 0;
  const pdf = uploadedPdfChoice(data?.letterheadPdf);
  const uploaded = pdf.use === "uploaded";
  const button = `flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-semibold disabled:opacity-50 ${isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-600"}`;

  async function downloadWord() {
    if (!identity || busy) return;
    setBusy("word");
    setMessage(null);
    try {
      const { downloadDocx } = await import("./exportKit");
      const { note } = await downloadDocx({ scope, blocks: safe, identity, docxUrl: data?.letterheadDocxUrl ?? null, filename });
      setMessage(note);
      onExport?.("word");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "تعذّر إنشاء ملف Word — انسخ النص");
    } finally {
      setBusy(null);
    }
  }

  async function downloadPdf() {
    if (busy) return;
    setBusy("pdf");
    setMessage(null);
    try {
      const { downloadOnUploadedLetterhead } = await import("./letterheadPdfKit");
      await downloadOnUploadedLetterhead({ scope, blocks: safe, filename });
      setPdfFailed(false);
      onExport?.("pdf");
    } catch (err) {
      setPdfFailed(true);
      setMessage(err instanceof Error ? err.message : "تعذّر إنشاء ملف PDF على ورقك المرفوع.");
    } finally {
      setBusy(null);
    }
  }

  const controls = (
    <>
      {scopes.length === 2 && (
        <select
          value={scope}
          onChange={(e) => onScope(e.target.value as BrandingScope)}
          aria-label="ورق أي جهة"
          className={`rounded-xl border px-2 py-2 text-[12px] font-semibold ${isDark ? "border-white/[0.07] bg-zinc-900 text-zinc-300" : "border-zinc-200 bg-white text-zinc-600"}`}
        >
          {scopes.map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
        </select>
      )}
      <button type="button" onClick={() => void downloadWord()} disabled={disabled || busy !== null} className={button}>
        {busy === "word" ? <SpinnerGap size={14} className="animate-spin" /> : <FileDoc size={14} />} Word على الورق الرسمي (.docx)
      </button>
      {uploaded && (
        <button type="button" onClick={() => void downloadPdf()} disabled={safe.length === 0 || busy !== null} className={button}>
          {busy === "pdf" ? <SpinnerGap size={14} className="animate-spin" /> : <FilePdf size={14} />} PDF على ورقك المرفوع
        </button>
      )}
      {(!uploaded || pdfFailed) && (
        <button type="button" onClick={() => setPrintRun((n) => n + 1)} onClickCapture={() => onExport?.("print")} disabled={disabled} className={button}>
          <Printer size={14} /> طباعة / حفظ PDF على الورق الرسمي
        </button>
      )}
    </>
  );
  const notes = (
    <>
      {state.status === "error" && (
        <p className={`flex w-full items-center gap-1 text-[11px] ${muted}`}><Warning size={12} /> {state.message}</p>
      )}
      {empty && (
        <p className={`flex w-full items-center gap-1 text-[11px] ${muted}`}><Warning size={12} /> {LETTERHEAD_EMPTY_AR}</p>
      )}
      {pdf.note && (
        <p className={`flex w-full items-start gap-1 text-[11px] leading-5 ${muted}`}><Info size={12} className="mt-1 flex-shrink-0" /> {pdf.note}</p>
      )}
      {message && <p className={`flex w-full items-center gap-1 text-[11px] ${muted}`} role="status"><Warning size={12} /> {message}</p>}
      {printRun > 0 && identity && (
        <LetterheadPrintDocument key={printRun} identity={identity} blocks={safe} title={stripCitationMarkers(title).trim()} onDone={() => setPrintRun(0)} />
      )}
    </>
  );

  if (inline) return <>{controls}{notes}</>;
  return (
    <div className="flex w-full flex-col gap-1.5" dir="rtl">
      <div className="flex flex-wrap items-center gap-2">{controls}</div>
      {notes}
    </div>
  );
}

/**
 * l28 Track L: the letterheads this account may print on — none for anyone but
 * a lawyer or a firm (no request is made for them). A firm member's firm paper
 * waits for the server's print permission (R32).
 */
export function useLetterheadScopes(): BrandingScope[] {
  const { userType, affiliation, loading, isLoggedIn } = useUser();
  const [firmPrint, setFirmPrint] = useState(false);

  const firmMember = !loading && isLoggedIn && userType === "lawyer" && affiliation?.entityType === "firm";
  useEffect(() => {
    if (!firmMember) return;
    let cancelled = false;
    fetch("/api/v1/branding?scope=firm", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { permissions?: { print?: boolean } } | null) => { if (!cancelled) setFirmPrint(body?.permissions?.print === true); })
      .catch(() => { if (!cancelled) setFirmPrint(false); });
    return () => { cancelled = true; };
  }, [firmMember]);

  if (loading || !isLoggedIn) return [];
  return letterheadScopesFor({ userType, affiliation }, firmPrint);
}

export default function LetterheadExportBar(props: BarProps) {
  const scopes = useLetterheadScopes();
  const [chosen, setChosen] = useState<BrandingScope>("lawyer");

  if (scopes.length === 0) return null;
  const scope = scopes.includes(chosen) ? chosen : scopes[0];
  return <ExportButtons key={scope} scope={scope} scopes={scopes} onScope={setChosen} {...props} />;
}
