"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Navbar          from "@/components/Navbar";
import Footer          from "@/components/Footer";
import { useTheme }    from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { getPlanList, getComparisonList, faqs } from "@/constants/pricingData";
import type { AudienceTab, Billing, CompanySize } from "@/constants/pricingData";

import { PricingHero }         from "@/components/pricing/PricingHero";
import { PricingCards }        from "@/components/pricing/PricingCards";
import { PromotionalCampaignBanner } from "@/components/pricing/PromotionalCampaignBanner";
import { FounderPlanSection } from "@/components/pricing/FounderPlanCard";
import { OffersList } from "@/components/offers/OffersList";
import { PricingComparison }   from "@/components/pricing/PricingComparison";
import { PricingTestimonials } from "@/components/pricing/PricingTestimonials";
import { PricingFAQ }          from "@/components/pricing/PricingFAQ";
import { PricingCTA }          from "@/components/pricing/PricingCTA";
import { GovernmentRolesInfo } from "@/components/pricing/GovernmentRolesInfo";
import { audienceTabsView, extraPlanIdsFor, withExtraPlans, withoutConsultantRefusedPlans } from "@/lib/pricing/audienceForUserType";
import { isIndependentConsultantSession } from "@/lib/auth/consultantScope";
import { displayCycle, offeredCycles } from "@/lib/pricing/cardPrice";
import { founderSurfaceOnPricing, pricingAudienceFromParams } from "@/lib/pricing/pricingFounderSurface";
import FounderCampaignLink from "@/components/seo/FounderCampaignLink";
import { useLibraryAccountLocked } from "@/lib/library/useLibraryFullAccess";

// Which package families the audience bar offers (owner, 2026-10-24): a
// member sees only their own account type's family — the bar is locked to it
// — while guests and account types with no family of their own (e.g. "admin")
// keep the full bar. The map lives in audienceForUserType.ts so Settings →
// «الاشتراك والباقة» shows the same family.

interface PricingUrl {
  audience: AudienceTab | null;
  campaign: string | null;
}

/**
 * The URL's `?audience=` and `?campaign=` (the owner's founder campaign links
 * to /pricing?audience=lawyers&campaign=founder-2026#founder-plan). l20: also
 * `?tab=` (the LAWYER30 Article 18 refusal links to /pricing?tab=<role>), and
 * either may name a tab or an account type (pricingAudienceFromParams). It renders
 * nothing and reports the two values up. It sits alone inside <Suspense>
 * (Next 16 asks for a boundary around useSearchParams on a prerendered
 * route), so the rest of the page still renders on the server.
 */
function PricingUrlReader({ onRead }: { onRead: (url: PricingUrl) => void }) {
  const params = useSearchParams();
  const audience = pricingAudienceFromParams(params.get("audience"), params.get("tab"));
  const campaign = params.get("campaign");
  useEffect(() => {
    onRead({ audience, campaign });
  }, [audience, campaign, onRead]);
  return null;
}

export default function PricingPage() {
  const { lang } = useTheme();
  const isAr = lang === "ar";
  const { userType, practiceKind, firmMembership, isLoggedIn, loading: userLoading } = useUser();

  const [billing,  setBilling]  = useState<Billing>("monthly");
  const [companySize,  setCompanySize]  = useState<CompanySize>("small");
  const [hasLegalDept, setHasLegalDept] = useState(false);
  const [libraryModeState, setLibraryMode] = useState(false);

  // The audience a guest (or an admin) is browsing. Starts at the guest
  // default — same on server and client — so the first client render matches
  // the SSR markup exactly (audience also toggles extra DOM, e.g. the
  // library-mode toggle). null until the visitor clicks a tab: until then the
  // URL's `?audience=` applies — it is read after mount (PricingUrlReader), so
  // the first render is still the guest default.
  const [pickedAudience, setPickedAudience] = useState<AudienceTab | null>(null);
  const [url, setUrl] = useState<PricingUrl>({ audience: null, campaign: null });

  // Once useUser() resolves, a member is locked to their own family. While it
  // is still loading the bar is not rendered at all (tabsView "pending"), so a
  // member never sees every family flash up and then disappear.
  const tabsView = audienceTabsView({ loading: userLoading, isLoggedIn, userType });
  // A member's own family (the lock) wins over any link; for a guest or an
  // admin, a tab they clicked wins over `?audience=`.
  const audience: AudienceTab =
    tabsView.kind === "locked" ? tabsView.audience : (pickedAudience ?? url.audience ?? "individuals");
  // Owner item 9 (batch l8): a signed-in account whose library is locked sees no library plans.
  const libraryLock = useLibraryAccountLocked(isLoggedIn && !userLoading);
  // The library plans exist on the lawyers and firms tabs only.
  const libraryMode = !libraryLock.locked && libraryModeState && (audience === "lawyers" || audience === "firms");

  // Open at the plans, not wherever the previous page was scrolled to.
  useEffect(() => {
    if (!window.location.hash) window.scrollTo(0, 0);
  }, []);

  const planList       = getPlanList(audience, isAr, { hasLegalDept, companySize, libraryMode });
  // A locked independent consultant also gets the «مستشار مستقل» card on the
  // lawyers family (extraPlanIdsFor). Cards only: the comparison table has no
  // column for it.
  const extraPlanIds   = tabsView.kind === "locked" ? extraPlanIdsFor(userType, practiceKind, libraryMode) : [];
  // l16 (A-15): an independent consultant sees no «إدارة المكتب» / bundle card (checkout refuses them)
  const cardPlanList   = withoutConsultantRefusedPlans(
    withExtraPlans(planList, extraPlanIds, getPlanList("providers", isAr)),
    isLoggedIn && isIndependentConsultantSession(userType, practiceKind, !!firmMembership),
  );
  const comparisonList = getComparisonList(audience, isAr);
  // The table's columns are the cards it has rows for: the individuals'
  // top-ups (owner ٣٠٢) are cards with no column.
  // l16 (A-15): the table drops the consultant-refused columns too
  const comparisonPlans = withoutConsultantRefusedPlans(
    planList.filter((p) => comparisonList.some((c) => c.rows.some((r) => Object.hasOwn(r, p.id)))),
    isLoggedIn && isIndependentConsultantSession(userType, practiceKind, !!firmMembership),
  );
  // The cycle toggle (§2 rule 1): the audience's allowed cycles that a card on
  // screen prices; the cards are drawn in the picked cycle while it is offered.
  const cycles         = offeredCycles(audience, cardPlanList);
  const shownBilling   = displayCycle(cycles, billing);
  const faqList        = isAr ? faqs.ar : faqs.en;

  // Reset library mode when switching away from lawyers/firms
  function handleSetAudience(a: typeof audience) {
    if (a !== "lawyers" && a !== "firms") setLibraryMode(false);
    setPickedAudience(a);
  }

  return (
    <>
      <Navbar />
      {isLoggedIn && !userLoading && ["provider", "individual", "firm", "lawyer", "ngo", "government"].includes(userType ?? "") && (
        <a className="block text-center pt-24 font-bold text-royal dark:text-gold" href="/plans">{isAr ? (userType === "ngo" || userType === "government" || userType === "provider" ? "قارن باقات حسابك" : "قارن باقات حسابك وعاين الكود") : "Compare your plans"}</a>
      )}
      <div className="bg-surface dark:bg-dark-bg transition-colors duration-300">

        {/* Hero + audience tabs + billing toggle + company filters */}
        <PricingHero
          isAr={isAr} billing={shownBilling} setBilling={setBilling} cycles={cycles}
          audience={audience} setAudience={handleSetAudience}
          companySize={companySize} setCompanySize={setCompanySize}
          hasLegalDept={hasLegalDept} setHasLegalDept={setHasLegalDept}
          libraryMode={libraryMode} setLibraryMode={setLibraryMode}
          audienceTabs={tabsView.kind === "locked" ? "own" : tabsView.kind}
          libraryLocked={libraryLock.locked}
        />

        <Suspense fallback={null}>
          <PricingUrlReader onRead={setUrl} />
        </Suspense>

        {/* l20 (LAWYER30 spec v3.4 §2 item ٢, T-LIB30-07): ONE founder surface,
            on the lawyers and firms tabs only — the dated campaign banner
            (owner ١٧٩) while it is live, else the small /founder link (owner
            18 Nov, item 4.6), never both and never on «أفراد» or another tab. */}
        {founderSurfaceOnPricing(audience) && (
          <PromotionalCampaignBanner fallback={<FounderCampaignLink />} />
        )}

        {/* The lawyer founder membership (P3): the card while on sale; the
            «انتهت…» line for a campaign-link visitor after it closes. */}
        {/* l8 (owner item 5, protocol هـ7): the founder offer is for the advocate
            lawyer only — a signed-in consultant sees no founder card at all. */}
        {!(isLoggedIn && userType === "lawyer" && practiceKind === "consultant") && (
          <FounderPlanSection audience={audience} libraryMode={libraryMode} campaignParam={url.campaign} />
        )}

        {/* Owner item 5: the offers meant for this signed-in user (the
            popup's offer stays here after it is closed). l11 O17 (register
            20): a visitor sees the offers meant for «زائر». */}
        <OffersList variant="strip" enabled={!userLoading} />

        {/* Plan cards + enterprise + SME + quarterly */}
        <PricingCards
          planList={cardPlanList} billing={shownBilling}
          isAr={isAr} audience={audience}
          libraryMode={libraryMode}
          libraryLocked={libraryLock.locked}
        />

        {/* Explain Sub-Roles for B2G License */}
        {audience === "government" && (
          <GovernmentRolesInfo isAr={isAr} />
        )}

        {/* Feature comparison table */}
        {!libraryMode && (
          <PricingComparison
            planList={comparisonPlans} comparisonList={comparisonList} isAr={isAr}
          />
        )}

        {/* Social proof testimonials */}
        <PricingTestimonials isAr={isAr} planList={planList} />

        {/* FAQ accordion */}
        <PricingFAQ isAr={isAr} faqList={faqList} />

        {/* Bottom CTA — sign-up copy, so guests only. */}
        {!isLoggedIn && <PricingCTA isAr={isAr} />}

      </div>
      <Footer />
          </>
  );
}
