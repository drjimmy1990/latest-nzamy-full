"use client";

import { useState } from "react";
import Link from "next/link";
import { Check } from "@phosphor-icons/react";
import { audienceTabs, getPlanList, type CompanySize, type Plan } from "@/constants/pricingData";
import { useFounderPlanOffers } from "@/hooks/useFounderPlanOffers";
import { FOUNDER_PLAN_CAMPAIGN_IDS } from "@/lib/membership/founderCampaigns";
import { signedInCta } from "@/lib/pricing/cardCta";
import { cardPrice } from "@/lib/pricing/cardPrice";
import { audiencePricesHref, type EntityPlansKind } from "@/lib/pricing/entityPlans";
import { FounderPlanOfferRow } from "./FounderPlanOfferRow";
import { LibrarySeatsCard } from "./LibrarySeatsCard";
import { MemberPlanBlock } from "./MemberPlanBlock";
import { memberCardMark, type MemberView } from "./memberPlans";
import { companySizePills } from "./PricingHero";
import { founderSaleEndMs } from "./pricingSections";
import { useDeadlineClock } from "./useDeadlineClock";
import { useLibrarySeatSale } from "./useLibrarySeatSale";
import { VatNoticeText } from "./VatNoticeText";

/**
 * /plans for a company, a small establishment and an admin (owner v10, 19 Dec
 * 2026, live note 8) — before, each got one link to /pricing.
 *
 *   - Company: «باقتك الحالية», the company founder offer (the same card as
 *     /pricing: a paused sale says so and has no buy button), its yearly plans
 *     by size and legal department, and the named library seats.
 *   - Small establishment: its own list, and that no paid plan is on sale.
 *   - Admin: he has no plan; a link to each account type's prices.
 *
 * The yearly company plans are agreed with sales, not sold at checkout. Their
 * rows read the same list as /pricing (getPlanList) through cardPrice, which
 * asks the price book first, so nothing is typed here.
 */
const CARD = "rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-dark-card md:p-5";
const PILL = "inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-medium transition-colors";
const PILL_ON = "border-royal bg-royal/10 text-royal dark:border-gold/60 dark:bg-gold/10 dark:text-gold";
const PILL_OFF = "border-slate-200 bg-white text-ink-muted hover:border-slate-300 dark:border-white/10 dark:bg-dark-card dark:text-gray-300 dark:hover:border-white/20";

export function EntityPlans({ kind, isAr, view }: { kind: EntityPlansKind; isAr: boolean; view: MemberView }) {
  if (kind === "companies") return <CompanyPlans isAr={isAr} view={view} />;
  if (kind === "micro") return <MicroPlans isAr={isAr} view={view} />;
  return <AdminPrices isAr={isAr} />;
}

function CompanyPlans({ isAr, view }: { isAr: boolean; view: MemberView }) {
  const [companySize, setCompanySize] = useState<CompanySize>("small");
  const [hasLegalDept, setHasLegalDept] = useState(false);
  const offers = useFounderPlanOffers();
  const now = useDeadlineClock(FOUNDER_PLAN_CAMPAIGN_IDS.map((id) => founderSaleEndMs(offers?.[id]?.endsOn)));
  const seatSale = useLibrarySeatSale(true);
  return (
    <>
      <MemberPlanBlock view={view} isAr={isAr} />
      {/* The /pricing cards carry their own side padding: taken back here, this column has it already. */}
      <div className="-mx-4">
        <FounderPlanOfferRow audience="companies" isAr={isAr} offers={offers} nowMs={now} />
      </div>
      <section aria-labelledby="company-plans-title" className="space-y-4">
        <h2 id="company-plans-title" className="text-lg font-bold">{isAr ? "باقات الشركات السنوية" : "Yearly company plans"}</h2>
        <div role="group" aria-label={isAr ? "حجم الشركة" : "Company size"} className="flex flex-wrap gap-2">
          {companySizePills.map((pill) => (
            <button key={pill.id} type="button" aria-pressed={companySize === pill.id} onClick={() => setCompanySize(pill.id)} className={`${PILL} ${companySize === pill.id ? PILL_ON : PILL_OFF}`}>
              <pill.icon size={14} aria-hidden />
              {isAr ? pill.labelAr : pill.labelEn}
            </button>
          ))}
        </div>
        <label className="flex min-h-[44px] w-fit cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={hasLegalDept} onChange={(e) => setHasLegalDept(e.target.checked)} className="h-4 w-4 accent-royal" />
          {isAr ? "لدينا إدارة قانونية داخلية" : "We have an in-house legal department"}
        </label>
        <PlanList plans={getPlanList("companies", isAr, { hasLegalDept, companySize })} isAr={isAr} view={view} />
      </section>
      <div className="-mx-4">
        <LibrarySeatsCard audience="companies" isAr={isAr} sale={seatSale} />
      </div>
    </>
  );
}

function MicroPlans({ isAr, view }: { isAr: boolean; view: MemberView }) {
  return (
    <>
      <MemberPlanBlock view={view} isAr={isAr} />
      <PlanList plans={getPlanList("micro", isAr)} isAr={isAr} view={view} />
      <p className="text-sm text-ink-muted dark:text-gray-300">
        {isAr ? "لا تُباع حالياً باقة مدفوعة للمنشآت الصغيرة. تظهر هنا حين تُطرح للبيع." : "No paid plan is on sale for small establishments now. It will appear here once it is."}
      </p>
    </>
  );
}

function AdminPrices({ isAr }: { isAr: boolean }) {
  return (
    <section className="space-y-4">
      <p className="text-sm text-ink-muted dark:text-gray-300">
        {isAr ? "لا باقة لحساب الإدارة. هذه أسعار كل نوع حساب كما يراها أصحابه:" : "An admin account has no plan of its own. These are each account type's prices, as its holders see them:"}
      </p>
      <ul className="flex flex-wrap gap-2">
        {audienceTabs.map((tab) => (
          <li key={tab.id}>
            <Link href={audiencePricesHref(tab.id)} className={`${PILL} ${PILL_OFF}`}>{isAr ? tab.labelAr : tab.labelEn}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PlanList({ plans, isAr, view }: { plans: Plan[]; isAr: boolean; view: MemberView }) {
  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {plans.map((plan) => {
          const price = cardPrice(plan, "yearly", isAr ? "ar" : "en");
          if (!price) return null;
          const cta = signedInCta(plan, true, isAr);
          const note = memberCardMark(plan.id, view, "unknown").memberNote;
          const features = [...plan.features.ai, ...plan.features.platform, ...plan.features.support].filter((f): f is string => !!f);
          return (
            <li key={plan.id} className={CARD}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 basis-56">
                  <h3 className="flex flex-wrap items-center gap-2 text-base font-bold text-ink">
                    {plan.name}
                    {plan.someFeaturesSoon && (
                      <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                        {isAr ? "بعض المزايا قريباً" : "Some features coming soon"}
                      </span>
                    )}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted dark:text-gray-400">{plan.desc}</p>
                </div>
                <div className="shrink-0">
                  <p className="font-brand text-2xl font-extrabold tabular-nums text-royal dark:text-gold">
                    {price.price} {price.period && <small className="text-xs font-medium text-ink-muted dark:text-gray-400">{price.period}</small>}
                  </p>
                  <Link href={cta.ctaHref} className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-royal px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-royal/90 dark:bg-gold dark:text-[#0B3D2E]">
                    {cta.cta}
                  </Link>
                </div>
              </div>
              {note && <p className="mt-3 rounded-xl bg-royal/5 px-3 py-2 text-xs font-semibold leading-6 text-royal dark:bg-gold/10 dark:text-gold">{note}</p>}
              <details className="mt-3">
                <summary className="cursor-pointer text-xs font-bold text-royal dark:text-gold">{isAr ? `ما تشمله «${plan.name}»` : `What «${plan.name}» includes`}</summary>
                <ul className="mt-2 space-y-1.5">
                  {features.map((f, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted dark:text-gray-400">
                      <Check size={12} weight="bold" className="mt-0.5 shrink-0 text-royal dark:text-gold" aria-hidden />
                      {f}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
      <VatNoticeText lang={isAr ? "ar" : "en"} className="block text-xs text-ink-muted dark:text-gray-400" />
    </div>
  );
}
