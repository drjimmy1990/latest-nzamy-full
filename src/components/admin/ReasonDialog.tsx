"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Check, SpinnerGap, X } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { BAN_REASON_MAX, BAN_REASON_MIN, parseBanReason } from "@/lib/auth/accountBan";
import { toArabicDigits } from "@/lib/services/arabicCount";

/**
 * A decision that needs a written reason (owner v10, 19 Dec 2026): lifting a
 * suspension, verifying by hand, rejecting a verification. The frame is
 * DeleteAndBanDialog's. `onSubmit` sends the request and throws the Arabic error to
 * show here; when it resolves the caller closes the dialog. The server checks the
 * reason again.
 */
export default function ReasonDialog({
  title,
  userLabel,
  note,
  confirmLabel,
  danger = false,
  onClose,
  onSubmit,
}: {
  title: string;
  userLabel: string;
  /** What the decision does, and who reads the reason. */
  note: string;
  confirmLabel: string;
  danger?: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const { isDark } = useTheme();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      await onSubmit(reason.trim());
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "تعذّر تنفيذ الإجراء الآن. حاول بعد قليل.");
      setBusy(false);
    }
  };

  // A portal: the rows that open it are animated (see SuspendAccountDialog).
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="reason-title">
      <div
        className={`max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border p-5 ${
          isDark ? "border-white/10 bg-zinc-900 text-zinc-200" : "border-slate-200 bg-white text-slate-700"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="reason-title" className={`text-[15px] font-bold ${isDark ? "text-white" : "text-slate-900"}`}>{title}</h2>
            <p className={`mt-0.5 break-words text-[11px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>{userLabel}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق"
            className={`rounded-lg p-1 ${isDark ? "text-zinc-400 hover:bg-white/5" : "text-slate-500 hover:bg-slate-100"}`}>
            <X size={16} />
          </button>
        </div>

        <p className={`text-[12px] leading-6 ${isDark ? "text-zinc-300" : "text-slate-600"}`}>{note}</p>

        <label className={`block text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>
          السبب (إلزامي، {toArabicDigits(BAN_REASON_MIN)} أحرف على الأقل)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={BAN_REASON_MAX} rows={3} autoFocus disabled={busy}
            className={`mt-1 w-full resize-none rounded-xl border px-3 py-2 text-[12px] font-normal ${
              isDark ? "border-white/10 bg-zinc-950 text-zinc-200" : "border-slate-200 bg-white text-slate-800"
            }`} />
        </label>

        {error && (
          <p role="alert" className={`rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-[12px] leading-6 ${isDark ? "text-red-300" : "text-red-700"}`}>
            {error}
          </p>
        )}

        <div className="flex gap-2">
          <button type="button" onClick={submit} disabled={busy || !parseBanReason(reason).ok}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[12px] font-bold text-white disabled:opacity-50 ${
              danger ? "bg-red-600 hover:bg-red-500" : "bg-emerald-700 hover:bg-emerald-600"
            }`}>
            {busy ? <SpinnerGap size={14} className="animate-spin" /> : danger ? <X size={14} weight="bold" /> : <Check size={14} weight="bold" />} {confirmLabel}
          </button>
          <button type="button" onClick={onClose} disabled={busy}
            className={`rounded-xl border px-4 py-2 text-[12px] font-bold ${isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
            إلغاء
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
