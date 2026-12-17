"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ListChecks, WarningCircle } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { ORDER_STATUS_AR } from "@/lib/services/serviceOrders";
import { orderReference } from "@/lib/services/orderReference";
import { countPhraseAr } from "@/lib/services/arabicCount";
import { providerRequestRows, type ProviderRequestRow, type ProviderRequestsSide } from "./providerRequests";

/**
 * Owner v9 (16 Dec 2026), rule ح١٨: one component, two separate pages.
 * «طلباتي» is what this provider ordered; «طلبات العملاء» is what customers
 * ordered and was assigned to him. Read from the server only.
 */
const COPY: Record<ProviderRequestsSide, { title: string; sub: string; empty: string; other: { href: string; label: string } }> = {
  mine: {
    title: "طلباتي",
    sub: "الطلبات التي قدّمتها أنت إلى نظامي.",
    empty: "لم تقدّم أي طلب بعد.",
    other: { href: "/dashboard/provider/requests", label: "طلبات العملاء" },
  },
  customers: {
    title: "طلبات العملاء",
    sub: "الطلبات التي قدّمها العملاء وأُسندت إليك لتنفيذها.",
    empty: "لا توجد طلبات مسندة إليك الآن. يظهر الطلب هنا بعد إسناده إليك.",
    other: { href: "/dashboard/provider/my-orders", label: "طلباتي" },
  },
};

const ROWS_LIMIT = 200;
const REQUEST_FORMS = { zero: "لا طلبات", one: "طلب واحد", two: "طلبان", few: "طلبات", many: "طلباً" };

/** The two statuses ORDER_STATUS_AR does not name, then a neutral word: no raw status is printed. */
function statusAr(status: string): string {
  if (status === "draft") return "مسودة";
  if (status === "pending_payment") return "بانتظار الدفع";
  return ORDER_STATUS_AR[status as keyof typeof ORDER_STATUS_AR]?.label ?? "قيد المعالجة";
}

function dateAr(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("ar-SA", { dateStyle: "medium", timeZone: "Asia/Riyadh" }).format(d);
}

export default function ProviderRequestsList({ side }: { side: ProviderRequestsSide }) {
  const { isDark } = useTheme();
  const user = useUser();
  const [state, setState] = useState<"loading" | "unreadable" | "ready">("loading");
  const [rows, setRows] = useState<ProviderRequestRow[]>([]);
  const seq = useRef(0);
  const copy = COPY[side];

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setState("loading");
    try {
      const params = new URLSearchParams({ limit: String(ROWS_LIMIT) });
      if (side === "mine" && user.userId) params.set("requester_user_id", user.userId);
      const res = await fetch(`/api/v1/service-requests?${params}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (mine !== seq.current) return;
      if (!res.ok || body?.degraded || !Array.isArray(body?.data)) return setState("unreadable");
      setRows(providerRequestRows(body.data, user.userId, side));
      setState("ready");
    } catch {
      if (mine === seq.current) setState("unreadable");
    }
  }, [side, user.userId]);

  useEffect(() => {
    if (user.loading || !user.userId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, user.loading, user.userId]);

  const card = isDark ? "border-white/[0.07] bg-zinc-900/60" : "border-slate-200 bg-white";
  const strong = isDark ? "text-white" : "text-slate-800";
  const soft = isDark ? "text-zinc-400" : "text-slate-500";

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-5 md:p-8" dir="rtl">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className={`text-xl font-bold ${strong}`}>{copy.title}</h1>
          <p className={`mt-1 text-[13px] leading-6 ${soft}`}>{copy.sub}</p>
        </div>
        <Link href={copy.other.href} className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-[13px] font-semibold ${isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
          {copy.other.label}<ArrowLeft size={14} />
        </Link>
      </header>

      {state === "loading" && <p role="status" className={`rounded-2xl border p-8 text-center text-[13px] ${card} ${soft}`}>جارٍ تحميل الطلبات…</p>}

      {state === "unreadable" && (
        <div role="alert" className={`flex flex-col items-center gap-3 rounded-2xl border p-8 text-center ${card}`}>
          <WarningCircle size={28} className="text-red-500" />
          <p className={`text-[14px] font-semibold ${strong}`}>تعذّر تحميل الطلبات</p>
          <button type="button" onClick={() => void load()} className="rounded-xl bg-[#0B3D2E] px-5 py-2 text-[13px] font-bold text-white">إعادة المحاولة</button>
        </div>
      )}

      {state === "ready" && rows.length === 0 && (
        <div className={`flex flex-col items-center gap-3 rounded-2xl border p-10 text-center ${card}`}>
          <ListChecks size={30} className={soft} />
          <p className={`text-[13px] leading-6 ${soft}`}>{copy.empty}</p>
        </div>
      )}

      {state === "ready" && rows.length > 0 && (
        <>
          <p className={`text-[12px] ${soft}`}>{countPhraseAr(rows.length, REQUEST_FORMS)}</p>
          <ul className="space-y-3">
            {rows.map((r) => {
              const status = statusAr(r.status);
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[14px] font-bold ${strong}`}>{r.title}</span>
                    <span className={`mt-1 block text-[12px] ${soft}`}>{orderReference(r.id)}{r.createdAt ? ` · ${dateAr(r.createdAt)}` : ""}</span>
                  </span>
                  <span className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-bold ${isDark ? "border-white/10 text-zinc-300" : "border-slate-200 text-slate-600"}`}>{status}</span>
                </>
              );
              const cls = `flex items-center gap-3 rounded-2xl border p-4 ${card}`;
              return (
                <li key={r.id}>
                  {r.href ? <Link href={r.href} className={`${cls} transition-colors hover:border-[#C8A762]/50`}>{body}</Link> : <div className={cls}>{body}</div>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
