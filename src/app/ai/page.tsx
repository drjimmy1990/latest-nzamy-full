import { buildMetadata } from "@/lib/seo";
import AiHub from "./_hub/AiHub";

/**
 * /ai — the hub of «ذكاء نظامي». The page itself is a client component
 * (./_hub/AiHub.tsx); this server wrapper gives it its own <head> (the /ai
 * layout is a client component and cannot). Its first paint: the public hub
 * is in the first HTML, inside the guest wrapper; a browser holding a session
 * cookie is shown the layout's wait instead until the session is known (the
 * layout draws the style and script, ./_hub/aiFirstPaint.ts).
 */
export const metadata = buildMetadata({
  titleAr: "ذكاء نظامي — أدوات الذكاء الاصطناعي القانونية",
  descriptionAr:
    "أدوات ذكاء نظامي القانونية: إجابات وصياغة وتحليل تعتمد الأنظمة السعودية مصدراً، مع بيان ما هو متاح الآن وما هو قيد الإعداد.",
  path: "/ai",
  keywords: ["ذكاء اصطناعي قانوني", "ذكاء نظامي", "أدوات قانونية"],
});

export default function AiPage() {
  return (
    <>
      {/* The public hub; hidden while a session may be loading (AI_GUEST_ATTR). */}
      <div data-ai-guest="">
        <AiHub />
      </div>
    </>
  );
}
