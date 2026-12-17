"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowClockwise, ArrowDownLeft, ArrowUpRight, Circle } from "@phosphor-icons/react";
import { HISTORY_KIND_AR, type HistoryEntry, type HistoryKind } from "@/lib/admin/accountHistory";
import { apiErrorText } from "@/lib/services/apiErrorText";
import { toArabicDigits } from "@/lib/services/arabicCount";

/**
 * «سجل الحساب» (owner v9 OWN15-02, L-32): everything given to or taken from
 * the account in one list, newest first, with who, when and why.
 * GET /api/v1/admin/users/[id]/history. Read-only: refunds are made from the
 * orders page, by the super admin.
 */
interface History {
  entries: HistoryEntry[];
  failed: string[];
  truncated: boolean;
  money: boolean;
}

const PAGE = 15;
const SIGN = {
  in: { icon: ArrowDownLeft, cls: "bg-emerald-500/10 text-emerald-400", ar: "أُعطي للحساب" },
  out: { icon: ArrowUpRight, cls: "bg-red-500/10 text-red-400", ar: "أُخذ من الحساب" },
  note: { icon: Circle, cls: "bg-zinc-500/10 text-zinc-400", ar: "قرار" },
} as const;

const when = (iso: string) => new Date(iso).toLocaleString("ar-SA-u-ca-gregory-nu-arab", { timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short" });

export default function AccountHistoryCard({ userId, card, version }: { userId: string; card: string; version: number }) {
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<HistoryKind | "all">("all");
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/history`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as History | null;
      if (!res.ok || !Array.isArray(body?.entries)) return setError(apiErrorText(res.status, body, "تعذّر تحميل سجل الحساب الآن."));
      setData(body);
    } catch {
      setError("تعذّر الاتصال. تحقّق من الشبكة ثم أعد المحاولة.");
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const kinds = (Object.keys(HISTORY_KIND_AR) as HistoryKind[]).filter((k) => data?.entries.some((e) => e.kind === k));
  const rows = (data?.entries ?? []).filter((e) => kind === "all" || e.kind === kind);

  return (
    <section className={`${card} p-5`} aria-label="سجل الحساب">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[13px] font-bold text-white">سجل الحساب</h2>
          <p className="mt-0.5 text-[12px] leading-6 text-zinc-400">كل ما أُعطي لهذا الحساب أو أُخذ منه: مَن ومتى ولماذا.</p>
        </div>
        <button type="button" onClick={() => void load()} className="flex items-center gap-1 text-[12px] text-zinc-400 hover:text-white"><ArrowClockwise size={13} aria-hidden /> تحديث</button>
      </div>

      {error ? <p role="alert" className="mt-3 text-[12px] text-red-400">{error}</p> : null}
      {!data && !error ? <p role="status" className="mt-3 text-[12px] text-zinc-400">جارٍ التحميل…</p> : null}

      {data ? (
        <>
          {data.failed.length ? <p role="alert" className="mt-3 text-[12px] leading-6 text-amber-400">السجل غير مكتمل الآن — تعذّر تحميل: {data.failed.join("، ")}.</p> : null}
          {data.money ? null : <p className="mt-3 text-[12px] text-zinc-500">الطلبات والاستردادات والخصومات لا تظهر لدورك.</p>}
          {kinds.length > 1 ? (
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="تصفية السجل">
              {(["all", ...kinds] as const).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setShown(PAGE); }} className={`rounded-full px-3 py-1 text-[12px] font-bold ${kind === k ? "bg-[#C8A762] text-[#0B3D2E]" : "bg-white/[0.04] text-zinc-400 hover:text-white"}`}>
                  {k === "all" ? "الكل" : HISTORY_KIND_AR[k]}
                </button>
              ))}
            </div>
          ) : null}
          {rows.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-zinc-500">لا شيء في السجل بعد.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/[0.04]">
              {rows.slice(0, shown).map((e) => {
                const sign = SIGN[e.sign];
                return (
                  <li key={e.id} className="flex gap-3 py-3">
                    <span title={sign.ar} className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${sign.cls}`}>
                      <sign.icon size={13} weight="bold" aria-hidden />
                      <span className="sr-only">{sign.ar}</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[13px] font-bold text-zinc-100">{e.titleAr} <span className="text-[11px] font-normal text-zinc-500">{HISTORY_KIND_AR[e.kind]}</span></p>
                      {e.detailAr ? <p className="break-words text-[12px] leading-6 text-zinc-400">{e.detailAr}</p> : null}
                      <p className="break-words text-[12px] leading-6 text-zinc-400">
                        {when(e.at)} · بواسطة: {e.by ?? "غير مسجّل"}
                        {e.reasonAr ? ` · السبب: ${e.reasonAr}` : ""}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-4 text-[12px]">
            {rows.length > shown ? <button type="button" onClick={() => setShown((n) => n + PAGE)} className="font-bold text-[#C8A762] underline underline-offset-4">عرض المزيد (باقٍ {toArabicDigits(rows.length - shown)})</button> : null}
            {data.money ? <Link href="/dashboard/admin/subscriptions/orders" className="text-zinc-400 underline underline-offset-4">صفحة الطلبات والاسترداد</Link> : null}
            {data.truncated ? <span className="text-zinc-500">تظهر أحدث السجلات فقط.</span> : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
