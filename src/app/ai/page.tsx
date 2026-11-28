import { buildMetadata } from "@/lib/seo";
import AiHub from "./_hub/AiHub";

/**
 * /ai — the hub of «ذكاء نظامي». The page itself is a client component
 * (./_hub/AiHub.tsx); this server wrapper only gives it its own <head>: the
 * /ai layout is a client component and cannot, and without one the hub
 * inherited the site's default title with og:url set to the home page.
 */
export const metadata = buildMetadata({
  titleAr: "ذكاء نظامي — أدوات الذكاء الاصطناعي القانونية",
  descriptionAr:
    "أدوات ذكاء نظامي القانونية: إجابات وصياغة وتحليل تعتمد الأنظمة السعودية مصدراً، مع بيان ما هو متاح الآن وما هو قيد الإعداد.",
  path: "/ai",
  keywords: ["ذكاء اصطناعي قانوني", "ذكاء نظامي", "أدوات قانونية"],
});

export default function AiPage() {
  return <AiHub />;
}
