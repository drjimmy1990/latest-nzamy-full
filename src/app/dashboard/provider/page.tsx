"use client";

/**
 * /dashboard/provider — the service provider's home (موثّق / محكّم / مراجع حكومي / مزوّد خدمة).
 *
 * Owner item ١٧ (1 Dec 2026, batch l24): «أي شيء زي كدا يتشال». In production
 * this page was the full-page «غير متاحة حالياً» notice (file 15 row 27, batch
 * l9: the old screen's offers, market requests, reviews, calendar and figures
 * were fixed sample rows no table backs). It is now a real home: the tools the
 * provider's own menu offers after its filters (homeLinks.ts), plus the quick
 * legal question and the library. The sample screen stays for demo mode only
 * (_demo.tsx).
 */

import { useState } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { ArrowClockwise, ArrowLeft, BookOpen, ChatCircleDots, Robot, SealCheck, Warning } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { refreshUserSession, useUser } from "@/hooks/useUser";
import { useToolUsable } from "@/hooks/useToolUsable";
import { OnboardingBanner } from "@/components/OnboardingBanner";
import { isDemoMode } from "@/lib/runtimeMode";
import { useLibraryAccountLocked } from "@/lib/library/useLibraryFullAccess";
import { isLibraryHref } from "@/lib/library/accountAccess";
import ProviderDashboardPageDemo from "./_demo";
import {
  PROVIDER_HOME_EXTRA, PROVIDER_SUB_ROLE_UNREAD_AR, providerHomeLinks, providerRoleLabel, providerSubRoleUnread,
} from "./homeLinks";

const spring = { type: "spring" as const, stiffness: 100, damping: 20 };
const container = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.06 } } };
const item = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: spring } };

const ICONS: Record<string, React.ElementType> = {
  "/ai/assistant?mode=quick": ChatCircleDots,
  "/laws": BookOpen,
};

function ProviderHome() {
  const user = useUser();
  const { isDark } = useTheme();
  // The quick question is a live tool that tool-status can switch off: no card then.
  const quickAnswerOpen = useToolUsable("quick-answer");

  // E-01: no library card while the library is locked for this account (the
  // default for providers) or before the lock is answered.
  const libraryLock = useLibraryAccountLocked();
  const libraryOpen = !libraryLock.loading && !libraryLock.locked;

  const subRole = user.userType === "provider" ? user.subRole : null;
  const roleLabel = providerRoleLabel(subRole);
  // E-05: a failed sub-role read draws no specialty cards, and says so.
  const subRoleUnread = providerSubRoleUnread(user.userType, user.subRole, user.loading);
  const [retrying, setRetrying] = useState(false);
  const retrySubRole = () => {
    setRetrying(true);
    void refreshUserSession().finally(() => setRetrying(false));
  };
  const links = (subRoleUnread ? [...PROVIDER_HOME_EXTRA] : providerHomeLinks(subRole, user.active_roles ?? [])).filter(
    (link) => (link.tool !== "quick-answer" || quickAnswerOpen !== false) && (libraryOpen || !isLibraryHref(link.href)),
  );

  const bg = isDark ? "bg-zinc-950" : "bg-slate-50";
  const muted = isDark ? "text-slate-400" : "text-slate-500";
  const dim = isDark ? "text-slate-500" : "text-slate-400";
  const accent = isDark
    ? "text-[#C8A762] bg-[#C8A762]/10 border-[#C8A762]/20"
    : "text-[#0B3D2E] bg-emerald-50 border-emerald-200";

  return (
    <div className={`${bg} min-h-[100dvh] pb-20`} dir="rtl">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-10">

        {/* -- Onboarding Welcome (first-visit only) -- */}
        {!user.loading && !subRoleUnread && <OnboardingBanner role="provider" name={user.name} isDark={isDark} />}

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
          <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border mb-4 ${accent}`}>
            <SealCheck size={14} weight="duotone" />
            {roleLabel}
          </div>
          <h1 className={`text-4xl md:text-5xl font-bold tracking-tighter leading-none mb-3 ${isDark ? "text-white" : "text-slate-900"}`}>
            {user.name || "مزوّد الخدمة"}
          </h1>
          <p className={`max-w-[52ch] text-base leading-relaxed ${muted}`}>
            لوحة {roleLabel} في منصة نظامي.
          </p>
        </motion.div>

        {subRoleUnread && (
          <div className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 text-sm ${isDark ? "border-white/10 bg-zinc-900/40 text-zinc-300" : "border-slate-200 bg-white text-slate-600"}`}>
            <Warning size={16} weight="fill" className="shrink-0 text-amber-500" />
            <span className="flex-1 min-w-0">{PROVIDER_SUB_ROLE_UNREAD_AR}</span>
            <button
              type="button"
              onClick={retrySubRole}
              disabled={retrying}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition disabled:opacity-60 ${isDark ? "border-white/[0.12] text-zinc-200 hover:bg-white/[0.06]" : "border-slate-300 text-slate-700 hover:bg-slate-50"}`}
            >
              <ArrowClockwise size={13} weight="bold" />
              إعادة المحاولة
            </button>
          </div>
        )}

        <motion.div variants={container} initial="hidden" animate="show" className="space-y-4">
          <h2 className={`text-xl font-semibold tracking-tight ${isDark ? "text-white" : "text-slate-900"}`}>
            أدوات متاحة لحسابك
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {links.map((link) => {
              const Icon = ICONS[link.href] ?? Robot;
              return (
                <Link href={link.href} key={link.href}>
                  <motion.div
                    variants={item}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.98 }}
                    transition={spring}
                    className={`h-full p-6 rounded-[2rem] border flex items-start gap-4 cursor-pointer transition-all ${
                      isDark ? "bg-zinc-900/40 border-white/5 hover:bg-zinc-900/70 hover:border-white/10" : "bg-white border-slate-200 hover:border-slate-300 hover:shadow-sm"
                    }`}
                  >
                    <div className={`p-3 rounded-2xl border flex-shrink-0 ${accent}`}>
                      <Icon size={22} weight="duotone" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={`font-semibold mb-1 ${isDark ? "text-white" : "text-slate-900"}`}>{link.label}</div>
                      {link.sub && <p className={`text-sm leading-relaxed ${muted}`}>{link.sub}</p>}
                    </div>
                    <ArrowLeft size={18} className={dim} />
                  </motion.div>
                </Link>
              );
            })}
          </div>
        </motion.div>
      </div>
    </div>
  );
}

export default function ProviderDashboardPage() {
  if (isDemoMode) return <ProviderDashboardPageDemo />;
  return <ProviderHome />;
}
