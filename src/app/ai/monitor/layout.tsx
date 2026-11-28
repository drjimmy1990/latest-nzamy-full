import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> — the /ai layout is a client component, so
// without this file the page inherited the site's default title and
// description.
export const metadata = buildMetadata({
  titleAr: "راصد التشريعات",
  descriptionAr: "راصد التشريعات: آخر الأنظمة والأوامر والقرارات والتعاميم المضافة إلى مكتبة نظامي، وكل بطاقة تفتح النظام أو القرار نفسه.",
  path: "/ai/monitor",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
