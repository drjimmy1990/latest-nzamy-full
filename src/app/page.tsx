import type { Metadata } from "next";
import Navbar from "@/components/Navbar";
import { PromotionalCampaignBanner } from "@/components/pricing/PromotionalCampaignBanner";
import GuestOfferPopup from "@/components/marketing/GuestOfferPopup";
import Hero from "@/components/Hero";
import UserTypeSelector from "@/components/UserTypeSelector";
import ServicesBento from "@/components/ServicesBento";
import ContractAnalysisShowcase from "@/components/ContractAnalysisShowcase";
import AIShowcase from "@/components/AIShowcase";
import SocialProof from "@/components/SocialProof";
import CommunityHighlights from "@/components/CommunityHighlights";
import FAQ from "@/components/FAQ";
import Footer from "@/components/Footer";
import { buildOrganizationRegistryJsonLd } from "@/lib/publicSeo/siteSchema";
import JsonLd from "@/components/seo/JsonLd";
import { loadPlatformRegistry } from "@/lib/publicSeo/platformRegistryServer";
import { loadOfficialProfiles } from "@/lib/publicSeo/officialProfilesServer";
import { sameAsUrls } from "@/lib/publicSeo/officialProfiles";
import { shareMetadata } from "@/lib/seo";

// Owner ٢٥٩ (batch seo2): what the platform has today, with no rank claim or figure.
const HOME_DESCRIPTION =
  "نظامي: المكتبة القانونية السعودية الأشمل والمنقّحة بإحالات حيّة وتتبّع للتعديلات، وأدوات ذكاء اصطناعي قانوني متخصصة للممارس السعودي، واستشارات وعقود وتمثيل قضائي.";

// Organization structured data (schema.org) — server-rendered, so it lands in
// the initial HTML. An Organization (the type kept since Q27; ٢٥٧ changed the
// legal name, not the type). Built in
// src/lib/publicSeo/structuredData.ts (owner 18 Nov, item 4.5): contact,
// address, the legal name, commercial registration and VAT number
// (owner ٢٥٧, src/constants/legalIdentity.ts), and the licence fields, which
// stay out of the JSON-LD until they are filled. Batch l9 (file 15 row 45):
// the licence is an admin setting — license_number / license_issuer — read
// through Next's cache, so the page revalidates every 5 minutes instead of
// being built once.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "نظامي | منصة الخدمات القانونية الذكية في السعودية",
  description: HOME_DESCRIPTION,
  keywords: [
    "محامي", "استشارات قانونية", "عقود", "ذكاء اصطناعي قانوني",
    "محكمة", "ديوان المظالم", "المملكة العربية السعودية", "نظامي", "nezamy"
  ],
  alternates: {
    canonical: "https://nezamy.sa",
  },
  // L-02 (owner package 12-10): the page's own openGraph replaces the root's
  // whole (Next's merge is shallow), so og:type, site name and locale were
  // lost here; shareMetadata sets them all, and a twitter card to match.
  ...shareMetadata({
    title: "نظامي | منصة الخدمات القانونية الذكية في السعودية",
    description: "استشارات قانونية فورية، صياغة عقود بالذكاء الاصطناعي، وتمثيل قضائي — كل ما تحتاجه في منصة واحدة.",
    path: "",
    imageAlt: "نظامي - المنصة القانونية الذكية",
  }),
};

import HomeRedirectGuard from "@/components/HomeRedirectGuard";

export default async function Home() {
  const registry = await loadPlatformRegistry();
  // Owner ٢٥٨ (seo3): the official accounts the admin has switched on.
  const officialProfiles = await loadOfficialProfiles();
  // seo1: the Organization itself is printed on every page by the root
  // layout (SiteJsonLd); this page adds only the admin-set fields (the
  // licence, the active official accounts as sameAs) under the same @id —
  // nothing while neither is set.
  const organizationRegistryJsonLd = buildOrganizationRegistryJsonLd(registry, sameAsUrls(officialProfiles));
  return (
    <>
      <JsonLd data={organizationRegistryJsonLd} />
      {/* S79: redirect مستخدم مسجّل لداشبورده تلقائياً */}
      <HomeRedirectGuard />
      <Navbar />
      <div className="flex flex-col">
        <Hero licence={registry.licence} licenceIssuer={registry.licenceIssuer} />
        {/* A dated campaign only (owner ١٧٩); renders nothing today. */}
        <PromotionalCampaignBanner />
        <UserTypeSelector />
        <ServicesBento />
        <ContractAnalysisShowcase />
        <AIShowcase />
        <SocialProof />
        <CommunityHighlights />
        <FAQ />
      </div>
      <Footer />
      {/* l20 (LAWYER30 spec v3.4 §2 item ٣): the visitor's library-month popup, / and /laws only. */}
      <GuestOfferPopup />
    </>
  );
}


