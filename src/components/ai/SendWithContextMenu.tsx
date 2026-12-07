"use client";

/**
 * «إرسال مع السياق إلى ▾» — T17a (batch l11), on the /ai/analyze result
 * («إحاطة القضية وطلبات الموكل»; l28 E: the whole case file, client requests
 * included). Hands the result to another tool as context, in this tab:
 *   - المستشار القانوني الذكي (its chat mode): prefills its message box (assistantHandoff.ts);
 *   - الصائغ القانوني: prefills the facts field (transcriptHandoff.ts, the
 *     drafter's existing ?from=transcript path).
 * Nothing is sent or charged by the move: the lawyer reviews and sends there.
 * l28 fix round 1 (M5): the assistant's box takes ASSISTANT_HANDOFF_MAX_CHARS of
 * context, so a caller may hand it its own shortened copy (`assistantText`, the
 * case brief with the client requests first); the menu item says when the
 * assistant gets a shortened copy. The drafter still gets the whole `text`.
 * «حفظ في المجمّع» is the result bar's own «أضف للمجمّع» (AiResultActions).
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CaretDown, PaperPlaneRight } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { ASSISTANT_HANDOFF_MAX_CHARS, writeAssistantHandoff } from "@/lib/ai/assistantHandoff";
import { DRAFTER_TRANSCRIPT_URL, sessionStorageOrNull, writeTranscriptHandoff } from "@/lib/ai/transcriptHandoff";

const TARGETS = [
  // l28 (owner ٩): the assistant is the chat mode of «المستشار القانوني الذكي».
  { id: "assistant", label: "المستشار القانوني الذكي", url: "/ai/assistant?mode=chat" },
  { id: "drafter", label: "الصائغ القانوني", url: DRAFTER_TRANSCRIPT_URL },
] as const;

export default function SendWithContextMenu({ text, sourceLabel, assistantText, assistantShortened }: {
  text: string;
  sourceLabel: string;
  /** What the assistant gets instead of `text` (already within its limit). */
  assistantText?: string;
  /** The caller shortened `assistantText`; without it, a text over the limit counts as shortened. */
  assistantShortened?: boolean;
}) {
  const forAssistant = assistantText ?? text;
  const shortened = assistantShortened ?? forAssistant.trim().length > ASSISTANT_HANDOFF_MAX_CHARS;
  const { isDark } = useTheme();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function send(target: (typeof TARGETS)[number]) {
    setOpen(false);
    const storage = sessionStorageOrNull();
    const ok = target.id === "assistant"
      ? writeAssistantHandoff(storage, forAssistant, sourceLabel, Date.now(), { shortened })
      : writeTranscriptHandoff(storage, text, sourceLabel).ok;
    if (!ok) {
      setError("تعذّر نقل النص في هذا المتصفح — انسخه والصقه يدوياً.");
      return;
    }
    setError(null);
    router.push(target.url);
  }

  const btn = `inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-semibold transition-all ${isDark ? "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 shadow-sm"}`;

  return (
    <div ref={ref} className="relative inline-block" dir="rtl">
      <button type="button" onClick={() => setOpen((v) => !v)} disabled={!text.trim()} aria-haspopup="menu" aria-expanded={open} className={`${btn} disabled:opacity-50`}>
        <PaperPlaneRight size={14} /> إرسال مع السياق إلى <CaretDown size={11} />
      </button>
      {open && (
        <div role="menu" className={`absolute right-0 top-full z-50 mt-1.5 w-48 overflow-hidden rounded-2xl border shadow-xl ${isDark ? "border-white/[0.08] bg-zinc-900" : "border-slate-200 bg-white"}`}>
          {TARGETS.map((t) => (
            <button key={t.id} type="button" role="menuitem" onClick={() => send(t)}
              className={`block w-full px-3.5 py-2.5 text-right text-[12px] font-medium ${isDark ? "text-zinc-300 hover:bg-white/[0.05]" : "text-slate-600 hover:bg-slate-50"}`}>
              {t.label}
              {t.id === "assistant" && shortened && (
                <span className={`mt-0.5 block text-[10px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>تصله نسخة مختصرة لطول النص</span>
              )}
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className={`mt-1 text-[11px] ${isDark ? "text-red-400" : "text-red-600"}`}>{error}</p>}
    </div>
  );
}
