"use client";

// «بروفيلات الشركات» — the registered companies, as the server stores them.
//
// Owner v9 (OWN16-06, ح٢٢, 16 Dec 2026): this page used to carry a profile
// editor (size, legal structure, service model, eleven switches) that saved in
// the admin's own browser only and changed nothing for the company. It is
// gone. What is left is real: GET /api/v1/admin/corporates (business_profiles
// plus the owner's active subscription), the same read «إدارة الشركات» uses.
// The four stored features are read-only here; that tab is where they change.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Buildings, CheckCircle, MagnifyingGlass, MinusCircle, Storefront } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { TIER_LABELS_AR } from "@/hooks/featureAccess";
import { companyStandingLinesAr, type CompanyStanding } from "@/lib/admin/companyStandings";
import { adminHrefVisible } from "@/lib/auth/adminNavAccess";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { SERVER_COMPANY_FLAGS, SERVER_COMPANY_FLAG_LABEL_AR, type ServerCompanyFlag } from "./serverFlags";

type AdminCompany = CompanyStanding & {
  id: string;
  ownerUserId: string;
  name: string | null;
  plan: string;
  mrr: number;
  features?: Partial<Record<ServerCompanyFlag, boolean>>;
};

type CompaniesState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; companies: AdminCompany[] };

const planLabel = (plan: string) => (TIER_LABELS_AR as Record<string, string>)[plan] ?? plan;

export default function AdminBusinessProfilesPage() {
  const { isDark } = useTheme();
  // F-11 (audit 2026-12-10): the pricing link only for a role that may open it.
  const { staffAccess } = useUser();
  const canEditPrices = adminHrefVisible("/dashboard/admin/pricing", staffAccess);
  const [search, setSearch] = useState("");
  const [state, setState] = useState<CompaniesState>({ status: "loading" });

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const res = await fetch("/api/v1/admin/corporates");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { companies?: AdminCompany[] };
      setState({ status: "ready", companies: Array.isArray(body.companies) ? body.companies : [] });
    } catch (err) {
      console.error("[admin/business] companies read failed:", err);
      setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const companies = useMemo(() => (state.status === "ready" ? state.companies : []), [state]);
  const filtered = useMemo(
    () => companies.filter((c) => `${c.name ?? ""} ${planLabel(c.plan)}`.toLowerCase().includes(search.trim().toLowerCase())),
    [companies, search],
  );
  const subscribed = companies.filter((c) => c.mrr > 0).length;

  const card = isDark ? "bg-[#0f0f16] border-white/[0.07]" : "bg-white border-zinc-200";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const strong = isDark ? "text-white" : "text-zinc-900";
  const linkCls = `inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold ${
    isDark ? "border-white/10 text-zinc-300 hover:bg-white/[0.05]" : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"
  }`;

  return (
    <div className="p-4 md:p-10 space-y-6 max-w-[1200px] mx-auto pb-32" dir="rtl">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className={`p-2 rounded-xl ${isDark ? "bg-[#0B3D2E]/25 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"}`}>
              <Buildings size={24} weight="duotone" />
            </div>
            <h1 className={`text-2xl md:text-3xl font-black tracking-tight ${strong}`}>بروفيلات الشركات</h1>
          </div>
          <p className={`max-w-3xl text-sm leading-relaxed ${muted}`}>
            الشركات المسجلة على المنصة وباقاتها وخصائصها المحفوظة. هذه الصفحة للعرض، وتُعدَّل الخصائص من تبويب «إدارة الشركات» في لوحة التحكم.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/admin" className={linkCls}>
            <Buildings size={15} />
            لوحة التحكم
          </Link>
          {canEditPrices && (
            <Link href="/dashboard/admin/pricing" className={linkCls}>
              <Storefront size={15} />
              التسعير والباقات
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 max-w-xl">
        {[
          { label: "الشركات المسجلة", value: state.status === "ready" ? toArabicDigits(companies.length) : "—" },
          { label: "لها اشتراك مدفوع قائم", value: state.status === "ready" ? toArabicDigits(subscribed) : "—" },
        ].map((stat) => (
          <div key={stat.label} className={`rounded-2xl border p-5 ${card}`}>
            <p className={`text-xs mb-2 ${muted}`}>{stat.label}</p>
            <p className={`text-2xl font-black ${strong}`}>{stat.value}</p>
          </div>
        ))}
      </div>

      <div className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 ${card}`}>
        <MagnifyingGlass size={14} className={muted} />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="بحث باسم الشركة أو الباقة"
          placeholder="بحث باسم الشركة أو الباقة..."
          className={`w-full bg-transparent text-sm outline-none ${isDark ? "text-zinc-100 placeholder:text-zinc-600" : "text-zinc-800 placeholder:text-zinc-400"}`}
        />
      </div>

      {state.status === "error" ? (
        <div role="alert" className={`rounded-2xl border p-6 text-center text-sm ${card} ${muted}`}>
          <p className="mb-3">تعذّر تحميل قائمة الشركات.</p>
          <button type="button" onClick={() => void load()} className={linkCls}>إعادة المحاولة</button>
        </div>
      ) : state.status === "loading" || filtered.length === 0 ? (
        <div className={`rounded-2xl border p-6 text-center text-sm ${card} ${muted}`}>
          {state.status === "loading"
            ? "جارٍ تحميل الشركات…"
            : companies.length === 0
              ? "لا توجد شركات مسجّلة بعد."
              : "لا توجد شركة تطابق البحث."}
        </div>
      ) : (
        <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((company) => (
            <li key={company.id} className={`min-w-0 rounded-2xl border p-5 ${card}`}>
              <h2 className={`text-base font-black break-words ${strong}`}>{company.name || "شركة بلا اسم"}</h2>
              <p className={`mt-1 text-xs ${muted}`}>
                {planLabel(company.plan)} · {company.mrr > 0 ? `${toArabicDigits(company.mrr)} ر.س شهرياً` : "بلا اشتراك مدفوع"}
              </p>
              <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SERVER_COMPANY_FLAGS.map((key) => {
                  const on = company.features?.[key] === true;
                  return (
                    <li key={key} className={`flex items-center gap-2 text-xs ${on ? strong : muted}`}>
                      {on
                        ? <CheckCircle size={16} weight="fill" className={isDark ? "text-emerald-400" : "text-emerald-600"} aria-hidden />
                        : <MinusCircle size={16} className={muted} aria-hidden />}
                      <span>{SERVER_COMPANY_FLAG_LABEL_AR[key]}: {on ? "مفعّلة" : "غير مفعّلة"}</span>
                    </li>
                  );
                })}
              </ul>
              {/* Owner v10 (19 Dec 2026): both are read in full on the owner's account page */}
              <div className="mt-4 space-y-1">
                {companyStandingLinesAr(company).map((line) => <p key={line} className={`text-xs ${strong}`}>{line}</p>)}
              </div>
              <Link href={`/dashboard/admin/users/${encodeURIComponent(company.ownerUserId)}`} aria-label={`ملف حساب مالك ${company.name || "الشركة"}`} className={`mt-3 ${linkCls}`}>
                ملف حساب المالك
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
