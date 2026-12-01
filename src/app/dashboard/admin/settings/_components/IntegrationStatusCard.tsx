"use client";

/**
 * IntegrationStatusCard — «حالة الربط» (owner package v4.5, file 02 §3 step
 * 4; batch l21). Green / red for each outside link, read from
 * GET /api/v1/admin/integrations/status: which variables the server has (by
 * NAME, never a value), the last time an AI result came back, whether points
 * are charged, and — on demand — whether the AI workflow server answers its
 * health check. Super admin only (the route is settings.write).
 */

import { useCallback, useEffect, useState } from "react";
import { CheckCircle, PlugsConnected, SpinnerGap, WarningCircle, XCircle } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";

type Check = { id: string; labelAr: string; ok: boolean; envNames: string[]; missing: string[] };
type Report = { checks: Check[]; lastCallbackAt: string | null; ping: "ok" | "unreachable" | "not_checked" | "not_configured" };

const PING_AR: Record<Report["ping"], string> = {
  ok: "يستجيب خادم مسارات العمل لفحص الاتصال.",
  unreachable: "لم يستجب خادم مسارات العمل لفحص الاتصال.",
  not_checked: "لم يُفحص الاتصال بعد.",
  not_configured: "عنوان مسارات العمل غير مضبوط على الخادم.",
};

function formatAr(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ar-SA-u-ca-gregory-nu-arab", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
  } catch {
    return iso;
  }
}

export function IntegrationStatusCard() {
  const { isDark } = useTheme();
  const [report, setReport] = useState<Report | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (withPing: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/integrations/status${withPing ? "?ping=1" : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setReport((await res.json()) as Report);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
    setBusy(false);
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const strong = isDark ? "text-zinc-100" : "text-slate-800";
  const okIcon = (ok: boolean) =>
    ok ? <CheckCircle size={14} weight="fill" className="text-emerald-500" /> : <XCircle size={14} weight="fill" className="text-rose-500" />;

  return (
    <div className={`rounded-2xl border p-6 ${isDark ? "bg-zinc-900/60 border-white/[0.06]" : "bg-white border-slate-100 shadow-sm"}`} id="integration-status">
      <div className="mb-4 flex items-start gap-3">
        <PlugsConnected size={22} weight="duotone" className={isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"} />
        <div>
          <p className={`text-sm font-bold ${strong}`}>حالة الربط</p>
          <p className={`mt-1 text-[11px] leading-relaxed ${muted}`}>
            يبيّن هذا القسم هل الإعدادات اللازمة لكل ربط موجودة على الخادم (بأسمائها فقط، دون إظهار أي قيمة أو عنوان)، ومتى وصلت آخر
            نتيجة من مسارات الذكاء الاصطناعي، وهل يُخصم رصيد النقاط. تُضبط القيم على الخادم نفسه، لا من هذه الصفحة.
          </p>
        </div>
      </div>

      {loadError && (
        <p className="mb-3 flex items-center gap-2 text-xs font-bold text-rose-600">
          <WarningCircle size={14} weight="fill" /> تعذّر قراءة الحالة. أعد المحاولة.
        </p>
      )}

      {report && (
        <>
          <ul className={`mb-3 grid gap-2 text-[12px] ${muted}`}>
            {report.checks.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-1.5">
                {okIcon(c.ok)} <span className={strong}>{c.labelAr}</span>
                {c.envNames.length > 0 && (
                  <span dir="ltr" className="font-mono text-[10px]">{c.envNames.join(" + ")}</span>
                )}
                {!c.ok && c.missing.length > 0 && (
                  <span className={isDark ? "text-amber-300" : "text-amber-700"}>
                    — ينقص: <span dir="ltr" className="font-mono">{c.missing.join(", ")}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className={`mb-1 text-[12px] ${muted}`}>
            آخر نتيجة وصلت من مسارات العمل: {report.lastCallbackAt ? formatAr(report.lastCallbackAt) : "لا توجد بعد"}
          </p>
          <p className={`mb-4 flex items-center gap-1.5 text-[12px] ${muted}`}>
            {report.ping === "ok" || report.ping === "unreachable" ? okIcon(report.ping === "ok") : null}
            {PING_AR[report.ping]}
          </p>
        </>
      )}

      <button
        type="button"
        disabled={busy}
        onClick={() => void load(true)}
        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2 text-xs font-bold text-[#C8A762] disabled:opacity-60"
      >
        {busy ? <SpinnerGap size={14} className="animate-spin" /> : <PlugsConnected size={14} />}
        فحص الاتصال الآن
      </button>
    </div>
  );
}
