import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> — the /ai layout is a client component, so
// without this file the page inherited the site's default title and
// description.
// Its text repeats /ai-disclaimer, so its canonical is that page.
export const metadata = buildMetadata({
  titleAr: "إخلاء مسؤولية ذكاء نظامي",
  descriptionAr: "حدود استخدام ذكاء نظامي: أداة إرشادية لا تغني عن استشارة محامٍ مرخّص.",
  path: "/ai-disclaimer",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
