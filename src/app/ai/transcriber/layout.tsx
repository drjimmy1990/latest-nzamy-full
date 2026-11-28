import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> — the /ai layout is a client component, so
// without this file the page inherited the site's default title and
// description.
// A «قريباً» screen: noindex until it serves its own content.
export const metadata = buildMetadata({
  titleAr: "المفرّغ الذكي — قريباً",
  descriptionAr: "المفرّغ الذكي في ذكاء نظامي — غير متاح حالياً.",
  path: "/ai/transcriber",
  noIndex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
