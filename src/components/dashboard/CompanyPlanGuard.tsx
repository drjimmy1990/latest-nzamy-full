"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, LockKey } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { isSupabaseMode } from "@/lib/services/api";
import { SubscriptionGuard } from "@/components/dashboard/SubscriptionGuard";

/**
 * Owner v9 (16 Dec 2026), rule ح١٥: «قضايا الشركة» open by the COMPANY's plan
 * and the member's role in it, never by the member's own plan. The server
 * decides (GET /api/v1/business/case-access); while it answers, and when it
 * cannot, the page stays shut. The demo backend has no server: it keeps the
 * local guard.
 */
type Access = "loading" | "open" | "company_plan" | "role" | "none" | "unreadable";

const COPY: Record<"company_plan" | "role" | "none" | "unreadable", { title: string; text: string }> = {
  company_plan: {
    title: "هذه الصفحة تُفتح بباقة الشركة",
    text: "لا تشمل باقة الشركة الحالية صفحة القضايا والنزاعات. تُفعَّل الباقة من حساب مالك الشركة، ولا تُغني عنها باقة العضو الشخصية.",
  },
  role: {
    title: "قضايا الشركة غير متاحة لدورك",
    text: "تظهر هذه الصفحة للأدوار القانونية في الشركة. الطلبات التي قدّمتها أنت تجدها في «طلباتي».",
  },
  none: { title: "لا توجد شركة مرتبطة بحسابك", text: "تظهر هذه الصفحة بعد انضمامك إلى فريق شركة." },
  unreadable: { title: "تعذّر التحقق من باقة الشركة", text: "لم يُفتح شيء ولم يتغيّر شيء. حاول مرة أخرى بعد قليل." },
};

export default function CompanyPlanGuard({ children }: { children: ReactNode }) {
  if (!isSupabaseMode) return <SubscriptionGuard featureKey="business-litigation">{children}</SubscriptionGuard>;
  return <ServerCompanyPlanGuard>{children}</ServerCompanyPlanGuard>;
}

function ServerCompanyPlanGuard({ children }: { children: ReactNode }) {
  const { isDark } = useTheme();
  const user = useUser();
  const [access, setAccess] = useState<Access>("loading");

  const ask = useCallback(async () => {
    setAccess("loading");
    try {
      const res = await fetch("/api/v1/business/case-access", { cache: "no-store" });
      const body = res.ok ? await res.json() : null;
      const answer = body?.data?.access as Access | undefined;
      setAccess(answer === "open" || answer === "company_plan" || answer === "role" || answer === "none" ? answer : "unreadable");
    } catch {
      setAccess("unreadable");
    }
  }, []);

  useEffect(() => {
    if (user.loading || !user.userId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void ask();
  }, [ask, user.loading, user.userId]);

  if (access === "open" || user.userType === "admin") return <>{children}</>;
  if (access === "loading") {
    return <p role="status" className={`p-10 text-center text-[13px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>جارٍ التحقق من باقة الشركة…</p>;
  }
  const copy = COPY[access];
  const secondary = `flex w-full items-center justify-center gap-2 rounded-xl border px-6 py-3 text-[14px] font-medium transition-colors sm:w-auto ${
    isDark ? "border-white/10 text-zinc-300 hover:bg-white/[0.04]" : "border-slate-200 text-slate-600 hover:bg-slate-50"
  }`;
  const primary = "flex w-full flex-1 items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] px-6 py-3 text-[14px] font-bold text-white transition-colors hover:bg-[#0a3328]";
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4" dir="rtl">
      <div role="region" aria-label={copy.title} className={`flex w-full max-w-md flex-col items-center rounded-2xl border p-8 text-center ${isDark ? "border-white/[0.07] bg-zinc-900/60" : "border-slate-200 bg-white shadow-sm"}`}>
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[#C8A762]/15 text-[#C8A762]">
          <LockKey size={34} weight="duotone" />
        </div>
        <h2 className={`mb-3 text-xl font-bold ${isDark ? "text-white" : "text-slate-800"}`}>{copy.title}</h2>
        <p className={`mb-6 text-[14px] leading-7 ${isDark ? "text-zinc-400" : "text-slate-600"}`}>{copy.text}</p>
        <div className="flex w-full flex-col items-center gap-3 sm:flex-row">
          {access === "unreadable" ? (
            <button type="button" onClick={() => void ask()} className={primary}>إعادة المحاولة</button>
          ) : access === "company_plan" && user.userType === "corporate" ? (
            <Link href="/pricing" className={primary}>عرض الباقات</Link>
          ) : null}
          <Link href="/dashboard/business" className={secondary}><ArrowLeft size={18} />لوحة الشركة</Link>
        </div>
      </div>
    </div>
  );
}
