import { buildMetadata } from "@/lib/seo";

// L-02 (owner package 12-10): the booking page's own share tags and canonical.
// The page is a client component, so they live here; without this file it
// showed the root's generic tags.
export const metadata = buildMetadata({
  titleAr: "احجز استشارة قانونية",
  titleEn: "Book a Legal Consultation",
  descriptionAr: "اطلب استشارة قانونية من محامٍ سعودي معتمد عبر منصة نظامي.",
  descriptionEn: "Request a legal consultation from a licensed Saudi lawyer on Nezamy.",
  path: "/book/consultation",
});

export default function BookConsultationLayout({ children }: { children: React.ReactNode }) {
  return children;
}
