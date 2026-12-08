"use client";

import Link from "next/link";
import type { ToolAccess } from "@/lib/ai/toolStatusClient";
import { libraryAiAccessCopy } from "@/lib/ai/libraryAiAccessCopy";

/**
 * LibraryAiRefusal — owner reply of 8 Dec 2026, note 1: why the library
 * assistant is closed to this account, in place of the question box on the
 * /laws AI tab and on /laws/research. The words and the link come from
 * libraryAiAccessCopy (the real reason: the licence, the account type, a
 * failed check, the tool switched off — «قريباً» only for that last one).
 */
export default function LibraryAiRefusal({
  access,
  isDark,
  loginNext,
  onRetry,
}: {
  access: ToolAccess;
  isDark: boolean;
  loginNext: string;
  onRetry: () => void;
}) {
  const copy = libraryAiAccessCopy(access, loginNext);
  return (
    <div
      role="status"
      className={`whitespace-pre-line rounded-xl border px-4 py-4 text-[13px] leading-relaxed ${
        isDark ? "border-[#C8A762]/25 bg-[#C8A762]/[0.06] text-zinc-200" : "border-amber-200 bg-amber-50 text-amber-900"
      }`}
    >
      <p className="mb-1 font-bold">{copy.title}</p>
      {copy.body}
      {(copy.action || copy.retry) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {copy.action && (
            <Link
              href={copy.action.href}
              className="inline-flex items-center rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12.5px] font-bold text-white hover:opacity-90"
            >
              {copy.action.label}
            </Link>
          )}
          {copy.retry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12.5px] font-bold text-white hover:opacity-90"
            >
              إعادة المحاولة
            </button>
          )}
        </div>
      )}
    </div>
  );
}
