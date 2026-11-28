import { Metadata } from "next";

export const metadata: Metadata = {
  title: "المقارن الذكي — نظامي",
  description: "المقارن الذكي — قريباً. الأداة غير متاحة حالياً.",
  // seo1: a «قريباً» screen — noindex until it serves its own content, with
  // its own canonical (it inherited none).
  robots: { index: false, follow: false },
  alternates: { canonical: "https://nezamy.sa/ai/compare" },
};

export default function CompareLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
