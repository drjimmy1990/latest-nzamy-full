"use client";

import Link from "next/link";
import { Buildings, ArrowLeft } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";

/**
 * l26 (owner B7) — what the company pages say to an admin session.
 *
 * The owner opened /dashboard/business/delegations (404), /team (403) and
 * /company (404) from the admin account: each page asked the server for «the
 * caller's company», and the admin account owns none and belongs to none. The
 * server was right; the page showed its refusal as a failure. These three pages
 * now show this notice to a real admin (useUser's userType, which stays
 * "admin" under the view switch) and send no request at all. A company owner or
 * member still reads the server exactly as before.
 *
 * Colours: zinc/slate only — globals.css turns gray-50/100/200 into dark
 * SURFACES, so light-gray text would vanish in dark mode.
 */
export function BusinessAdminNoCompanyNotice() {
  const { isDark } = useTheme();
  return (
    <div
      className={`flex flex-col items-center gap-3 rounded-2xl border px-6 py-12 text-center ${
        isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-100 bg-white"
      }`}
      dir="rtl"
      role="status"
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#C8A762]/15 text-[#C8A762]">
        <Buildings size={24} weight="duotone" />
      </span>
      <p className={`text-base font-bold ${isDark ? "text-zinc-200" : "text-slate-800"}`}>
        لا توجد شركة مرتبطة بحساب الإدارة
      </p>
      <p className={`max-w-md text-sm ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
        حساب الإدارة ليس مالك شركة ولا عضواً فيها، فلا يُقرأ له هنا فريق ولا تفويضات ولا بيانات شركة.
        لمراجعة شركة عميل افتح حسابه من إدارة المستخدمين.
      </p>
      <Link
        href="/dashboard/admin/users"
        className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0B3D2E] dark:text-emerald-400 hover:underline"
      >
        إدارة المستخدمين <ArrowLeft size={14} />
      </Link>
    </div>
  );
}
