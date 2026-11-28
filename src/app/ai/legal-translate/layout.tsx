import { Metadata } from "next";

export const metadata: Metadata = {
  title: "المترجم القانوني — نظامي",
  description: "المترجم القانوني — قريباً. الأداة غير متاحة حالياً.",
  // seo1: a «قريباً» screen — noindex until it serves its own content, with
  // its own canonical (it inherited none).
  robots: { index: false, follow: false },
  alternates: { canonical: "https://nezamy.sa/ai/legal-translate" },
};

export default function LegalTranslateLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
