"use client";

/**
 * l28 Track L (owner item ٨): a chat reply of «المستشار القانوني الذكي» exported
 * on the lawyer's or the firm's letterhead (Word / print / PDF), with the toggle
 * «على الورق المروّس الرسمي» of the result bar (ON by default; OFF, the plain
 * pair). Only an account with a letterhead (letterheadScopesFor: lawyers and
 * firms) sees «تصدير الرد»; nobody else's chat changes. The bar mounts for the
 * one reply opened, so a long chat does not read the letterhead once per reply.
 * The reply goes out as its text, without its source markers.
 */
import { useState } from "react";
import { FileDoc } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import { useUser } from "@/hooks/useUser";
import { letterheadScopesFor } from "@/lib/docx/exportPolicy";

/** The heading of a reply on paper: a neutral title, no tool or platform name (owner ٤٤٢(أ)). */
export const ASSISTANT_REPLY_LETTERHEAD_TITLE = "إفادة قانونية";

export function ReplyExport({ text, isDark }: { text: string; isDark: boolean }) {
  const user = useUser();
  const [open, setOpen] = useState(false);
  if (letterheadScopesFor({ userType: user.userType, affiliation: user.affiliation }, false).length === 0 || !text.trim()) return null;
  return (
    <div className="w-full space-y-2 px-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[10px] font-semibold transition ${
          isDark ? "text-zinc-500 hover:text-[#C8A762]" : "text-slate-500 hover:text-[#0B3D2E]"
        }`}
      >
        <FileDoc size={11} /> {open ? "إخفاء التصدير" : "تصدير الرد (Word / طباعة)"}
      </button>
      {open && (
        <AiResultActions
          text={text}
          filename="nzamy-assistant-reply"
          collectorSource="other"
          className="justify-start"
          letterhead={{ title: ASSISTANT_REPLY_LETTERHEAD_TITLE }}
        />
      )}
    </div>
  );
}
