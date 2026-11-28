import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> — the /ai layout is a client component, so
// without this file the page inherited the site's default title and
// description.
// A «قريباً» screen: noindex until it serves its own content.
export const metadata = buildMetadata({
  titleAr: "وكيل البريد القانوني — قريباً",
  descriptionAr: "وكيل البريد القانوني في ذكاء نظامي — غير متاح حالياً.",
  path: "/ai/mail-advisor",
  noIndex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
