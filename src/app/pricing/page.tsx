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
import { useFounderPlanOffers } from "@/hooks/useFounderPlanOffers";
import { PricingOfferStrip } from "@/components/pricing/PricingOfferStrip";
import { FounderPlanOfferRow } from "@/components/pricing/FounderPlanOfferRow";
import { MemberPlanBlock } from "@/components/pricing/MemberPlanBlock";
import { LibrarySeatsCard } from "@/components/pricing/LibrarySeatsCard";
import { LawyerSectionTabs } from "@/components/pricing/LawyerSectionTabs";
import { useMemberPlan } from "@/components/pricing/useMemberPlan";
import { splitMemberPlans } from "@/components/pricing/memberPlans";
import {
  hiddenByCycleNote,
  lawyerDefaultCycle,
  lawyerSectionPlans,
  lawyerSwitchCycles,
  librarySeatCardShown,
  plansHiddenByCycle,
  type LawyerSection,
} from "@/components/pricing/pricingSections";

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
  // Release 30 (owner v9, 16 Dec 2026, OWN15-06): the lawyers' tab sections, and «عرض الكل» (OWN16-12).
  const [lawyerSection, setLawyerSection] = useState<LawyerSection>("all");
  const [showAllPlans, setShowAllPlans] = useState(false);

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
  // The library plans exist on the lawyers and firms tabs only. Release 30
  // (OWN15-06): on the lawyers' tab the «المكتبة القانونية» section is it.
  const libraryMode = !libraryLock.locked && (audience === "lawyers" ? lawyerSection === "library" : libraryModeState && audience === "firms");
  const lawyersTab = audience === "lawyers";
  const shownSection: LawyerSection = libraryLock.locked && lawyerSection === "library" ? "all" : lawyerSection;
  // Release 30: the client / company founder plans' sale state and seats (one read for the strip and the cards).
  const founderOffers  = useFounderPlanOffers();
  // OWN16-12: the plan the server grants this member now («باقتك الحالية»).
  const memberRead     = useMemberPlan();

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
  // Release 30 (OWN15-06): the lawyers' family (the consultant's own card in,
  // his refused plans out) and the library passes, for the three sections.
  const consultantSession = isLoggedIn && isIndependentConsultantSession(userType, practiceKind, !!firmMembership);
  const lawyerFamily   = lawyersTab
    ? withoutConsultantRefusedPlans(
        withExtraPlans(getPlanList("lawyers", isAr), tabsView.kind === "locked" ? extraPlanIdsFor(userType, practiceKind, false) : [], getPlanList("providers", isAr)),
        consultantSession,
      )
    : [];
  const lawyerLibrary  = lawyersTab && !libraryLock.locked ? getPlanList("lawyers", isAr, { libraryMode: true }) : [];
  // The cycle toggle (§2 rule 1): the audience's allowed cycles that a card on
  // screen prices; the cards are drawn in the picked cycle while it is offered.
  // On the lawyers' tab it is ONE switch for every section (lawyerSwitchCycles).
  const cycles         = lawyersTab ? lawyerSwitchCycles(lawyerFamily, !libraryLock.locked) : offeredCycles(audience, cardPlanList);
  // Before a pick (the state's "monthly" is no professional cycle) the lawyers'
  // switch opens where the family's own plan is sold (the consultant: yearly).
  const shownBilling   = displayCycle(cycles, lawyersTab && billing === "monthly" ? lawyerDefaultCycle(lawyerFamily, cycles) : billing);
  const sectionPlans   = lawyersTab
    ? lawyerSectionPlans(shownSection, shownBilling, lawyerFamily, lawyerLibrary)
    : cardPlanList;
  // OWN16-12: the lower plans wait behind «عرض الكل»; a failed read hides nothing.
  const split          = splitMemberPlans(sectionPlans, memberRead);
  const cardsOnScreen  = showAllPlans ? sectionPlans : split.shown;
  // A card the switch's cycle does not sell is named under the cards, never silently dropped.
  const hiddenNotes    = lawyersTab
    ? plansHiddenByCycle(cardsOnScreen, shownBilling, isAr ? "ar" : "en").map((p) => hiddenByCycleNote(p, isAr ? "ar" : "en")).filter((n): n is string => n !== null)
    : [];
  // No flicker of another family's plans (F.md item 8): while the session
  // resolves — and, for a member, while his plan is read — the plan area keeps
  // its space but is not shown.
  const plansPending   = tabsView.kind === "pending" || (isLoggedIn && memberRead.kind === "loading");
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
          isAr={isAr} billing={shownBilling} setBilling={setBilling} cycles={plansPending ? [] : cycles}
          audience={audience} setAudience={handleSetAudience}
          companySize={companySize} setCompanySize={setCompanySize}
          hasLegalDept={hasLegalDept} setHasLegalDept={setHasLegalDept}
          libraryMode={libraryMode} setLibraryMode={setLibraryMode}
          audienceTabs={tabsView.kind === "locked" ? "own" : tabsView.kind}
          libraryLocked={libraryLock.locked}
          offerStrip={plansPending ? null : <PricingOfferStrip audience={audience} isAr={isAr} founderOffers={founderOffers} onFounderLine={() => setLawyerSection("all")} />}
          sections={lawyersTab && !plansPending ? (
            <LawyerSectionTabs
              isAr={isAr} section={shownSection} setSection={setLawyerSection}
              sections={libraryLock.locked ? ["all", "points"] : undefined}
            />
          ) : undefined}
        />

        <Suspense fallback={null}>
          <PricingUrlReader onRead={setUrl} />
        </Suspense>

        <div className={plansPending ? "invisible" : undefined} aria-busy={plansPending}>

        {/* OWN16-12: «باقتك الحالية» first, with «عرض الكل» for the lower plans. */}
        <MemberPlanBlock
          read={memberRead} isAr={isAr}
          lowerCount={split.lower.length} showAll={showAllPlans}
          onToggle={() => setShowAllPlans((v) => !v)}
          onTopups={lawyersTab && shownSection !== "points" ? () => setLawyerSection("points") : undefined}
        />

        {/* l20 (LAWYER30 spec v3.4 §2 item ٢, T-LIB30-07): ONE founder surface
            — the dated campaign banner (owner ١٧٩) while it is live, else the
            small /founder link (owner 18 Nov, item 4.6), never both. Owner v9
            (OWN15-06): on «محامون» the gold strip above the switch is that
            surface, so the banner stays on «مكاتب المحاماة» only. */}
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

        {/* Release 30 (file 10): the client founder on «أفراد», the company
            founder on «شركات» — the founder card on the right in Arabic. */}
        <FounderPlanOfferRow audience={audience} isAr={isAr} offers={founderOffers} />

        {/* Owner item 5: the offers meant for this signed-in user (the
            popup's offer stays here after it is closed). l11 O17 (register
            20): a visitor sees the offers meant for «زائر». */}
        <OffersList variant="strip" enabled={!userLoading} />

        {/* Plan cards + enterprise + SME + quarterly */}
        <PricingCards
          planList={cardsOnScreen} billing={shownBilling}
          isAr={isAr} audience={audience}
          libraryMode={libraryMode}
          libraryLocked={libraryLock.locked}
        />

        {hiddenNotes.length > 0 && (
          <div className="mx-auto -mt-10 mb-10 max-w-3xl space-y-1 px-4 text-center">
            {hiddenNotes.map((note) => (
              <p key={note} className="text-xs font-semibold text-ink-muted dark:text-gray-400">{note}</p>
            ))}
          </div>
        )}

        {/* OWN16-15 / OWN16-08 / OWN16-28: the named library seats — companies,
            government bodies, associations (with the legal-department notice)
            and law firms. */}
        {librarySeatCardShown(audience) && <LibrarySeatsCard audience={audience} isAr={isAr} />}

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

        </div>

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
