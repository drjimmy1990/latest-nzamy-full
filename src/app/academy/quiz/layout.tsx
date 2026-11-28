import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head>. The page is a client component, and without
// this file it inherited the site's default title and description.
export const metadata = buildMetadata({
  titleAr: "محراب المرافعات والتحديات القانونية",
  descriptionAr: "محراب المرافعات في أكاديمية نظامي: تحديات وأسئلة قانونية تفاعلية في الأنظمة السعودية، تختار نمطها وقسمها النظامي.",
  path: "/academy/quiz",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
