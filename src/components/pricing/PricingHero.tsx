"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Crown, Buildings, Briefcase, ShieldCheck, BookOpen } from "@phosphor-icons/react";
import type { AudienceTab, Billing, CompanySize } from "@/constants/pricingData";
import { audienceTabs as audienceTabsList, billingNotes } from "@/constants/pricingData";
import { BILLING_LABEL_AR, BILLING_LABEL_EN } from "@/lib/pricing/priceBook";

interface PricingHeroProps {
  isAr: boolean;
  billing: Billing;
  setBilling: (b: Billing) => void;
  /**
   * The cycles the toggle offers (offeredCycles, src/lib/pricing/cardPrice.ts):
   * the audience's allowed cycles that a card on screen prices. The toggle
   * shows only when there are two or more.
   */
  cycles: readonly Billing[];
  audience: AudienceTab;
  setAudience: (a: AudienceTab) => void;
  companySize: CompanySize;
  setCompanySize: (s: CompanySize) => void;
  hasLegalDept: boolean;
  setHasLegalDept: (v: boolean) => void;
  libraryMode: boolean;
  setLibraryMode: (v: boolean) => void;
  /** Owner item 9 (batch l8): the viewer's library is locked — no library toggle, no library prices. */
  libraryLocked?: boolean;
  /**
   * Which audience tabs the bar offers (owner, 2026-10-24):
   *   all     — every family, clickable (default; guests and admins);
   *   own     — the member's own family only, as a label (`audience` is it);
   *   pending — the session is still resolving: no bar yet, only its space.
   */
  audienceTabs?: "all" | "own" | "pending";
  /**
   * Release 30 (owner v9, 16 Dec 2026, OWN15-06): the gold offers strip,
   * drawn right above the duration switch, and the lawyers' sections, drawn
   * right under it in place of the library toggle.
   */
  offerStrip?: ReactNode;
  sections?: ReactNode;
}

/** Also /plans' company view (EntityPlans). */
export const companySizePills: { id: CompanySize; labelAr: string; labelEn: string; icon: React.ElementType }[] = [
  { id: "small",  labelAr: "شركة صغيرة (٦-٤٩)",    labelEn: "Small (6-49)",    icon: Briefcase },
  { id: "medium", labelAr: "شركة متوسطة (٥٠-٢٤٩)", labelEn: "Medium (50-249)", icon: Buildings },
  { id: "large",  labelAr: "مؤسسة كبيرة (٢٥٠+)",    labelEn: "Large (250+)",    icon: ShieldCheck },
];

const noSubscribe = () => () => {};

function findAudienceTab(audience: AudienceTab) {
  return audienceTabsList.find(tab => tab.id === audience) ?? null;
}

export function PricingHero({
  isAr, billing, setBilling, cycles, audience, setAudience,
  companySize, setCompanySize, hasLegalDept, setHasLegalDept,
  libraryMode, setLibraryMode, audienceTabs = "all", libraryLocked = false,
  offerStrip, sections,
}: PricingHeroProps) {
  const note = billingNotes[audience];
  const showBillingToggle = cycles.length >= 2;
  const ownTab = audienceTabs === "own" ? findAudienceTab(audience) : null;
  // False in the server HTML and while hydrating (they match), true after:
  // a note mounted later (another audience) fades in.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);

  return (
    <section className="relative overflow-hidden pb-16 pt-32 md:pt-40">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-20 left-1/2 h-[500px] w-[800px] -translate-x-1/2 rounded-full opacity-10"
          style={{ background: "radial-gradient(ellipse, rgba(11,61,46,0.6) 0%, transparent 70%)" }} />
      </div>
      <div className="relative mx-auto max-w-[1400px] px-4 text-center">
        {/* initial={false} on the badge, heading and text: the server HTML
            draws them as they finally look, so the first paint shows them. */}
        <motion.div initial={false} animate={{ opacity: 1, y: 0 }}>
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/20 bg-gold/5 px-4 py-2 text-xs font-medium text-gold-dark">
            <Crown size={14} weight="fill" />
            {isAr ? "اشتراكات شفافة — بدون رسوم خفية" : "Transparent pricing — no hidden fees"}
          </span>
        </motion.div>
        <motion.h1 initial={false} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="font-brand mx-auto mt-5 max-w-[16ch] text-4xl font-extrabold tracking-tight text-royal dark:text-white md:text-5xl lg:text-6xl"
        >
          {isAr ? "باقات تناسب كل احتياج" : "Plans for Every Need"}
        </motion.h1>
        <motion.p initial={false} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}
          className="mx-auto mt-5 max-w-[52ch] text-base text-ink-muted dark:text-gray-400 md:text-lg"
        >
          {isAr ? "ابدأ مجاناً وترقَّ حسب نمو احتياجاتك — دون التزام طويل الأمد" : "Start free and upgrade as your needs grow — no long-term commitment"}
        </motion.p>

        {/* Audience tabs — every family for a guest; a member's own family
            only, as a label; nothing (just its space) while the session loads. */}
        {audienceTabs === "pending" ? (
          <div aria-hidden="true" className="mt-8 h-[52px]" />
        ) : ownTab ? (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 }}
            className="mt-8 inline-flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-slate-200/50 bg-white p-1.5 ps-4 dark:border-white/10 dark:bg-dark-card"
          >
            <span className="text-xs font-medium text-ink-muted dark:text-gray-400">
              {isAr ? "باقات نوع حسابك:" : "Plans for your account type:"}
            </span>
            <span aria-current="true" className="rounded-xl bg-royal px-5 py-2.5 text-sm font-medium text-white shadow-sm">
              {isAr ? ownTab.labelAr : ownTab.labelEn}
            </span>
          </motion.div>
        ) : (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 }}
            className="mt-8 inline-flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-slate-200/50 bg-white p-1.5 dark:border-white/10 dark:bg-dark-card"
          >
            {audienceTabsList.map(tab => (
              <button key={tab.id} onClick={() => setAudience(tab.id)}
                className={`rounded-xl px-5 py-2.5 text-sm font-medium transition-all ${
                  audience === tab.id ? "bg-royal text-white shadow-sm" : "text-ink-muted hover:text-ink dark:text-gray-400 dark:hover:text-white"
                }`}
              >
                {isAr ? tab.labelAr : tab.labelEn}
              </button>
            ))}
          </motion.div>
        )}

        {/* Info bar — billing note per audience — BLOCK level so it's below tabs */}
        {note && !libraryMode && (
          <motion.div
            key={audience}
            // Drawn as is in the server HTML (first screen); a later change of
            // audience (a new key, after hydration) still fades in.
            initial={hydrated ? { opacity: 0, y: 10 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.22 }}
            className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-emerald-200/50 bg-emerald-50/80 px-5 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300 mx-auto max-w-fit"
          >
            <span className="text-base">{note.icon}</span>
            <span>{isAr ? note.textAr : note.textEn}</span>
          </motion.div>
        )}

        {offerStrip}

        {/* Cycle toggle — only when the cards on screen are priced in two or more cycles */}
        {showBillingToggle && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
            className="mt-3 inline-flex items-center gap-1 rounded-2xl border border-slate-200/50 bg-white p-1.5 dark:border-white/10 dark:bg-dark-card"
          >
            {cycles.map(b => (
              <button key={b} onClick={() => setBilling(b)}
                className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-all ${
                  billing === b ? "bg-royal text-white shadow-sm" : "text-ink-muted hover:text-ink dark:text-gray-400 dark:hover:text-white"
                }`}
              >
                {isAr ? BILLING_LABEL_AR[b] : BILLING_LABEL_EN[b]}
                {/* No «-15%» pill: annual is 10× monthly on every plan behind
                    this toggle, so the saving is two months (≈17%), not 15%.
                    Each card's own bonusLabel already states it. */}
              </button>
            ))}
          </motion.div>
        )}

        {/* Company Size Pills + Legal Dept Toggle — only for companies tab */}
        {audience === "companies" && (
          <motion.div
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}
            className="mt-6 space-y-4"
          >
            {/* Size pills */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-xs font-medium text-ink-muted dark:text-gray-400">
                {isAr ? "حجم الشركة:" : "Company size:"}
              </span>
              {companySizePills.map(pill => (
                <button key={pill.id} onClick={() => setCompanySize(pill.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-all border ${
                    companySize === pill.id
                      ? "border-royal bg-royal/10 text-royal dark:border-royal/40 dark:bg-royal/20 dark:text-white"
                      : "border-slate-200/50 bg-white text-ink-muted hover:border-slate-300 dark:border-white/10 dark:bg-dark-card dark:text-gray-400 dark:hover:border-white/20"
                  }`}
                >
                  <pill.icon size={14} />
                  {isAr ? pill.labelAr : pill.labelEn}
                </button>
              ))}
            </div>

            {/* Legal dept toggle */}
            <div className="flex items-center justify-center gap-3">
              <span className="text-xs text-ink-muted dark:text-gray-400">
                {isAr ? "لدينا إدارة قانونية داخلية" : "We have an in-house legal department"}
              </span>
              <button
                onClick={() => setHasLegalDept(!hasLegalDept)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  hasLegalDept ? "bg-royal" : "bg-slate-300 dark:bg-white/20"
                }`}
              >
                <span className={`inline-block h-4 w-4 rounded-full bg-white transition-transform shadow-sm ${
                  hasLegalDept ? (isAr ? "-translate-x-5" : "translate-x-6") : (isAr ? "-translate-x-1" : "translate-x-1")
                }`} />
              </button>
            </div>

            {/* Callout when legal dept is ON */}
            {hasLegalDept && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="mx-auto max-w-lg rounded-xl border border-royal/20 bg-royal/5 px-4 py-3 text-xs text-royal dark:border-royal/30 dark:bg-royal/10 dark:text-emerald-300"
              >
                {isAr
                  ? "✨ فريقك القانوني + أدوات نظامي = إنتاجية مضاعفة — الباقات تشمل اشتراك سنوي + محفظة نقاط لأدوات AI"
                  : "✨ Your legal team + Nezamy tools = doubled productivity — Plans include annual subscription + AI points wallet"}
              </motion.div>
            )}
          </motion.div>
        )}
        {sections}

        {/* Library mode sub-toggle — the firms' only: on «محامون» the three sections
            replace it, and it is not drawn there even while they wait (release 30 review L1) */}
        {audience === "firms" && !libraryLocked && (
          <motion.div
            key={`lib-toggle-${audience}`}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ delay: 0.28 }}
            className="mt-5 flex flex-col items-center gap-3"
          >
            {/* Label */}
            <span className="text-xs font-medium text-ink-muted dark:text-gray-400">
              {isAr ? "عرض باقات:" : "Show plans for:"}
            </span>

            {/* Toggle pills */}
            <div className="inline-flex items-center rounded-2xl border border-slate-200/60 bg-white p-1.5 dark:border-white/10 dark:bg-dark-card">
              {/* Full platform */}
              <button
                onClick={() => setLibraryMode(false)}
                className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-all ${
                  !libraryMode
                    ? "bg-royal text-white shadow-sm"
                    : "text-ink-muted hover:text-ink dark:text-gray-400 dark:hover:text-white"
                }`}
              >
                {isAr ? "🚀 كافة الخدمات" : "🚀 All Services"}
              </button>

              {/* Library only */}
              <button
                onClick={() => setLibraryMode(true)}
                className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-all ${
                  libraryMode
                    ? "bg-royal text-white shadow-sm"
                    : "text-ink-muted hover:text-ink dark:text-gray-400 dark:hover:text-white"
                }`}
              >
                <BookOpen size={15} weight={libraryMode ? "fill" : "regular"} />
                {isAr ? "المكتبة القانونية" : "Legal Library"}
              </button>
            </div>

            {/* Library mode info callout */}
            {libraryMode && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                className="mx-auto max-w-md rounded-xl border border-emerald-200/60 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300"
              >
                {isAr
                  ? "📚 المكتبة القانونية — الأنظمة واللوائح والمبادئ القضائية"
                  : "📚 Legal Library — laws, regulations & principles"}
              </motion.div>
            )}
          </motion.div>
        )}

      </div>
    </section>
  );
}
