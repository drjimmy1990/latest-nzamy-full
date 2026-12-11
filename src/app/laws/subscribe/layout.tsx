import { buildMetadata } from "@/lib/seo";

// L-02 (owner package 12-10): the subscription page's own share tags and
// canonical. It used to inherit src/app/laws/layout.tsx, whose og:url and
// canonical name /laws; the page is a client component, so they live here.
export const metadata = buildMetadata({
  titleAr: "اشترك في المكتبة القانونية",
  titleEn: "Subscribe to the Legal Library",
  descriptionAr: "بحث بالنص الكامل في الأنظمة واللوائح السعودية والسوابق والمبادئ القضائية.",
  descriptionEn: "Full-text search across Saudi laws, regulations, judicial precedents and legal principles.",
  path: "/laws/subscribe",
});

export default function LawsSubscribeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
