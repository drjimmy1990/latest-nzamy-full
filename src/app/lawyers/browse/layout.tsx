import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BETA_MONOPOLY_MODE } from "@/lib/betaConfig";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import DashboardComingSoon from "@/components/ui/DashboardComingSoon";
import { buildMetadata } from "@/lib/seo";
import {
  LAWYER_DIRECTORY_CLOSED_DESCRIPTION_AR,
  LAWYER_DIRECTORY_CLOSED_TITLE_AR,
  PUBLIC_LAWYER_DIRECTORY_OPEN,
} from "@/lib/lawyers/directoryStatus";

/**
 * /lawyers/browse — the multi-vendor directory.
 *
 * l27 (owner q٦٥, 6 Dec 2026): closed for now with a clear message — «دليل
 * المحامين قيد التجهيز» — and a way on (request a service, or home), instead
 * of the redirect; noindex, and the sitemap leaves it out
 * (src/lib/lawyers/directoryStatus.ts). A lawyer's own shared profile link,
 * /lawyers/[slug], is a sibling route and stays open.
 *
 * Once the switch opens, the single-firm beta (BETA_MONOPOLY_MODE) still sends
 * the directory to the firm's intake, as before (the owner keeps it closed for
 * privacy, Q151, 2026-10-03). That redirect used to sit in
 * src/app/lawyers/layout.tsx and cover the whole subtree, including each
 * lawyer's own profile page; it is scoped to the directory so a lawyer's
 * shared profile link (/lawyers/[slug]) opens.
 */
// L-02 (owner package 12-10): its own og:url and canonical — it showed the
// /lawyers layout's (an address that only redirects). The same title and
// description as that layout's.
const directoryHead = buildMetadata({
  titleAr: "تصفح المحامين السعوديين المعتمدين",
  descriptionAr: "ابحث عن محامين سعوديين متخصصين في مجالك القانوني وتواصل مباشرة",
  path: "/lawyers/browse",
  keywords: ["محامين سعوديين", "محامي", "مستشار قانوني"],
});
export const metadata: Metadata = PUBLIC_LAWYER_DIRECTORY_OPEN
  ? directoryHead
  : { ...directoryHead, robots: { index: false, follow: true } };

export default function LawyersBrowseLayout({ children }: { children: React.ReactNode }) {
  if (!PUBLIC_LAWYER_DIRECTORY_OPEN) {
    return (
      <>
        <Navbar />
        <main className="min-h-[60vh] pt-24">
          <DashboardComingSoon
            title={LAWYER_DIRECTORY_CLOSED_TITLE_AR}
            description={LAWYER_DIRECTORY_CLOSED_DESCRIPTION_AR}
            backHref="/"
            backLabel="العودة إلى الرئيسية"
            action={{ href: "/services", label: "اطلب خدمة قانونية" }}
          />
        </main>
        <Footer />
      </>
    );
  }
  if (BETA_MONOPOLY_MODE) redirect("/services/lawyers");
  return <>{children}</>;
}
