"use client";

import { Suspense } from "react";
import Navbar from "@/components/Navbar";
import { useTheme } from "@/components/ThemeProvider";
import AttachmentSqueezer from "./_components/AttachmentSqueezer";
import SmartAnalyzer from "./_components/SmartAnalyzer";
import { useUser } from "@/hooks/useUser";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { isIndependentConsultantSession } from "@/lib/auth/consultantScope";
import AdvisoryTemplateNotice from "@/components/ai/AdvisoryTemplateNotice";
import GatedToolScreen from "@/components/GatedToolScreen";

/**
 * T28-14:
 *  - The page used to render its own <Navbar/> for everyone, inside the /ai
 *    layout that already wraps a signed-in account in its dashboard chrome —
 *    two headers stacked. src/app/ai/layout.tsx renders a GUEST unwrapped
 *    (this route is public), so the marketing Navbar stays for guests only.
 *  - «انتهى رصيدك من الكريديت» (CreditsBanner) showed for every account: it
 *    read `user.credits`, i.e. user_metadata.credit_balance, which nothing
 *    writes, so it was always 0. This tool has no credit metering, so there
 *    is no "out of credits" state to show — the banner is gone.
 *  - Lawyer vs client analyzer was chosen before the session had loaded, so
 *    a lawyer briefly got the client analyzer. A neutral skeleton holds the
 *    slot until `loading` is false.
 */
function AnalyzePageInner() {
  const { theme, lang } = useTheme();
  const isDark = theme === "dark";
  const isRTL = lang === "ar";
  const user = useUser();
  const isGuest = !user.loading && !user.isLoggedIn;
  // l26 (م/١٨): this route is public, so the proxy's consultant rule never
  // runs here; the page itself gives the independent consultant (and the
  // admin's preview of him) the client analyzer, as /marketplace does — the
  // case-brief studio is the licensed lawyer's.
  const { simulatesConsultant } = useAdminToolsView();
  const consultantView = simulatesConsultant || isIndependentConsultantSession(user.userType, user.practiceKind, !!user.firmMembership);

  return (
    <div className={`min-h-[100dvh] ${isDark ? "bg-[#0d1117]" : "bg-slate-50"}`} dir={isRTL ? "rtl" : "ltr"}>
      {isGuest && <Navbar />}
      <div className={`max-w-5xl mx-auto px-5 sm:px-8 ${isGuest ? "pt-28 pb-24" : "pt-4 pb-16"}`}>
        {user.loading ? (
          <div aria-busy="true" aria-label="جارٍ التحميل" className="space-y-4 animate-pulse">
            <div className={`h-10 w-1/3 rounded-xl ${isDark ? "bg-white/[0.06]" : "bg-slate-200"}`} />
            <div className={`h-64 rounded-2xl ${isDark ? "bg-white/[0.04]" : "bg-slate-200/70"}`} />
          </div>
        ) : !consultantView && (user.userType === "lawyer" || user.userType === "firm" || user.userType === "admin") ? (
          // The case brief: its roles (tools.ts) are lawyer and firm. An admin
          // passes the run path's role check and needs this screen to try the
          // tool in "staff" mode before it opens.
          <AttachmentSqueezer />
        ) : (
          <>
            {/* Owner item ١٨ — one of the three tools he named. Above the analyzer,
                not under its verdict: the reader has to know this is a guidance
                template before they act on what it says. */}
            <AdvisoryTemplateNotice handoffServiceId="contract-review" className="mb-5" />
            {/* Wave 1 task 6: the client analyzer's every result is gated, so
                the gate comes first — no form or timer before it. */}
            <GatedToolScreen toolId="analyze.smart.result" toolName="تحليل قوة الموقف القانوني">
              <SmartAnalyzer isDark={isDark} isRTL={isRTL} />
            </GatedToolScreen>
          </>
        )}
      </div>
    </div>
  );
}

export default function AnalyzePage() {
  return (
    <Suspense>
      <AnalyzePageInner />
    </Suspense>
  );
}
