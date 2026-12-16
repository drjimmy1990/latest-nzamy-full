"use client";

/**
 * OnboardingBanner.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Dismissible welcome banner for first-time dashboard visitors.
 * - Shown only on the FIRST visit (localStorage key per userType).
 * - Auto-tailored message + 3 starter actions per role.
 * - Conforms to P9: Phosphor Icons only, spring motion, no hardcoded colours.
 */

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Sparkle, X, ArrowLeft } from "@phosphor-icons/react";
import Link from "next/link";
import { COMING_SOON_BADGE_AR, isTerminalToolHref } from "@/constants/betaGatedRoutes";
import { useToolUsable } from "@/hooks/useToolUsable";
import { withoutQuickQuestionActions } from "@/lib/nav/quickQuestionActions";

// ─── Types ────────────────────────────────────────────────────────────────────

type RoleKey =
  | "lawyer" | "firm" | "client" | "business"
  | "government" | "ngo" | "provider" | "micro";

interface Action {
  label: string;
  href: string;
  primary?: boolean;
}

interface RoleContent {
  headline: string;
  body: string;
  actions: Action[];
}

// ─── Role-specific content ────────────────────────────────────────────────────
//
// Owner ٤٤٣ (8 Nov 2026): no lawyer tool and no pending promise for the client,
// company, small-business, NGO, government and provider accounts — every action
// opens a live page that account may use, and no sentence promises a feature
// that is not live (owner ٤١٧: lawyer tools are for lawyers and firms only).

const ROLE_CONTENT: Record<RoleKey, RoleContent> = {
  lawyer: {
    headline: "أهلاً بك في منصة نظامي — بيئة العمل القانوني المتكاملة",
    body: "ابدأ بإضافة أول قضية، أو جرّب الصائغ القانوني لصياغة مستند احترافي في ثوانٍ.",
    actions: [
      { label: "أضف أول قضية", href: "/dashboard/lawyer/cases", primary: true },
      { label: "الصائغ القانوني", href: "/ai/draft" },
      { label: "جدولة جلسة", href: "/dashboard/lawyer/hearings" },
    ],
  },
  firm: {
    headline: "مرحباً بك في لوحة تحكم مكتبك القانوني",
    body: "تابع العمل من لوحة المكتب حسب الصلاحيات المتاحة لدورك.",
    actions: [
      { label: "دعوة عضو للفريق", href: "/dashboard/firm/team", primary: true },
      { label: "إنشاء قضية", href: "/dashboard/firm/cases" },
      { label: "إعدادات المكتب", href: "/settings" },
    ],
  },
  client: {
    headline: "أهلاً بك — احصل على المساعدة القانونية بسهولة",
    body: "قدّم طلب خدمة أو استشارة، أو استخدم المجيب السريع للإجابة عن سؤالك القانوني.",
    actions: [
      { label: "طلب خدمة قانونية", href: "/dashboard/client/requests/new", primary: true },
      { label: "اطلب استشارة", href: "/dashboard/client/consultation/new" },
      { label: "المجيب السريع", href: "/ai/assistant?mode=quick" },
    ],
  },
  business: {
    headline: "مرحباً بك — إدارة الملف القانوني لشركتك",
    body: "اطلب خدمة قانونية أو استشارة، وتابع طلبات شركتك من لوحة تحكم واحدة.",
    actions: [
      { label: "اطلب خدمة قانونية", href: "/dashboard/client/services", primary: true },
      { label: "اطلب استشارة", href: "/dashboard/client/consultation/new" },
      { label: "طلبات شركتك", href: "/dashboard/client/requests" },
    ],
  },
  // Owner item ١٧ (1 Dec 2026, batch l24): the government, NGO, provider and
  // small-business bars no longer open a «قريباً» page (cases, reports, the
  // provider's profile and requests, the requirements list), the parked
  // /marketplace, or the volunteer form that saves nothing yet; nor do they
  // describe those modules as working.
  // Profile review E-01 (2026-12-10): the library is closed to government and
  // NGO accounts by default, so their bars offer the quick question only.
  government: {
    headline: "منصة نظامي — الشريك القانوني للجهات الحكومية",
    body: "اطرح سؤالك القانوني، واحصل على إجابة مستندة إلى الأنظمة السعودية.",
    actions: [
      { label: "سؤال قانوني سريع", href: "/ai/assistant?mode=quick", primary: true },
    ],
  },
  ngo: {
    headline: "أهلاً بك في منصة نظامي للجمعيات الخيرية",
    body: "اطرح سؤالك القانوني، واحصل على إجابة مستندة إلى الأنظمة السعودية.",
    actions: [
      { label: "سؤال قانوني سريع", href: "/ai/assistant?mode=quick", primary: true },
    ],
  },
  provider: {
    headline: "مرحباً بك كمزوّد خدمة في منصة نظامي",
    body: "استخدم أدوات الصياغة لإعداد تقاريرك ومحاضرك، واطرح سؤالك القانوني.",
    actions: [
      { label: "صياغة تقرير", href: "/ai/draft?mode=report", primary: true },
      { label: "سؤال قانوني سريع", href: "/ai/assistant?mode=quick" },
    ],
  },
  micro: {
    headline: "أهلاً بك — إدارة الملف القانوني لمنشأتك",
    body: "اطلب خدمة قانونية لمنشأتك، واحصل على التوجيه العام بسؤال سريع.",
    actions: [
      { label: "اطلب خدمة قانونية", href: "/dashboard/client/services", primary: true },
      { label: "استشارة سريعة", href: "/ai/assistant?mode=quick" },
    ],
  },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function storageKey(role: RoleKey) {
  return `nzamy_onboarding_dismissed_${role}`;
}

// ─── Component ────────────────────────────────────────────────────────────────

interface OnboardingBannerProps {
  firmActions?: { invite: boolean; create: boolean; settings: boolean };
  hearingLock?: React.ReactNode;
  role: RoleKey;
  name?: string;
  isDark: boolean;
}

export function OnboardingBanner({ role, name, isDark, firmActions, hearingLock }: OnboardingBannerProps) {
  const [visible, setVisible] = useState(false);
  const content = ROLE_CONTENT[role];
  // Profile review E-04: while tool-status says the quick question is switched
  // off, no entry links to it (src/lib/nav/quickQuestionActions.ts); an entry
  // left with no action shows its text alone.
  const quickAnswerUsable = useToolUsable("quick-answer");
  const offlineCopy: Partial<Record<RoleKey, string>> = {
    client: "قدّم طلب خدمة قانونية أو احجز استشارة.",
    provider: "استخدم أدوات الصياغة لإعداد تقاريرك ومحاضرك.",
    micro: "اطلب خدمة قانونية لمنشأتك وتابع طلباتك.",
    government: "تابع خدمات جهتك من لوحة التحكم.",
    ngo: "تابع خدمات جمعيتك من لوحة التحكم.",
  };
  const actions = withoutQuickQuestionActions(content?.actions ?? [], quickAnswerUsable).filter(a => {
    if (role !== "firm") return true;
    if (a.href === "/dashboard/firm/team") return firmActions?.invite;
    if (a.href === "/dashboard/firm/cases") return firmActions?.create;
    return firmActions?.settings;
  });

  // Only show on first visit per role
  useEffect(() => {
    try {
      if (!localStorage.getItem(storageKey(role))) {
        setVisible(true);
      }
    } catch { /* SSR / privacy mode */ }
  }, [role]);

  function dismiss() {
    try { localStorage.setItem(storageKey(role), "1"); } catch { /* noop */ }
    setVisible(false);
  }

  if (!content) return null;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: -12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 200, damping: 24 }}
          className={`relative rounded-2xl border overflow-hidden ${
            isDark
              ? "border-[#C8A762]/20 bg-gradient-to-l from-[#0B3D2E]/30 via-zinc-900/70 to-zinc-900/40"
              : "border-[#C8A762]/25 bg-gradient-to-l from-[#0B3D2E]/5 via-amber-50/60 to-white"
          }`}
          dir="rtl"
        >
          {/* Decorative glow */}
          <div
            className="absolute inset-0 pointer-events-none opacity-40"
            style={{
              background: isDark
                ? "radial-gradient(ellipse 60% 80% at 90% 50%, rgba(200,167,98,0.08) 0%, transparent 70%)"
                : "radial-gradient(ellipse 60% 80% at 90% 50%, rgba(11,61,46,0.05) 0%, transparent 70%)",
            }}
          />

          <div className="relative p-5 ps-12 flex flex-col sm:flex-row items-start sm:items-center gap-4">
            {/* Icon */}
            <div className="w-11 h-11 rounded-xl bg-[#0B3D2E] flex items-center justify-center flex-shrink-0 shadow-md">
              <Sparkle size={20} weight="duotone" className="text-[#C8A762]" />
            </div>

            {/* Text */}
            <div className="flex-1 min-w-0">
              <p className={`text-[14px] font-bold leading-tight mb-1 ${isDark ? "text-white" : "text-slate-800"}`}>
                {name ? `${content.headline}، ${name}` : content.headline}
              </p>
              <p className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
                {quickAnswerUsable === false ? (offlineCopy[role] ?? content.body) : content.body}
              </p>

              {/* Actions */}
              {actions.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {actions.map((a) => (
                  <Link
                    key={a.href}
                    href={a.href}
                    onClick={dismiss}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold transition-all ${
                      a.primary
                        ? "bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0B3D2E]/90"
                        : isDark
                          ? "border border-white/10 text-zinc-300 hover:bg-white/[0.06]"
                          : "border border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {a.label}{a.href === "/dashboard/lawyer/hearings" && hearingLock}
                    {isTerminalToolHref(a.href) && (
                      <span className="rounded-full border border-current px-1.5 py-0.5 text-[10px] font-bold opacity-80">{COMING_SOON_BADGE_AR}</span>
                    )}
                    {a.primary && <ArrowLeft size={12} />}
                  </Link>
                ))}
              </div>
              )}
            </div>

            {/* Dismiss */}
            <button
              onClick={dismiss}
              aria-label="إغلاق"
              className={`absolute top-3 start-3 w-7 h-7 flex items-center justify-center rounded-lg transition-colors ${
                isDark ? "text-zinc-600 hover:bg-white/[0.06] hover:text-zinc-300" : "text-slate-300 hover:bg-slate-100 hover:text-slate-600"
              }`}
            >
              <X size={14} />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
