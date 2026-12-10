/**
 * /dashboard/firm/fees — «الأتعاب» of the firm (file 15 row 49, batch l9;
 * O23, batch l11).
 *
 * It was a static page (invented statements, totals and payment methods under
 * an «unfinished» note). The fee statements are built for lawyers — VAT 15% for
 * a VAT-registered issuer and 0% with a notice otherwise, print on the
 * letterhead (PDF), send and void (/api/v1/lawyer/finance/*, assertRole lawyer
 * + firm) — so the firm gets that same page for the statements the signed-in
 * account issued itself.
 *
 * O23 (batch l11): above it, «كشوف أتعاب أعضاء المكتب» — every statement a
 * member of this firm issued (payments.firm_id), read-only, for the firm owner,
 * the managing partner and the finance manager (20261201_40). Anyone else gets
 * no panel (the route answers 403) and keeps his own statements below.
 *
 * B-03: a member whose own account is not a lawyer's (an individual-type
 * finance manager or office admin) has no statements of his own and the
 * lawyer finance API refuses his account type, so he gets the members' panel
 * only, a short note, and the panel's role message on a 403
 * (src/lib/firm/firmFeesView.ts).
 * The previous static page is preserved in git history.
 */
"use client";

import { Info } from "@phosphor-icons/react";
import LawyerFinancePage from "../../lawyer/finance/page";
import FirmMemberStatements from "./_components/FirmMemberStatements";
import { useUser } from "@/hooks/useUser";
import { useTheme } from "@/components/ThemeProvider";
import { firmFeesShowsOwnStatements, FIRM_FEES_MEMBER_NOTE_AR } from "@/lib/firm/firmFeesView";

export default function FirmFeesPage() {
  const user = useUser();
  const { isDark } = useTheme();

  if (!firmFeesShowsOwnStatements(user.userType)) {
    return (
      <div className="max-w-[1400px] mx-auto px-4 md:px-8 py-6 space-y-4" dir="rtl">
        <h1 className={`text-2xl font-bold ${isDark ? "text-white" : "text-slate-800"}`}>الأتعاب</h1>
        <p className={`flex items-start gap-2 rounded-2xl border px-4 py-3 text-xs leading-6 ${isDark ? "border-white/[0.06] bg-zinc-900/60 text-zinc-300" : "border-slate-200 bg-white text-slate-600"}`}>
          <Info size={15} className="mt-1 flex-shrink-0 text-royal" />
          {FIRM_FEES_MEMBER_NOTE_AR}
        </p>
        <FirmMemberStatements showRefusal />
      </div>
    );
  }

  return (
    <>
      <div className="max-w-[1400px] mx-auto px-4 md:px-8">
        <FirmMemberStatements />
      </div>
      <LawyerFinancePage />
    </>
  );
}
