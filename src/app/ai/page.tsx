import { buildMetadata } from "@/lib/seo";
import AiHub from "./_hub/AiHub";
import { AI_FIRST_PAINT_CSS, AI_FIRST_PAINT_SCRIPT } from "./_hub/aiFirstPaint";

/**
 * /ai — the hub of «ذكاء نظامي». The page itself is a client component
 * (./_hub/AiHub.tsx); this server wrapper gives it its own <head> (the /ai
 * layout is a client component and cannot) and its first paint: the public
 * hub is in the first HTML, and a browser holding a session cookie is shown
 * the layout's wait instead until the session is known (./_hub/aiFirstPaint.ts).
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
      <style dangerouslySetInnerHTML={{ __html: AI_FIRST_PAINT_CSS }} />
      <script dangerouslySetInnerHTML={{ __html: AI_FIRST_PAINT_SCRIPT }} />
      {/* The public hub; hidden while a session may be loading (AI_GUEST_ATTR). */}
      <div data-ai-guest="">
        <AiHub />
      </div>
    </>
  );
}
