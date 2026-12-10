"use client";

import { useState, useEffect, useMemo } from "react";
import SharedSidebar from "@/components/dashboard/SharedSidebar";
import { EntityRouteGuard } from "@/components/dashboard/EntityRouteGuard";
import { useTheme } from "@/components/ThemeProvider";
import { useUser, setDemoSession } from "@/hooks/useUser";
import { isDemoUiEnabled } from "@/lib/runtimeMode";
import { UserCircle, ArrowDown } from "@phosphor-icons/react";
import { UserTypeGuard } from "@/components/dashboard/UserTypeGuard";
import { QuickAddProvider } from "@/components/dashboard/quickAdd/QuickAdd";
import LicenceExpiryBanner from "@/components/dashboard/LicenceExpiryBanner";
import OfficePlanGuard from "@/components/dashboard/OfficePlanGuard";
import type { FirmRole } from "@/types/firmBackendReady";
import { FIRM_ROLES, FirmRoleContext } from "./firmRoleContext";
import { useAdminSimulation } from "@/hooks/useAdminSimulation";
import { simulatedFirmRole } from "@/lib/nav/adminSimulation";
import { useFirmCaseScope } from "@/hooks/useFirmCaseScope";
import { firmAccessBadgesByRole, type FirmAccessBadge } from "@/lib/firm/firmRoleRules";

// Profile review B-10: the header badges, one per rule the pages apply.
const ACCESS_BADGE_LABEL: Record<FirmAccessBadge["key"], { ar: string; en: string }> = {
  finance: { ar: "الماليات", en: "Financials" },
  allCases: { ar: "كل القضايا", en: "All Cases" },
  addCase: { ar: "إضافة قضية", en: "Add Case" },
};

// No firm role known (no membership, or the read failed): the least-privileged
// view, not the managing partner's (ticket S4). An admin keeps the full view;
// EntityRouteGuard lets an admin through every firm page anyway (unless he
// previews a firm role with «محاكاة القيود» on — l26 T5).
function getSessionFirmRole(role: string | null | undefined, isAdmin: boolean): FirmRole {
  if (FIRM_ROLES.some((r) => r.role === role)) return role as FirmRole;
  return isAdmin ? "managing_partner" : "trainee";
}

/**
 * Law Firm Dashboard Layout — /dashboard/firm
 *
 * RBAC switcher: مدير المكتب / محامي أول / مساعد
 * Each role controls which sections & KPIs are visible via FirmRoleContext.
 */
export default function FirmDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = useUser();
  const sessionRole = getSessionFirmRole(
    user.affiliation?.entityType === "firm" ? user.affiliation.role : null,
    user.userType === "admin",
  );
  const [activeRole, setActiveRole] = useState<FirmRole>(sessionRole);
  const [open, setOpen] = useState(false);
  const { isDark, lang } = useTheme();
  const isAr = lang === "ar";
  // Demo role switcher — never for real (supabase) firm users, even unaffiliated.
  const canDemoSwitchRole =
    isDemoUiEnabled &&
    (user.userType === "admin" ||
      !user.affiliation ||
      user.affiliation.role === "managing_partner" ||
      user.affiliation.role === "partner");

  // [U6] Stamp last_dashboard so AI layout can infer correct sidebar
  useEffect(() => {
    try { localStorage.setItem("nzamy_last_dashboard", "firm"); } catch {}
  }, []);

  useEffect(() => {
    setActiveRole(sessionRole);
  }, [sessionRole]);

  // S6-T18: an admin in «محاكاة القيود» sees the sections of the simulated
  // firm role (الشريك المدير / محامٍ عضو). UI only (R27): quick add below and
  // every server check keep the session's role. l26 T5: EntityRouteGuard gets
  // it too, so the preview refuses the pages a real member is refused.
  const adminSim = useAdminSimulation(!user.loading && user.userType === "admin");
  const simulatedRole: FirmRole | null = simulatedFirmRole(user.userType, adminSim);
  const effectiveRole: FirmRole = simulatedRole ?? activeRole;

  const roleConfig = FIRM_ROLES.find((r) => r.role === effectiveRole)!;
  // Quick add reads the SESSION role, never the demo switcher's.
  const sessionRoleConfig = FIRM_ROLES.find((r) => r.role === sessionRole)!;
  const RoleIcon = roleConfig.icon;
  // Profile review B-10: the badges come from the route rules and the case
  // scope (firmRoleRules.ts), built for every role; the shown role picks its row.
  const caseScope = useFirmCaseScope();
  const accessBadges = useMemo(() => firmAccessBadgesByRole(caseScope), [caseScope]);

  return (
    <UserTypeGuard allowedTypes={["firm", "admin"]}>
      <FirmRoleContext.Provider value={roleConfig}>
      <QuickAddProvider scope="firm" firmRole={sessionRole} canAddCase={sessionRoleConfig.can.addNewCase}>
        <div className="min-h-[100dvh] bg-surface dark:bg-dark-bg" dir={isAr ? "rtl" : "ltr"} suppressHydrationWarning>
        <SharedSidebar />

        <div className="print-main lg:mr-64 pt-[calc(env(safe-area-inset-top)+60px)] lg:pt-0 min-h-[100dvh]">
          {/* ── Role Switcher Bar ── */}
          <div className={`flex items-center justify-between px-4 md:px-6 pt-4 pb-0`}>
            {/* Role selector dropdown */}
            <div className="relative">
              {canDemoSwitchRole ? (
                <button
                  onClick={() => setOpen((p) => !p)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                    isDark
                      ? "border-white/[0.08] bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-sm"
                  }`}
                >
                  <span className={`flex h-6 w-6 items-center justify-center rounded-lg ${roleConfig.bg}`}>
                    <RoleIcon size={13} weight="duotone" className={roleConfig.color} />
                  </span>
                  <span>{isAr ? roleConfig.labelAr : roleConfig.labelEn}</span>
                  <ArrowDown size={12} className={`opacity-50 transition-transform ${open ? "rotate-180" : ""}`} />
                </button>
              ) : (
                <div
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-bold ${
                    isDark
                      ? "border-white/[0.08] bg-zinc-900 text-zinc-200"
                      : "border-slate-200 bg-white text-slate-700 shadow-sm"
                  }`}
                >
                  <span className={`flex h-6 w-6 items-center justify-center rounded-lg ${roleConfig.bg}`}>
                    <RoleIcon size={13} weight="duotone" className={roleConfig.color} />
                  </span>
                  <span>{isAr ? roleConfig.labelAr : roleConfig.labelEn}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] ${isDark ? "bg-white/[0.04] text-zinc-500" : "bg-slate-100 text-slate-500"}`}>
                    {simulatedRole ? (isAr ? "محاكاة القيود" : "Simulated") : isAr ? "دور حسابك" : "Your role"}
                  </span>
                </div>
              )}

              {/* Dropdown */}
              {open && canDemoSwitchRole && (
                <div className={`absolute top-full mt-1 ${isAr ? "right-0" : "left-0"} z-50 min-w-[200px] rounded-2xl border shadow-xl ${
                  isDark ? "bg-zinc-900 border-white/[0.08]" : "bg-white border-slate-200"
                }`}>
                  <div className={`px-3 py-2 text-[10px] font-bold uppercase tracking-wider border-b ${isDark ? "text-zinc-600 border-white/[0.06]" : "text-slate-400 border-slate-100"}`}>
                    {isAr ? "تغيير الدور (تجريبي)" : "Switch Role (Demo)"}
                  </div>
                  {FIRM_ROLES.map((r) => {
                    const Icon = r.icon;
                    const isActive = r.role === effectiveRole;
                    return (
                      <button
                        key={r.role}
                        onClick={() => {
                          setActiveRole(r.role);
                          setOpen(false);
                          
                          // Propagate role changes to faked user session
                          const updatedSession = {
                            ...user,
                            affiliation: {
                              ...user.affiliation,
                              role: r.role,
                            }
                          };
                          delete (updatedSession as any).isDemoBypass;
                          const currentDemoKey = localStorage.getItem("nzamy_demo_key") || "firm";
                          setDemoSession(updatedSession as any, currentDemoKey);
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 text-start transition-colors ${
                          isActive
                            ? isDark ? "bg-royal/15 text-emerald-400" : "bg-royal/8 text-royal"
                            : isDark ? "text-zinc-300 hover:bg-white/[0.04]" : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${r.bg}`}>
                          <Icon size={14} weight="duotone" className={r.color} />
                        </span>
                        <div>
                          <div className="text-[12px] font-bold">{isAr ? r.labelAr : r.labelEn}</div>
                          <div className={`text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                            {isAr
                              ? r.can.viewFinancials ? "يرى الماليات والتحليلات" : r.can.viewAllCases ? "يرى كل القضايا" : "يرى قضاياه فقط"
                              : r.can.viewFinancials ? "Views financials & analytics" : r.can.viewAllCases ? "Views all cases" : "Views own cases only"
                            }
                          </div>
                        </div>
                        {isActive && (
                          <span className={`ms-auto text-[10px] font-bold px-1.5 py-0.5 rounded-md ${isDark ? "bg-royal/20 text-emerald-400" : "bg-royal/8 text-royal"}`}>
                            {isAr ? "نشط" : "Active"}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Access summary badge */}
            <div className={`hidden sm:flex items-center gap-4 text-[11px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
              {(accessBadges[effectiveRole] ?? []).map((badge) => ({
                key: badge.key,
                label: isAr ? ACCESS_BADGE_LABEL[badge.key].ar : ACCESS_BADGE_LABEL[badge.key].en,
                allowed: badge.allowed,
              })).map((p) => (
                <span
                  key={p.key}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium ${
                    p.allowed
                      ? isDark ? "border-emerald-500/20 bg-emerald-500/8 text-emerald-400" : "border-emerald-300 bg-emerald-50 text-emerald-700"
                      : isDark ? "border-white/[0.05] bg-white/[0.02] text-zinc-600" : "border-slate-200 bg-slate-50 text-slate-400 opacity-60"
                  }`}
                >
                  {p.allowed ? "✓" : "✕"} {p.label}
                </span>
              ))}
            </div>
          </div>

          <div className="p-4 md:p-6 pt-4" onClick={() => open && setOpen(false)}>
            <EntityRouteGuard scope="firm" simulatedRole={simulatedRole}>
              {/* l19 (owner ٢٤١): the firm owner's licence expiry reminder; nothing unless within 30 days or past */}
              <LicenceExpiryBanner />
              {/* ق٢٦-٤ / ق٢٦-٥: a paid office page shows the lock teaser to the free side (src/lib/auth/officePages.ts) */}
              <OfficePlanGuard scope="firm">{children}</OfficePlanGuard>
            </EntityRouteGuard>
          </div>
        </div>

              </div>
      </QuickAddProvider>
    </FirmRoleContext.Provider>
    </UserTypeGuard>
  );
}
