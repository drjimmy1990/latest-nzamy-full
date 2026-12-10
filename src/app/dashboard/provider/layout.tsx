"use client";

import { useEffect } from "react";
import SharedSidebar from "@/components/dashboard/SharedSidebar";
import { UserTypeGuard } from "@/components/dashboard/UserTypeGuard";
import LicenceExpiryBanner from "@/components/dashboard/LicenceExpiryBanner";

/**
 * Provider Dashboard Layout
 * Uses PROVIDER_SIDEBAR config from navigation.ts via SharedSidebar
 */
export default function ProviderDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // [U6] Stamp last_dashboard so AI layout can infer correct sidebar
  useEffect(() => {
    try { localStorage.setItem("nzamy_last_dashboard", "provider"); } catch {}
  }, []);

  return (
    // Profile review E-06: the same account types the edge admits to
    // /dashboard/provider (routeAccess.ts), plus admin.
    <UserTypeGuard allowedTypes={["provider", "admin"]}>
      <div className="min-h-[100dvh] bg-surface dark:bg-dark-bg" dir="rtl" suppressHydrationWarning>
        <SharedSidebar />
        <div className="print-main lg:mr-64 pt-[calc(env(safe-area-inset-top)+60px)] lg:pt-0 min-h-[100dvh]">
          <div className="p-4 md:p-6">
            {/* l19 (owner ٢٤١): nothing unless the verified licence is within 30 days or past */}
            <LicenceExpiryBanner />
            {children}
          </div>
        </div>
              </div>
    </UserTypeGuard>
  );
}

