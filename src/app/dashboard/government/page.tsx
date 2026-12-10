"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useTheme } from "@/components/ThemeProvider";
import { useUser, type GovernmentRole } from "@/hooks/useUser";
import { governmentChipParts, resolveGovernmentRole } from "@/hooks/governmentRole";
import { readGovernmentIdentity, type GovernmentIdentityRead } from "@/hooks/userSession";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseMode } from "@/lib/runtimeMode";
import { useAdminSimulation } from "@/hooks/useAdminSimulation";
import { simulatedNavIdentity } from "@/lib/nav/adminSimulation";
import Link from "next/link";
import { OnboardingBanner } from "@/components/OnboardingBanner";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useLibraryAccountLocked } from "@/lib/library/useLibraryFullAccess";
import { isLibraryHref } from "@/lib/library/accountAccess";
import {
  Gavel, Warning, ShieldCheck, Lightbulb,
  ChatCircleDots, BookOpen, ArrowLeft, Buildings,
} from "@phosphor-icons/react";

// ─── ROLE SYSTEM ──────────────────────────────────────────────────────────────

type GovRole = GovernmentRole;

const ROLE_META: Record<GovRole, {
  label: string;
  accentDark: string;
  accentLight: string;
  iconEl: React.ElementType;
}> = {
  judge:      { label: "قاضي",           accentDark: "text-amber-400 bg-amber-400/10 border-amber-400/20",   accentLight: "text-amber-700 bg-amber-50 border-amber-200",  iconEl: Gavel },
  prosecutor: { label: "عضو نيابة عامة", accentDark: "text-rose-400 bg-rose-400/10 border-rose-400/20",     accentLight: "text-rose-700 bg-rose-50 border-rose-200",    iconEl: Warning },
  officer:    { label: "ضابط",           accentDark: "text-slate-300 bg-slate-400/10 border-slate-400/20",   accentLight: "text-slate-700 bg-slate-100 border-slate-300", iconEl: ShieldCheck },
  gov_counsel:{ label: "مستشار حكومي",   accentDark: "text-sky-400 bg-sky-400/10 border-sky-400/20",         accentLight: "text-sky-700 bg-sky-50 border-sky-200",       iconEl: Lightbulb },
};

// Owner item ١٧ (1 Dec 2026, batch l24): «أي شيء زي كدا يتشال». Every link this
// home used to draw opened a page that cannot work yet — the seventeen
// /ai/gov/* tools (each ends at the beta gate's card), the cases, contracts,
// compliance and reports sections (DashboardComingSoon) — and each one carried
// a «قريباً» chip; the panel of unfinished modules said the same at the top.
// They are gone (git history keeps the role maps). What stays is what a
// government account can use today: the quick legal question and the library.
//
// No KPI strip and no «آخر النشاطات» (N7, fix plan 2026-10-16): no government
// case, hearing or activity table exists for them to come from.

const QUICK_ANSWER_HREF = "/ai/assistant?mode=quick";

const AVAILABLE: { label: string; sub: string; href: string; Icon: React.ElementType }[] = [
  { label: "السؤال القانوني السريع", sub: "سؤال محدد وإجابة مستندة إلى الأنظمة السعودية", href: QUICK_ANSWER_HREF, Icon: ChatCircleDots },
  { label: "المكتبة القانونية",      sub: "الأنظمة واللوائح ومَوادّها والمبادئ القضائية", href: "/laws",             Icon: BookOpen },
];

const spring = { type: "spring" as const, stiffness: 100, damping: 20 };
const container = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.06 } } };
const item = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: spring } };

// ─── PAGE ─────────────────────────────────────────────────────────────────────

export default function GovernmentDashboard() {
  const user  = useUser();
  const { isDark } = useTheme();

  // Validated again here, not only in useUser: demo sessions come from
  // localStorage and never pass through that check, and the map above is
  // keyed on exactly four roles — an unknown one used to crash the page.
  //
  // S6-T17: an admin viewing as «قاضٍ» etc. sees that role's home — UI only
  // (R27); null for every non-admin session, which keeps its own role.
  const adminSim = useAdminSimulation(!user.loading && user.userType === "admin");
  const simId = simulatedNavIdentity(user.userType, adminSim, "government");
  const role   = resolveGovernmentRole(simId?.governmentRole ?? user.governmentRole);

  // Profile review E-10: the account's own entity and role, read under RLS
  // (government_profiles, else an active government_members row). The chip
  // names no role the account never gave and no entity it does not have; with
  // neither, there is no chip. Under «عرض كـ» never the admin's own entity
  // (l26), only the simulated role.
  const simulated = simId !== null;
  const [govIdentity, setGovIdentity] = useState<Extract<GovernmentIdentityRead, { status: "found" }> | null>(null);
  useEffect(() => {
    if (simulated || !isSupabaseMode || user.loading || user.userType !== "government" || !user.userId) return;
    let live = true;
    void readGovernmentIdentity(createClient(), user.userId).then((read) => {
      if (live && read.status === "found") setGovIdentity(read);
    });
    return () => { live = false; };
  }, [simulated, user.loading, user.userType, user.userId]);
  const chip = simId
    ? { role: simId.governmentRole, entityName: null }
    : governmentChipParts({ memberRole: govIdentity?.memberRole, declaredRole: user.governmentRole, entityName: govIdentity?.entityName });
  const meta   = ROLE_META[chip.role ?? role];
  const roleLabel = chip.role ? ROLE_META[chip.role].label : null;
  const chipText = roleLabel
    ? (chip.entityName ? `${roleLabel} — ${chip.entityName}` : roleLabel)
    : chip.entityName;
  const RoleIcon = chip.role ? meta.iconEl : Buildings;
  const accent = isDark ? meta.accentDark : meta.accentLight;

  // E-01: the library is closed to government accounts by default. Its card
  // goes while it is locked or not yet answered. The first-visit banner offers
  // the quick question only, so it follows that tool's switch (E-04), as the
  // quick-question card does.
  const libraryLock = useLibraryAccountLocked();
  const libraryOpen = !libraryLock.loading && !libraryLock.locked;
  const quickAnswerOpen = useToolUsable("quick-answer") !== false;
  const tools = AVAILABLE.filter(
    (tool) => (libraryOpen || !isLibraryHref(tool.href)) && (quickAnswerOpen || tool.href !== QUICK_ANSWER_HREF),
  );

  const bg    = isDark ? "bg-zinc-950"            : "bg-slate-50";
  const muted = isDark ? "text-slate-400"         : "text-slate-500";
  const dim   = isDark ? "text-slate-600"         : "text-slate-400";

  return (
    <div className={`${bg} min-h-[100dvh] pb-20`} dir="rtl">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-10">

        {/* -- Onboarding Welcome (first-visit only) -- */}
        {quickAnswerOpen && <OnboardingBanner role="government" name={user.name} isDark={isDark} />}

        {/* ── Role-Adaptive Header ────────────────────────────────────────── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring}
        >
          {chipText && (
            <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border mb-4 ${accent}`}>
              <RoleIcon size={14} weight="duotone" />
              {chipText}
            </div>
          )}
          <h1 className={`text-4xl md:text-5xl font-bold tracking-tighter leading-none mb-3 ${isDark ? "text-white" : "text-slate-900"}`}>
            {user.name || "الجهة الحكومية"}
          </h1>
          <p className={`max-w-[52ch] text-base leading-relaxed ${muted}`}>
            {roleLabel ? `لوحة تحكم ${roleLabel} في منصة نظامي.` : "لوحة تحكم حسابك في منصة نظامي."}
          </p>
        </motion.div>

        {/* ── What this account can use today ─────────────────────────────── */}
        {tools.length > 0 && (
        <motion.div variants={container} initial="hidden" animate="show" className="space-y-4">
          <h2 className={`text-xl font-semibold tracking-tight ${isDark ? "text-white" : "text-slate-900"}`}>
            أدوات متاحة لحسابك
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {tools.map((tool) => {
              const Icon = tool.Icon;
              return (
                <Link href={tool.href} key={tool.href}>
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
                      <div className={`font-semibold mb-1 ${isDark ? "text-white" : "text-slate-900"}`}>{tool.label}</div>
                      <p className={`text-sm leading-relaxed ${muted}`}>{tool.sub}</p>
                    </div>
                    <ArrowLeft size={18} className={dim} />
                  </motion.div>
                </Link>
              );
            })}
          </div>
        </motion.div>
        )}
      </div>
    </div>
  );
}
