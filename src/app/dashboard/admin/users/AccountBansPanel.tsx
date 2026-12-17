"use client";

import { useCallback, useEffect, useState } from "react";
import { CaretDown, Prohibit, SpinnerGap } from "@phosphor-icons/react";
import { adminToast } from "@/components/admin/adminToast";
import { apiErrorText } from "@/lib/services/apiErrorText";
import { frozenUntilAr as dateAr } from "@/lib/auth/accountFreeze";
import { BAN_IDENTIFIER_AR, BAN_REASON_MAX, parseBanReason, type AccountBanRow, type BanIdentifier } from "@/lib/auth/accountBan";
import { countTileAr } from "@/lib/services/arabicCount";

/**
 * «الحسابات المحظورة» (owner v9, decision 5; release 29, E5) — the open
 * permanent bans and their lift, for a super admin only (the page renders it
 * for that role, and GET /api/v1/admin/account-bans refuses any other).
 * Read when opened, and again when a ban is ordered from a row (`version`).
 */
export default function AccountBansPanel({ isDark, card, version }: { isDark: boolean; card: string; version: number }) {
  const [open, setOpen] = useState(false);
  const [bans, setBans] = useState<AccountBanRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/account-bans", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as { data?: AccountBanRow[]; total?: number } | null;
      if (!res.ok || !Array.isArray(json?.data)) throw new Error(apiErrorText(res.status, json, "تعذّر تحميل الحسابات المحظورة"));
      setBans(json.data);
      setTotal(json.total ?? json.data.length);
    } catch (err) {
      setBans(null);
      setError(err instanceof Error ? err.message : "تعذّر تحميل الحسابات المحظورة");
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, version, load]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  return (
    <div className={`${card} p-4`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="account-bans"
        className={`flex w-full items-center gap-2 text-start text-[13px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
        <Prohibit size={15} className="flex-shrink-0 text-red-500" />
        <span className="flex-1">الحسابات المحظورة{open && bans ? ` (${countTileAr(total)})` : ""}</span>
        <CaretDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id="account-bans" className="mt-3 space-y-3">
          <p className={`text-[11px] leading-5 ${muted}`}>
            حسابات حُذفت بخيار «حذف نهائي + حظر دائم». لا يُسجَّل حساب جديد بما هو محظور منها حتى يُرفع الحظر.
          </p>
          {error && (
            <p role="alert" className={`text-[12px] leading-6 ${isDark ? "text-red-300" : "text-red-700"}`}>
              {error}{" "}
              <button type="button" onClick={() => void load()} className="font-bold underline">أعد المحاولة</button>
            </p>
          )}
          {!error && !bans && <SpinnerGap size={16} className={`animate-spin ${muted}`} aria-label="جارٍ التحميل" />}
          {bans?.length === 0 && <p className={`text-[12px] ${muted}`}>لا حسابات محظورة.</p>}
          {bans?.map((ban) => <BanRow key={ban.id} ban={ban} isDark={isDark} onLifted={load} />)}
          {bans && total > bans.length && (
            <p className={`text-[11px] ${muted}`}>يظهر أحدث {countTileAr(bans.length)} من {countTileAr(total)}.</p>
          )}
        </div>
      )}
    </div>
  );
}

function BanRow({ ban, isDark, onLifted }: { ban: AccountBanRow; isDark: boolean; onLifted: () => Promise<void> }) {
  const [lifting, setLifting] = useState(false);
  const [what, setWhat] = useState<BanIdentifier | "all">("all");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const held = (["phone", "email", "licence"] as const).filter((k) => ban[k] !== null);
  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const field = `mt-1 w-full rounded-xl border px-3 py-2 text-[12px] font-normal ${
    isDark ? "border-white/10 bg-zinc-950 text-zinc-200" : "border-slate-200 bg-white text-slate-800"
  }`;

  const lift = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/account-bans/${encodeURIComponent(ban.id)}/lift`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim(), ...(what === "all" ? {} : { identifier: what }) }),
      });
      const json = (await res.json().catch(() => null)) as { message?: unknown } | null;
      if (!res.ok) throw new Error(apiErrorText(res.status, json, "تعذّر رفع الحظر"));
      if (typeof json?.message === "string") adminToast(json.message, "success");
      setLifting(false);
      setWhat("all");
      setReason("");
      await onLifted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر رفع الحظر");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`space-y-2 rounded-xl border p-3 text-[12px] ${isDark ? "border-white/[0.06]" : "border-slate-200"}`}>
      <dl className="flex flex-wrap gap-x-5 gap-y-1">
        {held.map((k) => (
          <div key={k} className="flex min-w-0 max-w-full gap-1.5">
            <dt className={`flex-shrink-0 ${muted}`}>{BAN_IDENTIFIER_AR[k]}:</dt>
            <dd dir="ltr" className={`min-w-0 break-all font-mono ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{ban[k]}</dd>
          </div>
        ))}
      </dl>
      <p className={`break-words leading-6 ${isDark ? "text-zinc-300" : "text-slate-600"}`}>السبب: {ban.reason}</p>
      <p className={`text-[11px] ${muted}`}>
        {dateAr(ban.bannedAt) ?? ""}
        {ban.bannedBy ? ` · ${ban.bannedBy}` : ""}
        {ban.accountLeft === true ? " · لم يكتمل حذف الحساب بعد" : ""}
      </p>
      {!lifting ? (
        <button type="button" onClick={() => setLifting(true)}
          className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold ${isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
          رفع الحظر
        </button>
      ) : (
        <div className="space-y-2">
          {held.length > 1 && (
            <label className={`block text-[11px] font-bold ${muted}`}>
              ما الذي يُرفع عنه الحظر؟
              <select value={what} onChange={(e) => setWhat(e.target.value as BanIdentifier | "all")} className={field}>
                <option value="all">الكل</option>
                {held.map((k) => <option key={k} value={k}>{BAN_IDENTIFIER_AR[k]} فقط</option>)}
              </select>
            </label>
          )}
          <label className={`block text-[11px] font-bold ${muted}`}>
            سبب رفع الحظر (إلزامي، ١٠ أحرف على الأقل)
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={BAN_REASON_MAX} rows={2} className={`${field} resize-none`} />
          </label>
          {error && <p role="alert" className={`leading-6 ${isDark ? "text-red-300" : "text-red-700"}`}>{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={lift} disabled={busy || !parseBanReason(reason).ok}
              className="flex items-center gap-1.5 rounded-lg bg-royal px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">
              {busy && <SpinnerGap size={12} className="animate-spin" />} تأكيد رفع الحظر
            </button>
            <button type="button" onClick={() => { setLifting(false); setError(null); }} disabled={busy} className={`px-2 py-1.5 text-[11px] font-bold ${muted}`}>
              إلغاء
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
