"use client";

/**
 * LetterheadToggleExport — l28 Track L (owner item ٨): «ربط … الورق المروّس …
 * بجميع مخرجات التصدير (Word / طباعة / PDF) … مع خيار تفعيل/إيقاف الورق المروّس
 * عند التصدير».
 *
 * The Word and print of a result bar, for a lawyer or a firm (letterheadScopesFor):
 * the switch «على الورق المروّس الرسمي», ON by default, writes both on the
 * letterhead (LetterheadExportBar's own buttons, the scope picker included when
 * a lawyer may also print on his firm's paper); OFF, the plain pair comes back.
 * Everyone else gets the plain pair alone, exactly as before.
 *
 * The document is the tool's own blocks when it has a structure; otherwise the
 * exported text as paragraphs, so whatever the text carries (the quick answer's
 * «إجابة عامة بلا سند مرجعي — تحقق منها») is on the paper too. The identity comes
 * from GET /api/v1/branding, which falls back to the profile's or the firm's own
 * name, e-mail and phone when nothing is saved; a nameless one is never printed.
 */
import { useState, type ReactNode } from "react";
import { useTheme } from "@/components/ThemeProvider";
import type { BrandingScope } from "@/lib/branding/brandingVault";
import type { DocBlock } from "@/lib/docx/ooxml";
import { resultBlocks, safeFilename } from "@/lib/docx/plainDocx";
import { ExportButtons, useLetterheadScopes } from "./LetterheadExportBar";

export const LETTERHEAD_TOGGLE_LABEL_AR = "على الورق المروّس الرسمي";

export default function LetterheadToggleExport({ text, title, blocks, filename, plain, onExport }: {
  /** The exported text: the document when the tool gives no blocks. */
  text: string;
  /** The letterhead document's heading and the printed page's title. */
  title: string;
  blocks?: DocBlock[];
  filename: string;
  /** The plain Word / print pair: OFF, for every other account, and whenever the letterhead cannot be used. */
  plain: ReactNode;
  /** The letterhead's own Word / PDF / print, once done (the plain pair reports its own). */
  onExport?: (kind: "word" | "pdf" | "print") => void;
}) {
  const { isDark } = useTheme();
  const scopes = useLetterheadScopes();
  const [on, setOn] = useState(true);
  const [chosen, setChosen] = useState<BrandingScope>("lawyer");

  if (scopes.length === 0) return <>{plain}</>;
  const scope = scopes.includes(chosen) ? chosen : scopes[0];
  return (
    <>
      <label
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-semibold ${
          isDark ? "border-[#C8A762]/30 bg-[#C8A762]/5 text-[#C8A762]" : "border-[#0B3D2E]/20 bg-[#0B3D2E]/5 text-[#0B3D2E]"
        }`}
      >
        <input
          type="checkbox"
          role="switch"
          checked={on}
          aria-checked={on}
          onChange={(e) => setOn(e.target.checked)}
          className="h-3.5 w-3.5 cursor-pointer accent-[#0B3D2E]"
        />
        {LETTERHEAD_TOGGLE_LABEL_AR}
      </label>
      {on ? (
        <ExportButtons
          key={scope}
          scope={scope}
          scopes={scopes}
          onScope={setChosen}
          title={title}
          blocks={blocks ?? resultBlocks(text, title)}
          filename={safeFilename(filename)}
          plain={plain}
          onExport={onExport}
        />
      ) : plain}
    </>
  );
}
