import { buildMetadata } from "@/lib/seo";
import JsonLd from "@/components/seo/JsonLd";
import { buildPricingJsonLd } from "@/lib/publicSeo/siteSchema";

export const metadata = buildMetadata({
  titleAr: "الأسعار والباقات",
  titleEn: "Pricing & Plans",
  descriptionAr: "اختر الباقة المناسبة لاحتياجاتك القانونية — باقات للأفراد والشركات والمحامين",
  descriptionEn: "Choose the right plan for your legal needs — plans for individuals, businesses, and lawyers",
  path: "/pricing",
  keywords: ["أسعار نظامي","باقات قانونية","اشتراك"],
});

// seo1: Service + Offer JSON-LD for the cards a guest sees first (the
// individuals family), priced from the price book the cards read
// (siteSchema.ts buildPricingJsonLd), and the breadcrumb.
const PRICING_JSON_LD = buildPricingJsonLd();

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd data={PRICING_JSON_LD} />
      {children}
    </>
  );
}
