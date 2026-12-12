"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { useUser } from "@/hooks/useUser";
import { AI_FIRST_PAINT_CSS, AI_FIRST_PAINT_SCRIPT, AI_WAIT_ATTR } from "./_hub/aiFirstPaint";
import { useAdminView } from "@/hooks/useAdminView";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { consultantPreviewLocks, resolveAiShell } from "@/lib/nav/shellContext";
import { ReservedLock } from "@/components/ai/ConsultantReservedGate";
import AILoading from "./loading";
import BusinessDashboardLayout from "@/app/dashboard/business/layout";
import ClientDashboardLayout from "@/app/dashboard/client/layout";
import LawyerDashboardLayout from "@/app/dashboard/lawyer/layout";
import GovernmentDashboardLayout from "@/app/dashboard/government/layout";
import NGODashboardLayout from "@/app/dashboard/ngo/layout";
import FirmDashboardLayout from "@/app/dashboard/firm/layout";
import MicroDashboardLayout from "@/app/dashboard/micro/layout";
import ProviderDashboardLayout from "@/app/dashboard/provider/layout";
import LawyerOnlyToolNotice from "@/components/ai/LawyerOnlyToolNotice";
import AdminToolsNotice from "@/components/ai/AdminToolsNotice";
import { LicenceRequiredBanner, LicenceRequiredNotice, OfficePlanAiNotice, useLicenceGate } from "@/components/ai/LicenceRequiredNotice";
import { canSeeLawyerTools, isLawyerOnlyAiHref } from "@/lib/ai/lawyerOnlyTools";
import TermsReacceptGate from "@/components/legal/TermsReacceptGate";
import TopUpModalHost from "@/components/payments/TopUpModalHost";
import AiToolHistoryDrawer from "@/components/ai/AiToolHistoryDrawer";

/**
 * AI Layout — wraps /ai/* pages with the correct dashboard sidebar.
 *
 * The decision itself now lives in resolveAiShell() (src/lib/nav/
 * shellContext.ts), so it can be tested and so it shares the admin's view
 * rule with the sidebar, the search, /notifications and the Navbar
 * (owner LIVE-F01 / NOTE-22-C01, 2026-10-30). This file only maps the answer
 * to a layout.
 *
 * PRIORITY ORDER (unchanged for every non-admin session):
 *   0. Session gate — hold on AILoading while the session resolves (FIX ٨٣);
 *      on /ai itself the public hub is drawn too, and the page's first-paint
 *      script decides which of the two shows (seo3, ./_hub/aiFirstPaint.ts)
 *   1. Session-based (user.userType — prevents sidebar bleeding). An admin
 *      gets the shell of the «عرض كـ» view stored for this tab (S6-T14: any
 *      role dashboard; the LAWYER shell when none is stored or the view is the
 *      console). Before LIVE-F01 this branch was missing, so an admin fell
 *      through to the last-dashboard stamp or the Business default. Every
 *      role layout's UserTypeGuard already admits "admin" — no access
 *      changes.
 *   2. Path-based inference (/ai/corp → Business, /ai/gov → Government …)
 *   2b. Logged-out escape → render the page unwrapped; src/proxy.ts redirects
 *   3. Last-dashboard stamp (nzamy_last_dashboard from localStorage) [U6]
 *   4. Fallback → BusinessDashboardLayout
 *
 * History: FIX [U6] 2026-04-25 stamp; 2026-04-26 government/ngo; S33
 * 2026-04-29 firm/micro; FIX PRE-7 2026-05-15 session before path (an
 * arbitrator keeps the provider sidebar on /ai/gov/*); FIX ٨٣ 2026-09-04
 * loading gate; UAT-LIVE-AI-001 logged-out escape moved above the lawyer
 * prefixes (a guest is not a permissions problem).
 */
// R7: the terms re-ask modal rides beside every signed-in /ai shell (it renders
// nothing unless the account has not accepted the current terms version).
export default function AILayout({ children }: { children: React.ReactNode }) {
  const user = useUser();
  return (
    <>
      <AIShell>{children}</AIShell>
      {!user.loading && user.isLoggedIn && <TermsReacceptGate />}
      {/* l6-pay: an insufficient-points refusal opens the top-up in place (useAiRun → TopUpModalHost). */}
      <TopUpModalHost />
    </>
  );
}

function AIShell({ children: content }: { children: React.ReactNode }) {
  const user = useUser();
  // l28 Track H (owner ٨; review minors 1, 2): «سجل أعمالك السابقة في هذه الأداة», a row in the page's
  // flow right above it. It rides with the page itself, so it is drawn only where the page is: never
  // over ReservedLock, LawyerOnlyToolNotice, LicenceRequiredNotice or the wait (`tool` below).
  const page = <><AiToolHistoryDrawer />{content}</>;
  const pathname = usePathname() ?? "/ai";
  const { storedView } = useAdminView(pathname, !user.loading && user.userType === "admin");

  // Read last-visited dashboard (written by each dashboard layout on mount).
  // Only while the session is resolved — the loading branch never needs it.
  let lastDashboard: string | null = null;
  if (!user.loading && typeof window !== "undefined") {
    try { lastDashboard = localStorage.getItem("nzamy_last_dashboard"); } catch { lastDashboard = null; }
  }

  const shell = resolveAiShell({
    loading: user.loading,
    isLoggedIn: user.isLoggedIn,
    userType: user.userType,
    pathname,
    storedView,
    lastDashboard,
    // N01-29: an active firm member works the tools in the firm shell.
    isFirmMember: !!user.firmMembership,
  });

  // Owner ٤١٧ (8 Nov 2026): a lawyer tool's page shows a signed-in account other
  // than lawyer, firm or admin a notice in its own shell, not the tool. A visitor
  // keeps the page (the edge sends him to /login first; the page has its own
  // sign-in handling).
  const lawyerOnlyRefused = shell !== "loading" && user.isLoggedIn && isLawyerOnlyAiHref(pathname) && !canSeeLawyerTools(user.userType);
  // Owner س٢١٤ (batch l16): a lawyer's or firm's drafting-tool page waits
  // for the verified licence — «وثّق رخصتك» with its link, not the page's
  // «قريباً» (display only; the run route refuses either way).
  const licence = useLicenceGate(pathname, user.userType, shell !== "loading" && user.isLoggedIn && !lawyerOnlyRefused);
  // l26 (م/١٨): the admin previewing «مستشار (م ١٨)» with limits on meets the
  // lock on every tool the proxy sends a real consultant home from; the hub and
  // /ai/analyze draw their own consultant view (consultantPreviewLocks). UI only.
  const { simulatesConsultant } = useAdminToolsView();
  const previewLocked = consultantPreviewLocks(simulatesConsultant, pathname);
  const tool = previewLocked ? (
    <ReservedLock />
  ) : lawyerOnlyRefused ? (
    <LawyerOnlyToolNotice userType={user.userType} />
  ) : licence.state === "required" ? (
    <LicenceRequiredNotice verifyHref={licence.verifyHref} userType={user.userType} />
  ) : licence.state === "office_plan" ? (
    <OfficePlanAiNotice linkHref={licence.linkHref} />
  ) : licence.state === "unknown" ? (
    <AILoading />
  ) : (
    page
  );
  // N2 (batch l12): one line for the admin, who sees every tool open (display only).
  const children = <><AdminToolsNotice /><LicenceRequiredBanner userType={user.userType} />{tool}</>;

  // Batch seo3: the session is known — drop the first-paint mark the /ai page
  // set for a browser holding a session cookie (./_hub/aiFirstPaint.ts).
  // Before paint, so the chosen shell is never drawn with its page hidden.
  useLayoutEffect(() => {
    if (!user.loading) document.documentElement.removeAttribute(AI_WAIT_ATTR);
  }, [user.loading]);

  // The hub itself (/ai, nothing under it), while the session loads and for a
  // visitor: the page is drawn — the server HTML carries the public hub — and
  // the wait beside it is shown instead of it only where the page's script
  // found a session cookie. Same element tree in both cases, so a visitor's
  // hub is not drawn twice when the session resolves. Every other /ai/* path
  // keeps the plain wait below.
  if (pathname === "/ai" && (shell === "loading" || shell === "none")) {
    return (
      <>
        {/* Before the page (which streams in later in the same HTML) and the
            wait, so the mark and the rules apply before either is painted. */}
        <style dangerouslySetInnerHTML={{ __html: AI_FIRST_PAINT_CSS }} />
        <script dangerouslySetInnerHTML={{ __html: AI_FIRST_PAINT_SCRIPT }} />
        {children}
        {shell === "loading" && (
          <div data-ai-wait="">
            <AILoading />
          </div>
        )}
      </>
    );
  }

  switch (shell) {
    case "loading":    return <AILoading />;
    case "none":       return <>{children}</>;
    case "client":     return <ClientDashboardLayout>{children}</ClientDashboardLayout>;
    case "lawyer":     return <LawyerDashboardLayout>{children}</LawyerDashboardLayout>;
    case "provider":   return <ProviderDashboardLayout>{children}</ProviderDashboardLayout>;
    case "firm":       return <FirmDashboardLayout>{children}</FirmDashboardLayout>;
    case "micro":      return <MicroDashboardLayout>{children}</MicroDashboardLayout>;
    case "government": return <GovernmentDashboardLayout>{children}</GovernmentDashboardLayout>;
    case "ngo":        return <NGODashboardLayout>{children}</NGODashboardLayout>;
    case "business":
    default:           return <BusinessDashboardLayout>{children}</BusinessDashboardLayout>;
  }
}
