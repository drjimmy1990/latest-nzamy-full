"use client";

import { useState } from "react";
import { latinAmountInput } from "@/lib/forms/latinDigits";
import { apiErrorText } from "@/lib/services/apiErrorText";
import { formatSarAr } from "@/lib/services/revenueMath";
import { parseProviderShare, sarToHalalas } from "@/lib/services/receiptShare";

/**
 * How much of one receipt is the service provider's (release 33; owner v10, 19 Dec
 * 2026, R30 Q19): the platform's revenue is the rest. Says it, and lets a person
 * classify an older receipt or correct a share; the server checks and logs both.
 * `provider_share` undefined: the column is not there yet, so nothing is shown.
 */
export function ReceiptShare({ receipt, isDark, onSaved }: {
  receipt: { id: number; serial: string; amount: number | string; provider_share?: number | string | null };
  isDark: boolean;
  onSaved: () => void;
}) {
  const stored = receipt.provider_share;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (stored === undefined) return null;

  const open = stored === null || editing;
  const parsed = value.trim() ? parseProviderShare(value, sarToHalalas(receipt.amount)) : null;
  const muted = isDark ? "text-zinc-400" : "text-zinc-600";

  async function save() {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/v1/admin/receipts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ id: receipt.id, providerShare: value, previous: stored }),
      });
      if (!res.ok) {
        setErr(apiErrorText(res.status, await res.json().catch(() => null), "تعذّر حفظ التصنيف الآن. حاول بعد قليل."));
        return;
      }
      setEditing(false);
      setValue("");
      onSaved();
    } catch {
      setErr("تعذّر حفظ التصنيف. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1.5 space-y-1.5 text-[11px]">
      {stored === null ? (
        <p className={`font-bold ${isDark ? "text-amber-300" : "text-amber-700"}`}>يحتاج تصنيفاً: لا يدخل في إيراد المنصة حتى تُكتب حصة مقدم الخدمة منه.</p>
      ) : (
        <p className={`flex flex-wrap items-center gap-x-2 ${muted}`}>
          <span>إيراد المنصة {formatSarAr((sarToHalalas(receipt.amount) - sarToHalalas(stored)) / 100)} · حصة مقدم الخدمة {formatSarAr(Number(stored))}</span>
          {!editing && (
            <button type="button" onClick={() => { setErr(""); setEditing(true); }} aria-label={`تعديل حصة مقدم الخدمة في السند ${receipt.serial}`}
              className="font-bold underline underline-offset-2">تعديل</button>
          )}
        </p>
      )}
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          <input value={value} onChange={(e) => setValue(latinAmountInput(e.target.value))} inputMode="decimal" dir="ltr" disabled={busy}
            aria-label={`حصة مقدم الخدمة من السند ${receipt.serial} بالريال`} placeholder="حصة مقدم الخدمة"
            className={`min-w-0 flex-1 rounded-xl border px-3 py-1.5 text-[12px] sm:max-w-[180px] ${
              isDark ? "border-white/[0.07] bg-zinc-950 text-zinc-200" : "border-zinc-200 bg-white text-zinc-800"}`} />
          <button type="button" onClick={() => void save()} disabled={busy || !parsed?.ok}
            className="rounded-xl bg-[#0B3D2E] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40">
            {busy ? "جارٍ الحفظ…" : "حفظ التصنيف"}
          </button>
          {editing && (
            <button type="button" disabled={busy} onClick={() => { setEditing(false); setValue(""); setErr(""); }}
              className={`px-1 py-1.5 text-[11px] font-bold ${muted}`}>إلغاء</button>
          )}
        </div>
      )}
      {open && parsed && (
        parsed.ok
          ? <p className={muted}>إيراد المنصة من هذا السند: {formatSarAr((sarToHalalas(receipt.amount) - parsed.halalas) / 100)}</p>
          : <p className={isDark ? "text-rose-300" : "text-rose-700"}>{parsed.error}</p>
      )}
      {err && <p role="alert" className={isDark ? "text-rose-300" : "text-rose-700"}>{err}</p>}
    </div>
  );
}
