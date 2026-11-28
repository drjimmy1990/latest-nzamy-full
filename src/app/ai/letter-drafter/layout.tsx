import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> — the /ai layout is a client component, so
// without this file the page inherited the site's default title and
// description.
// A working screen inside the dashboard (its breadcrumb starts at the
// dashboard), not a public description of a service: noindex.
export const metadata = buildMetadata({
  titleAr: "صائغ الخطابات",
  descriptionAr: "صائغ الخطابات في ذكاء نظامي.",
  path: "/ai/letter-drafter",
  noIndex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
