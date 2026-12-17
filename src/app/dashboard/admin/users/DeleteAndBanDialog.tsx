"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Prohibit, SpinnerGap, X } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { adminToast } from "@/components/admin/adminToast";
import { apiErrorText } from "@/lib/services/apiErrorText";
import { phraseMatches } from "@/lib/auth/accountFreeze";
import { ADMIN_BAN_ACTION_AR, ADMIN_BAN_CONFIRM_AR, BAN_REASON_MAX, BAN_REASON_MIN, parseBanReason } from "@/lib/auth/accountBan";
import { toArabicDigits } from "@/lib/services/arabicCount";

/**
 * «حذف نهائي + حظر دائم» (owner v9, decision 5; release 29, E5) — the super
 * admin's confirm: what is deleted, what stays banned, a mandatory reason and
 * a typed phrase. The server checks all of it again
 * (DELETE /api/v1/admin/users/[id]?mode=purge_ban).
 */
export default function DeleteAndBanDialog({
  userId,
  userLabel,
  onClose,
  onAnswered,
  onDone,
}: {
  userId: string;
  userLabel: string;
  onClose: () => void;
  /** The server answered, done or refused: the list of bans may have changed. */
  onAnswered: () => void;
  onDone: () => void;
}) {
  const { isDark } = useTheme();
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = parseBanReason(reason).ok && phraseMatches(typed, ADMIN_BAN_CONFIRM_AR);

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}?mode=purge_ban`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: typed, reason: reason.trim() }),
      });
      const json = (await res.json().catch(() => null)) as { message?: unknown } | null;
      onAnswered();
      if (!res.ok) throw new Error(apiErrorText(res.status, json, "تعذّر حذف الحساب وحظره"));
      if (typeof json?.message === "string") adminToast(json.message, "success");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر حذف الحساب وحظره");
      setBusy(false);
    }
  };

  const field = `mt-1 w-full rounded-xl border px-3 py-2 text-[12px] font-normal ${
    isDark
      ? "border-white/10 bg-zinc-950 text-zinc-200 placeholder:text-zinc-600"
      : "border-slate-200 bg-white text-slate-800 placeholder:text-slate-400"
  }`;
  const label = `block text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`;

  // A portal: the rows that open it are animated (see SuspendAccountDialog).
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="ban-title">
      <div
        className={`max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border p-5 ${
          isDark ? "border-white/10 bg-zinc-900 text-zinc-200" : "border-slate-200 bg-white text-slate-700"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="ban-title" className={`flex items-center gap-2 text-[15px] font-bold ${isDark ? "text-white" : "text-slate-900"}`}>
              <Prohibit size={16} className="flex-shrink-0 text-red-500" /> {ADMIN_BAN_ACTION_AR}
            </h2>
            <p className={`mt-0.5 break-words text-[11px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>{userLabel}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق"
            className={`rounded-lg p-1 ${isDark ? "text-zinc-400 hover:bg-white/5" : "text-slate-500 hover:bg-slate-100"}`}>
            <X size={16} />
          </button>
        </div>

        <ul className={`list-disc space-y-1 ps-4 text-[12px] leading-6 ${isDark ? "text-zinc-300" : "text-slate-600"}`}>
          <li>يُحذف الحساب الآن، ولا يمكن التراجع عن الحذف. ملفات المكتب تنتقل لصاحبه، والفواتير الضريبية تبقى.</li>
          <li>يبقى جواله وبريده ورقم ترخيصه محظورة، فلا يُسجَّل بها حساب جديد حتى تُرفع من «الحسابات المحظورة».</li>
          <li>للحذف دون حظر استعمل «حذف نهائي»، فهو يحرر هذه البيانات ولا يحظر صاحبها.</li>
          <li>صاحب كيان فيه أعضاء آخرون لا يُحذف قبل نقل الملكية: يبقى حسابه مجمّداً وبياناته محظورة.</li>
        </ul>

        <label className={label}>
          سبب الحظر (إلزامي، {toArabicDigits(BAN_REASON_MIN)} أحرف على الأقل)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={BAN_REASON_MAX} rows={3}
            placeholder="يُحفظ في سجل الإدارة مع اسمك والتاريخ" className={`${field} resize-none`} />
        </label>

        <label className={label}>
          اكتب «{ADMIN_BAN_CONFIRM_AR}» للتأكيد
          <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={field} />
        </label>

        {error && (
          <p role="alert" className={`rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-[12px] leading-6 ${isDark ? "text-red-300" : "text-red-700"}`}>
            {error}
          </p>
        )}

        <div className="flex gap-2">
          <button type="button" onClick={submit} disabled={busy || !ready}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-[12px] font-bold text-white hover:bg-red-500 disabled:opacity-50">
            {busy ? <SpinnerGap size={14} className="animate-spin" /> : <Prohibit size={14} />} احذف واحظر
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
