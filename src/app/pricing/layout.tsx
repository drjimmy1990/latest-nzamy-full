import { buildMetadata } from "@/lib/seo";
import JsonLd from "@/components/seo/JsonLd";
import { buildPricingJsonLd } from "@/lib/publicSeo/siteSchema";
import { PRICING_FIRST_PAINT_CSS, PRICING_FIRST_PAINT_SCRIPT } from "./_firstPaint/pricingFirstPaint";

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
      {/* Release 30 review M3: before the page, so a browser holding a session
          cookie keeps the guest plans unseen until its session is known, while
          a guest sees the server-drawn cards at once (./_firstPaint). */}
      <style dangerouslySetInnerHTML={{ __html: PRICING_FIRST_PAINT_CSS }} />
      <script dangerouslySetInnerHTML={{ __html: PRICING_FIRST_PAINT_SCRIPT }} />
      {children}
    </>
  );
}
