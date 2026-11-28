import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> — the /ai layout is a client component, so
// without this file the page inherited the site's default title and
// description.
// The user's own saved results (desktop and sessions), an app screen and not
// a public description of a service: noindex, and out of sitemap.xml.
export const metadata = buildMetadata({
  titleAr: "المجمّع البحثي",
  descriptionAr: "المجمّع البحثي في ذكاء نظامي: ما حفظته من نتائج أدواتك في سطح المكتب والجلسات، لتعود إليه وترسله إلى أداة أخرى.",
  path: "/ai/collector",
  noIndex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
