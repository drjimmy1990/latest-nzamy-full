import { buildMetadata } from "@/lib/seo";

// seo1 (meta): its own <head> before it joins sitemap.xml. The page is a
// client component, and without this file it inherited the site's default
// title and description. /ai/disclaimer repeats this text and points here.
export const metadata = buildMetadata({
  titleAr: "ذكاء نظامي — ماذا يستطيع وماذا لا يستطيع؟",
  descriptionAr:
    "ذكاء نظامي مساعد قانوني ذكي وليس محامياً: حدود استخدامه، وخصوصية محادثاتك، ومتى تطلب محامياً مرخّصاً.",
  path: "/ai-disclaimer",
  keywords: ["إخلاء مسؤولية", "ذكاء نظامي", "حدود الذكاء الاصطناعي"],
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
