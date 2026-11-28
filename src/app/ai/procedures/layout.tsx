import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> — the /ai layout is a client component, so
// without this file the page inherited the site's default title and
// description.
export const metadata = buildMetadata({
  titleAr: "المرشد القضائي",
  descriptionAr: "المرشد القضائي: دليل الإجراءات أمام المحاكم والجهات القضائية في المملكة، وقنوات التواصل معها، ودوائرها.",
  path: "/ai/procedures",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
