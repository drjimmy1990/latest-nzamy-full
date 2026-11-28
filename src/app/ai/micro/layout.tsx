import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> — the /ai layout is a client component, so
// without this file the page inherited the site's default title and
// description.
// The small-business account's tool hub, not a public description of a
// service: noindex.
export const metadata = buildMetadata({
  titleAr: "المساعد القانوني للمنشآت الصغيرة",
  descriptionAr: "المساعد القانوني للمنشآت الصغيرة في ذكاء نظامي.",
  path: "/ai/micro",
  noIndex: true,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
