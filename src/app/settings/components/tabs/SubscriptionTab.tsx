"use client";

import { useState } from "react";
import { BookOpen, CrownSimple, Receipt } from "@phosphor-icons/react";
import Link from "next/link";
import { SectionTitle } from "./_shared";
import { useUser } from "@/hooks/useUser";
import { PricingCards } from "@/components/pricing/PricingCards";
import { getPlanList } from "@/constants/pricingData";
import type { AudienceTab, Billing } from "@/constants/pricingData";
import { audienceForUserType, extraPlanIdsFor, withExtraPlans, withoutConsultantRefusedPlans } from "@/lib/pricing/audienceForUserType";
import { isIndependentConsultantSession } from "@/lib/auth/consultantScope";
import { RedeemCodeBox } from "@/components/payments/RedeemCodeBox";
import { displayCycle, offeredCycles } from "@/lib/pricing/cardPrice";
import { BILLING_LABEL_AR, isCycle } from "@/lib/pricing/priceBook";
import { CurrentPlanCard } from "@/components/payments/CurrentPlanCard";
import { PointsBalanceCard } from "@/components/payments/PointsBalanceCard";
import { useBillingData } from "@/components/payments/useBillingData";
import { LibraryGrantStatusCard } from "@/components/library/LibraryGrantStatusCard";

// ── Tab: Subscription ────────────────────────────────────────────────
// This tab used to build a whole billing history out of literals: a plan card
// per user type (name, price, «يتجدد ١ أغسطس ٢٠٢٦»), up to four usage meters,
// an auto-renew toggle that promised a charge on that date, and three invoices
// stamped «مدفوع». Nothing here was ever read from `subscriptions` — an
// invoice marked paid for a payment nobody made is the most dangerous row a
// finance or bank reviewer can be shown.
//
// «باقتك الحالية» shows the account's tier for EVERY account type (owner,
// 2026-10-24). It used to do so for the "individual" type only (2026-09-04),
// because plans were then granted by an administrator alone and `meta.tier`
// defaults to "free". Since Moyasar B1 went live plans are also bought online,
// and the tier is the same field every access gate in the app already stakes
// real feature access on (SidebarComponents' UpgradeBadge/SubscriptionGuard/
// useSubscription().can — useSubscription's tier is `useUser().tier ?? "free"`),
// kept in sync with the `subscriptions` table by the entitlement writes.
// Showing it here is not a new claim; it is the one this account already lives
// under everywhere else in the product. The tier is read from the SAME
// useUser() call as `loading` (each useUser() call holds its own state), so the
// panel never paints «لا باقة فعّالة» from a session that has not resolved.
// It is named after the plan the account's family actually sells for that
// tier (currentPlanLabelAr: the catalog's labelAr — «مكتب المحاماة»,
// «الباقة الوقائية», «المستشار القانوني المستقل»…), and after the generic
// tier name only when no sold plan matches.
//
// BUG-08 (owner package 2026-11-06): founder_activate never writes `tier`, so
// a lawyer founder read «لا باقة فعّالة» here while his dashboard said «عضو
// مؤسس». The panel is now the shared CurrentPlanCard
// (src/components/payments/CurrentPlanCard.tsx, also on /dashboard/billing):
// the same tier, plus GET /api/v1/membership/founder, so an active founder
// membership shows as «باقة المحامي المؤسس» with its end date and works left.
//
// What is still NOT shown, for anyone: a renewal date, a price paid, or an
// invoice — `subscriptions.current_period_end` exists server-side but has no
// client-readable route, and inventing one is out of scope here. Receipts live
// under «الفوترة والمدفوعات» (/dashboard/billing).
//
// «الباقات المتاحة لحسابك» lists the plans of the account's own family — the
// same map /pricing locks a member to (src/lib/pricing/audienceForUserType.ts)
// — through the same PricingCards, so a buy button behaves exactly as on
// /pricing: online checkout when the gateway allows it, otherwise the review
// request (owner ٢٤٦). A type with no family of its own (admin) gets a link to
// /pricing instead. An independent consultant (a lawyer account with
// practice kind 'consultant') also gets the «مستشار مستقل» card, as on
// /pricing (extraPlanIdsFor).
//
// «رصيد النقاط» (payments UX fixes 2026-10-25): the balance and its nearest
// expiry, from GET /api/v1/billing — the same RLS read as /dashboard/billing,
// which the card links to for the per-batch details. Shown only once that
// read succeeds: a failed read shows no card, never a 0 balance.
const PLANS_ANCHOR = "account-plans";

export function SubscriptionTab() {
  const { userType, practiceKind, firmMembership, loading } = useUser();
  const audience = loading ? null : audienceForUserType(userType);
  const { state: billingRead, reload: reloadBilling } = useBillingData();
  // R6-1 (our 12-11 notes): these three cards read their own data, so a code
  // activated here (RedeemCodeBox onRedeemed) re-reads them, as the wallet does
  // (C-13): the plan card's founder read and the library card remount, and the
  // points balance reads again.
  const [redeemRound, setRedeemRound] = useState(0);

  return (
    <div className="space-y-8">
      <div>
        <SectionTitle>باقتك الحالية</SectionTitle>
        <CurrentPlanCard key={`plan-${redeemRound}`} plansHref={audience ? `#${PLANS_ANCHOR}` : "/pricing"} />
        {/* The library-only subscription is its own grant, not a tier (owner
            note ١٨ C05): its end date, or nothing when there is no grant. */}
        <LibraryGrantStatusCard key={`grant-${redeemRound}`} className="mt-4" />
      </div>

      {billingRead.status === "ready" ? (
        <div>
          <SectionTitle>رصيد النقاط</SectionTitle>
          <PointsBalanceCard data={billingRead.data} />
        </div>
      ) : null}

      {/* l16 (A-59, owner 25 Nov §7.7.3): «هل لديك كود خصم أو قسيمة؟» */}
      <div>
        <SectionTitle>تفعيل كود</SectionTitle>
        <RedeemCodeBox onRedeemed={() => { setRedeemRound((n) => n + 1); reloadBilling(); }} />
      </div>

      {/* l16 (A-62): clear of the fixed Navbar when opened at #account-plans */}
      <div id={PLANS_ANCHOR} className="scroll-mt-32">
        <SectionTitle>الباقات المتاحة لحسابك</SectionTitle>
        {loading ? (
          <PanelSkeleton />
        ) : audience ? (
          <AccountPlans
            audience={audience}
            extraPlanIds={extraPlanIdsFor(userType, practiceKind, false)}
            independentConsultant={isIndependentConsultantSession(userType, practiceKind, !!firmMembership)}
          />
        ) : (
          <Link
            href="/pricing"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200/60 bg-white px-5 py-3 text-sm font-bold text-[#0B3D2E] dark:border-white/10 dark:bg-[#161b22] dark:text-[#C8A762]"
          >
            <CrownSimple size={18} /> عرض جميع الباقات
          </Link>
        )}
      </div>

      <div>
        <SectionTitle>الفوترة والمدفوعات</SectionTitle>
        <Link href="/dashboard/billing" className="inline-flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-3 text-sm font-bold text-white dark:bg-[#C8A762] dark:text-[#0B3D2E]">
          <Receipt size={20} /> عرض المدفوعات والإيصالات والنقاط
        </Link>
      </div>
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="h-[92px] rounded-[2rem] border border-slate-200/50 dark:border-white/[0.06] bg-slate-100/60 dark:bg-white/[0.03] animate-pulse"
    />
  );
}

// ── The plans of the account's own family, as on /pricing ──
function AccountPlans({
  audience,
  extraPlanIds,
  independentConsultant,
}: {
  audience: AudienceTab;
  extraPlanIds: readonly string[];
  independentConsultant: boolean;
}) {
  const [billing, setBilling] = useState<Billing>("monthly");
  const [libraryModeState, setLibraryMode] = useState(false);

  const hasLibrary = audience === "lawyers" || audience === "firms";
  const libraryMode = hasLibrary && libraryModeState;
  // Library mode lists the library plans only (extraPlanIdsFor's rule).
  // l16 (A-15): an independent consultant sees no «إدارة المكتب» / bundle card (checkout refuses them)
  const planList = withoutConsultantRefusedPlans(
    withExtraPlans(getPlanList(audience, true, { libraryMode }), libraryMode ? [] : extraPlanIds, getPlanList("providers", true)),
    independentConsultant,
  );
  // Same rule as /pricing: the audience's allowed cycles that a card here
  // prices (offeredCycles); a toggle only with two or more.
  const cycles = offeredCycles(audience, planList);
  const showBillingToggle = cycles.length >= 2;
  const effectiveBilling: Billing = displayCycle(cycles, billing);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        {hasLibrary && (
          <PillGroup
            label="نوع الباقات"
            value={libraryMode ? "library" : "all"}
            onChange={(v) => setLibraryMode(v === "library")}
            options={[
              { id: "all", label: "كافة الخدمات" },
              { id: "library", label: "المكتبة القانونية", icon: <BookOpen size={15} weight={libraryMode ? "fill" : "regular"} /> },
            ]}
          />
        )}
        {showBillingToggle && (
          <PillGroup
            label="مدة الاشتراك"
            value={effectiveBilling}
            onChange={(v) => { if (isCycle(v)) setBilling(v); }}
            options={cycles.map((c) => ({ id: c, label: BILLING_LABEL_AR[c] }))}
          />
        )}
      </div>

      {/* The size pills and the in-house legal-department plan set live on
          /pricing only (PricingHero); this list is the full standard set. */}
      {audience === "companies" && (
        <p className="mt-3 text-xs leading-6 text-zinc-500 dark:text-zinc-400">
          باقات الشركات ذات الإدارة القانونية الداخلية وخيارات حجم الشركة في{" "}
          <Link href="/pricing" className="font-bold text-[#0B3D2E] hover:underline dark:text-[#C8A762]">صفحة الباقات</Link>.
        </p>
      )}

      <div className="-mx-4 mt-6">
        <PricingCards
          planList={planList}
          billing={effectiveBilling}
          isAr
          audience={audience}
          libraryMode={libraryMode}
        />
      </div>
    </div>
  );
}

function PillGroup({
  label, value, onChange, options,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  options: { id: string; label: string; icon?: React.ReactNode }[];
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex items-center gap-1 rounded-2xl border border-slate-200/60 bg-white p-1.5 dark:border-white/10 dark:bg-[#161b22]">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-all ${
            value === o.id
              ? "bg-[#0B3D2E] text-white shadow-sm dark:bg-[#C8A762] dark:text-[#0B3D2E]"
              : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-300"
          }`}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
