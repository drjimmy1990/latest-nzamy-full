import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head>. The page is a client component, and without
// this file it inherited the site's default title and description.
// /pro/marketplace keeps its own (its layout sets every field).
export const metadata = buildMetadata({
  titleAr: "نظامي Pro للمحامين ومزودي الخدمة",
  descriptionAr: "نظامي Pro: منصة إدارة الأعمال القانونية للمحامين ومزودي الخدمة — أدوات ذكاء اصطناعي متخصصة، وإدارة الموكلين، وتتبع القضايا، والفوترة في مكان واحد.",
  path: "/pro",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
